'use client';
// The public landing page (signed-out visitors on /). Every feature named here is real and built
// (see ROADMAP.md); the demo chat is a scripted replay and says so. No testimonials, no made-up numbers.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BookOpen, Brain, Check, FileText, Globe, Languages, Lock, Mic, Moon, ShieldCheck, Sun, Users, Wifi } from 'lucide-react';
import { Logo, LogoMark, cn, useCalmMotion, useMagnetic, useSpotlight } from './ui';
import Orb from './Orb';

const DEMOS = [
  {
    tag: 'Explain to my parents',
    user: 'Can you tell Ma why I need to stay late for the physics practical?',
    reply: 'মা, আজ কলেজে physics practical আছে, তাই একটু দেরি হবে। স্যার সবাইকে শেষ পর্যন্ত থাকতে বলেছেন। চিন্তা কোরো না, ৮টার মধ্যে বাড়ি ফিরব।',
    foot: 'Simple Bengali, ready to paste in WhatsApp',
  },
  {
    tag: 'Chat with your PDFs',
    user: 'When is the physics exam? Check the notice.',
    reply: 'The physics theory exam is on **12 March, 10:30 am**, in Hall B. Bring your admit card; phones are not allowed inside.',
    cite: 'notice.pdf, p. 1',
    foot: 'Answers point to the page they came from',
  },
  {
    tag: 'Live data, not guesses',
    user: 'Weather in Darjeeling right now?',
    reply: 'It is **11°C and misty** in Darjeeling, with light rain likely after 4 pm. Carry a jacket if you are heading to the Mall.',
    foot: 'Live from Open-Meteo, not from memory',
  },
];

const FEATURES = [
  { icon: Brain, title: 'It remembers you', body: 'Your exams, your city, how you like answers. Memory you can see, edit and switch off.', span: 'md:col-span-2' },
  { icon: Languages, title: 'Bangla, Hindi, Banglish', body: 'Type the way you talk. Switch between scripts with one tap.' },
  { icon: FileText, title: 'Your files, cited', body: 'PDFs, Word files, photos of notices. Every answer shows the page it came from.' },
  { icon: ShieldCheck, title: 'A second opinion', body: 'Ask a second model to fact-check any reply, and see why it said what it said.' },
  { icon: Users, title: 'Group rooms', body: 'Plan a trip or a project with friends, with Lumen in the room when you call it.', span: 'md:col-span-2' },
  { icon: Mic, title: 'Hands-free voice', body: 'Talk and listen in English, Bengali or Hindi.' },
  { icon: Wifi, title: 'Light on data', body: 'A low-data mode for slow connections. Installs like an app.', span: 'md:col-span-2' },
  { icon: BookOpen, title: 'Learn, not just answer', body: 'Flashcards, quizzes and exam countdowns from your own chats.', span: 'md:col-span-2' },
];

const LANGS = [
  { name: 'English', text: 'Explain photosynthesis simply.' },
  { name: 'বাংলা', text: 'সালোকসংশ্লেষ সহজ করে বোঝাও।' },
  { name: 'हिन्दी', text: 'प्रकाश संश्लेषण आसान भाषा में समझाओ।' },
  { name: 'Banglish', text: 'Photosynthesis ta ektu sohoj kore bolo na.' },
];

const FAQ = [
  ['Is Lumen free?', 'Yes. It runs on the free tier of Google Gemini, so there is a daily message limit. If you add your own free Gemini key in Settings, the limit is yours alone.'],
  ['What does it remember, and can I delete it?', 'Only what you tell it or what you choose to save. Settings → Memory lists every item; you can edit, pause or delete each one, or use a temporary chat that is never saved.'],
  ['Which languages does it understand?', 'English, Bengali and Hindi, in their own scripts or typed in Roman letters (Banglish, Hinglish). The app itself can be switched to Bengali or Hindi.'],
  ['Who can read my chats?', 'You. Chats are tied to your account. A share link is a read-only snapshot you create and can revoke; it carries an "AI-generated" label.'],
  ['Does it work on my phone?', 'Yes. Open it in your browser and choose "Install". It has large touch targets, a thumb-friendly composer and a low-data mode.'],
];

// Fades sections in as they scroll into view (once). Off for reduced motion and low data.
function Reveal({ as: Tag = 'div', className, children, delay = 0, eager = false }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(eager);
  useEffect(() => {
    if (eager) return undefined;
    const h = document.documentElement.classList;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || h.contains('reduce-motion') || h.contains('low-data') || !('IntersectionObserver' in window)) { setShown(true); return undefined; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect(); } }, { rootMargin: '0px 0px -8% 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [eager]);
  return (
    <Tag ref={ref} style={{ transitionDelay: shown ? `${delay}ms` : '0ms' }}
      className={cn('transition duration-700 ease-out', shown ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0', className)}>
      {children}
    </Tag>
  );
}

const bold = (s) => s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold text-ink">{part}</strong> : part));

// The scripted demo: types the question, thinks, then streams the reply word by word. Loops.
function DemoChat() {
  const calm = useCalmMotion();
  const [i, setI] = useState(0);
  const [typed, setTyped] = useState('');
  const [phase, setPhase] = useState('typing'); // typing → thinking → replying → done
  const [words, setWords] = useState(0);
  const demo = DEMOS[i];
  const replyWords = demo.reply.split(' ');

  useEffect(() => {
    if (calm) { setTyped(demo.user); setPhase('done'); setWords(replyWords.length); return undefined; }
    let t;
    if (phase === 'typing') {
      if (typed.length < demo.user.length) t = setTimeout(() => setTyped(demo.user.slice(0, typed.length + 1)), 28);
      else t = setTimeout(() => setPhase('thinking'), 350);
    } else if (phase === 'thinking') t = setTimeout(() => setPhase('replying'), 1100);
    else if (phase === 'replying') {
      if (words < replyWords.length) t = setTimeout(() => setWords((w) => w + 1), 55);
      else t = setTimeout(() => setPhase('done'), 50);
    } else t = setTimeout(() => { setI((n) => (n + 1) % DEMOS.length); setTyped(''); setWords(0); setPhase('typing'); }, 6500);
    return () => clearTimeout(t);
  }, [calm, phase, typed, words, demo.user, replyWords.length]);

  const show = (n) => { setI(n); setTyped(calm ? DEMOS[n].user : ''); setWords(calm ? DEMOS[n].reply.split(' ').length : 0); setPhase(calm ? 'done' : 'typing'); };

  return (
    <div className="relative mx-auto w-full max-w-xl">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-lg">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <LogoMark className="h-5 w-5" />
          <span className="text-sm font-medium">Lumen</span>
          <span className="ml-auto rounded-full bg-surface-1 px-2 py-0.5 text-2xs text-ink-3">Demo replay</span>
        </div>
        <div className="flex min-h-[17rem] flex-col gap-4 p-4 sm:p-5" aria-live="off">
          <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-surface-1 px-4 py-2.5 text-sm dark:bg-surface-3">
            {typed}{phase === 'typing' && <span className="caret" />}
          </div>
          {phase === 'thinking' && (
            <div className="flex items-center gap-2.5 text-sm"><Orb state="thinking" size={22} /><span className="thinking-text">Thinking</span></div>
          )}
          {(phase === 'replying' || phase === 'done') && (
            <div className="flex gap-3">
              <LogoMark className="mt-0.5 h-6 w-6 shrink-0" />
              <div className="min-w-0 text-sm leading-relaxed text-ink-2">
                <p>{bold(replyWords.slice(0, words).join(' '))}{phase === 'replying' && <span className="caret" />}</p>
                {phase === 'done' && demo.cite && (
                  <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-line bg-surface-1 px-2 py-0.5 text-2xs text-ink-2"><FileText aria-hidden className="h-3 w-3" />{demo.cite}</span>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-xs text-ink-3">
          <span className={cn('transition-opacity duration-base', phase === 'done' ? 'opacity-100' : 'opacity-0')}>{demo.foot}</span>
          <div className="-my-2 -mr-2 flex" role="tablist" aria-label="Demo conversations">
            {DEMOS.map((d, n) => (
              <button key={d.tag} type="button" role="tab" aria-selected={n === i} aria-label={d.tag} onClick={() => show(n)}
                className="group/dot grid h-6 min-w-6 place-items-center px-1">
                <span className={cn('block h-1.5 rounded-full transition-all duration-base', n === i ? 'w-5 bg-lumen-500' : 'w-1.5 bg-ink/20 group-hover/dot:bg-ink/40')} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-3 text-center text-xs text-ink-3">{demo.tag}</p>
    </div>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.classList.contains('dark')); }, []);
  const flip = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.setItem('lumen.theme', next ? 'dark' : 'light'); } catch { /* private mode */ }
  };
  return (
    <button type="button" onClick={flip} aria-label={dark ? 'Use light theme' : 'Use dark theme'}
      className="grid h-9 w-9 place-items-center rounded-lg text-ink-2 transition hover:bg-surface-2 hover:text-ink">
      {dark ? <Sun aria-hidden className="h-4 w-4" /> : <Moon aria-hidden className="h-4 w-4" />}
    </button>
  );
}

function Cta({ children = 'Start chatting, free', className }) {
  const magnetic = useMagnetic();
  return (
    <Link href="/register" {...magnetic}
      className={cn('magnetic group inline-flex h-12 items-center gap-2 rounded-xl bg-lumen-500 px-6 text-[15px] font-semibold text-stone-950 shadow-sm transition-[background-color,box-shadow] duration-base hover:bg-lumen-400 hover:shadow-glow focus-visible:outline-none focus-visible:shadow-ring', className)}>
      {children}<ArrowRight aria-hidden className="h-4 w-4 transition-transform duration-base group-hover:translate-x-0.5" />
    </Link>
  );
}

export default function Landing() {
  const spot = useSpotlight();
  return (
    <div className="min-h-screen bg-bg text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface-3 focus:px-3 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-40 border-b border-transparent bg-bg/80 backdrop-blur-glass supports-[backdrop-filter]:bg-bg/70">
        <nav className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:px-6" aria-label="Main">
          <Link href="/" aria-label="Lumen home"><Logo className="text-lg" /></Link>
          <div className="ml-6 hidden items-center gap-1 text-sm text-ink-2 md:flex">
            <a href="#features" className="rounded-lg px-3 py-2 transition hover:text-ink">Features</a>
            <a href="#languages" className="rounded-lg px-3 py-2 transition hover:text-ink">Languages</a>
            <a href="#faq" className="rounded-lg px-3 py-2 transition hover:text-ink">FAQ</a>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-ink-2 transition hover:text-ink">Log in</Link>
            <Link href="/register" className="hidden h-9 items-center rounded-lg bg-ink px-3.5 text-sm font-medium text-bg transition hover:opacity-90 sm:inline-flex">Sign up</Link>
          </div>
        </nav>
      </header>

      <main id="main">
        {/* Hero: left-aligned copy, the demo on the right. */}
        <section className="relative overflow-hidden">
          <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[36rem] w-[60rem] -translate-x-1/2 rounded-full bg-lumen-500/[0.07] blur-3xl" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-12 sm:px-6 md:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
            <div>
              <Reveal eager><span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs text-ink-2">
                <Orb state="idle" size={14} /> Free · English, বাংলা, हिन्दी
              </span></Reveal>
              <Reveal eager delay={60}><h1 className="mt-5 text-[2.5rem] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-display">
                An AI that remembers you and <span className="text-lumen-600 dark:text-lumen-400">speaks your language.</span>
              </h1></Reveal>
              <Reveal eager delay={120}><p className="mt-5 max-w-lg text-lg leading-relaxed text-ink-2">
                Ask in Bangla, Hindi or English. Lumen reads your notes and notices, checks live facts, and keeps track of what matters to you.
              </p></Reveal>
              <Reveal eager delay={180} className="mt-8 flex flex-wrap items-center gap-3">
                <Cta />
                <Link href="/login" className="inline-flex h-12 items-center rounded-xl border border-line px-5 text-[15px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink">I have an account</Link>
              </Reveal>
              <Reveal eager delay={240}><ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-3">
                {['No card needed', 'Delete your data any time', 'Works on any phone'].map((t) => (
                  <li key={t} className="flex items-center gap-1.5"><Check aria-hidden className="h-4 w-4 text-success" />{t}</li>
                ))}
              </ul></Reveal>
            </div>
            <Reveal eager delay={150}><DemoChat /></Reveal>
          </div>
        </section>

        {/* Bento grid of what it does. */}
        <section id="features" className="scroll-mt-20 border-t border-line bg-surface-1/50">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-28">
            <Reveal className="max-w-2xl">
              <p className="text-sm font-medium text-lumen-700 dark:text-lumen-400">What it does</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-[-0.025em] sm:text-display-sm">Built for how you actually study, plan and talk.</h2>
            </Reveal>
            <div className="mt-12 grid gap-4 md:grid-cols-4">
              {FEATURES.map((f, n) => (
                <Reveal key={f.title} delay={(n % 4) * 60} className={f.span}>
                  <article onPointerMove={spot} className="spotlight h-full rounded-2xl border border-line bg-surface-2 p-6 transition duration-base hover:border-line-strong">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-lumen-500/10 text-lumen-700 dark:text-lumen-400"><f.icon aria-hidden className="h-5 w-5" /></span>
                    <h3 className="mt-5 font-semibold">{f.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{f.body}</p>
                  </article>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Languages. */}
        <section id="languages" className="scroll-mt-20 border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 md:py-28 lg:grid-cols-[1fr_1.2fr] lg:items-center">
            <Reveal>
              <p className="text-sm font-medium text-lumen-700 dark:text-lumen-400">Languages</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-[-0.025em] sm:text-display-sm">Ask the way you’d ask a friend.</h2>
              <p className="mt-4 max-w-md text-ink-2">Same question, any script. Lumen answers in the language you used, and can switch a reply between বাংলা and Roman letters with one tap.</p>
            </Reveal>
            <ul className="grid gap-3 sm:grid-cols-2">
              {LANGS.map((l, n) => (
                <Reveal as="li" key={l.name} delay={n * 70}>
                  <div className="h-full rounded-2xl border border-line bg-surface-2 p-5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-3"><Globe aria-hidden className="h-3.5 w-3.5" />{l.name}</span>
                    <p className="mt-3 text-lg leading-snug">{l.text}</p>
                  </div>
                </Reveal>
              ))}
            </ul>
          </div>
        </section>

        {/* Privacy, plainly. */}
        <section className="border-t border-line bg-surface-1/50">
          <Reveal className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-16 sm:px-6 md:flex-row md:items-center">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-surface-2 text-ink-2 shadow-xs"><Lock aria-hidden className="h-5 w-5" /></span>
            <div className="max-w-3xl">
              <h2 className="text-xl font-semibold tracking-tight">Your chats stay yours.</h2>
              <p className="mt-1.5 text-ink-2">See and edit everything Lumen remembers. Use a temporary chat that is never saved. Download or delete all your data from Settings, whenever you like.</p>
            </div>
          </Reveal>
        </section>

        {/* FAQ. */}
        <section id="faq" className="scroll-mt-20 border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 md:py-28 lg:grid-cols-[1fr_1.6fr]">
            <Reveal>
              <h2 className="text-3xl font-semibold tracking-[-0.025em] sm:text-display-sm">Questions</h2>
              <p className="mt-3 text-ink-2">Anything else? Ask Lumen itself once you’re in.</p>
            </Reveal>
            <Reveal className="divide-y divide-line border-y border-line">
              {FAQ.map(([q, a]) => (
                <details key={q} className="group py-1">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg py-4 font-medium transition hover:text-lumen-700 dark:hover:text-lumen-400 [&::-webkit-details-marker]:hidden">
                    {q}
                    <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line text-ink-3 transition-transform duration-base group-open:rotate-45">+</span>
                  </summary>
                  <p className="pb-5 pr-10 leading-relaxed text-ink-2">{a}</p>
                </details>
              ))}
            </Reveal>
          </div>
        </section>

        {/* Closing CTA. */}
        <section className="border-t border-line">
          <Reveal className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-4 py-20 sm:px-6 md:flex-row md:items-center md:justify-between md:py-24">
            <div className="flex items-center gap-5">
              <span className="hidden sm:block"><Orb state="idle" size={56} /></span>
              <div>
                <h2 className="text-3xl font-semibold tracking-[-0.025em]">Say hello to Lumen.</h2>
                <p className="mt-1.5 text-ink-2">Free to start. Takes under a minute.</p>
              </div>
            </div>
            <Cta>Create your account</Cta>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-sm text-ink-3 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3"><LogoMark className="h-5 w-5" /><span>Lumen · made in Bengal</span></div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className="transition hover:text-ink">Privacy</Link>
            <Link href="/terms" className="transition hover:text-ink">Terms</Link>
            <Link href="/status" className="transition hover:text-ink">Status</Link>
            <a href="#faq" className="transition hover:text-ink">FAQ</a>
            <Link href="/login" className="transition hover:text-ink">Log in</Link>
            <Link href="/register" className="transition hover:text-ink">Sign up</Link>
          </nav>
          <p>Replies are AI-generated and can be wrong. Check what matters.</p>
        </div>
      </footer>
    </div>
  );
}
