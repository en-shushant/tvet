/**
 * Opening printable pages and uploaded files in a new window, safely.
 *
 * A window opened with window.open('') starts as about:blank and inherits the
 * app's origin. Anything written into it runs with the app's privileges —
 * including reading the signed-in session from localStorage. Printable reports
 * are built from names people type (institutes, clients, trainers), so a name
 * carrying markup must never become running code there.
 *
 * writeSafeDocument() puts a Content-Security-Policy at the top of the page
 * that forbids every script, inline handler and javascript: URL. The report
 * templates have no scripts of their own; printing is driven from here, and the
 * few buttons that used inline onclick handlers are wired from outside.
 */

const CSP = `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`;

/** The HTML with the no-scripts policy as the first thing in <head>. */
export function withNoScriptPolicy(html) {
  const s = String(html ?? '');
  const head = /<head(\s[^>]*)?>/i.exec(s);
  if (head) return s.slice(0, head.index + head[0].length) + CSP + s.slice(head.index + head[0].length);
  const htmlTag = /<html(\s[^>]*)?>/i.exec(s);
  if (htmlTag) {
    const at = htmlTag.index + htmlTag[0].length;
    return s.slice(0, at) + `<head>${CSP}</head>` + s.slice(at);
  }
  return CSP + s;
}

/**
 * Write a whole page into `win` with scripts disabled. Buttons whose inline
 * handler only printed or closed the window keep doing so.
 */
export function writeSafeDocument(win, html) {
  if (!win) return null;
  const doc = win.document;
  doc.open?.();
  doc.write(withNoScriptPolicy(html));
  doc.close?.();
  for (const el of doc.querySelectorAll?.('[onclick]') || []) {
    const code = el.getAttribute('onclick') || '';
    el.removeAttribute('onclick');
    if (/window\.print\(\)/.test(code)) el.addEventListener('click', () => win.print());
    else if (/window\.close\(\)/.test(code)) el.addEventListener('click', () => win.close());
  }
  return win;
}

/** Open a blank tab right now (inside the click), to be filled once the page is built; browsers block a tab opened after a wait. */
export function openPendingWindow() {
  return window.open('', '_blank');
}

/**
 * Show a built page in a tab opened by openPendingWindow(), as a page of its own (a blob address), not written
 * into the blank tab: such a tab scrolls, prints and saves as PDF like any other. Scripts stay forbidden.
 */
export function showHtml(win, html) {
  if (!win) return null;
  const url = URL.createObjectURL(new Blob([withNoScriptPolicy(html)], { type: 'text/html' }));
  win.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  return win;
}

/** Print a shown page once it and its pictures have loaded (or after a few seconds), so it never prints blank or hangs. */
export function printWhenReady(win, maxMs = 8000, prepare = null) {
  if (!win) return;
  const started = Date.now();
  const tick = () => {
    try {
      if (win.closed) return;
      const d = win.document;
      const ready = String(win.location.href).startsWith('blob:') && d.readyState === 'complete' && [...d.images].every(i => i.complete);
      if (ready || Date.now() - started > maxMs) { try { prepare?.(d); } catch { /* print it as it is */ } win.focus?.(); win.print(); return; }
    } catch { /* not readable yet */ }
    setTimeout(tick, 200);
  };
  setTimeout(tick, 300);
}

/** Open a new tab and write a page into it safely. */
export function openSafeDocument(html) {
  return writeSafeDocument(window.open('', '_blank'), html);
}

/**
 * Only real file locations may be opened: an uploaded file's data:/blob: URL
 * or a web address. A javascript: URL opened from here would run as the app.
 */
export function isSafeFileUrl(src) {
  return /^(data:|blob:|https?:\/\/|\/)/i.test(String(src ?? '').trim());
}

/** Open an uploaded file (PDF, image) in a new tab, full-window. */
/**
 * A PDF or picture held as a data: address, as a blob: address the browser can show on its own. Only
 * those types: anything else (an HTML page, say) would run as the app if it were opened directly.
 */
export function viewableBlobUrl(src) {
  const m = /^data:(application\/pdf|image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(src ?? '').trim());
  if (!m || typeof atob !== 'function' || typeof URL?.createObjectURL !== 'function') return null;
  try {
    const bin = atob(m[2].replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: m[1].toLowerCase() }));
  } catch { return null; }
}

export function openFileViewer(src) {
  if (!isSafeFileUrl(src)) return null;
  // A PDF shown inside the wrapper page below loses the browser's own viewer (scrolling, save, print),
  // because that page forbids plug-ins. Opened directly, the browser shows it with its toolbar.
  const direct = viewableBlobUrl(src);
  if (direct) return window.open(direct, '_blank');
  // A stored upload is served by the app with safe headers (see backend/lib/safeDownload.js), so it opens as it is.
  if (/^(https?:\/\/|\/(?!\/))/i.test(String(src).trim())) return window.open(String(src).trim(), '_blank');
  const w = window.open('', '_blank');
  if (!w) return null;
  const doc = w.document;
  doc.open();
  doc.write(withNoScriptPolicy('<!doctype html><html><head><title>Document</title></head>'
    + '<body style="margin:0;height:100vh"></body></html>'));
  doc.close();
  // Built with DOM calls, so the address is set as a value, never parsed as HTML.
  const frame = doc.createElement('iframe');
  frame.setAttribute('src', String(src).trim());
  frame.setAttribute('style', 'border:none;width:100%;height:100%;display:block');
  doc.body.appendChild(frame);
  return w;
}

/** Open a file's address directly, if it is a real file location. */
export function openFileUrl(src) {
  if (!isSafeFileUrl(src)) return null;
  return window.open(String(src).trim(), '_blank', 'noopener');
}

/**
 * A stored file address, safe to put in a link — or undefined, which leaves
 * the link inert. React 18 still renders `javascript:` hrefs, and these values
 * come from records anyone with write access can edit.
 */
export function safeHref(src) {
  return isSafeFileUrl(src) ? String(src).trim() : undefined;
}

/** A website typed into a record: http(s) only, with https:// added to a bare domain. */
export function safeWebHref(v) {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return undefined;   // any other scheme, e.g. javascript:
  return `https://${s.replace(/^\/+/, '')}`;
}
