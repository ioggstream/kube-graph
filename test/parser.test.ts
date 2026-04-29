import { describe, it, expect } from 'vitest';
import * as path from 'path';
import { loadManifests } from '../src/parser';

const FIXTURES = path.join(__dirname, 'fixtures');

describe('loadManifests', () => {
  it('parses all supported kinds from fixtures', async () => {
    const resources = await loadManifests([FIXTURES]);
    const kinds = new Set(resources.map(r => r.kind));
    expect(kinds).toContain('Ingress');
    expect(kinds).toContain('Service');
    expect(kinds).toContain('Deployment');
    expect(kinds).toContain('ConfigMap');
  });

  it('defaults namespace to "default" when absent', async () => {
    const resources = await loadManifests([FIXTURES]);
    const r = resources.find(r => r.kind === 'Ingress' && r.name === 'frontend-ingress');
    expect(r?.namespace).toBe('default');
  });

  it('records the source file path', async () => {
    const resources = await loadManifests([FIXTURES]);
    expect(resources.every(r => r.sourceFile.endsWith('.yaml'))).toBe(true);
  });

  it('ignores unsupported kinds', async () => {
    const resources = await loadManifests([FIXTURES]);
    expect(resources.every(r => r.kind !== 'Pod')).toBe(true);
  });

  it('parses multi-document YAML files', async () => {
    const resources = await loadManifests([FIXTURES]);
    const fromApp = resources.filter(r => r.sourceFile.endsWith('app.yaml'));
    expect(fromApp.length).toBe(4); // Ingress, Service, Deployment, ConfigMap
  });
});
