import { describe, it, expect, beforeEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { SessionStore } from '../src/sessions.js';
import { FakeMeshAdapter, type MeshAdapter } from '../src/mesh.js';
import { FailureLimiter } from '../src/ratelimit.js';
import { buildApp } from '../src/app.js';

const TTL = 1_800_000;
let t: number;
let store: SessionStore;
let mesh: MeshAdapter & { createDownloadUrl: ReturnType<typeof vi.fn> };
let app: ReturnType<typeof buildApp>;

function make(meshOverride?: MeshAdapter) {
  t = 1_000_000;
  store = new SessionStore(new Database(':memory:'), TTL);
  const fake = new FakeMeshAdapter();
  mesh = Object.assign(fake, { createDownloadUrl: vi.fn(fake.createDownloadUrl.bind(fake)) });
  app = buildApp({
    store,
    mesh: meshOverride ?? mesh,
    agentTokens: new Map([['agent1', 'secret-token']]),
    limiter: new FailureLimiter(10, 60_000),
    now: () => t,
    logger: false,
  });
}

const auth = { authorization: 'Bearer secret-token' };
const joinBody = { consent: true, os: 'windows' };

async function newCode(): Promise<string> {
  const r = await app.inject({ method: 'POST', url: '/api/sessions', headers: auth });
  return r.json().code;
}

beforeEach(() => make());

describe('POST /api/sessions', () => {
  it('without token returns 401', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/sessions' });
    expect(r.statusCode).toBe(401);
  });
  it('with bad token returns 401', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/sessions', headers: { authorization: 'Bearer nope' } });
    expect(r.statusCode).toBe(401);
  });
  it('with valid token returns 201 with 6-digit code and /s/<code> link', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/sessions', headers: auth });
    expect(r.statusCode).toBe(201);
    const { code, link } = r.json();
    expect(code).toMatch(/^\d{6}$/);
    expect(link).toBe(`/s/${code}`);
  });
});

describe('GET /s/:code', () => {
  it('valid waiting code returns 200 placeholder without branding', async () => {
    const code = await newCode();
    const r = await app.inject({ method: 'GET', url: `/s/${code}` });
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain('링크브릭');
    expect(r.body).not.toContain('LinkBrick');
  });
  it('unknown returns 404', async () => {
    const r = await app.inject({ method: 'GET', url: '/s/000000' });
    expect(r.statusCode).toBe(404);
  });
  it('expired returns 404 and message contains 만료', async () => {
    const code = await newCode();
    t += TTL + 1;
    const r = await app.inject({ method: 'GET', url: `/s/${code}` });
    expect(r.statusCode).toBe(404);
    expect(r.body).toContain('만료');
  });
  it('joined code returns 409 with already-used text', async () => {
    const code = await newCode();
    await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload: joinBody });
    const r = await app.inject({ method: 'GET', url: `/s/${code}` });
    expect(r.statusCode).toBe(409);
    expect(r.body).toContain('이미 사용된 코드입니다. 상담원에게 새 코드를 요청하세요');
  });
});

describe('POST /api/sessions/:code/join', () => {
  it('without consent returns 400 and does not call mesh adapter', async () => {
    const code = await newCode();
    for (const payload of [{ consent: false, os: 'windows' }, { os: 'windows' }, { consent: 'true', os: 'windows' }]) {
      const r = await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload });
      expect(r.statusCode).toBe(400);
    }
    expect(mesh.createDownloadUrl).not.toHaveBeenCalled();
    expect(store.getSession(code, t)?.status).toBe('waiting');
  });
  it('with os mac returns 422 unsupported_os', async () => {
    const code = await newCode();
    const r = await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload: { consent: true, os: 'mac' } });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toEqual({ error: 'unsupported_os' });
    expect(mesh.createDownloadUrl).not.toHaveBeenCalled();
  });
  it('with consent and windows returns 200 downloadUrl from adapter', async () => {
    const code = await newCode();
    const r = await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload: joinBody });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ downloadUrl: `https://example.invalid/dl/${code}.exe` });
  });
  it('second join with same code returns 409', async () => {
    const code = await newCode();
    await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload: joinBody });
    const r = await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload: joinBody });
    expect(r.statusCode).toBe(409);
    expect(mesh.createDownloadUrl).toHaveBeenCalledTimes(1);
  });
  it('unknown and expired codes return 404', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/sessions/000000/join', payload: joinBody })).statusCode).toBe(404);
    const code = await newCode();
    t += TTL + 1;
    expect((await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload: joinBody })).statusCode).toBe(404);
  });
  it('mesh failure returns 500 generic and the code stays consumed', async () => {
    make({ createDownloadUrl: async () => { throw new Error('boom 123456'); } });
    const code = await newCode();
    const r = await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload: joinBody });
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain('boom');
    const again = await app.inject({ method: 'POST', url: `/api/sessions/${code}/join`, payload: joinBody });
    expect(again.statusCode).toBe(409);
  });
});

describe('brute-force limit', () => {
  it('10 wrong-code lookups from same ip then 429', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await app.inject({ method: 'GET', url: '/s/111111', remoteAddress: '10.0.0.1' });
      expect(r.statusCode).toBe(404);
    }
    const r = await app.inject({ method: 'GET', url: '/s/111111', remoteAddress: '10.0.0.1' });
    expect(r.statusCode).toBe(429);
  });
  it('a different ip is not blocked', async () => {
    for (let i = 0; i < 10; i++) await app.inject({ method: 'GET', url: '/s/111111', remoteAddress: '10.0.0.1' });
    const r = await app.inject({ method: 'GET', url: '/s/111111', remoteAddress: '10.0.0.2' });
    expect(r.statusCode).toBe(404);
  });
  it('join failures count and block, and the block expires after the window', async () => {
    for (let i = 0; i < 10; i++) {
      await app.inject({ method: 'POST', url: '/api/sessions/111111/join', payload: joinBody, remoteAddress: '10.0.0.3' });
    }
    const r = await app.inject({ method: 'POST', url: '/api/sessions/111111/join', payload: joinBody, remoteAddress: '10.0.0.3' });
    expect(r.statusCode).toBe(429);
    t += 60_001;
    const later = await app.inject({ method: 'GET', url: '/s/111111', remoteAddress: '10.0.0.3' });
    expect(later.statusCode).toBe(404);
  });
});

describe('error and 404 handling', () => {
  beforeEach(() => make());

  it('malformed JSON returns generic 400 without echoing input', async () => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/sessions/123456/join',
      headers: { 'content-type': 'application/json' },
      payload: '{"secret-marker-xyz": ',
    });
    expect(r.statusCode).toBe(400);
    expect(r.body).toBe('{"error":"bad_request"}');
    expect(r.body).not.toContain('secret-marker-xyz');
  });

  it('unexpected errors return generic 500', async () => {
    const boom: MeshAdapter = { createDownloadUrl: async () => { throw new Error('leaky detail 123456'); } };
    make(boom);
    const c = (await app.inject({ method: 'POST', url: '/api/sessions', headers: auth })).json().code;
    const r = await app.inject({ method: 'POST', url: `/api/sessions/${c}/join`, payload: joinBody });
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain('leaky');
  });

  it('/s/<code>/ with trailing slash returns 404 expired page', async () => {
    const r = await app.inject({ method: 'GET', url: '/s/123456/' });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-type']).toMatch(/text\/html/);
    expect(r.body).toContain('상담원에게 새 코드를 요청');
    expect(r.body).not.toContain('123456');
  });

  it('unknown route returns {"error":"not_found"}', async () => {
    const r = await app.inject({ method: 'GET', url: '/nope' });
    expect(r.statusCode).toBe(404);
    expect(r.body).toBe('{"error":"not_found"}');
  });

  it('unknown /api path body does not contain the requested path', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/secret-path-654321/x' });
    expect(r.statusCode).toBe(404);
    expect(r.body).not.toContain('secret-path-654321');
  });
});
