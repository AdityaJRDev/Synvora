const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const prefix = '/__synvora_preview/';
const random = () => randomBytes(24).toString('hex');
const acorn = require.resolve('acorn');
const license = readFileSync(path.join(path.dirname(acorn), '..', 'LICENSE'), 'utf8');
const parser = '/*! Acorn\n' + license + '\n*/\n' + readFileSync(acorn, 'utf8');
const runtime = readFileSync(path.join(__dirname, 'preview-runtime.js'), 'utf8');
const policy = [
  'sandbox allow-scripts', "default-src 'none'", "script-src 'unsafe-inline' data:",
  "style-src 'unsafe-inline'", 'img-src data:', 'font-src data:', "connect-src 'none'",
  "worker-src 'none'", "object-src 'none'", "frame-src 'none'", "form-action 'none'",
  "base-uri 'none'", "frame-ancestors http://127.0.0.1:* http://localhost:*",
].join('; ');

// This endpoint serves only a static bootstrap to an opaque, cross-site subframe.
// Neither the project nor desktop credentials travel in the URL or bootstrap.
function installPreview(app, server) {
  const pending = new Map();
  function issue() {
    const now = Date.now();
    for (const [id, item] of pending) if (item.expires <= now) pending.delete(id);
    if (pending.size >= 128) return { error: 'Too many previews starting. Wait 15 seconds.' };
    const ticket = random();
    const proof = random();
    pending.set(ticket, { proof, expires: now + 15000 });
    return { ticket, proof };
  }
  app.get(prefix + ':ticket', (req, res) => {
    const item = pending.get(req.params.ticket);
    if (!item || item.expires <= Date.now() || !['localhost', '127.0.0.1'].includes(req.hostname))
      return res.sendStatus(404);
    pending.delete(req.params.ticket);
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': policy,
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(), display-capture=(), clipboard-read=(), clipboard-write=()',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-DNS-Prefetch-Control': 'off',
    });
    const source = parser + '\n;(' + runtime + ')("' + item.proof + '")';
    res.type('html').send('<!doctype html><meta charset="utf-8"><body><script>' +
      source.replace(/<\/script/gi, '<\\/script') + '</script>');
  });
  app.use((req, res, next) => {
    const other = req.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    res.set('Content-Security-Policy', 'frame-src http://' + other + ':' + server.address().port + prefix);
    next();
  });
  return issue;
}

module.exports = { installPreview };
