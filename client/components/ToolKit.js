'use client';
// Building blocks for tool pages (Studio first): controls in a sticky column on the left, the stage
// and results on the right, examples that are clearly marked as examples, a usage meter, and example
// prompts that fill the input. Design tokens only (surface / line / ink / lumen), Lucide icons.
import { CircleCheck, CircleX, Lightbulb, Loader2 } from 'lucide-react';
import { useContext } from 'react';
import { cn } from '@/components/ui';
import { AboutContext, AboutPanel } from '@/components/FeatureShell';

export const field = 'w-full rounded-xl border border-line bg-surface-1 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-3 transition duration-fast ease-out hover:border-line-strong focus:border-lumen-500/60 focus:shadow-ring focus:outline-none disabled:opacity-60';
export const fieldLabel = 'mb-1.5 block text-xs font-medium text-ink-2';
export const muted = 'text-xs leading-relaxed text-ink-3';
// A result card (one saved item) that lifts a little on hover, and the grid they sit in.
export const tile = 'rounded-2xl border border-line bg-surface-2 p-4 shadow-xs transition duration-base ease-out hover:-translate-y-0.5 hover:border-line-strong hover:shadow-sm motion-reduce:hover:translate-y-0';
export const tileGrid = 'grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]';

// Desktop: controls (about 24rem, sticky) | stage and results (the rest, at least the screen height).
// Phones and tablets: controls on top, results below.
// Inside FeatureShell's tool tabs the area's About panel (what it does, things to try) goes under the
// controls; the column then scrolls with the page, since a tall sticky column would hide its end.
export function ToolLayout({ controls, children }) {
  const about = useContext(AboutContext);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(20rem,24rem)_minmax(0,1fr)] lg:gap-8 2xl:grid-cols-[26rem_minmax(0,1fr)]">
      <div className={cn('min-w-0 space-y-4', !about && 'lg:sticky lg:top-6')}>
        {controls}
        {about && <AboutPanel about={about} inColumn />}
      </div>
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
    </div>
  );
}

export function Panel({ as: Tag = 'section', title, Icon, action = null, className = '', children, ...props }) {
  return (
    <Tag className={cn('rounded-2xl border border-line bg-surface-2 p-5 shadow-xs', className)} {...props}>
      {title && (
        <div className="mb-4 flex items-center gap-2.5">
          {Icon && <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-lumen-500/10 text-lumen-600 dark:text-lumen-400"><Icon className="h-4 w-4" /></span>}
          <h2 className="min-w-0 flex-1 text-[0.95rem] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </Tag>
  );
}

// One choice out of a few, as a segmented control. options: [[value, text, Icon?]].
export function Segmented({ label, value, onChange, options, disabled = false, className = '' }) {
  return (
    <div role="group" aria-label={label} className={cn('grid auto-cols-fr grid-flow-col gap-1 rounded-xl border border-line bg-surface-1 p-1', className)}>
      {options.map(([v, text, Icon]) => {
        const on = value === v;
        return (
          <button key={v} type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange(v)}
            className={cn('inline-flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-xs transition sm:flex-row sm:gap-1.5 sm:text-[0.8125rem] duration-fast ease-out focus-visible:shadow-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
              on ? 'bg-surface-3 font-medium text-ink shadow-xs ring-1 ring-line-strong' : 'text-ink-2 hover:bg-ink/[0.04] hover:text-ink')}>
            {Icon && <Icon aria-hidden className={cn('h-4 w-4 shrink-0', on ? 'text-lumen-600 dark:text-lumen-400' : 'text-ink-3')} />}
            <span className="truncate">{text}</span>
          </button>
        );
      })}
    </div>
  );
}

// Toggle chips: pick one, or click it again to clear. options: [[value, text]].
export function ChipToggle({ label, value, onChange, options, disabled = false }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, text]) => {
        const on = value === v;
        return (
          <button key={v} type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange(on ? null : v)}
            className={cn('rounded-full border px-3 py-1 text-xs font-medium transition duration-fast ease-out focus-visible:shadow-ring focus-visible:outline-none disabled:opacity-50',
              on ? 'border-lumen-500/60 bg-lumen-500/15 text-lumen-700 dark:text-lumen-200' : 'border-line bg-surface-1 text-ink-2 hover:border-line-strong hover:text-ink')}>
            {text}
          </button>
        );
      })}
    </div>
  );
}

// Example prompts: a click puts the text in the box (nothing is sent until the person presses the button).
export function PromptChips({ label = 'Examples to try', prompts, onPick, disabled = false }) {
  return (
    <div>
      <p className={fieldLabel}>{label}</p>
      <ul className="flex flex-wrap gap-1.5">
        {prompts.map((p) => (
          <li key={p}>
            <button type="button" disabled={disabled} onClick={() => onPick(p)} title="Put this in the box"
              className="rounded-lg border border-dashed border-line-strong px-2.5 py-1 text-left text-xs text-ink-2 transition duration-fast ease-out hover:border-solid hover:border-lumen-500/50 hover:bg-lumen-500/[0.06] hover:text-ink focus-visible:shadow-ring focus-visible:outline-none disabled:opacity-50">
              {p}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// "2 of 5 pictures today" as a small bar.
export function UsageMeter({ status, what, label }) {
  if (!status?.perDay?.[what]) return null;
  const used = status.usedToday?.[what] ?? 0;
  const total = status.perDay[what];
  const pct = Math.min(100, Math.round((used / total) * 100));
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-ink-3">Used today</span>
        <span className="tabular text-ink-2"><b className="font-semibold text-ink">{used}</b> of {total} {label}</span>
      </div>
      <div role="progressbar" aria-label={`${label} used today`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={used} className="h-1.5 overflow-hidden rounded-full bg-ink/10">
        <div className={cn('h-full rounded-full transition-[width] duration-slow ease-out', pct >= 100 ? 'bg-danger' : 'bg-lumen-500')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Tip({ children }) {
  return (
    <p className="flex gap-2.5 rounded-2xl border border-lumen-500/20 bg-lumen-500/[0.06] p-4 text-sm leading-relaxed text-ink-2">
      <Lightbulb aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-lumen-600 dark:text-lumen-400" />
      <span>{children}</span>
    </p>
  );
}

// The big preview area. Grows to fill the column, so the page never ends in a blank band.
export function Stage({ className = '', children, ...props }) {
  return <div className={cn('stage overflow-hidden rounded-2xl border border-line', className)} {...props}>{children}</div>;
}

// What the stage shows before there is anything to show.
export function StageEmpty({ Icon, title, body, children = null, className = '' }) {
  return (
    <Stage className={cn('flex min-h-[20rem] flex-col items-center justify-center px-6 py-12 text-center lg:min-h-[clamp(22rem,46dvh,34rem)]', className)}>
      {Icon && <span aria-hidden className="stage-orb"><Icon className="h-8 w-8" /></span>}
      <h2 className="mt-6 text-lg font-semibold tracking-[-0.015em] text-ink sm:text-xl">{title}</h2>
      {body && <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-2">{body}</p>}
      {children && <div className="mt-6 flex flex-wrap justify-center gap-2">{children}</div>}
    </Stage>
  );
}

export function SectionHead({ title, count = null, children = null }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {count != null && <span className="tabular rounded-full bg-ink/[0.06] px-2 py-0.5 text-2xs font-semibold text-ink-2">{count}</span>}
      {children && <div className="ml-auto flex items-center gap-2">{children}</div>}
    </div>
  );
}

// Sample results, always labelled, never mixed in with the person's own.
export function Examples({ title, note = null, children }) {
  return (
    <section aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <span className="rounded-full border border-line-strong px-2 py-px text-2xs font-semibold uppercase tracking-wider text-ink-3">Examples</span>
        {note && <p className="basis-full text-xs text-ink-3 sm:ml-auto sm:basis-auto">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export function ExampleCard({ className = '', children }) {
  return <div className={cn('rounded-2xl border border-dashed border-line-strong bg-surface-2/60 p-4 text-sm', className)}>{children}</div>;
}

// Where a recording, episode or video stands.
const STATES = {
  processing: ['Working on it…', Loader2], writing: ['Writing the script…', Loader2], speaking: ['Recording the voices…', Loader2],
  done: ['Ready', CircleCheck], failed: ['Failed', CircleX],
};
export function StatusPill({ status, className = '' }) {
  const [text, Icon] = STATES[status] ?? [status, Loader2];
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-semibold',
      status === 'done' ? 'bg-success/15 text-success' : status === 'failed' ? 'bg-danger/15 text-danger' : 'bg-lumen-500/15 text-lumen-700 dark:text-lumen-300', className)}>
      <Icon aria-hidden className={cn('h-3 w-3', Icon === Loader2 && 'animate-spin')} />{text}
    </span>
  );
}

// A card shape that shimmers while something is being made.
export function ShimmerCard({ className = '', label = 'Making…' }) {
  return (
    <div aria-hidden className={cn('shimmer-card flex items-end rounded-2xl border border-line p-3', className)}>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-3/90 px-2.5 py-1 text-xs font-medium text-ink-2 shadow-xs">
        <Loader2 className="h-3 w-3 animate-spin" />{label}
      </span>
    </div>
  );
}
