import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { AGENT_TOKENS, DB_PATH, SESSION_TTL_MS } from './config.js';
import { SessionStore } from './sessions.js';
import { selectMeshAdapter } from './mesh.js';
import { FailureLimiter } from './ratelimit.js';
import { buildApp } from './app.js';

mkdirSync(dirname(DB_PATH), { recursive: true });
const store = new SessionStore(new Database(DB_PATH), SESSION_TTL_MS);
const app = buildApp({
  store,
  // 스파이크 후 실제 어댑터로 교체
  mesh: selectMeshAdapter(process.env),
  agentTokens: new Map(Object.entries(AGENT_TOKENS)),
  limiter: new FailureLimiter(10, 60_000),
  now: () => Date.now(),
});

const port = Number(process.env.PORT ?? 3000);
app.listen({ port, host: '0.0.0.0' }).catch((err) => {
  app.log.error({ errName: err?.name }, 'listen_failed');
  process.exit(1);
});
