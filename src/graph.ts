import type { KubeResource } from './parser';

export interface GraphNode {
  id: string;
  kind: string;
  name: string;
  namespace: string;
  sourceFile: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  resolved: boolean;
  reason?: string;
}

const WORKLOAD_KINDS = new Set(['Deployment', 'StatefulSet', 'DaemonSet']);

export function buildGraph(resources: KubeResource[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = resources.map(r => ({
    id: nid(r.namespace, r.kind, r.name),
    kind: r.kind,
    name: r.name,
    namespace: r.namespace,
    sourceFile: r.sourceFile,
  }));

  const nodeSet = new Map(nodes.map(n => [n.id, n]));
  const edges: GraphEdge[] = [];

  const addEdge = (sourceId: string, targetNs: string, targetKind: string, targetName: string, reason: string) => {
    const target = nid(targetNs, targetKind, targetName);
    edges.push({ source: sourceId, target, resolved: nodeSet.has(target), reason: nodeSet.has(target) ? undefined : reason });
  };

  for (const r of resources) {
    const id = nid(r.namespace, r.kind, r.name);

    if (r.kind === 'Ingress') {
      for (const rule of (spec(r, 'rules') as any[] | undefined) ?? []) {
        for (const p of (rule?.http?.paths as any[] | undefined) ?? []) {
          const svc = p?.backend?.service?.name as string | undefined;
          if (svc) addEdge(id, r.namespace, 'Service', svc,
            `Ingress "${r.name}" backend "${svc}" not found in namespace "${r.namespace}"`);
        }
      }
    }

    if (r.kind === 'Route') {
      const to = spec(r, 'to') as { kind?: string; name?: string } | undefined;
      if (to?.kind === 'Service' && to.name) {
        addEdge(id, r.namespace, 'Service', to.name,
          `Route "${r.name}" target "${to.name}" not found in namespace "${r.namespace}"`);
      }
    }

    if (r.kind === 'Service') {
      const selector = spec(r, 'selector') as Record<string, string> | undefined;
      if (!selector || !Object.keys(selector).length) continue;
      for (const c of resources) {
        if (!WORKLOAD_KINDS.has(c.kind) || c.namespace !== r.namespace) continue;
        const labels = ((c.raw['spec'] as any)?.template?.metadata?.labels ?? {}) as Record<string, string>;
        if (Object.entries(selector).every(([k, v]) => labels[k] === v)) {
          edges.push({ source: id, target: nid(c.namespace, c.kind, c.name), resolved: true });
        }
      }
    }

    if (WORKLOAD_KINDS.has(r.kind)) {
      for (const vol of ((r.raw['spec'] as any)?.template?.spec?.volumes ?? []) as any[]) {
        if (vol?.configMap?.name) {
          addEdge(id, r.namespace, 'ConfigMap', vol.configMap.name,
            `${r.kind} "${r.name}" mounts ConfigMap "${vol.configMap.name}" not found in "${r.namespace}"`);
        }
        if (vol?.secret?.secretName) {
          addEdge(id, r.namespace, 'Secret', vol.secret.secretName,
            `${r.kind} "${r.name}" mounts Secret "${vol.secret.secretName}" not found in "${r.namespace}"`);
        }
        if (vol?.persistentVolumeClaim?.claimName) {
          addEdge(id, r.namespace, 'PersistentVolumeClaim', vol.persistentVolumeClaim.claimName,
            `${r.kind} "${r.name}" mounts PVC "${vol.persistentVolumeClaim.claimName}" not found in "${r.namespace}"`);
        }
      }
    }
  }

  return { nodes, edges };
}

function nid(namespace: string, kind: string, name: string): string {
  return `${namespace}/${kind}/${name}`;
}

function spec(r: KubeResource, key: string): unknown {
  return (r.raw['spec'] as Record<string, unknown> | undefined)?.[key];
}
