// iPhone / iPad home-screen icon (iOS rounds the corners itself).
import { ImageResponse } from 'next/og';
import { BRAND, MarkArt } from '@/lib/brandArt';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(<MarkArt n={180} plate={BRAND.bgDark} />, size);
}
