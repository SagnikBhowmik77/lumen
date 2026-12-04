'use client';
// The frame for every feature area outside the chat (Studio, Learn, For India, …):
//   - an Explore rail on wide screens, so every area is one click away (as in the chat sidebar);
//   - a page header with the area's icon, name and one line on what it is for;
//   - pill tabs with a sliding indicator and the tab's Lucide icon;
//   - the tool itself, with an "About this tool" panel beside it on wide screens (below it on
//     narrow ones): what it does, things to try (copy with one click) and one thing worth knowing.
// Copy lives in lib/explore.js.
import Link from 'next/link';
import { ArrowLeft, Check, Copy, Lightbulb, MessageSquare } from 'lucide-react';
import { createContext, useEffect, useRef, useState } from 'react';
import { area as areaOf, AREAS } from '@/lib/explore';
import { cn, Logo } from '@/components/ui';

function ExploreRail({ current }) {
  return (
    <aside aria-label="Explore Lumen" className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface-1/60 px-3 py-5 lg:flex">
      <Link href="/" className="px-2"><Logo /></Link>
      <Link href="/" className="mt-5 flex items-center gap-2.5 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm font-medium text-ink shadow-xs transition duration-base ease-out hover:border-line-strong">
        <MessageSquare aria-hidden className="h-4 w-4 text-ink-3" />Back to chats
      </Link>
      <p className="mb-1 mt-6 px-3 text-2xs font-semibold uppercase tracking-wider text-ink-3">Explore</p>
      <nav className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <ul className="space-y-0.5">
          {AREAS.map(({ key, href, name, Icon }) => {
            const on = key === current;
            return (
              <li key={key}>
                <Link href={href} aria-current={on ? 'page' : undefined}
                  className={cn('relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition duration-fast ease-out',
                    on ? 'bg-surface-3 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink')}>
                  {on && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-lumen-500" />}
                  <Icon aria-hidden className={cn('h-4 w-4 shrink-0', on ? 'text-lumen-600 dark:text-lumen-400' : 'text-ink-3')} />
                  <span className="truncate">{name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}

// A leading emoji in a tab label gives way to the tab's Lucide icon (lib/explore.js) where it has one.
const EMOJI_LEAD = /^(?:[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}️‍]\s*)+/u;

// Pill tabs with an indicator that slides to the open tab. Scrolls sideways on narrow screens.
function TabBar({ area: a, tabs, tab, onTab, label, badges }) {
  const list = useRef(null);
  const [ind, setInd] = useState(null);
  useEffect(() => {
    const el = list.current;
    if (!el) return undefined;
    const place = () => {
      const on = el.querySelector('[aria-selected="true"]');
      setInd(on ? { left: on.offsetLeft, width: on.offsetWidth } : null);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, tabs.length, badges]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab]);
  return (
    <div className="-mx-4 mt-6 overflow-x-auto px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]">
      <div ref={list} role="tablist" aria-label={label} className="relative inline-flex min-w-max gap-1 rounded-2xl border border-line bg-surface-1 p-1 shadow-xs">
        {ind && <span aria-hidden className="absolute inset-y-1 rounded-xl border border-lumen-500/40 bg-surface-3 shadow-sm transition-[left,width] duration-slow ease-out motion-reduce:transition-none" style={{ left: ind.left, width: ind.width }} />}
        {tabs.map(([t, text]) => {
          const on = tab === t;
          const TabIcon = a.tabs?.[t]?.Icon;
          return (
            <button key={t} role="tab" type="button" aria-selected={on} onClick={() => onTab(t)}
              className={cn('relative z-[1] inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm transition-colors duration-base ease-out focus-visible:shadow-ring focus-visible:outline-none',
                on ? 'font-semibold text-ink' : 'font-medium text-ink-2 hover:bg-ink/[0.04] hover:text-ink')}>
              {TabIcon && <TabIcon aria-hidden className={cn('h-4 w-4 shrink-0 transition-colors duration-base', on ? 'text-lumen-600 dark:text-lumen-400' : 'text-ink-3')} />}
              {TabIcon ? text.replace(EMOJI_LEAD, '') : text}
              {badges?.[t] > 0 && <span className="tabular rounded-full bg-lumen-500 px-1.5 text-2xs font-semibold leading-4 text-stone-950">{badges[t]}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TryItem({ text }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard blocked: the text is still visible */ }
  }
  return (
    <li className="flex items-start gap-2 rounded-lg border border-line bg-surface-1 px-3 py-2 text-sm text-ink-2">
      <span className="min-w-0 flex-1">{text}</span>
      <button type="button" onClick={copy} aria-label={done ? 'Copied' : 'Copy example'} title={done ? 'Copied' : 'Copy'}
        className="-mr-1 shrink-0 rounded-md p-1 text-ink-3 transition duration-fast hover:bg-surface-3 hover:text-ink focus-visible:shadow-ring focus-visible:outline-none">
        {done ? <Check aria-hidden className="h-3.5 w-3.5 text-success" /> : <Copy aria-hidden className="h-3.5 w-3.5" />}
      </button>
    </li>
  );
}

// Tool tabs (two panels) show the About panel under their controls: ToolLayout reads it from here.
export const AboutContext = createContext(null);

export function AboutPanel({ about, inColumn = false }) {
  if (!about) return null;
  return (
    <aside aria-label="About this tool" className={cn('space-y-4', !inColumn && 'xl:sticky xl:top-6 xl:self-start')}>
      <section className="rounded-xl border border-line bg-surface-2 p-4">
        <h2 className="text-2xs font-semibold uppercase tracking-wider text-ink-3">What it does</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">{about.what}</p>
      </section>
      {about.try?.length > 0 && (
        <section className="rounded-xl border border-line bg-surface-2 p-4">
          <h2 className="text-2xs font-semibold uppercase tracking-wider text-ink-3">Try this</h2>
          <ul className="mt-2 space-y-2">{about.try.map((t) => <TryItem key={t} text={t} />)}</ul>
        </section>
      )}
      {about.note && (
        <p className="flex gap-2 rounded-xl border border-lumen-500/20 bg-lumen-500/[0.06] p-3 text-sm text-ink-2">
          <Lightbulb aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-lumen-600 dark:text-lumen-400" />
          <span>{about.note}</span>
        </p>
      )}
    </aside>
  );
}

/**
 * @param area      key in lib/explore.js
 * @param tabs      [[key, label]] already filtered by site switches; omit for areas without tabs
 * @param tab       the open tab's key
 * @param onTab     (key) => void
 * @param tabsLabel aria-label of the tab list
 * @param off       shown instead of tabs when every tab is switched off
 * @param actions   optional extra controls at the right of the header
 * @param badges    optional { tabKey: count } shown on the tab cards (e.g. cards due)
 * @param stats     optional [[value, label]] shown under the header line
 * @param title     optional heading text (e.g. translated); defaults to the area's name
 * @param blurb     optional line under the heading; defaults to the area's blurb
 * @param tool      true: the tab lays out its own controls, results and tips (Studio). An array of tab
 *                  keys (or 'all'): those tabs use ToolLayout, which puts the About panel under the
 *                  controls; the other tabs keep the About panel beside them.
 */
export default function FeatureShell({ area: key, tabs, tab, onTab, tabsLabel, off = null, actions = null, badges = null, stats = null, title = null, blurb = null, tool = false, children }) {
  const a = areaOf(key);
  const hasTabs = Array.isArray(tabs);
  const about = hasTabs ? a.tabs?.[tab] : a.about;
  const split = tool === 'all' || (Array.isArray(tool) && tool.includes(hasTabs ? tab : 'main'));
  const Icon = a.Icon;
  return (
    <div className="flex min-h-dvh bg-bg">
      <ExploreRail current={key} />
      <main className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-[1440px] px-4 min-[2200px]:max-w-[1720px] pb-16 pt-5 sm:px-6 lg:px-10 lg:pt-8">
          {/* Narrow screens: no rail, so the way back sits on top. */}
          <div className="mb-5 flex items-center gap-3 lg:hidden">
            <Link href="/"><Logo /></Link>
            <Link href="/" className="ml-auto inline-flex items-center gap-1 text-sm text-lumen-700 hover:underline dark:text-lumen-300"><ArrowLeft aria-hidden className="h-4 w-4" />Back to chats</Link>
          </div>

          <header className="flex flex-wrap items-start gap-4">
            <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-lumen-500/25 bg-lumen-500/10 text-lumen-600 dark:text-lumen-400">
              <Icon className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink sm:text-[1.75rem]">{title ?? a.name}</h1>
              <p className="mt-1 max-w-2xl text-sm text-ink-2 sm:text-base">{blurb ?? a.blurb}</p>
              {stats?.length > 0 && (
                <dl className="mt-3 flex flex-wrap gap-2">
                  {stats.map(([value, label]) => (
                    <div key={label} className="flex items-baseline gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs">
                      <dt className="order-2 text-ink-3">{label}</dt>
                      <dd className="tabular order-1 font-semibold text-ink">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
            {actions}
          </header>

          {hasTabs && tabs.length === 0 ? (
            <div className="mt-8">{off}</div>
          ) : (
            <>
              {hasTabs && <TabBar area={a} tabs={tabs} tab={tab} onTab={onTab} label={tabsLabel ?? a.name} badges={badges} />}
              {tool === true ? (
                // Tool pages (Studio): the tool lays out its own controls, stage, results and tips.
                <div role={hasTabs ? 'tabpanel' : undefined} className="mt-6 min-w-0">{children}</div>
              ) : split ? (
                <AboutContext.Provider value={about ?? null}>
                  <div role={hasTabs ? 'tabpanel' : undefined} className="mt-6 min-w-0">{children}</div>
                </AboutContext.Provider>
              ) : (
                <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_19rem] xl:gap-8">
                  <div role={hasTabs ? 'tabpanel' : undefined} className="min-w-0">{children}</div>
                  <AboutPanel about={about} />
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
