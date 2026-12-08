// بروكسي ويب بسيط — Node.js 18+ بدون أي مكتبات
// التشغيل: node server.js   ثم افتح http://localhost:3000

const http = require('http');
const net = require('net');
const dns = require('dns').promises;

const PORT = process.env.PORT || 3000;

const HOME = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>بروكسي</title>
<style>
body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f5f5f4}
form{display:flex;gap:8px;width:min(92vw,480px)}
input{flex:1;padding:12px;border:1px solid #ccc;border-radius:8px;font-size:16px}
button{padding:12px 18px;border:0;border-radius:8px;background:#2563eb;color:#fff;font-size:16px}
</style></head>
<body><form action="/go"><input name="url" placeholder="example.com" required><button>اذهب</button></form></body></html>`;

// منع الوصول للشبكات الداخلية (حماية من SSRF)
function isPrivate(ip) {
  if (/^::ffff:/i.test(ip)) {
    const v4 = ip.slice(7);
    return net.isIPv4(v4) ? isPrivate(v4) : true;
  }
  if (net.isIPv6(ip)) return /^(::1?$|f[cd]|fe[89ab])/i.test(ip);
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

async function isSafeHost(hostname) {
  const addrs = net.isIP(hostname)
    ? [{ address: hostname }]
    : await dns.lookup(hostname, { all: true });
  return addrs.every((a) => !isPrivate(a.address));
}

// تحويل الروابط داخل الصفحة لتمر عبر البروكسي
function rewrite(html, base) {
  const prox = (v) => {
    v = v.replace(/&amp;/g, '&').trim();
    if (!v || /^(#|javascript:|data:|mailto:|tel:|blob:)/i.test(v)) return null;
    try {
      return '/p?url=' + encodeURIComponent(new URL(v, base).href);
    } catch {
      return null;
    }
  };
  return html
    .replace(/<meta[^>]+http-equiv=["']?content-security-policy[^>]*>/gi, '')
    .replace(/\s(integrity|crossorigin)=("[^"]*"|'[^']*')/gi, '')
    .replace(/\b(href|src|action|poster)=("([^"]*)"|'([^']*)')/gi, (m, attr, q, d, s) => {
      const p = prox(d ?? s);
      return p ? `${attr}="${p}"` : m;
    });
}

const send = (res, code, type, body) => {
  res.writeHead(code, { 'content-type': type });
  res.end(body);
};

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');

  if (u.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', HOME);

  if (u.pathname === '/go') {
    let t = (u.searchParams.get('url') || '').trim();
    if (!/^https?:\/\//i.test(t)) t = 'https://' + t;
    res.writeHead(302, { Location: '/p?url=' + encodeURIComponent(t) });
    return res.end();
  }

  if (u.pathname === '/p') {
    try {
      const target = new URL(u.searchParams.get('url'));
      if (!/^https?:$/.test(target.protocol) || !(await isSafeHost(target.hostname))) {
        return send(res, 403, 'text/plain; charset=utf-8', 'ممنوع');
      }

      const r = await fetch(target, {
        redirect: 'manual',
        headers: { 'user-agent': req.headers['user-agent'] || 'Mozilla/5.0' },
        signal: AbortSignal.timeout(15000),
      });

      // التحويلات تمر عبر البروكسي أيضاً (مع إعادة الفحص الأمني)
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) {
        const next = new URL(loc, target).href;
        res.writeHead(302, { Location: '/p?url=' + encodeURIComponent(next) });
        return res.end();
      }

      const type = r.headers.get('content-type') || 'application/octet-stream';
      let body = Buffer.from(await r.arrayBuffer());
      if (type.includes('text/html')) body = rewrite(body.toString('utf8'), target);

      res.writeHead(r.status, { 'content-type': type });
      return res.end(body);
    } catch {
      return send(res, 502, 'text/plain; charset=utf-8', 'تعذّر فتح الصفحة');
    }
  }

  send(res, 404, 'text/plain; charset=utf-8', 'غير موجود');
});

server.listen(PORT, () => console.log(`Proxy running on http://localhost:${PORT}`));
