'use client';
// The Diya style guide: every token and base component in one place, light and dark. Designers and
// developers check new screens against this page. Public, no data, no API calls.
// Class names are written out in full so Tailwind can find them.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, Copy, Moon, Plus, Settings, Sun, Trash2 } from 'lucide-react';
import { applyTheme } from '@/lib/theme';
import Orb from '@/components/Orb';
import {
  Avatar, Badge, Button, Card, Dropdown, EmptyState, Field, IconButton, Input, Kbd, Logo, LogoMark, Modal,
  Select, Skeleton, Spinner, Switch, Tabs, Textarea, Tooltip, useToast,
} from '@/components/ui';

const SURFACES = [['bg-bg', 'bg', 'Page'], ['bg-surface-1', 'surface-1', 'Sidebar'], ['bg-surface-2', 'surface-2', 'Cards'], ['bg-surface-3', 'surface-3', 'Popovers']];
const INKS = [['bg-ink', 'ink', 'Text'], ['bg-ink-2', 'ink-2', 'Secondary'], ['bg-ink-3', 'ink-3', 'Muted'], ['bg-line', 'line', 'Border'], ['bg-line-strong', 'line-strong', 'Border, hover']];
const RAMP = [['bg-lumen-50', 50], ['bg-lumen-100', 100], ['bg-lumen-200', 200], ['bg-lumen-300', 300], ['bg-lumen-400', 400], ['bg-lumen-500', 500], ['bg-lumen-600', 600], ['bg-lumen-700', 700], ['bg-lumen-800', 800]];
const STATUS = [['bg-success', 'success', 'Success'], ['bg-warning', 'warning', 'Warning'], ['bg-danger', 'danger', 'Danger'], ['bg-info', 'info', 'Info']];
const RADII = [['rounded-sm', 'sm · 6'], ['rounded', 'DEFAULT · 8'], ['rounded-md', 'md · 10'], ['rounded-lg', 'lg · 12'], ['rounded-xl', 'xl · 16'], ['rounded-2xl', '2xl · 20'], ['rounded-3xl', '3xl · 28']];
const SHADOWS = [['shadow-xs', 'xs'], ['shadow-sm', 'sm'], ['shadow-md', 'md'], ['shadow-lg', 'lg'], ['shadow-glow', 'glow']];
const TYPE = [
  ['display', 'text-display-sm sm:text-display', 'Light for every language'],
  ['display-sm', 'text-display-sm', 'Ask, plan, play'],
  ['2xl', 'text-2xl font-semibold tracking-[-0.02em]', 'Section heading'],
  ['lg', 'text-lg font-semibold', 'Card title'],
  ['base', 'text-base', 'Body text sits at about seventy characters a line.'],
  ['sm', 'text-sm text-ink-2', 'Secondary text and labels'],
  ['xs', 'text-xs text-ink-3', 'Captions and timestamps'],
];
const RULES = ['One accent; everything else is tinted neutral.', 'Lucide icons, never emoji as icons.', 'Glass and glow are accents, not wallpaper.', 'Replies: 1.7 line height, about 70 characters a line.', 'Never put video behind chat messages.', 'Respect reduced motion and low-data mode.', 'Buttons are verbs; errors say what to do next.', 'Test 360, 768 and 1440 px, light and dark.'];

function Section({ id, title, note, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 border-t border-line py-10">
      <h2 id={`${id}-h`} className="text-xl font-semibold tracking-[-0.02em]">{title}</h2>
      {note && <p className="mt-1 max-w-prose text-sm text-ink-2">{note}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

const Swatch = ({ cls, name, label }) => (
  <div className="min-w-0">
    <div className={`h-14 rounded-lg border border-line ${cls}`} />
    <p className="mt-1.5 truncate text-xs font-medium">{label}</p>
    <p className="truncate font-mono text-2xs text-ink-3">{name}</p>
  </div>
);

export default function DesignPage() {
  const toast = useToast();
  const [modal, setModal] = useState(false);
  const [sw, setSw] = useState(true);
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains('dark')), []);
  const flip = () => { applyTheme(dark ? 'light' : 'dark'); setDark(!dark); };

  return (
    <div className="min-h-[100dvh] bg-bg text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur-glass">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" aria-label="Lumen home"><Logo /></Link>
          <span className="text-ink-3">/</span>
          <h1 className="text-sm font-medium">Design system</h1>
          <IconButton label={dark ? 'Use light theme' : 'Use dark theme'} className="ml-auto" onClick={flip}>
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </IconButton>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <div className="py-12 sm:py-16">
          <Badge tone="accent">Diya</Badge>
          <p className="mt-4 max-w-3xl text-display-sm sm:text-display">Warm light, quiet surfaces, one accent.</p>
          <p className="mt-4 max-w-prose text-ink-2">Lumen is lit like a lamp in a calm room: tinted neutrals, a single saffron accent for the thing that matters, and motion that explains rather than decorates. Use tokens only, never raw colours.</p>
        </div>

        <Section id="brand" title="Brand" note="The mark is a diya flame inside a glowing orb. It follows the accent and festival themes.">
          <div className="flex flex-wrap items-end gap-8">
            <LogoMark size={64} />
            <Logo size={36} className="text-2xl" />
            <Logo size={24} />
            <span className="rounded-2xl bg-stone-950 p-3"><LogoMark size={40} /></span>
          </div>
        </Section>

        <Section id="orb" title="The orb" note="Lumen's state at a glance. Idle breathes, thinking swirls, speaking follows the voice, listening ripples. Held still with reduced motion or low-data mode.">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {['idle', 'thinking', 'speaking', 'listening'].map((s) => (
              <Card key={s} className="flex flex-col items-center gap-4 py-8">
                <Orb state={s} size={56} level={s === 'speaking' ? 0.55 : 0} />
                <span className="text-sm font-medium capitalize">{s}</span>
              </Card>
            ))}
          </div>
        </Section>

        <Section id="colour" title="Colour" note="Layered surfaces go from the page up to popovers. In dark mode raised surfaces get lighter; there is no pure black or pure white.">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">{SURFACES.map(([c, n, l]) => <Swatch key={n} cls={c} name={n} label={l} />)}</div>
          <div className="mt-6 grid grid-cols-3 gap-4 sm:grid-cols-5">{INKS.map(([c, n, l]) => <Swatch key={n} cls={c} name={n} label={l} />)}</div>
          <div className="mt-6 grid grid-cols-5 gap-2 sm:grid-cols-9">{RAMP.map(([c, n]) => <Swatch key={n} cls={c} name={`lumen-${n}`} label={n === 500 ? 'Accent' : String(n)} />)}</div>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">{STATUS.map(([c, n, l]) => <Swatch key={n} cls={c} name={n} label={l} />)}</div>
        </Section>

        <Section id="type" title="Typography" note="Geist for Latin text with Noto Sans Bengali and Devanagari behind it (slightly larger, with more line height). Two families only: Geist and Geist Mono.">
          <div className="space-y-5">
            {TYPE.map(([n, cls, sample]) => (
              <div key={n} className="grid gap-1 sm:grid-cols-[8rem_1fr] sm:items-baseline">
                <span className="font-mono text-xs text-ink-3">{n}</span>
                <span className={cls}>{sample}</span>
              </div>
            ))}
            <div className="grid gap-1 sm:grid-cols-[8rem_1fr] sm:items-baseline">
              <span className="font-mono text-xs text-ink-3">indic</span>
              <span className="md text-base" lang="bn">আলো জ্বালো, প্রশ্ন করো। <span lang="hi">रोशनी जलाओ, सवाल पूछो।</span></span>
            </div>
            <div className="grid gap-1 sm:grid-cols-[8rem_1fr] sm:items-baseline">
              <span className="font-mono text-xs text-ink-3">tabular</span>
              <span className="tabular font-mono text-sm">₹1,240.50 · 18:42 · 98.6%</span>
            </div>
          </div>
        </Section>

        <Section id="shape" title="Radius, shadow, motion" note="Shadows are soft and warm. Motion: 120 ms for hovers, 200 ms for most changes, 320 ms for entrances, always ease-out.">
          <div className="grid grid-cols-4 gap-4 sm:grid-cols-7">
            {RADII.map(([c, l]) => (
              <div key={c} className="text-center">
                <div className={`mx-auto h-14 w-14 border border-line-strong bg-surface-2 ${c}`} />
                <p className="mt-1.5 font-mono text-2xs text-ink-3">{l}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-5">
            {SHADOWS.map(([c, l]) => <div key={c} className={`grid h-20 place-items-center rounded-xl bg-surface-2 text-xs text-ink-2 ${c}`}>shadow-{l}</div>)}
          </div>
        </Section>

        <Section id="buttons" title="Buttons" note="Buttons say what they do: Send, Save changes, Invite friends. One primary per view.">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Send message</Button>
            <Button variant="secondary">Save draft</Button>
            <Button variant="outline">Export</Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="subtle"><Plus className="h-4 w-4" />New chat</Button>
            <Button variant="danger"><Trash2 className="h-4 w-4" />Delete chat</Button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button size="xs">Extra small</Button>
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <Button loading>Saving</Button>
            <Button disabled>Disabled</Button>
            <IconButton label="Copy"><Copy className="h-4 w-4" /></IconButton>
            <IconButton label="Settings" variant="secondary"><Settings className="h-4 w-4" /></IconButton>
          </div>
        </Section>

        <Section id="inputs" title="Inputs">
          <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
            <Field label="Your name" placeholder="Asha Das" hint="Shown to friends in rooms." />
            <Field label="Email" defaultValue="not-an-email" error="Enter an email like name@example.com." />
            <label className="block text-sm"><span className="mb-1.5 block font-medium">Language</span><Select defaultValue="bn"><option value="en">English</option><option value="bn">বাংলা</option><option value="hi">हिन्दी</option></Select></label>
            <label className="block text-sm"><span className="mb-1.5 block font-medium">Disabled</span><Input disabled placeholder="Can't edit this" /></label>
            <label className="block text-sm sm:col-span-2"><span className="mb-1.5 block font-medium">About you</span><Textarea rows={3} placeholder="Things Lumen should remember" /></label>
            <div className="flex items-center gap-3 text-sm"><Switch checked={sw} onCheckedChange={setSw} label="UI sounds" /> UI sounds {sw ? 'on' : 'off'}</div>
            <div className="flex items-center gap-2 text-sm text-ink-2">Search <Kbd>Ctrl</Kbd><Kbd>K</Kbd></div>
          </div>
        </Section>

        <Section id="surfaces" title="Cards, badges, avatars" note="Featured cards get the gradient edge. Spotlight follows the pointer on desktop.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card><p className="font-medium">Plain card</p><p className="mt-1 text-sm text-ink-2">1px low-opacity border on surface-2.</p></Card>
            <Card interactive spotlight><p className="font-medium">Interactive</p><p className="mt-1 text-sm text-ink-2">Lifts a pixel and lights under the pointer.</p></Card>
            <Card featured><p className="font-medium">Featured</p><p className="mt-1 text-sm text-ink-2">Gradient edge, used sparingly.</p></Card>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Badge>Neutral</Badge><Badge tone="accent">Pinned</Badge><Badge tone="success">Online</Badge><Badge tone="warning">Quota low</Badge><Badge tone="danger">Failed</Badge>
          </div>
          <div className="mt-6 flex items-center gap-6">
            <div className="flex -space-x-2">{['Asha Das', 'Ravi Sen', 'Mitali Roy', 'Kabir Khan'].map((n, i) => <Avatar key={n} name={n} size={32} online={i < 2} className="ring-2 ring-bg" />)}</div>
            <Avatar name="Asha Das" size={40} />
          </div>
        </Section>

        <Section id="overlays" title="Overlays and feedback">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => setModal(true)}>Open modal</Button>
            <Dropdown.Root>
              <Dropdown.Trigger asChild><Button variant="secondary">Open menu</Button></Dropdown.Trigger>
              <Dropdown.Content align="start">
                <Dropdown.Label>Chat</Dropdown.Label>
                <Dropdown.Item icon={Copy}>Copy link</Dropdown.Item>
                <Dropdown.Item icon={Bell}>Mute</Dropdown.Item>
                <Dropdown.Separator />
                <Dropdown.Item icon={Trash2} danger>Move to trash</Dropdown.Item>
              </Dropdown.Content>
            </Dropdown.Root>
            <Tooltip content="Tooltips name icon-only buttons"><Button variant="ghost">Hover me</Button></Tooltip>
            <Button variant="secondary" onClick={() => toast({ title: 'Chat saved', body: 'Find it under Saved.' })}>Show toast</Button>
            <Button variant="secondary" onClick={() => toast({ title: 'Could not send', body: 'Check your connection, then try again.', tone: 'danger' })}>Show error toast</Button>
            <Spinner />
          </div>
          <Modal open={modal} onOpenChange={setModal} title="Rename chat" description="A short name helps you find it later."
            footer={<><Button variant="ghost" onClick={() => setModal(false)}>Cancel</Button><Button onClick={() => setModal(false)}>Save name</Button></>}>
            <Field label="Name" defaultValue="Darjeeling trip" />
          </Modal>
          <div className="mt-8">
            <Tabs.Root defaultValue="a">
              <Tabs.List><Tabs.Trigger value="a">Chats</Tabs.Trigger><Tabs.Trigger value="b">Rooms</Tabs.Trigger><Tabs.Trigger value="c" disabled>Archived</Tabs.Trigger></Tabs.List>
              <Tabs.Content value="a"><div className="space-y-2"><Skeleton className="w-2/3" /><Skeleton className="w-1/2" /><Skeleton className="w-3/5" /></div></Tabs.Content>
              <Tabs.Content value="b"><p className="text-sm text-ink-2">Rooms you share with friends.</p></Tabs.Content>
            </Tabs.Root>
          </div>
        </Section>

        <Section id="empty" title="Empty states" note="An invitation, never an apology. Tell people what to do next.">
          <Card><EmptyState art={<Orb size={48} />} title="Nothing saved yet" body="Tap the bookmark on any reply to keep it here." action={<Button variant="secondary">Go to chats</Button>} /></Card>
        </Section>

        <Section id="rules" title="Rules">
          <ul className="grid max-w-3xl gap-2 text-sm text-ink-2 sm:grid-cols-2">
            {RULES.map((r) => <li key={r} className="flex gap-2"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-lumen-500" />{r}</li>)}
          </ul>
        </Section>
      </main>
    </div>
  );
}
