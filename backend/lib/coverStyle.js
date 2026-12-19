// What a firm may store about how its cover pages look. Everything is optional;
// a missing or unrecognised value means "automatic", and an empty style is NULL.
const LAYOUTS = ['frame', 'ruled', 'wave', 'panel', 'plain', 'corners', 'ribbon', 'sidebar', 'circles', 'diagonal', 'swoosh', 'navy', 'facets', 'wedge'];
const PALETTES = ['steel', 'terracotta', 'green', 'purple', 'teal', 'maroon', 'navy', 'forest', 'indigo', 'charcoal'];
const FONTS = ['serif', 'sans', 'modern', 'classic'];
const ICONS = ['cap', 'gear', 'book', 'people'];
// A small photo for the modern designs, kept in the style itself; the editor shrinks it first.
const IMAGE = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/;
const MAX_IMAGE = 150000;
const HEX = /^#[0-9a-fA-F]{6}$/;

function cleanCoverStyle(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  if (LAYOUTS.includes(v.layout)) out.layout = v.layout;
  if (PALETTES.includes(v.palette)) out.palette = v.palette;
  if (FONTS.includes(v.font)) out.font = v.font;
  if (typeof v.accent === 'string' && HEX.test(v.accent)) out.accent = v.accent;
  if (v.watermark === false) out.watermark = false;
  if (ICONS.includes(v.icon)) out.icon = v.icon;
  if (typeof v.image === 'string' && v.image.length <= MAX_IMAGE && IMAGE.test(v.image)) out.image = v.image;
  const tagline = String(v.tagline ?? '').trim().slice(0, 200);
  if (tagline) out.tagline = tagline;
  const branch = String(v.branch ?? '').trim().slice(0, 400);
  if (branch) out.branch = branch;
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

module.exports = { cleanCoverStyle, LAYOUTS, PALETTES, FONTS, ICONS, MAX_IMAGE };
