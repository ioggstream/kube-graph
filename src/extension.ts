import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { loadManifests } from './parser';
import { buildGraph } from './graph';

let panel: vscode.WebviewPanel | undefined;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let scanFolder: string | undefined;

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('kube-graph.showGraph', () => showGraph(context)),
    vscode.commands.registerCommand('kube-graph.selectFolder', (uri?: vscode.Uri) => selectFolder(context, uri)),
  );

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{yaml,yml}');
  const onFileChange = () => {
    if (!panel) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => updatePanel(), 300);
  };
  watcher.onDidChange(onFileChange, null, context.subscriptions);
  watcher.onDidCreate(onFileChange, null, context.subscriptions);
  watcher.onDidDelete(onFileChange, null, context.subscriptions);
  context.subscriptions.push(watcher);
}

async function selectFolder(context: vscode.ExtensionContext, uri?: vscode.Uri) {
  if (!uri) return;
  scanFolder = uri.fsPath;
  if (!panel) await showGraph(context);
  else await updatePanel();
}

async function showGraph(context: vscode.ExtensionContext) {
  if (panel) {
    panel.reveal();
    await updatePanel();
    return;
  }

  panel = vscode.window.createWebviewPanel(
    'kubeGraph',
    'Kubernetes Graph',
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(context.extensionUri, 'dist'),
        vscode.Uri.joinPath(context.extensionUri, 'resources', 'icons'),
      ],
    }
  );

  panel.onDidDispose(() => { panel = undefined; });

  panel.webview.onDidReceiveMessage(async (msg: { type: string; sourceFile?: string }) => {
    if (msg.type === 'openFile' && msg.sourceFile) {
      const doc = await vscode.workspace.openTextDocument(msg.sourceFile);
      vscode.window.showTextDocument(doc);
    }
  });

  panel.webview.html = buildHtml(
    panel.webview,
    panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview.js')),
    context.extensionUri
  );

  await updatePanel();
}

async function updatePanel() {
  if (!panel) return;

  const folders = scanFolder
    ? [scanFolder]
    : vscode.workspace.workspaceFolders?.map((f: vscode.WorkspaceFolder) => f.uri.fsPath) ?? [];

  if (!folders.length) {
    vscode.window.showErrorMessage('kube-graph: No folder selected.');
    return;
  }

  try {
    const resources = await loadManifests(folders);
    const graph = buildGraph(resources);
    panel.webview.postMessage({ type: 'update', ...graph, scanFolder: folders[0] });
  } catch (err) {
    panel.webview.postMessage({ type: 'error', message: String(err) });
  }
}

function buildHtml(webview: vscode.Webview, scriptUri: vscode.Uri, extensionUri: vscode.Uri): string {
  const nonce = randomBytes(16).toString('hex');
  const iconUri = (name: string) =>
    webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'resources', 'icons', `${name}.svg`)).toString();
  const iconUris = {
    ingress: iconUri('ing'), route: iconUri('ing'),
    service: iconUri('svc'),
    deployment: iconUri('deploy'),
    statefulset: iconUri('sts'),
    daemonset: iconUri('ds'),
    configmap: iconUri('cm'),
    secret: iconUri('secret'),
    persistentvolumeclaim: iconUri('pvc'),
  };
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src ${webview.cspSource};">
  <style>
    body, html { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #1e1e1e; color: #ccc; font-family: sans-serif; }
    #toolbar { position: absolute; top: 0; left: 0; right: 0; padding: 5px 8px; background: #252526; display: flex; align-items: center; gap: 6px; z-index: 10; border-bottom: 1px solid #3c3c3c; font-size: 12px; }
    #toolbar button { background: #3c3c3c; color: #ccc; border: 1px solid #555; padding: 2px 8px; cursor: pointer; font-size: 11px; border-radius: 2px; }
    #toolbar button:hover { background: #4c4c4c; }
    #toolbar input[type=text] { background: #3c3c3c; color: #ccc; border: 1px solid #555; padding: 3px 6px; font-size: 11px; outline: none; border-radius: 2px; width: 180px; }
    #current-folder { color: #888; font-size: 11px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #ns-wrapper { position: relative; display: inline-block; }
    #ns-toggle { background: #3c3c3c; color: #ccc; border: 1px solid #555; padding: 2px 10px; cursor: pointer; font-size: 11px; border-radius: 2px; white-space: nowrap; }
    #ns-toggle:hover { background: #4c4c4c; }
    #ns-panel { display: none; position: absolute; top: calc(100% + 3px); right: 0; min-width: 180px; background: #252526; border: 1px solid #555; border-radius: 2px; box-shadow: 0 4px 12px rgba(0,0,0,.5); z-index: 20; }
    #ns-panel.open { display: block; }
    #ns-panel-search { display: block; width: 100%; box-sizing: border-box; background: #1e1e1e; color: #ccc; border: none; border-bottom: 1px solid #3c3c3c; padding: 5px 8px; font-size: 11px; outline: none; }
    #ns-list { max-height: 220px; overflow-y: auto; padding: 4px 0; }
    #ns-list label { display: flex; align-items: center; gap: 6px; padding: 3px 10px; cursor: pointer; font-size: 11px; user-select: none; white-space: nowrap; }
    #ns-list label:hover { background: #2d2d30; }
    #ns-list .ns-all { border-bottom: 1px solid #3c3c3c; margin-bottom: 2px; padding-bottom: 5px; }
    #cy { position: absolute; top: 38px; left: 0; right: 0; bottom: 0; }
    #empty { display: none; position: absolute; top: 50%; left: 50%; transform: translate(-50%,-50%); font-size: 14px; }
    #error { display: none; position: absolute; top: 46px; left: 8px; color: #e74c3c; font-size: 12px; }
  </style>
</head>
<body>
  <div id="toolbar">
    <span id="current-folder"></span>
    <span style="flex:1"></span>
    <input id="filter-text" type="text" placeholder="Filter by name or kind…">
    <button id="orientation-toggle">LR</button>
    <div id="ns-wrapper">
      <button id="ns-toggle">Namespaces ▾</button>
      <div id="ns-panel">
        <input id="ns-panel-search" type="text" placeholder="Filter…">
        <div id="ns-list"></div>
      </div>
    </div>
  </div>
  <div id="cy"></div>
  <div id="empty">No Kubernetes manifests found.</div>
  <div id="error"></div>
  <script nonce="${nonce}">window.ICON_URIS=${JSON.stringify(iconUris)};</script>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

export function deactivate() {
  clearTimeout(debounceTimer);
}
