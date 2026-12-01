import type { Session } from './sessions.js';

export interface MeshAdapter {
  createDownloadUrl(session: Session): Promise<string>;
}

export class FakeMeshAdapter implements MeshAdapter {
  async createDownloadUrl(session: Session): Promise<string> {
    return `https://example.invalid/dl/${session.code}.exe`;
  }
}
