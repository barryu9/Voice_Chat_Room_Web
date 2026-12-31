const { isIP } = require('node:net');

function parseOrigins(raw, production) {
  if (raw === '*' && !production) return '*';
  const origins = new Set();
  for (const part of (raw || '').split(',')) {
    let url;
    try { url = new URL(part.trim()); } catch { throw new Error('CORS_ORIGIN must list explicit frontend origins'); }
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        url.hostname.includes('*') || !['https:', 'http:'].includes(url.protocol) ||
        (production && url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
      throw new Error('Use HTTPS frontend origins without paths, wildcards or credentials in CORS_ORIGIN');
    }
    origins.add(url.origin);
  }
  return [...origins];
}

function allowHandshake(headers, origins, production) {
  if (origins === '*') return !production;
  if (headers.origin !== undefined) return origins.includes(headers.origin);
  // Same-origin polling GETs may omit Origin. A browser WebSocket handshake
  // always carries one. Never accept a cross-site request with a missing one.
  if (!production) return true;
  if (headers.upgrade || (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) return false;
  return origins.some(origin => new URL(origin).host === headers.host);
}

function normalizeAddress(address) {
  return address?.startsWith('::ffff:') && isIP(address.slice(7)) === 4 ? address.slice(7) : address;
}

function clientAddress(socket, trustedProxy) {
  const address = normalizeAddress(socket.handshake.address);
  const forwarded = socket.handshake.headers['x-real-ip'];
  // Only a configured immediate reverse proxy may replace the network address.
  if (trustedProxy && normalizeAddress(trustedProxy) === address && typeof forwarded === 'string' && isIP(forwarded)) {
    return normalizeAddress(forwarded);
  }
  return address || 'unknown';
}

function validateProduction(password, trustedProxy) {
  if (typeof password !== 'string' || [...password.trim()].length < 15 || password.length > 1024) {
    throw new Error('Production ADMIN_PASSWORD must contain at least 15 characters (maximum 1024)');
  }
  if (trustedProxy && !isIP(trustedProxy)) throw new Error('TRUSTED_PROXY_IP must be a single IP address');
}

module.exports = { parseOrigins, allowHandshake, validateProduction, clientAddress };
