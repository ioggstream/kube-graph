import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as yaml from 'js-yaml';

export interface KubeResource {
  kind: string;
  name: string;
  namespace: string;
  sourceFile: string;
  raw: Record<string, unknown>;
}

const SUPPORTED_KINDS = new Set([
  'Ingress', 'Route',
  'Service',
  'Deployment', 'StatefulSet', 'DaemonSet',
  'ConfigMap', 'Secret', 'PersistentVolumeClaim',
]);

export async function loadManifests(folders: string[]): Promise<KubeResource[]> {
  const resources: KubeResource[] = [];
  for (const folder of folders) {
    for (const file of await findYamlFiles(folder)) {
      const text = await fs.readFile(file, 'utf8');
      for (const doc of yaml.loadAll(text) as Record<string, unknown>[]) {
        if (!doc || typeof doc !== 'object') continue;
        const kind = doc['kind'] as string | undefined;
        if (!kind || !SUPPORTED_KINDS.has(kind)) continue;
        const meta = (doc['metadata'] ?? {}) as Record<string, unknown>;
        resources.push({
          kind,
          name: (meta['name'] as string | undefined) ?? '',
          namespace: (meta['namespace'] as string | undefined) ?? 'default',
          sourceFile: file,
          raw: doc,
        });
      }
    }
  }
  return resources;
}

async function findYamlFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
      files.push(...(await findYamlFiles(full)));
    } else if (entry.isFile() && (entry.name.endsWith('.yaml') || entry.name.endsWith('.yml'))) {
      files.push(full);
    }
  }
  return files;
}
