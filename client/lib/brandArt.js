// The Lumen mark for server-drawn images (app icons, splash, social cards). next/og cannot read CSS
// variables, so the Diya colours are written out here; they match --lumen-* in globals.css.
export const BRAND = { bg: '#FAF8F5', bgDark: '#141210', ink: '#1F1C19', inkDark: '#EDE7DF', ink2: '#5D544B', accent: '#E8890C', glow: '#FAD9A6', deep: '#A3560A' };

// A square mark of side n. `plate` draws it on a full-bleed background (maskable icons keep the
// mark inside the 80% safe zone).
export function MarkArt({ n, plate = null }) {
  const m = plate ? Math.round(n * 0.62) : n;
  return (
    <div style={{ width: n, height: n, display: 'flex', alignItems: 'center', justifyContent: 'center', background: plate || 'transparent' }}>
      <div style={{ width: m, height: m, borderRadius: m, display: 'flex', background: `radial-gradient(circle at 38% 32%, ${BRAND.glow} 0%, ${BRAND.accent} 55%, ${BRAND.deep} 100%)` }}>
        <svg width={m} height={m} viewBox="0 0 32 32">
          <path d="M16 6.6c2.7 3.3 4.4 5.9 4.4 8.7a4.4 4.4 0 0 1-8.8 0c0-2.8 1.7-5.4 4.4-8.7Z" fill="#FFF8EE" fillOpacity="0.94" />
          <path d="M16 11.6c1.2 1.6 1.9 2.8 1.9 4a1.9 1.9 0 0 1-3.8 0c0-1.2.7-2.4 1.9-4Z" fill="#F2A43A" />
          <path d="M8.8 21.6c1.9 1.8 4.4 2.8 7.2 2.8s5.3-1 7.2-2.8" stroke="#FFF8EE" strokeWidth="1.7" strokeLinecap="round" fill="none" strokeOpacity="0.88" />
        </svg>
      </div>
    </div>
  );
}
