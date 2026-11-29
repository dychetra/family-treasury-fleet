// =====================================================================
// dev-server.mjs — runs the relay on this computer, FOR LOCAL TESTS ONLY.
// It talks to the local test database and to a fake Claude, and accepts
// the local test sign-in (AUTH_EMULATOR=1). Never used online.
//   node relay/dev-server.mjs        (listens on http://127.0.0.1:5398)
// ANTHROPIC_BASE points at a fake Claude (a local address only); with a
// real ANTHROPIC_API_KEY and no ANTHROPIC_BASE it would call the real Claude API.
// =====================================================================
import { createServer } from 'node:http';
import { handle } from './worker.js';

const env = {
  FIREBASE_PROJECT: process.env.FIREBASE_PROJECT || 'family-1354-app-bb937',
  ALLOWED_ORIGINS: 'http://localhost:5199,http://127.0.0.1:5199',
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || 'local-test',
  ANTHROPIC_BASE: process.env.ANTHROPIC_BASE || 'http://127.0.0.1:5399',
  FIRESTORE_BASE: 'http://127.0.0.1:8080',
  AUTH_EMULATOR: '1'
};

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const request = new Request('http://127.0.0.1:5398' + req.url, {
    method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)
  });
  const out = await handle(request, env);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(5398, '127.0.0.1', () => console.log('local relay on http://127.0.0.1:5398 (test only)'));
