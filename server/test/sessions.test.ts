import { describe, it, expect, beforeEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { SessionStore, normalizeCode } from '../src/sessions.js';

const draws = vi.hoisted(() => ({ queue: [] as number[] }));
vi.mock('node:crypto', async (orig) => {
  const actual = await orig<typeof import('node:crypto')>();
  return {
    ...actual,
    randomInt: (...args: unknown[]) =>
      draws.queue.length > 0
        ? draws.queue.shift()!
        : (actual.randomInt as (...a: unknown[]) => number)(...args),
  };
});

const TTL = 1_800_000;
const NOW = 1_000_000;

describe('SessionStore', () => {
  let store: SessionStore;
  beforeEach(() => {
    store = new SessionStore(new Database(':memory:'), TTL);
  });

  it('createSession returns a 6-digit numeric code', () => {
    const s = store.createSession('agent1', NOW);
    expect(s.code).toMatch(/^\d{6}$/);
    expect(s.status).toBe('waiting');
    expect(s.expiresAt).toBe(NOW + TTL);
  });

  it('normalizeCode strips spaces and hyphens', () => {
    expect(normalizeCode('123 456')).toBe('123456');
    expect(normalizeCode('123-456')).toBe('123456');
  });

  it('getSession returns undefined after expiry', () => {
    const s = store.createSession('agent1', NOW);
    expect(store.getSession(s.code, NOW + TTL)).toBeDefined();
    expect(store.getSession(s.code, NOW + TTL + 1)).toBeUndefined();
  });

  it('getSession accepts formatted input', () => {
    const s = store.createSession('agent1', NOW);
    const f = `${s.code.slice(0, 3)}-${s.code.slice(3)}`;
    expect(store.getSession(f, NOW)).toEqual(s);
  });

  it('markJoined succeeds once', () => {
    const s = store.createSession('agent1', NOW);
    expect(store.markJoined(s.code, NOW)?.status).toBe('joined');
    expect(store.markJoined(s.code, NOW)).toBeUndefined();
  });

  it('markJoined fails after expiry', () => {
    const s = store.createSession('agent1', NOW);
    expect(store.markJoined(s.code, NOW + TTL + 1)).toBeUndefined();
  });

  it('createSession never reuses an active code', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 500; i++) codes.add(store.createSession('agent1', NOW).code);
    expect(codes.size).toBe(500);
  });

  it('createSession redraws when the first draw hits an active code', () => {
    draws.queue.push(123456);
    const a = store.createSession('agent1', NOW);
    expect(a.code).toBe('123456');
    draws.queue.push(123456, 654321);
    const b = store.createSession('agent2', NOW);
    expect(b.code).toBe('654321');
    expect(store.getSession(a.code, NOW)?.agentId).toBe('agent1');
    expect(store.getSession(b.code, NOW)?.agentId).toBe('agent2');
  });

  it('endSession then getSession returns undefined', () => {
    const s = store.createSession('agent1', NOW);
    store.endSession(s.code, NOW);
    expect(store.getSession(s.code, NOW)).toBeUndefined();
  });
});
