// What a firm may store about how its cover pages look. Everything is optional;
// a missing or unrecognised value means "automatic", and an empty style is NULL.
const LAYOUTS = ['frame', 'ruled', 'wave', 'panel', 'plain'];
const PALETTES = ['steel', 'terracotta', 'green', 'purple', 'teal', 'maroon', 'navy', 'forest', 'indigo', 'charcoal'];
const FONTS = ['serif', 'sans', 'modern', 'classic'];
const HEX = /^#[0-9a-fA-F]{6}$/;

function cleanCoverStyle(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  if (LAYOUTS.includes(v.layout)) out.layout = v.layout;
  if (PALETTES.includes(v.palette)) out.palette = v.palette;
  if (FONTS.includes(v.font)) out.font = v.font;
  if (typeof v.accent === 'string' && HEX.test(v.accent)) out.accent = v.accent;
  if (v.watermark === false) out.watermark = false;
  const tagline = String(v.tagline ?? '').trim().slice(0, 200);
  if (tagline) out.tagline = tagline;
  const branch = String(v.branch ?? '').trim().slice(0, 400);
  if (branch) out.branch = branch;
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

module.exports = { cleanCoverStyle, LAYOUTS, PALETTES, FONTS };
