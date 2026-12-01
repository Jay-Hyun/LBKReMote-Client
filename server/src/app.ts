import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import type { SessionStore } from './sessions.js';
import type { MeshAdapter } from './mesh.js';
import type { FailureLimiter } from './ratelimit.js';

export interface AppDeps {
  store: SessionStore;
  mesh: MeshAdapter;
  agentTokens: Map<string, string>;
  limiter: FailureLimiter;
  now: () => number;
  /** Tests pass false to silence logs. */
  logger?: boolean;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function findAgent(tokens: Map<string, string>, header: string | undefined): string | undefined {
  const m = /^Bearer (.+)$/.exec(header ?? '');
  if (!m) return undefined;
  for (const [id, token] of tokens) if (safeEqual(token, m[1])) return id;
  return undefined;
}

const USED_TEXT = '이미 사용된 코드입니다. 상담원에게 새 코드를 요청하세요';
// Only this directory is ever served.
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

export function buildApp(deps: AppDeps): FastifyInstance {
  const { store, mesh, agentTokens, limiter, now } = deps;
  const app = Fastify({
    logger:
      deps.logger === false
        ? false
        : {
            level: process.env.LOG_LEVEL ?? 'info',
            // Only IP, method and route template: never URLs (they contain codes), bodies or headers.
            serializers: {
              req: (req: { method?: string; ip?: string; routeOptions?: { url?: string } }) => ({
                method: req.method,
                route: req.routeOptions?.url,
                ip: req.ip,
              }),
            },
          },
  });

  app.register(fastifyStatic, { root: PUBLIC_DIR, prefix: '/public/', index: false, list: false });

  app.get('/', async (_req, reply) => reply.type('text/html; charset=utf-8').sendFile('index.html'));

  // Generic error responses. Never echo messages, stacks or input; log class/code only.
  app.setErrorHandler((err: { statusCode?: number; name?: string; code?: string }, req, reply) => {
    const status = err.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.code(status).send({ error: 'bad_request' });
    }
    req.log.error({ errName: err.name, errCode: err.code }, 'unhandled_error');
    return reply.code(500).send({ error: 'internal_error' });
  });

  // No URL in logs or bodies: Fastify's default 404 body and log embed the requested path.
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/s/')) {
      return reply.code(404).type('text/html; charset=utf-8').sendFile('expired.html');
    }
    return reply.code(404).send({ error: 'not_found' });
  });

  const blocked = (ip: string, reply: FastifyReply) => {
    if (!limiter.isBlocked(ip, now())) return false;
    reply.code(429).type('text/plain; charset=utf-8').send('요청이 너무 많습니다. 잠시 후 다시 시도하세요.');
    return true;
  };

  app.post('/api/sessions', async (req, reply) => {
    const agentId = findAgent(agentTokens, req.headers.authorization);
    if (!agentId) return reply.code(401).send({ error: 'unauthorized' });
    const s = store.createSession(agentId, now());
    return reply.code(201).send({ code: s.code, link: `/s/${s.code}` });
  });

  app.get<{ Params: { code: string } }>('/s/:code', async (req, reply) => {
    if (blocked(req.ip, reply)) return reply;
    const t = now();
    const s = store.getSession(req.params.code, t);
    if (!s) {
      limiter.recordFailure(req.ip, t);
      return reply.code(404).type('text/html; charset=utf-8').sendFile('expired.html');
    }
    if (s.status === 'joined') return reply.code(409).type('text/plain; charset=utf-8').send(USED_TEXT);
    return reply.code(200).type('text/html; charset=utf-8').sendFile('session.html');
  });

  app.post<{ Params: { code: string }; Body: unknown }>('/api/sessions/:code/join', async (req, reply) => {
    if (blocked(req.ip, reply)) return reply;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { consent?: unknown; os?: unknown };
    if (body.consent !== true) return reply.code(400).send({ error: 'consent_required' });
    if (body.os !== 'windows') return reply.code(422).send({ error: 'unsupported_os' });

    const t = now();
    const existing = store.getSession(req.params.code, t);
    if (!existing) {
      limiter.recordFailure(req.ip, t);
      return reply.code(404).send({ error: 'not_found' });
    }
    if (existing.status === 'joined') return reply.code(409).send({ error: 'already_used' });
    const joined = store.markJoined(req.params.code, t);
    if (!joined) return reply.code(409).send({ error: 'already_used' });
    try {
      const downloadUrl = await mesh.createDownloadUrl(joined);
      return reply.code(200).send({ downloadUrl });
    } catch (e) {
      // Code stays consumed. Log error class only: no code, body or student data.
      req.log.error({ errName: e instanceof Error ? e.name : 'unknown' }, 'mesh_download_url_failed');
      return reply.code(500).send({ error: 'internal_error' });
    }
  });

  return app;
}
