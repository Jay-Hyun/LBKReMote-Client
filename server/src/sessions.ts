import { randomInt } from 'node:crypto';
import type { Database } from 'better-sqlite3';

export type SessionStatus = 'waiting' | 'joined' | 'ended';
export type Session = {
  code: string;
  agentId: string;
  createdAt: number;
  expiresAt: number;
  status: SessionStatus;
};

type Row = {
  code: string;
  agent_id: string;
  created_at: number;
  expires_at: number;
  status: SessionStatus;
};

export function normalizeCode(input: string): string {
  return input.replace(/\D/g, '');
}

function toSession(r: Row): Session {
  return {
    code: r.code,
    agentId: r.agent_id,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    status: r.status,
  };
}

export class SessionStore {
  constructor(private db: Database, private ttlMs: number) {
    db.exec(`CREATE TABLE IF NOT EXISTS sessions (
      code TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      status TEXT NOT NULL
    )`);
  }

  private find(code: string, now: number): Row | undefined {
    const r = this.db.prepare('SELECT * FROM sessions WHERE code = ?').get(code) as Row | undefined;
    if (!r || r.status === 'ended' || now > r.expires_at) return undefined;
    return r;
  }

  createSession(agentId: string, now: number): Session {
    for (;;) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      if (this.find(code, now)) continue;
      const expiresAt = now + this.ttlMs;
      this.db
        .prepare('INSERT OR REPLACE INTO sessions (code, agent_id, created_at, expires_at, status) VALUES (?, ?, ?, ?, ?)')
        .run(code, agentId, now, expiresAt, 'waiting');
      return { code, agentId, createdAt: now, expiresAt, status: 'waiting' };
    }
  }

  getSession(rawCode: string, now: number): Session | undefined {
    const r = this.find(normalizeCode(rawCode), now);
    return r ? toSession(r) : undefined;
  }

  markJoined(rawCode: string, now: number): Session | undefined {
    const code = normalizeCode(rawCode);
    const res = this.db
      .prepare("UPDATE sessions SET status = 'joined' WHERE code = ? AND status = 'waiting' AND ? <= expires_at")
      .run(code, now);
    if (res.changes === 0) return undefined;
    return this.getSession(code, now);
  }

  endSession(rawCode: string, _now: number): void {
    this.db.prepare("UPDATE sessions SET status = 'ended' WHERE code = ?").run(normalizeCode(rawCode));
  }
}
