import type { Session } from './sessions.js';

export interface MeshAdapter {
  createDownloadUrl(session: Session): Promise<string>;
}

export class FakeMeshAdapter implements MeshAdapter {
  async createDownloadUrl(session: Session): Promise<string> {
    return `https://example.invalid/dl/${session.code}.exe`;
  }
}

export function selectMeshAdapter(env: NodeJS.ProcessEnv): MeshAdapter {
  if (env.MESH_ADAPTER === 'fake') return new FakeMeshAdapter();
  throw new Error("MESH_ADAPTER must be set to 'fake' until the real MeshCentral adapter exists");
}
