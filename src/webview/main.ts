import cytoscape from 'cytoscape';

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };
const vscode = acquireVsCodeApi();

interface GraphNode { id: string; kind: string; name: string; namespace: string; sourceFile: string; }
interface GraphEdge { source: string; target: string; resolved: boolean; reason?: string; }

const KIND_COLORS: Record<string, string> = {
  ingress: '#3498db', route: '#3498db',
  service: '#2ecc71',
  deployment: '#9b59b6', statefulset: '#9b59b6', daemonset: '#9b59b6',
  configmap: '#f39c12', secret: '#e67e22',
};

const cy = cytoscape({
  container: document.getElementById('cy'),
  style: [
    {
      selector: 'node',
      style: {
        'background-color': '#777',
        'label': 'data(label)',
        'color': '#fff',
        'font-size': '11px',
        'text-valign': 'center',
        'text-halign': 'center',
        'text-wrap': 'wrap',
        'width': '110px',
        'height': '44px',
        'shape': 'round-rectangle',
      },
    },
    ...Object.entries(KIND_COLORS).map(([cls, color]) => ({
      selector: `.${cls}`,
      style: { 'background-color': color } as cytoscape.Css.Node,
    })),
    {
      selector: '.broken',
      style: { 'border-color': '#e74c3c', 'border-width': 3 } as cytoscape.Css.Node,
    },
    {
      selector: '.ghost',
      style: { 'background-color': '#444', 'border-color': '#e74c3c', 'border-width': 2, 'opacity': 0.6 } as cytoscape.Css.Node,
    },
    {
      selector: 'edge',
      style: {
        'width': 2,
        'line-color': '#555',
        'target-arrow-color': '#555',
        'target-arrow-shape': 'triangle',
        'curve-style': 'bezier',
      },
    },
    {
      selector: 'edge.unresolved',
      style: {
        'line-color': '#e74c3c',
        'target-arrow-color': '#e74c3c',
        'line-style': 'dashed',
      },
    },
  ],
  layout: { name: 'preset' },
});

cy.on('tap', 'node:not(.ghost)', evt => {
  const { sourceFile } = evt.target.data() as { sourceFile?: string };
  if (sourceFile) vscode.postMessage({ type: 'openFile', sourceFile });
});

window.addEventListener('message', event => {
  const msg = event.data as { type: string; nodes?: GraphNode[]; edges?: GraphEdge[]; message?: string };

  if (msg.type === 'error') {
    const el = document.getElementById('error');
    if (el) { el.textContent = msg.message ?? 'Unknown error'; el.style.display = 'block'; }
    return;
  }

  if (msg.type !== 'update' || !msg.nodes) return;

  const nodes = msg.nodes;
  const edgeList = msg.edges ?? [];

  const brokenSources = new Set(edgeList.filter(e => !e.resolved).map(e => e.source));

  // Collect ghost nodes for unresolved edge targets not in the node list
  const existingIds = new Set(nodes.map(n => n.id));
  const ghosts = new Map<string, GraphNode>();
  for (const e of edgeList) {
    if (!e.resolved && !existingIds.has(e.target) && !ghosts.has(e.target)) {
      const [namespace = '', kind = '?', name = e.target] = e.target.split('/');
      ghosts.set(e.target, { id: e.target, kind, name, namespace, sourceFile: '' });
    }
  }

  const nodeEls: cytoscape.ElementDefinition[] = [
    ...nodes.map(n => ({
      data: { ...n, label: `${n.kind}\n${n.name}` },
      classes: [n.kind.toLowerCase(), brokenSources.has(n.id) ? 'broken' : ''].filter(Boolean).join(' '),
    })),
    ...[...ghosts.values()].map(n => ({
      data: { ...n, label: `${n.kind}\n${n.name}` },
      classes: `${n.kind.toLowerCase()} ghost`,
    })),
  ];

  const edgeEls: cytoscape.ElementDefinition[] = edgeList.map(e => ({
    data: { id: `${e.source}-->${e.target}`, source: e.source, target: e.target },
    classes: e.resolved ? '' : 'unresolved',
  }));

  const emptyEl = document.getElementById('empty');
  if (emptyEl) emptyEl.style.display = nodeEls.length === 0 ? 'block' : 'none';

  cy.elements().remove();
  cy.add([...nodeEls, ...edgeEls]);
  cy.layout({ name: 'breadthfirst', directed: true, padding: 24 } as cytoscape.LayoutOptions).run();
});
