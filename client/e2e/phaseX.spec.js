// Phase X in the browser: a website widget used on a "website" (this test origin), Pro bought in
// Razorpay test mode, a school class with a student, a creator persona added from the gallery.
import { test, expect } from '@playwright/test';
import { signUp } from './helpers.js';

const API = 'http://localhost:8761';
const apiCall = (page, method, path, body) => page.evaluate(async ([m, p, b, base]) => {
  const res = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('lumen.token')}` }, body: b ? JSON.stringify(b) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}, [method, path, body, API]);

// Stands in for Razorpay's Checkout: "pays" at once and signs like Razorpay does (HMAC-SHA256 of
// order_id|payment_id with the e2e server's test secret), so the server's real check runs.
const FAKE_CHECKOUT = `window.Razorpay = function (o) {
  this.open = async function () {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('e2e_secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const pid = 'pay_E2E' + Date.now();
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(o.order_id + '|' + pid));
    window.__rzp = { key: o.key, amount: o.amount, name: o.name };
    o.handler({ razorpay_order_id: o.order_id, razorpay_payment_id: pid, razorpay_signature: [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('') });
  };
};`;

test('website widget: made in Lumen, pasted on a site, answers a visitor; the owner sees the count', async ({ page }) => {
  await signUp(page, 'Mita Shop');
  await page.goto('/grow?tab=widgets');
  await page.getByLabel('Widget name').fill('Mita Sarees help');
  await page.getByLabel('Website addresses').fill('http://localhost:5231');
  await page.getByLabel('Greeting').fill('Namaskar! Ask about our sarees.');
  await page.getByRole('button', { name: 'Make the widget' }).click();
  const snippet = page.getByLabel('Snippet for Mita Sarees help');
  await expect(snippet).toHaveValue(/<script src="http:\/\/localhost:8761\/widget\.js" data-key="wk_[^"]+" async><\/script>/);
  const key = (await snippet.inputValue()).match(/data-key="([^"]+)"/)[1];

  // The "website": any page on this origin, with the snippet added (bottom-left: the dev server's own badge sits bottom-right).
  await page.goto('/status'); // a page that does not redirect a signed-in visitor
  await expect(page.getByRole('heading', { name: 'Lumen status' })).toBeVisible();
  await page.evaluate(([src, k]) => { const s = document.createElement('script'); s.src = src; s.dataset.key = k; s.dataset.position = 'left'; document.body.append(s); }, [`${API}/widget.js`, key]);
  await page.getByRole('button', { name: 'Open chat' }).click();
  const box = page.getByRole('dialog', { name: 'Mita Sarees help' });
  await expect(box).toContainText('Namaskar! Ask about our sarees.');
  await box.getByLabel('Your question').fill('Do you deliver to Howrah?');
  await box.getByRole('button', { name: 'Send' }).click();
  await expect(box).toContainText('We deliver across Kolkata in 2 days.');

  await page.goto('/grow?tab=widgets');
  await expect(page.getByRole('listitem', { name: 'Mita Sarees help' })).toContainText('1 / 100 today');
});

test('Pro plan: test mode, checkout, verified payment, plan shown and listed', async ({ page }) => {
  await page.route('https://checkout.razorpay.com/v1/checkout.js', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_CHECKOUT }));
  await signUp(page, 'Ravi Pro');
  await page.goto('/grow?tab=plans');
  const pro = page.getByRole('region', { name: 'Lumen Pro' });
  await expect(pro).toContainText('🧪 Test mode: no real money');
  await expect(pro).toContainText('₹99');
  await pro.getByRole('button', { name: 'Get Pro' }).click();
  await expect(page.getByRole('status').filter({ hasText: '⭐ Pro is on' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your plan' })).toContainText('⭐ Pro until');
  expect(await page.evaluate(() => window.__rzp)).toEqual({ key: 'rzp_test_e2e', amount: 9900, name: 'Lumen Pro' });
  await expect(page.getByRole('region', { name: 'Payments' })).toContainText('✅ paid · test');
  await expect(pro.getByRole('button', { name: 'Add 30 more days' })).toBeVisible();
});

test('school: a teacher makes a class, a student joins with the code, the teacher sees usage counts', async ({ page, browser }) => {
  await signUp(page, 'Principal Ghosh');
  await page.goto('/grow?tab=school');
  await page.getByLabel('Class name').fill('Class 9 B');
  await page.getByLabel('Class subject').fill('Biology');
  await page.getByRole('button', { name: 'Make the class' }).click();
  const teaching = page.getByRole('list', { name: 'My teaching classes' });
  await expect(teaching).toContainText('Class 9 B');
  const code = await teaching.locator('.font-mono').first().innerText();

  const ctx = await browser.newContext();
  const student = await ctx.newPage();
  await signUp(student, 'Riya Pal');
  await student.goto('/grow?tab=school');
  await student.getByLabel('Class code').fill(code.toLowerCase());
  await student.getByRole('region', { name: 'Student' }).getByRole('button', { name: 'Join', exact: true }).click();
  await expect(student.getByRole('list', { name: 'My classes' })).toContainText('Class 9 B');
  await expect(student.getByRole('list', { name: 'My classes' })).toContainText('Principal Ghosh');

  await page.reload();
  await page.getByRole('button', { name: 'Class 9 B' }).click();
  const detail = page.getByRole('region', { name: 'Class Class 9 B' });
  await expect(detail.getByRole('table', { name: 'Students' })).toContainText('Riya Pal');
  await expect(detail).toContainText('never their chats');
  await expect(detail.getByRole('link', { name: '💬 Open the class room' })).toBeVisible();
  await ctx.close();
});

test('creator personas: publish one, someone else adds it from the gallery, the creator sees it counted', async ({ page, browser }) => {
  await signUp(page, 'Tanya Creator');
  await apiCall(page, 'POST', '/api/personas', { name: 'Board Exam Coach', emoji: '🎯', description: 'A calm coach for CBSE board exams', instructions: 'Coach CBSE students calmly.', category: 'study' });
  await page.goto('/grow?tab=creators');
  await page.getByLabel('Publish Board Exam Coach').click(); // saved first, then shown ticked
  await expect(page.getByLabel('Publish Board Exam Coach')).toBeChecked();
  await expect(page.getByRole('region', { name: 'Persona gallery' })).toContainText('Board Exam Coach');

  const ctx = await browser.newContext();
  const fan = await ctx.newPage();
  await signUp(fan, 'Arjun Fan');
  await fan.goto('/grow?tab=creators');
  const card = fan.getByRole('listitem', { name: 'Board Exam Coach' });
  await expect(card).toContainText('by Tanya C.');
  await card.getByRole('button', { name: '➕ Add to my personas' }).click();
  await expect(fan.getByRole('status').filter({ hasText: 'Added “Board Exam Coach” to your personas.' })).toBeVisible();
  await expect(card).toContainText('1 added');

  await page.reload();
  await expect(page.getByRole('listitem', { name: 'My Board Exam Coach' })).toContainText('1 added');
  await ctx.close();
});
