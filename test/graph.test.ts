import { describe, it, expect } from 'vitest';
import * as path from 'path';
import { loadManifests } from '../src/parser';
import { buildGraph } from '../src/graph';

const FIXTURES = path.join(__dirname, 'fixtures');

describe('buildGraph', () => {
  it('creates one node per resource', async () => {
    const resources = await loadManifests([FIXTURES]);
    const { nodes } = buildGraph(resources);
    expect(nodes.length).toBe(resources.length);
  });

  it('resolved: Ingress → Service', async () => {
    const { edges } = buildGraph(await loadManifests([FIXTURES]));
    const e = edges.find(e =>
      e.source === 'default/Ingress/frontend-ingress' &&
      e.target === 'default/Service/frontend-svc'
    );
    expect(e?.resolved).toBe(true);
  });

  it('resolved: Service → Deployment via selector match', async () => {
    const { edges } = buildGraph(await loadManifests([FIXTURES]));
    const e = edges.find(e =>
      e.source === 'default/Service/frontend-svc' &&
      e.target === 'default/Deployment/frontend'
    );
    expect(e?.resolved).toBe(true);
  });

  it('resolved: Deployment → ConfigMap via volume', async () => {
    const { edges } = buildGraph(await loadManifests([FIXTURES]));
    const e = edges.find(e =>
      e.source === 'default/Deployment/frontend' &&
      e.target === 'default/ConfigMap/frontend-config'
    );
    expect(e?.resolved).toBe(true);
  });

  it('unresolved: Ingress → missing Service', async () => {
    const { edges } = buildGraph(await loadManifests([FIXTURES]));
    const e = edges.find(e =>
      e.source === 'staging/Ingress/api-ingress' &&
      e.target === 'staging/Service/api-svc-v2'
    );
    expect(e?.resolved).toBe(false);
    expect(e?.reason).toBeDefined();
  });

  it('unresolved: Deployment → missing Secret via volume', async () => {
    const { edges } = buildGraph(await loadManifests([FIXTURES]));
    const e = edges.find(e =>
      e.source === 'staging/Deployment/api' &&
      e.target === 'staging/Secret/api-secret'
    );
    expect(e?.resolved).toBe(false);
  });
});
