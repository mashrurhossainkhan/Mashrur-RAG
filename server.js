const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { askQuestion } = require('./rag');

const port = Number(process.env.PORT || 3000);
const deployed = process.env.RENDER === 'true' || process.env.NODE_ENV === 'production';
const bindHost = deployed ? '0.0.0.0' : '127.0.0.1';
const localHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
const origins = new Set([
  'https://mhkhan.site',
  'https://www.mhkhan.site',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);
if (process.env.RENDER_EXTERNAL_URL) origins.add(process.env.RENDER_EXTERNAL_URL);

// Limit each client and cap total requests even when clients rotate addresses.
const counts = new Map();
let total = 0;
setInterval(() => {
  counts.clear();
  total = 0;
}, 60000).unref();

function limited(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const client = process.env.RENDER === 'true' && forwarded
    ? forwarded.split(',').at(-1).trim()
    : req.socket.remoteAddress;
  const count = counts.get(client) || 0;
  if (count >= 10 || total >= 60) return true;
  counts.set(client, count + 1);
  total++;
  return false;
}

const site = path.resolve(__dirname, '../Mashrur Hossain Khan');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function chat(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    return send(res, 415, { error: 'Expected JSON.' });
  }
  const buffers = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) return send(res, 413, { error: 'Request too large.' });
    buffers.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(buffers).toString());
  } catch {
    return send(res, 400, { error: 'Invalid JSON.' });
  }
  const question =
    typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question || question.length > 1000) {
    return send(res, 400, {
      error: 'Enter a question of 1 to 1,000 characters.',
    });
  }
  if (limited(req)) {
    res.setHeader('Retry-After', '60');
    return send(res, 429, { error: 'Please try again in a minute.' });
  }
  send(res, 200, await askQuestion(question, { publicChat: true }));
}

async function handle(req, res) {
  if (!deployed && !localHosts.has(req.headers.host)) {
    return send(res, 403, { error: 'Local requests only.' });
  }
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/health' && req.method === 'GET') {
    return send(res, 200, { status: 'ok', service: 'Mashrur AI' });
  }
  if (url.pathname === '/api/chat') {
    const origin = req.headers.origin;
    res.setHeader('Vary', 'Origin');
    if (origin) {
      const allowed = deployed ? origins.has(origin) : origin === 'http://' + req.headers.host;
      if (!allowed) return send(res, 403, { error: 'Origin not allowed.' });
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
      });
      return res.end();
    }
    return chat(req, res);
  }
  if (deployed) return send(res, 404, { error: 'Not found.' });
  if (!['GET', 'HEAD'].includes(req.method))
    return send(res, 405, { error: 'Use GET.' });
  try {
    const name = decodeURIComponent(
      url.pathname === '/' ? '/index.html' : url.pathname,
    );
    const file = await fs.realpath(path.join(site, name));
    const mime = types[path.extname(file).toLowerCase()];
    if (
      mime &&
      file.startsWith(site + path.sep) &&
      !file.slice(site.length).includes('/.')
    ) {
      const data = await fs.readFile(file);
      res.writeHead(200, {
        'Content-Type': mime,
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(data);
    }
  } catch {
    // Do not disclose local paths.
  }
  send(res, 404, { error: 'Not found.' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(() =>
    send(res, 503, { error: 'Mashrur AI is unavailable. Please try again.' }),
  );
});

if (require.main === module) {
  server.listen(port, bindHost, () =>
    console.log(`Mashrur AI listening on ${bindHost}:${port}`),
  );
}

module.exports = server;
