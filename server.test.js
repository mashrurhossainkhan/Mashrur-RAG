const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

test('Render API works independently of homepage files and secrets', async t => {
  process.env.RENDER = 'true';
  const server = require('./server');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (method, origin, question) => fetch(base + '/api/chat', {
    method, headers: { origin, 'Content-Type': 'application/json' },
    body: question === undefined ? undefined : JSON.stringify({ question }),
  });
  assert.deepEqual(await (await fetch(base + '/health')).json(), { status: 'ok', service: 'Mashrur AI' });
  for (const path of ['/.env', '/server.js', '/index.html']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  for (const origin of ['https://www.mhkhan.site', 'https://mhkhan.site', 'http://localhost:3000']) {
    const r = await request('OPTIONS', origin);
    assert.equal(r.status, 204);
    assert.equal(r.headers.get('access-control-allow-origin'), origin);
  }
  assert.equal((await request('POST', 'https://example.org', 'hi')).status, 403);
  const ask = q => request('POST', 'https://mhkhan.site', q);
  assert.equal((await ask(' ')).status, 400);
  assert.equal(require('./projects.json').length, 7);
  const response = await ask('What projects have you built?');
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://mhkhan.site');
  assert.match((await response.json()).answer, /Guesty/);
  for (let i = 1; i < 10; i++) assert.equal((await ask('How are you built?')).status, 200);
  assert.equal((await ask('How are you built?')).status, 429);
});

test('direct answers skip retrieval and never attach unrelated sources', async () => {
  const { askQuestion } = require('./rag');
  const route = require('./portfolio-answers');
  const db = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    for (const question of ['your AI journey?', 'How did you get into AI?', 'Tell me about your journey in artificial intelligence']) {
      const result = await askQuestion(question, { publicChat: true });
      assert.match(result.answer, /Mashrur AI/);
      assert.deepEqual(result.sources, ['Blog post 40', 'Blog post 42']);
    }
    for (const [question, expected] of [
      ['nearest coffee shop close to me', /maps app/],
      ['Find a restaurant nearby', /maps app/],
      ['Are you married?', /private/],
      ['Where are you located?', /Melbourne, Australia/],
      ['Where are you based?', /Melbourne, Australia/],
      ['What is your phone no?', /0426 366 388/],
      ['What is your phone number?', /0426 366 388/],
      ['What is your home address?', /private/],
      ['Do you have any kids?', /private/],
      ['What AI model are you using?', /Google Gemini/],
      ['Hi!', /Hi!/],
    ]) {
      const result = await askQuestion(question, { publicChat: true });
      assert.deepEqual(result.sources, []);
      assert.match(result.answer, expected);
    }
    for (const q of ['Tell me about yourself', 'What is a single page app?', 'Explain nearest neighbor search', 'Do you know AWS?']) {
      assert.equal(route(q, []), null);
    }
  } finally {
    if (db !== undefined) process.env.DATABASE_URL = db;
  }
});
