import cytoscape from 'cytoscape';
import elk from 'cytoscape-elk';
cytoscape.use(elk);

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };

// Layer order: route/ingress → service → workload → persistency
const KIND_RANK: Record<string, number> = {
  Route: 0, Ingress: 0,
  Service: 1,
  Deployment: 2, StatefulSet: 2, DaemonSet: 2,
  ConfigMap: 3, Secret: 3, PersistentVolumeClaim: 3,
};
const vscode = acquireVsCodeApi();

interface GraphNode { id: string; kind: string; name: string; namespace: string; sourceFile: string; }
interface GraphEdge { source: string; target: string; resolved: boolean; reason?: string; }

const KIND_COLORS: Record<string, string> = {
  ingress: '#3498db', route: '#3498db',
  service: '#2ecc71',
  deployment: '#9b59b6', statefulset: '#9b59b6', daemonset: '#9b59b6',
  configmap: '#f39c12', secret: '#e67e22', persistentvolumeclaim: '#1abc9c',
};


const cy = cytoscape({
  container: document.getElementById('cy'),
  style: [
    {
      selector: ':parent',
      style: {
        'background-color': '#2a2a2a' as unknown as string,
        'background-opacity': 0.5,
        'border-color': '#555',
        'border-width': 1,
        'label': 'data(label)',
        'text-valign': 'top',
        'text-halign': 'center',
        'color': '#999',
        'font-size': '11px',
        'padding': '20px',
      },
    },
    {
      selector: 'node:childless',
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

cy.on('tap', 'node:childless:not(.ghost)', (evt: cytoscape.EventObject) => {
  const { sourceFile } = evt.target.data() as { sourceFile?: string };
  if (sourceFile) vscode.postMessage({ type: 'openFile', sourceFile });
});

document.getElementById('filter-text')!.addEventListener('input', render);

let allNodes: GraphNode[] = [];
let allEdges: GraphEdge[] = [];
let activeNamespaces = new Set<string>();
let allNamespaces: string[] = [];
let nsSearchValue = '';
let layoutDir: 'LR' | 'TD' = 'LR';

const orientationBtn = document.getElementById('orientation-toggle') as HTMLButtonElement;
orientationBtn.addEventListener('click', () => {
  layoutDir = layoutDir === 'LR' ? 'TD' : 'LR';
  orientationBtn.textContent = layoutDir;
  runLayout();
});

// Namespace dropdown — wire up once at module load
const nsToggle = document.getElementById('ns-toggle') as HTMLButtonElement;
const nsPanel = document.getElementById('ns-panel')!;
const nsPanelSearch = document.getElementById('ns-panel-search') as HTMLInputElement;
const nsList = document.getElementById('ns-list')!;

nsToggle.addEventListener('click', e => {
  e.stopPropagation();
  const isOpen = nsPanel.classList.toggle('open');
  if (isOpen) nsPanelSearch.focus();
});

document.addEventListener('click', e => {
  if (!document.getElementById('ns-wrapper')!.contains(e.target as Node))
    nsPanel.classList.remove('open');
});

nsPanelSearch.addEventListener('input', () => {
  nsSearchValue = nsPanelSearch.value.toLowerCase();
  rebuildNsList();
});

nsPanelSearch.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.key !== 'Enter') return;
  const filtered = nsSearchValue
    ? allNamespaces.filter(ns => ns.toLowerCase().includes(nsSearchValue))
    : allNamespaces;
  if (filtered.length !== 1) return;
  const ns = filtered[0];
  if (activeNamespaces.has(ns)) {
    activeNamespaces.delete(ns);
    if (activeNamespaces.size === 0) allNamespaces.forEach(n => activeNamespaces.add(n));
  } else {
    activeNamespaces.add(ns);
  }
  updateNsToggleText();
  rebuildNsList();
  render();
});

function rebuildNsList() {
  nsList.innerHTML = '';
  const filtered = nsSearchValue
    ? allNamespaces.filter(ns => ns.toLowerCase().includes(nsSearchValue))
    : allNamespaces;

  // Select-all row
  const allLabel = document.createElement('label');
  allLabel.className = 'ns-all';
  const allCb = document.createElement('input');
  allCb.type = 'checkbox';
  const activeCount = filtered.filter(ns => activeNamespaces.has(ns)).length;
  allCb.checked = activeCount === filtered.length && filtered.length > 0;
  allCb.indeterminate = activeCount > 0 && activeCount < filtered.length;
  allCb.addEventListener('change', () => {
    if (allCb.checked) {
      filtered.forEach(ns => activeNamespaces.add(ns));
    } else {
      filtered.forEach(ns => activeNamespaces.delete(ns));
      if (activeNamespaces.size === 0) allNamespaces.forEach(ns => activeNamespaces.add(ns));
    }
    updateNsToggleText();
    rebuildNsList();
    render();
  });
  allLabel.append(allCb, document.createTextNode(' All'));
  nsList.appendChild(allLabel);

  for (const ns of filtered) {
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = activeNamespaces.has(ns);
    cb.addEventListener('change', () => {
      if (cb.checked) activeNamespaces.add(ns);
      else {
        activeNamespaces.delete(ns);
        if (activeNamespaces.size === 0) allNamespaces.forEach(n => activeNamespaces.add(n));
      }
      updateNsToggleText();
      rebuildNsList();
      render();
    });
    label.append(cb, document.createTextNode(` ${ns}`));
    nsList.appendChild(label);
  }
}

function updateNsToggleText() {
  const active = allNamespaces.filter(ns => activeNamespaces.has(ns));
  nsToggle.textContent = active.length === allNamespaces.length
    ? 'All namespaces ▾'
    : `${active.length}/${allNamespaces.length} ns ▾`;
}

// Seed childless node positions from KIND_RANK so ELK's INTERACTIVE layering
// assigns each kind to the correct layer regardless of connectivity.
function runLayout() {
  cy.nodes('node:childless').forEach((n: cytoscape.NodeSingular) => {
    const rank = KIND_RANK[n.data('kind') as string] ?? 5;
    n.position(layoutDir === 'LR'
      ? { x: (rank + 1) * 200, y: 100 }
      : { x: 100, y: (rank + 1) * 200 }
    );
  });

  cy.layout({
    name: 'elk',
    elk: {
      algorithm: 'layered',
      'elk.direction': layoutDir === 'LR' ? 'RIGHT' : 'DOWN',
      'elk.layered.layering.strategy': 'INTERACTIVE',
      'elk.layered.spacing.nodeNodeBetweenLayers': 80,
      'elk.spacing.nodeNode': 40,
    },
    fit: true,
    padding: 30,
    animate: false,
  } as cytoscape.LayoutOptions).run();
}

function render() {
  const text = ((document.getElementById('filter-text') as HTMLInputElement).value).toLowerCase().trim();

  const visibleNodes = allNodes.filter(n => {
    if (!activeNamespaces.has(n.namespace)) return false;
    if (text && !n.name.toLowerCase().includes(text) && !n.kind.toLowerCase().includes(text)) return false;
    return true;
  });

  const visibleIds = new Set(visibleNodes.map(n => n.id));
  const brokenSources = new Set(allEdges.filter(e => !e.resolved).map(e => e.source));
  const visibleEdges = allEdges.filter(e => visibleIds.has(e.source));

  const ghostMap = new Map<string, { ns: string; kind: string; name: string }>();
  for (const e of visibleEdges) {
    if (!e.resolved && !visibleIds.has(e.target) && !ghostMap.has(e.target)) {
      const [ns = '', kind = '?', name = e.target] = e.target.split('/');
      ghostMap.set(e.target, { ns, kind, name });
    }
  }

  const namespaces = new Set(visibleNodes.map(n => n.namespace));
  for (const [, g] of ghostMap) namespaces.add(g.ns);

  const nsEls: cytoscape.ElementDefinition[] = [...namespaces].map(ns => ({
    data: { id: `ns/${ns}`, label: ns },
  }));

  const nodeEls: cytoscape.ElementDefinition[] = [
    ...visibleNodes.map(n => ({
      data: { ...n, label: `${n.kind}\n${n.name}`, parent: `ns/${n.namespace}` },
      classes: [n.kind.toLowerCase(), brokenSources.has(n.id) ? 'broken' : ''].filter(Boolean).join(' '),
    })),
    ...[...ghostMap.entries()].map(([id, g]) => ({
      data: { id, label: `${g.kind}\n${g.name}`, sourceFile: '', ...(namespaces.has(g.ns) ? { parent: `ns/${g.ns}` } : {}) },
      classes: `${g.kind.toLowerCase()} ghost`,
    })),
  ];

  const edgeEls: cytoscape.ElementDefinition[] = visibleEdges.map(e => ({
    data: { id: `${e.source}-->${e.target}`, source: e.source, target: e.target },
    classes: e.resolved ? '' : 'unresolved',
  }));

  const emptyEl = document.getElementById('empty');
  if (emptyEl) emptyEl.style.display = nodeEls.length === 0 ? 'block' : 'none';

  cy.elements().remove();
  cy.add([...nsEls, ...nodeEls, ...edgeEls]);
  runLayout();
}

function updateNamespaceFilters(namespaces: string[]) {
  const prev = new Set(activeNamespaces);
  activeNamespaces = new Set(namespaces);
  for (const ns of namespaces) {
    if (prev.size > 0 && !prev.has(ns)) activeNamespaces.delete(ns);
  }
  allNamespaces = namespaces;
  rebuildNsList();
  updateNsToggleText();
}

window.addEventListener('message', event => {
  const msg = event.data as { type: string; nodes?: GraphNode[]; edges?: GraphEdge[]; message?: string; scanFolder?: string };

  if (msg.type === 'error') {
    const el = document.getElementById('error');
    if (el) { el.textContent = msg.message ?? 'Unknown error'; el.style.display = 'block'; }
    return;
  }

  if (msg.type !== 'update' || !msg.nodes) return;

  const errorEl = document.getElementById('error');
  if (errorEl) errorEl.style.display = 'none';

  if (msg.scanFolder) {
    const folderEl = document.getElementById('current-folder');
    if (folderEl) {
      const parts = msg.scanFolder.split('/');
      folderEl.textContent = parts.slice(-2).join('/');
      folderEl.title = msg.scanFolder;
    }
  }

  allNodes = msg.nodes;
  allEdges = msg.edges ?? [];

  const namespaces = [...new Set(allNodes.map(n => n.namespace))].sort();
  updateNamespaceFilters(namespaces);
  render();
});
