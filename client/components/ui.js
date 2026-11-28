'use client';
import { useBrand } from '@/lib/brand';
import { imageUrl } from '@/lib/images';
// Diya base components. Every interactive piece has hover, focus (keyboard ring), active, disabled
// and, where it applies, loading states. Colours, radii, shadows and motion come only from the
// design tokens (globals.css / tailwind.config.js). The /design page shows all of them.
import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import * as RDialog from '@radix-ui/react-dialog';
import * as RMenu from '@radix-ui/react-dropdown-menu';
import * as RTip from '@radix-ui/react-tooltip';
import * as RTabs from '@radix-ui/react-tabs';
import * as RSwitch from '@radix-ui/react-switch';
import { Check, Loader2, X } from 'lucide-react';

export const cn = (...parts) => parts.filter(Boolean).join(' ');

// ---------------------------------------------------------------------------------------------
// Brand

// The Diya mark: a lamp's flame inside a warm orb. Follows the accent (and festival themes).
export function LogoMark({ size = 28, className = '' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <defs>
        <radialGradient id={`o${id}`} cx="38%" cy="32%" r="72%">
          <stop offset="0" style={{ stopColor: 'rgb(var(--lumen-200))' }} />
          <stop offset="0.55" style={{ stopColor: 'rgb(var(--lumen-500))' }} />
          <stop offset="1" style={{ stopColor: 'rgb(var(--lumen-700))' }} />
        </radialGradient>
      </defs>
      <circle cx="16" cy="16" r="15" fill={`url(#o${id})`} />
      <path d="M16 6.6c2.7 3.3 4.4 5.9 4.4 8.7a4.4 4.4 0 0 1-8.8 0c0-2.8 1.7-5.4 4.4-8.7Z" fill="#FFF8EE" opacity="0.94" />
      <path d="M16 11.6c1.2 1.6 1.9 2.8 1.9 4a1.9 1.9 0 0 1-3.8 0c0-1.2.7-2.4 1.9-4Z" style={{ fill: 'rgb(var(--lumen-400))' }} />
      <path d="M8.8 21.6c1.9 1.8 4.4 2.8 7.2 2.8s5.3-1 7.2-2.8" stroke="#FFF8EE" strokeWidth="1.7" strokeLinecap="round" fill="none" opacity="0.88" />
    </svg>
  );
}

export function Logo({ className = '', size = 28, wordmark = true }) {
  // Phase Z2: the name and logo set by the admin (Lumen's mark until a logo is uploaded).
  const brand = useBrand();
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold tracking-[-0.02em] text-ink', className)}>
      {brand.logoUrl ? <img src={imageUrl(brand.logoUrl)} alt="" width={size} height={size} className="rounded-lg object-cover" style={{ width: size, height: size }} /> : <LogoMark size={size} />}
      {wordmark && <span>{brand.appName}</span>}
    </span>
  );
}

export function Splash() {
  return (
    <div className="grid h-[100dvh] place-items-center bg-bg" role="status" aria-label="Loading Lumen">
      <span className="animate-pulse"><LogoMark size={44} /></span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Buttons

const BUTTON = {
  base: 'relative inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap font-medium transition duration-fast ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 aria-busy:cursor-progress',
  size: { xs: 'h-7 rounded-md px-2 text-xs', sm: 'h-8 rounded-md px-3 text-sm', md: 'h-9 rounded-lg px-3.5 text-sm', lg: 'h-11 rounded-xl px-5 text-[0.95rem]', icon: 'h-9 w-9 rounded-lg', 'icon-sm': 'h-8 w-8 rounded-md' },
  variant: {
    primary: 'bg-lumen-500 text-stone-950 shadow-xs hover:bg-lumen-400 active:bg-lumen-600 dark:text-stone-950',
    secondary: 'border border-line bg-surface-2 text-ink shadow-xs hover:border-line-strong hover:bg-surface-1',
    outline: 'border border-line-strong bg-transparent text-ink hover:bg-ink/5',
    ghost: 'text-ink-2 hover:bg-ink/[0.06] hover:text-ink',
    subtle: 'bg-lumen-500/10 text-lumen-700 hover:bg-lumen-500/15 dark:text-lumen-300',
    danger: 'bg-danger text-white shadow-xs hover:bg-danger/90 dark:text-stone-950',
  },
};

export const Button = forwardRef(function Button({ variant = 'primary', size = 'md', loading = false, className = '', children, disabled, type = 'button', ...props }, ref) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cn(BUTTON.base, BUTTON.size[size], BUTTON.variant[variant] ?? BUTTON.variant.primary, className)} {...props}>
      {loading && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
});

// An icon-only button: always has a label (screen readers) and a tooltip (sighted mouse users).
export const IconButton = forwardRef(function IconButton({ label, children, variant = 'ghost', size = 'icon', tooltip = true, side = 'top', className = '', ...props }, ref) {
  const btn = <Button ref={ref} variant={variant} size={size} aria-label={label} className={cn('px-0', className)} {...props}>{children}</Button>;
  return tooltip ? <Tooltip content={label} side={side}>{btn}</Tooltip> : btn;
});

export function Spinner({ className = '', label = 'Loading' }) {
  return <Loader2 role="status" aria-label={label} className={cn('h-4 w-4 animate-spin text-ink-3', className)} />;
}

export function Kbd({ children }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-surface-1 px-1 font-mono text-[0.7rem] text-ink-2">{children}</kbd>;
}

// ---------------------------------------------------------------------------------------------
// Inputs

const FIELD = 'w-full rounded-lg border border-line bg-surface-2 px-3 text-sm text-ink shadow-xs outline-none transition duration-fast placeholder:text-ink-3 hover:border-line-strong focus:border-lumen-500 focus:shadow-ring disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-danger';

export const Input = forwardRef(function Input({ className = '', ...props }, ref) {
  return <input ref={ref} className={cn(FIELD, 'h-9', className)} {...props} />;
});
export const Textarea = forwardRef(function Textarea({ className = '', ...props }, ref) {
  return <textarea ref={ref} className={cn(FIELD, 'py-2 leading-relaxed', className)} {...props} />;
});
export const Select = forwardRef(function Select({ className = '', children, ...props }, ref) {
  return <select ref={ref} className={cn(FIELD, 'h-9 cursor-pointer pr-8', className)} {...props}>{children}</select>;
});

// A labelled input with optional hint and error (same props as before, plus hint).
export function Field({ label, error, hint, className = '', ...props }) {
  const id = useId();
  return (
    <label htmlFor={id} className={cn('block text-sm', className)}>
      <span className="mb-1.5 block font-medium text-ink">{label}</span>
      <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-d` : undefined} className="h-10" {...props} />
      {(error || hint) && <span id={`${id}-d`} className={cn('mt-1.5 block text-xs', error ? 'text-danger' : 'text-ink-3')}>{error || hint}</span>}
    </label>
  );
}

export function Switch({ checked, onCheckedChange, label, disabled, className = '' }) {
  return (
    <RSwitch.Root checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} aria-label={label}
      className={cn('relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-line bg-stone-200 transition duration-base ease-out data-[state=checked]:border-lumen-600/30 data-[state=checked]:bg-lumen-500 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-stone-700', className)}>
      <RSwitch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform duration-base ease-spring data-[state=checked]:translate-x-[1.05rem]" />
    </RSwitch.Root>
  );
}

// ---------------------------------------------------------------------------------------------
// Surfaces

// Moves the spotlight glow with the pointer (desktop only; CSS hides it on touch).
export function useSpotlight() {
  return useCallback((e) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, []);
}

export function Card({ as: Tag = 'div', interactive = false, featured = false, spotlight = false, className = '', children, ...props }) {
  const onMove = useSpotlight();
  return (
    <Tag onPointerMove={spotlight ? onMove : undefined}
      className={cn('rounded-xl bg-surface-2 p-4', featured ? 'edge-glow' : 'border border-line', spotlight && 'spotlight', interactive && 'cursor-pointer transition duration-base ease-out hover:-translate-y-px hover:border-line-strong hover:shadow-md', className)} {...props}>
      {children}
    </Tag>
  );
}

const BADGE = {
  neutral: 'border-line bg-surface-1 text-ink-2',
  accent: 'border-lumen-500/25 bg-lumen-500/10 text-lumen-700 dark:text-lumen-300',
  success: 'border-success/25 bg-success/10 text-success',
  warning: 'border-warning/25 bg-warning/10 text-warning',
  danger: 'border-danger/25 bg-danger/10 text-danger',
};
export function Badge({ tone = 'neutral', className = '', children, ...props }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium', BADGE[tone], className)} {...props}>{children}</span>;
}

export function Skeleton({ className = '' }) {
  return <span aria-hidden className={cn('skeleton block h-4', className)} />;
}

// People: an image, initials or an emoji, a colour picked from the name, and an optional online dot.
const AVATAR_HUES = ['#E8890C', '#14B8A6', '#8B5CF6', '#F43F5E', '#0EA5E9', '#10B981', '#D946EF', '#CA8A04'];
export const colorFor = (seed = '') => AVATAR_HUES[[...String(seed)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATAR_HUES.length];
export function Avatar({ name = '', src = null, emoji = null, size = 32, online = false, className = '' }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
  const color = colorFor(name);
  return (
    <span className={cn('relative inline-grid shrink-0 place-items-center rounded-full font-semibold', className)}
      style={{ width: size, height: size, fontSize: size * 0.38, background: src ? undefined : `color-mix(in srgb, ${color} 20%, rgb(var(--surface-2)))`, color }} title={name}>
      {src ? <img src={src} alt="" className="h-full w-full rounded-full object-cover" /> : emoji ? <span aria-hidden style={{ fontSize: size * 0.52 }}>{emoji}</span> : initials}
      {online && <span aria-label="online" className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface-2 bg-success" />}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Overlays

export function TooltipProvider({ children }) {
  return <RTip.Provider delayDuration={350} skipDelayDuration={150}>{children}</RTip.Provider>;
}
export function Tooltip({ content, side = 'top', children }) {
  if (!content) return children;
  return (
    <RTip.Root>
      <RTip.Trigger asChild>{children}</RTip.Trigger>
      <RTip.Portal>
        <RTip.Content side={side} sideOffset={6} className="z-[70] max-w-xs animate-fade-in rounded-md bg-stone-900 px-2 py-1 text-xs font-medium text-stone-50 shadow-md dark:bg-stone-100 dark:text-stone-900">
          {content}
        </RTip.Content>
      </RTip.Portal>
    </RTip.Root>
  );
}

export function Modal({ open, onOpenChange, title, description, children, footer, size = 'md' }) {
  const width = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-stone-950/40 backdrop-blur-[2px]" />
        <RDialog.Content className={cn('fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100vw-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface-3 shadow-lg animate-fade-up focus:outline-none', width)}>
          <div className="flex items-start gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0 flex-1">
              <RDialog.Title className="text-base font-semibold tracking-[-0.01em] text-ink">{title}</RDialog.Title>
              {description ? <RDialog.Description className="mt-0.5 text-sm text-ink-2">{description}</RDialog.Description> : <RDialog.Description className="sr-only">{title}</RDialog.Description>}
            </div>
            <RDialog.Close asChild><IconButton label="Close" size="icon-sm" tooltip={false}><X className="h-4 w-4" /></IconButton></RDialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line bg-surface-1/60 px-5 py-3">{footer}</div>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export const Dropdown = {
  Root: RMenu.Root,
  Trigger: RMenu.Trigger,
  Content: function Content({ className = '', align = 'end', children, ...props }) {
    return (
      <RMenu.Portal>
        {/* Never taller than the room the window has: long menus scroll instead of running off-screen. */}
        <RMenu.Content align={align} sideOffset={6} collisionPadding={8}
          className={cn('z-[60] max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[11rem] animate-fade-in overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface-3 p-1 shadow-lg', className)} {...props}>{children}</RMenu.Content>
      </RMenu.Portal>
    );
  },
  Item: function Item({ icon: Icon, children, danger = false, className = '', asChild = false, ...props }) {
    const cls = cn('flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none transition-colors duration-fast data-[disabled]:pointer-events-none data-[highlighted]:bg-ink/[0.06] data-[disabled]:opacity-45', danger ? 'text-danger' : 'text-ink', className);
    // asChild (e.g. a link): the one child becomes the item and keeps its own content.
    if (asChild) return <RMenu.Item asChild className={cls} {...props}>{children}</RMenu.Item>;
    return (
      <RMenu.Item className={cls} {...props}>
        {Icon && <Icon aria-hidden className="h-4 w-4 shrink-0 opacity-70" />}{children}
      </RMenu.Item>
    );
  },
  Separator: function Separator() { return <RMenu.Separator className="my-1 h-px bg-line" />; },
  Label: function Label({ children }) { return <RMenu.Label className="px-2.5 py-1 text-2xs font-semibold uppercase tracking-wider text-ink-3">{children}</RMenu.Label>; },
};

export const Tabs = {
  Root: RTabs.Root,
  List: function List({ className = '', ...props }) { return <RTabs.List className={cn('inline-flex items-center gap-1 rounded-xl border border-line bg-surface-1 p-1', className)} {...props} />; },
  Trigger: function Trigger({ className = '', ...props }) { return <RTabs.Trigger className={cn('rounded-lg px-3 py-1.5 text-sm font-medium text-ink-2 transition duration-fast hover:text-ink data-[state=active]:bg-surface-2 data-[state=active]:text-ink data-[state=active]:shadow-xs disabled:opacity-45', className)} {...props} />; },
  Content: function Content({ className = '', ...props }) { return <RTabs.Content className={cn('mt-4 focus-visible:outline-none', className)} {...props} />; },
};

// ---------------------------------------------------------------------------------------------
// Toasts: short, warm confirmations. useToast()({ title, tone }) from anywhere under ToastProvider.

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const seq = useRef(0);
  const push = useCallback(({ title, body = '', tone = 'neutral', ms = 3200 }) => {
    const id = ++seq.current;
    setItems((l) => [...l.slice(-3), { id, title, body, tone }]);
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), ms);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[80] flex flex-col items-center gap-2 px-3 sm:bottom-6">
        {items.map((t) => (
          <div key={t.id} role="status" className="pointer-events-auto flex w-full max-w-sm animate-fade-up items-start gap-2.5 rounded-xl border border-line bg-surface-3 px-4 py-3 text-sm shadow-lg">
            <span className={cn('mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full', t.tone === 'danger' ? 'bg-danger/15 text-danger' : 'bg-success/15 text-success')}>
              {t.tone === 'danger' ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
            </span>
            <span className="min-w-0"><span className="block font-medium text-ink">{t.title}</span>{t.body && <span className="block text-ink-2">{t.body}</span>}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------------------------------------
// Empty states: an invitation, not an apology.

export function EmptyState({ art = null, title, body, action = null, className = '' }) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-10 text-center', className)}>
      {art && <div className="mb-4">{art}</div>}
      <h2 className="text-lg font-semibold tracking-[-0.01em] text-ink">{title}</h2>
      {body && <p className="mt-1 max-w-sm text-sm text-ink-2">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

// Decorative motion off: the device's reduce-motion setting, the app's own switch, or low-data mode.
// Magnetic pull for a primary CTA: the element drifts a few px toward the pointer (fine pointers only,
// off for reduced motion / low data). Spread the returned handlers onto the element.
export function useMagnetic(strength = 0.18, max = 8) {
  const onPointerMove = useCallback((e) => {
    const h = document.documentElement.classList;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !matchMedia('(hover: hover) and (pointer: fine)').matches || h.contains('reduce-motion') || h.contains('low-data')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = (v) => Math.max(-max, Math.min(max, v));
    e.currentTarget.style.transform = `translate(${clamp((e.clientX - r.left - r.width / 2) * strength)}px, ${clamp((e.clientY - r.top - r.height / 2) * strength)}px)`;
  }, [strength, max]);
  const onPointerLeave = useCallback((e) => { e.currentTarget.style.transform = ''; }, []);
  return { onPointerMove, onPointerLeave };
}

export function useCalmMotion() {
  const [calm, setCalm] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const read = () => setCalm(mq.matches || document.documentElement.classList.contains('reduce-motion') || document.documentElement.classList.contains('low-data'));
    read();
    mq.addEventListener('change', read);
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => { mq.removeEventListener('change', read); obs.disconnect(); };
  }, []);
  return calm;
}
