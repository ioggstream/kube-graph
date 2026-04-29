# kube-graph — Kubernetes Manifest Visualizer

A VS Code extension that parses Kubernetes YAML manifests and renders an
interactive relationship graph in a Webview panel.

---

## Goal

Given one or more YAML files in the workspace, the extension builds a directed
graph where **nodes** are Kubernetes resources and **edges** are the logical
connections between them (selector matches, ingress backends, volume mounts,
etc.). The graph highlights broken connections so engineers can detect
misconfigured manifests before applying them to a cluster.

---

## Tech Stack

| Layer | Choice |
| --- | --- |
| Language | TypeScript |
| Package manager | `pnpm` |
| Build | `esbuild` (commands inlined in `package.json`) |
| Container build | Docker (single-stage: test → package) |
| YAML parsing | `js-yaml` |
| Graph rendering | [Cytoscape.js](https://js.cytoscape.org/) + `cytoscape-dagre` layout |
| Tests | `vitest` |

---

## Project Layout

```text
kube-graph/
├── Dockerfile
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
├── src/
│   ├── extension.ts   # activate(), file watcher, panel lifecycle
│   ├── parser.ts      # loadManifests() → KubeResource[]
│   ├── graph.ts       # buildGraph() → { nodes, edges }
│   └── webview/
│       ├── index.html
│       └── main.ts    # cytoscape setup + message handling
└── test/
    ├── parser.test.ts
    ├── graph.test.ts
    └── fixtures/      # sample YAML manifests
```

---

## Extension Entry Point

One command: `kube-graph.showGraph` (**Show Kubernetes Graph**).

- Opens (or focuses) the Webview panel and sends the current graph.
- Activates only on `onCommand:kube-graph.showGraph`.
- On activation, registers a `FileSystemWatcher` for `**/*.{yaml,yml}`.
  Any change triggers a debounced re-parse (300 ms) and pushes an updated
  graph to the open panel.

---

## Supported Resource Kinds

Unknown kinds are ignored silently.

| Kind | Fields read |
| --- | --- |
| `Ingress` | `spec.rules[].http.paths[].backend.service.name` |
| `Route` (OpenShift) | `spec.to.name` |
| `Service` | `metadata.name`, `metadata.namespace`, `spec.selector` |
| `Deployment` / `StatefulSet` / `DaemonSet` | `metadata.name`, `metadata.namespace`, `spec.template.metadata.labels`, `spec.template.spec.volumes` |
| `ConfigMap` / `Secret` | `metadata.name`, `metadata.namespace` |

---

## Relationship Rules

**Ingress/Route → Service** — backend or `spec.to.name` matches a Service name
in the same namespace.

**Service → Workload** — every key/value in `spec.selector` appears in the
workload's `spec.template.metadata.labels`.

**Workload → ConfigMap/Secret** — volume entry has `configMap.name` or
`secret.secretName` matching a resource in the same namespace.

An edge whose target is not found in the parsed resources is marked
`resolved: false` and rendered red.

---

## Data Shapes

```typescript
interface KubeResource {
  kind: string;
  name: string;
  namespace: string;
  sourceFile: string;  // absolute path — used to open the file on node click
  raw: Record<string, unknown>;
}

interface GraphNode {
  id: string;   // "<namespace>/<kind>/<name>"
  kind: string;
  name: string;
  namespace: string;
  sourceFile: string;
}

interface GraphEdge {
  source: string;
  target: string;
  resolved: boolean;
  reason?: string;   // set when resolved is false
}
```

`buildGraph(resources)` returns `{ nodes: GraphNode[], edges: GraphEdge[] }`.
Broken-edge detection is the last step inside `buildGraph` — no separate module.

---

## Webview Communication

```typescript
// extension → webview
{ type: 'update'; nodes: GraphNode[]; edges: GraphEdge[] }

// webview → extension
{ type: 'openFile'; nodeId: string }
```

The extension sends `update` immediately after creating the panel and after
every debounced re-parse. On `openFile` it calls
`vscode.workspace.openTextDocument(node.sourceFile)`.

---

## Cytoscape Styles

Layout: `dagre`, `rankDir: 'TB'`.

| Kind | Node colour |
| --- | --- |
| Ingress / Route | `#3498db` |
| Service | `#2ecc71` |
| Deployment / StatefulSet / DaemonSet | `#9b59b6` |
| ConfigMap / Secret | `#f39c12` |

Unresolved edges: `line-color: #e74c3c`. Source node of a broken edge gets
`border-color: #e74c3c`, `border-width: 3`.

---

## Build & Test

### Local

```bash
pnpm install
pnpm run compile   # esbuild extension + webview
pnpm test          # vitest
```

### Docker

```bash
# produces kube-graph-*.vsix in ./dist
docker build -t kube-graph-build .
docker run --rm -v "$PWD/dist:/out" kube-graph-build
```

The Dockerfile runs `pnpm test` then `vsce package --out /out` in a single
`node:20-alpine` stage. Build fails if tests fail.

---

## v0 Acceptance Criteria

1. `Show Kubernetes Graph` opens a Webview panel with a rendered graph.
2. All resource types in `test/fixtures/` appear as nodes with correct edges.
3. Broken edges are red; healthy edges are grey/black.
4. Clicking a node opens its source YAML file.
5. Editing a YAML file refreshes the graph within ~500 ms.
6. `pnpm test` passes.
