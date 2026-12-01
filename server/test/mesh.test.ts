import { describe, it, expect } from 'vitest';
import { FakeMeshAdapter, selectMeshAdapter } from '../src/mesh.js';

describe('selectMeshAdapter', () => {
  it('throws when MESH_ADAPTER is unset', () => {
    expect(() => selectMeshAdapter({})).toThrow(/MESH_ADAPTER must be set to 'fake'/);
  });
  it("returns FakeMeshAdapter for 'fake'", () => {
    expect(selectMeshAdapter({ MESH_ADAPTER: 'fake' })).toBeInstanceOf(FakeMeshAdapter);
  });
  it("throws for 'real'", () => {
    expect(() => selectMeshAdapter({ MESH_ADAPTER: 'real' })).toThrow(/MESH_ADAPTER must be set to 'fake'/);
  });
});
