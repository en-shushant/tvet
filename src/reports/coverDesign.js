/**
 * How a firm's cover page looks: which layout, colours and typeface.
 *
 * Every firm gets its own look without anyone choosing it: the layout, palette
 * and typeface are picked from the firm's id, so the same firm always gets the
 * same cover and two firms rarely match. A firm can pin any of the three (or its
 * own accent colour) in its settings; whatever it leaves open stays automatic.
 *
 * Pure apart from `rasterizeSvg`, which needs a browser canvas.
 */

export const COVER_LAYOUTS = [
  { id: 'frame', label: 'Solid colour, double frame' },
  { id: 'ruled', label: 'Ruled classic' },
  { id: 'wave',  label: 'Wave header, logo watermark' },
  { id: 'panel', label: 'Soft panels' },
  { id: 'plain', label: 'Plain letter' },
];

export const COVER_PALETTES = [
  { id: 'steel',      label: 'Steel and red',     bg: '#4B4F54', accent: '#1F4E79', accent2: '#C00000' },
  { id: 'terracotta', label: 'Terracotta',        bg: '#B07A4A', accent: '#7A2E12', accent2: '#2F5496' },
  { id: 'green',      label: 'Leaf green',        bg: '#6FAC46', accent: '#1F4E79', accent2: '#B42318' },
  { id: 'purple',     label: 'Purple and gold',   bg: '#5B3E8A', accent: '#6A3D9A', accent2: '#8A6508' },
  { id: 'teal',       label: 'Teal and amber',    bg: '#0F6E69', accent: '#0F766E', accent2: '#B45309' },
  { id: 'maroon',     label: 'Maroon',            bg: '#7C1D2B', accent: '#8B1E2D', accent2: '#1F4E79' },
  { id: 'navy',       label: 'Navy and brass',    bg: '#1F3A5F', accent: '#1F3A5F', accent2: '#A07808' },
  { id: 'forest',     label: 'Forest and rust',   bg: '#2E6B3A', accent: '#2E6B3A', accent2: '#A23B1A' },
  { id: 'indigo',     label: 'Indigo',            bg: '#3F3D9B', accent: '#3F3D9B', accent2: '#C2410C' },
  { id: 'charcoal',   label: 'Charcoal, orange',  bg: '#2F3136', accent: '#3A3D44', accent2: '#D9651E' },
];

export const COVER_FONTS = [
  { id: 'serif',   label: 'Serif',   css: "'Times New Roman', Times, serif", docx: 'Times New Roman' },
  { id: 'sans',    label: 'Sans',    css: 'Arial, Helvetica, sans-serif',    docx: 'Arial' },
  { id: 'modern',  label: 'Modern',  css: "'Trebuchet MS', Verdana, sans-serif", docx: 'Trebuchet MS' },
  { id: 'classic', label: 'Classic', css: "Georgia, 'Times New Roman', serif", docx: 'Georgia' },
];

const byId = (list, id) => list.find(x => x.id === id);

// FNV-1a with a salt, so layout, palette and typeface vary independently.
function hash(str, salt) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h ^ (h >>> 15)) >>> 0;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const mix = (hex, withHex, t) => {
  const a = parseInt(hex.slice(1), 16), b = parseInt(withHex.slice(1), 16);
  const ch = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return '#' + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('');
};

/** The firm's stored choices, with anything unrecognised dropped. */
export function styleOf(inst) {
  let s = inst?.coverStyle;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = null; } }
  return s && typeof s === 'object' ? s : {};
}

/** Everything a renderer needs to paint one firm's cover. */
export function coverThemeOf(inst) {
  const s = styleOf(inst);
  const key = String(inst?.id ?? inst?.name ?? '');
  const layout = byId(COVER_LAYOUTS, s.layout) || COVER_LAYOUTS[hash(key, 1) % COVER_LAYOUTS.length];
  const palette = byId(COVER_PALETTES, s.palette) || COVER_PALETTES[hash(key, 2) % COVER_PALETTES.length];
  const font = byId(COVER_FONTS, s.font) || COVER_FONTS[hash(key, 3) % COVER_FONTS.length];
  const accent = HEX.test(s.accent || '') ? s.accent : palette.accent;
  const bg = HEX.test(s.accent || '') ? s.accent : palette.bg;
  const dark = lum(bg) < 0.4;
  return {
    layout: layout.id, palette: palette.id, font,
    accent, accent2: palette.accent2, bg, dark,
    ink: '#111111',
    onBg: dark ? '#FFFFFF' : '#111111',
    tint: mix(accent, '#FFFFFF', 0.86),
    frameLine: mix(bg, '#FFFFFF', 0.55),
    tab: mix(bg, '#000000', 0.4),
    watermark: s.watermark !== false,
    tagline: String(s.tagline || '').trim(),
    branch: String(s.branch || '').trim(),
    auto: { layout: !s.layout, palette: !s.palette && !HEX.test(s.accent || ''), font: !s.font },
  };
}

/**
 * The page behind the text, as an SVG in millimetres (A4). The print view lays
 * it behind the text; the Word file gets it as a picture anchored behind the
 * page, so the text on top stays editable.
 */
export function coverSvg(theme, watermarkSrc = '') {
  const { layout, bg, accent, accent2, tint, frameLine } = theme;
  const wm = theme.watermark && watermarkSrc
    ? `<image href="${watermarkSrc}" x="40" y="88" width="130" height="130" opacity="${layout === 'plain' ? 0.06 : 0.09}" preserveAspectRatio="xMidYMid meet"/>` : '';
  let body;
  if (layout === 'frame') {
    body = `<rect width="210" height="297" fill="${bg}"/>
      <rect x="7" y="7" width="196" height="283" fill="none" stroke="${frameLine}" stroke-width="1.4"/>
      <rect x="9" y="9" width="192" height="279" fill="none" stroke="#FFFFFF" stroke-opacity=".55" stroke-width=".3"/>`;
  } else if (layout === 'ruled') {
    body = `<rect width="210" height="297" fill="#fff"/>
      <rect x="14" y="12" width="182" height="0.9" fill="${accent}"/><rect x="14" y="14" width="182" height="0.3" fill="${accent2}"/>
      <rect x="14" y="282.8" width="182" height="0.3" fill="${accent2}"/><rect x="14" y="284.2" width="182" height="0.9" fill="${accent}"/>${wm}`;
  } else if (layout === 'wave') {
    body = `<rect width="210" height="297" fill="#fff"/>
      <path d="M0 0H210V34C168 54 120 14 70 32S14 44 0 30Z" fill="${tint}"/>
      <path d="M118 0H210V27C190 37 150 25 118 0Z" fill="${accent}" opacity=".9"/>
      <path d="M0 297V282C50 270 100 292 150 280S196 274 210 280V297Z" fill="${tint}"/>${wm}`;
  } else if (layout === 'panel') {
    body = `<rect width="210" height="297" fill="#fff"/>
      <rect x="9" y="9" width="192" height="279" fill="none" stroke="${accent}" stroke-width=".7"/>
      <rect x="10.6" y="10.6" width="188.8" height="275.8" fill="none" stroke="${accent2}" stroke-width=".25"/>${wm}`;
  } else {
    const lines = [0, 1, 2, 3, 4].map(i => `<path d="M-5 ${232 + i * 9}C40 ${210 + i * 9} 70 ${262 + i * 9} 120 ${238 + i * 9}S190 ${236 + i * 9} 215 ${250 + i * 9}" fill="none" stroke="${accent}" stroke-opacity=".13" stroke-width=".5"/>`).join('');
    body = `<rect width="210" height="297" fill="#fff"/>${lines}${wm}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" preserveAspectRatio="none">${body}</svg>`;
}

/** An SVG string as a PNG ({ data, type }) for Word. Needs a browser; null without one. */
export async function rasterizeSvg(svg, width = 1588, height = 2246) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  try {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    c.getContext('2d').drawImage(img, 0, 0, width, height);
    URL.revokeObjectURL(url);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    return blob ? { data: await blob.arrayBuffer(), type: 'png' } : null;
  } catch { return null; }
}
