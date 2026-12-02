/**
 * Caching rules for the app's pages.
 *
 * The page (index.html, served for "/" and every in-app address such as /hr or /detail/10) names the hashed
 * bundles, so a browser must never keep its own copy of it. Hashed files under /assets keep their long cache.
 *
 * The static plugin sends `public, max-age=604800, immutable` on everything it serves, including a
 * "304 Not Modified" answer. A 200 for the page was corrected to `no-cache`, but the 304 was not: it has no body
 * and no content type, so the correction never recognised it. A browser that revalidated the page was told
 * "not modified" and, as HTTP says it should, updated its stored copy's headers from that answer, so the copy
 * became `immutable` for a week and was served without asking again. After a deploy, a plain address kept
 * opening the old page until it was reloaded by hand.
 */
const ASSET_PATH = /\.[a-zA-Z0-9]+$/;
const NO_STORE = 'no-store, no-cache, must-revalidate';

/** An address the app answers with its page: "/", "/hr", "/detail/10", "/index.html"; not an API call or a file. */
function isPagePath(url) {
  const p = String(url || '').split('?')[0];
  if (p.startsWith('/api/')) return false;
  return p === '/' || p.endsWith('.html') || !ASSET_PATH.test(p);
}

function registerPageCaching(fastify) {
  fastify.addHook('onSend', async (request, reply, payload) => {
    const isHtml = String(reply.getHeader('content-type') || '').includes('text/html');
    // A 304 has no content type to go by, so it is recognised by the address it answers.
    const notModifiedPage = reply.statusCode === 304 && isPagePath(request.url);
    if (isHtml || notModifiedPage) reply.header('Cache-Control', NO_STORE);
    return payload;
  });
}

module.exports = { registerPageCaching, isPagePath, NO_STORE };
