// The social card shown when a Lumen link is shared (WhatsApp, X, LinkedIn...). Says what Lumen
// is in one line; no invented numbers or quotes.
import { ImageResponse } from 'next/og';
import { BRAND, MarkArt } from '@/lib/brandArt';

export const alt = 'Lumen: an AI assistant that remembers you, reads your PDFs and chats in your language';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: `radial-gradient(circle at 88% 18%, rgba(232,137,12,0.28) 0%, rgba(232,137,12,0) 46%), ${BRAND.bgDark}`, color: BRAND.inkDark }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <MarkArt n={64} />
          <div style={{ fontSize: 40, fontWeight: 600, letterSpacing: -1 }}>Lumen</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: -3, lineHeight: 1.02, maxWidth: 900 }}>An AI that remembers you and speaks your language.</div>
          <div style={{ fontSize: 30, color: '#B2A699' }}>Chat in English, Bangla, Hindi or Hinglish. Ask your PDFs. Plan with friends.</div>
        </div>
        <div style={{ display: 'flex', height: 6, width: 160, borderRadius: 6, background: BRAND.accent }} />
      </div>
    ),
    size,
  );
}
