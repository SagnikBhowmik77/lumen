// App icons for the manifest and notifications, drawn as PNG: the Diya mark on a warm plate
// (the mark sits inside the maskable safe zone, so launchers can crop it to any shape).
import { ImageResponse } from 'next/og';
import { BRAND, MarkArt } from '@/lib/brandArt';

const SIZES = { 96: 96, 192: 192, 512: 512 };

export async function GET(_req, { params }) {
  const { size } = await params;
  const n = SIZES[size];
  if (!n) return new Response('Not found', { status: 404 });
  return new ImageResponse(<MarkArt n={n} plate={BRAND.bgDark} />, { width: n, height: n, headers: { 'cache-control': 'public, max-age=86400' } });
}
