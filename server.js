const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { askQuestion } = require('./rag');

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
  send(res, 200, await askQuestion(question, { publicChat: true }));
}

async function handle(req, res) {
  const host = req.headers.host;
  if (
    !['localhost:3000', '127.0.0.1:3000'].includes(host) ||
    (req.headers.origin && req.headers.origin !== 'http://' + host)
  ) {
    return send(res, 403, { error: 'Local requests only.' });
  }
  const url = new URL(req.url, 'http://localhost:3000');
  if (url.pathname === '/api/chat') return chat(req, res);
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

http
  .createServer((req, res) => {
    handle(req, res).catch(() =>
      send(res, 503, { error: 'Mashrur AI is unavailable. Please try again.' }),
    );
  })
  .listen(3000, '127.0.0.1', () =>
    console.log('Portfolio ready at http://localhost:3000'),
  );
