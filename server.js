// HRM Proxy — Node.js 18+; no external dependencies.
// Set PROXY_ACCESS_KEY before starting. Browser clients authenticate via HTTP Basic Auth.

const http = require('http');
const https = require('https');
const dns = require('dns').promises;
const net = require('net');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const ACCESS_KEY = process.env.PROXY_ACCESS_KEY;

if (!ACCESS_KEY || ACCESS_KEY.length < 24) {
  console.error('PROXY_ACCESS_KEY is required and must be at least 24 characters.');
  process.exit(1);
}

const HOME = \`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>HRM Proxy</title>
<style>
*{box-sizing:border-box}body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f5f5f4}
form{display:flex;gap:8px;width:min(92vw,480px)}input{flex:1;min-width:0;padding:12px;border:1px solid #ccc;border-radius:8px;font-size:16px}
button{padding:12px 18px;border:0;border-radius:8px;background:#2563eb;color:#fff;font-size:16px;cursor:pointer}
</style></head><body><form action="/go"><input name="url" placeholder="example.com" required><button>اذهب</button></form></body></html>\`;

function constantTimeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function authorized(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const split = decoded.indexOf(':');
    if (split < 0) return false;
    return constantTimeEqual(decoded.slice(split + 1), ACCESS_KEY);
  } catch {
    return false;
  }
}

function isBlockedIPv4(ip) {
  if (!net.isIPv4(ip)) return true;
  const [a,b,c] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && c === 0) || (b === 0 && c === 2) || (b === 88 && c === 99) || (b === 0 && c === 0))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113) ||
    (a === 255 && b === 255 && c === 255);
}

function isPublicIP(ip) {
  if (net.isIPv4(ip)) return !isBlockedIPv4(ip);
  if (!net.isIPv6(ip)) return false;
  const v = ip.toLowerCase().split('%')[0];
  if (v.startsWith('::ffff:')) {
    const mapped = v.slice(7);
    return net.isIPv4(mapped) && !isBlockedIPv4(mapped);
  }
  // Permit global-unicast IPv6 only; reject ULA, link-local, loopback,
  // unspecified, multicast, and documentation space.
  if (!/^[23][0-9a-f]{0,3}:/i.test(v)) return false;
  if (v.startsWith('2001:db8:')) return false;
  return true;
}

async function resolvePublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIP(host)) {
    if (!isPublicIP(host)) throw new Error('Blocked address');
    return host;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length || records.some(record => !isPublicIP(record.address))) {
    throw new Error('Blocked DNS result');
  }
  // Pin the vetted address for the actual socket connection to prevent DNS rebinding.
  return records[0].address;
}

function requestUpstream(target, incomingReq) {
  return new Promise(async (resolve, reject) => {
    try {
      if (target.username || target.password) throw new Error('Credentials in URL are not allowed');
      if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Unsupported protocol');
      const pinnedIP = await resolvePublicHost(target.hostname);
      const transport = target.protocol === 'https:' ? https : http;
      const port = target.port ? Number(target.port) : (target.protocol === 'https:' ? 443 : 80);
      const options = {
        protocol: target.protocol,
        hostname: target.hostname,
        port,
        method: 'GET',
        path: target.pathname + target.search,
        headers: {
          'user-agent': incomingReq.headers['user-agent'] || 'Mozilla/5.0',
          'accept': incomingReq.headers.accept || '*/*',
          'accept-language': incomingReq.headers['accept-language'] || 'en-US,en;q=0.9',
        },
        timeout: 15000,
        lookup: (_hostname, _options, callback) => {
          const family = net.isIP(pinnedIP);
          if (_options && _options.all) callback(null, [{ address: pinnedIP, family }]);
          else callback(null, pinnedIP, family);
        },
      };
      const upstream = transport.request(options, response => {
        const chunks = [];
        let size = 0;
        const maxBytes = 15 * 1024 * 1024;
        response.on('data', chunk => {
          size += chunk.length;
          if (size > maxBytes) {
            upstream.destroy(new Error('Response too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => resolve({
          status: response.statusCode || 502,
          headers: response.headers,
          body: Buffer.concat(chunks),
        }));
      });
      upstream.on('timeout', () => upstream.destroy(new Error('Upstream timeout')));
      upstream.on('error', reject);
      upstream.end();
    } catch (error) {
      reject(error);
    }
  });
}

function rewrite(html, base) {
  const prox = value => {
    value = value.replace(/&amp;/g, '&').trim();
    if (!value || /^(#|javascript:|data:|mailto:|tel:|blob:)/i.test(value)) return null;
    try {
      const resolved = new URL(value, base);
      if (!['http:', 'https:'].includes(resolved.protocol)) return null;
      return '/p?url=' + encodeURIComponent(resolved.href);
    } catch {
      return null;
    }
  };
  return html
    .replace(/<meta[^>]+http-equiv=["']?content-security-policy[^>]*>/gi, '')
    .replace(/\s(integrity|crossorigin)=("[^"]*"|'[^']*')/gi, '')
    .replace(/\b(href|src|action|poster)=("[^"]*"|'[^']*')/gi, (match, attr, quoted) => {
      const value = quoted.slice(1, -1);
      const proxied = prox(value);
      return proxied ? \`\${attr}="\${proxied}"\` : match;
    });
}

function send(res, code, type, body, extraHeaders = {}) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extraHeaders });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/healthz') {
    return send(res, 200, 'text/plain; charset=utf-8', 'ok');
  }

  if (!authorized(req)) {
    return send(res, 401, 'text/plain; charset=utf-8', 'يلزم تسجيل الدخول لاستخدام HRM Proxy', {
      'www-authenticate': 'Basic realm="HRM Proxy", charset="UTF-8"',
    });
  }

  if (url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', HOME);

  if (url.pathname === '/go') {
    let target = (url.searchParams.get('url') || '').trim();
    if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
    try {
      const parsed = new URL(target);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Invalid protocol');
      res.writeHead(302, { location: '/p?url=' + encodeURIComponent(parsed.href), 'cache-control': 'no-store' });
      return res.end();
    } catch {
      return send(res, 400, 'text/plain; charset=utf-8', 'رابط غير صالح');
    }
  }

  if (url.pathname === '/p') {
    try {
      const target = new URL(url.searchParams.get('url'));
      const upstream = await requestUpstream(target, req);

      const location = upstream.headers.location;
      if (upstream.status >= 300 && upstream.status < 400 && location) {
        const next = new URL(location, target);
        if (!['http:', 'https:'].includes(next.protocol)) {
          return send(res, 403, 'text/plain; charset=utf-8', 'نوع الرابط غير مسموح');
        }
        res.writeHead(302, { location: '/p?url=' + encodeURIComponent(next.href), 'cache-control': 'no-store' });
        return res.end();
      }

      const type = upstream.headers['content-type'] || 'application/octet-stream';
      let body = upstream.body;
      if (String(type).toLowerCase().includes('text/html')) {
        body = Buffer.from(rewrite(body.toString('utf8'), target), 'utf8');
      }
      return send(res, upstream.status, type, body);
    } catch {
      return send(res, 502, 'text/plain; charset=utf-8', 'تعذّر فتح الصفحة أو أن عنوانها غير مسموح');
    }
  }

  return send(res, 404, 'text/plain; charset=utf-8', 'غير موجود');
});

server.listen(PORT, '0.0.0.0', () => console.log(\`HRM Proxy listening on port \${PORT}\`));
