// Light / dark / system, saved in the account settings and applied to <html class="dark">.
export function applyTheme(theme) {
  const dark = theme === 'dark' || (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('lumen.theme', theme); } catch { /* ignore */ }
}

// Runs before React, so the page never flashes the wrong theme. It also marks a signed-in browser
// (data-auth) so / shows the splash instead of the server-rendered landing page until the chat loads.
export const themeScript = `(function(){try{var t=localStorage.getItem('lumen.theme')||'system';var d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark');if(localStorage.getItem('lumen.token'))document.documentElement.dataset.auth='1'}catch(e){}})()`;
