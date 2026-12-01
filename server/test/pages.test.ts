import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { SessionStore } from '../src/sessions.js';
import { FakeMeshAdapter } from '../src/mesh.js';
import { FailureLimiter } from '../src/ratelimit.js';
import { buildApp } from '../src/app.js';

const PUBLIC_DIR = join(import.meta.dirname, '..', 'public');
const read = (f: string) => readFileSync(join(PUBLIC_DIR, f), 'utf8');
const BRAND = /linkbrick|링크브릭/i;

let app: ReturnType<typeof buildApp>;
beforeEach(() => {
  app = buildApp({
    store: new SessionStore(new Database(':memory:'), 1_800_000),
    mesh: new FakeMeshAdapter(),
    agentTokens: new Map([['agent1', 'secret-token']]),
    limiter: new FailureLimiter(10, 60_000),
    now: () => 1_000_000,
    logger: false,
  });
});

async function newCode(): Promise<string> {
  const r = await app.inject({ method: 'POST', url: '/api/sessions', headers: { authorization: 'Bearer secret-token' } });
  return r.json().code;
}

describe('student pages', () => {
  it('no public page contains 링크브릭 or LinkBrick', async () => {
    const files = readdirSync(PUBLIC_DIR);
    expect(files).toEqual(expect.arrayContaining(['session.html', 'expired.html', 'unsupported.html', 'app.js']));
    for (const f of files) expect(read(f)).not.toMatch(BRAND);
    const code = await newCode();
    const ok = await app.inject({ method: 'GET', url: `/s/${code}` });
    expect(ok.body).not.toMatch(BRAND);
    const gone = await app.inject({ method: 'GET', url: '/s/000000' });
    expect(gone.body).not.toMatch(BRAND);
  });

  it('session page contains consent text 상담원이 화면을 보고 조작합니다', async () => {
    const code = await newCode();
    const r = await app.inject({ method: 'GET', url: `/s/${code}` });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('상담원이 화면을 보고 조작합니다');
    expect(r.body).toContain('<title>원격지원</title>');
  });

  it('session page disables the start button until consent is checked', () => {
    const html = read('session.html');
    expect(html).toMatch(/<button[^>]*id="start"[^>]*\bdisabled\b/);
    expect(html).toMatch(/type="checkbox"/);
  });

  it('expired page tells the student to ask the agent for a new code', async () => {
    expect(read('expired.html')).toContain('상담원에게 새 코드를 요청');
    const r = await app.inject({ method: 'GET', url: '/s/000000' });
    expect(r.statusCode).toBe(404);
    expect(r.body).toContain('만료');
    expect(r.body).toContain('상담원에게 새 코드를 요청');
  });

  it('unsupported page mentions PC (윈도우)', () => {
    expect(read('unsupported.html')).toContain('PC (윈도우)');
  });

  it('pages load no external resources', () => {
    for (const f of ['session.html', 'expired.html', 'unsupported.html', 'app.js']) {
      expect(read(f)).not.toMatch(/https?:\/\//);
    }
  });

  it('serves only files inside public, not the source tree', async () => {
    expect((await app.inject({ method: 'GET', url: '/public/app.js' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/public/../package.json' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/package.json' })).statusCode).toBe(404);
  });

  it('GET / serves the code entry page', async () => {
    const r = await app.inject({ method: 'GET', url: '/' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/html/);
    expect(r.body).toContain('<title>원격지원</title>');
    expect(r.body).toMatch(/<input[^>]*inputmode="numeric"/);
    expect(r.body).toMatch(/<input[^>]*autocomplete="off"/);
    expect(r.body).toContain('6자리 코드를 입력해 주세요');
  });

  it('entry page has no brand text and no external URL', () => {
    const html = read('index.html');
    expect(html).not.toMatch(BRAND);
    expect(html).not.toMatch(/https?:\/\//);
  });
});
