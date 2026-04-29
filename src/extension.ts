import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { loadManifests } from './parser';
import { buildGraph } from './graph';

let panel: vscode.WebviewPanel | undefined;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('kube-graph.showGraph', () => showGraph(context))
  );

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{yaml,yml}');
  const onFileChange = () => {
    if (!panel) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => updatePanel(context), 300);
  };
  watcher.onDidChange(onFileChange, null, context.subscriptions);
  watcher.onDidCreate(onFileChange, null, context.subscriptions);
  watcher.onDidDelete(onFileChange, null, context.subscriptions);
  context.subscriptions.push(watcher);
}

async function showGraph(context: vscode.ExtensionContext) {
  if (panel) {
    panel.reveal();
    await updatePanel(context);
    return;
  }

  panel = vscode.window.createWebviewPanel(
    'kubeGraph',
    'Kubernetes Graph',
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist')],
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
    panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview.js'))
  );

  await updatePanel(context);
}

async function updatePanel(context: vscode.ExtensionContext) {
  if (!panel) return;

  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) {
    vscode.window.showErrorMessage('kube-graph: No workspace folder open.');
    return;
  }

  try {
    const resources = await loadManifests(folders.map(f => f.uri.fsPath));
    const graph = buildGraph(resources);
    panel.webview.postMessage({ type: 'update', ...graph });
  } catch (err) {
    panel.webview.postMessage({ type: 'error', message: String(err) });
  }
}

function buildHtml(webview: vscode.Webview, scriptUri: vscode.Uri): string {
  const nonce = randomBytes(16).toString('hex');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'nonce-${nonce}'; style-src 'unsafe-inline';">
  <style>
    body, html { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #1e1e1e; color: #ccc; font-family: sans-serif; }
    #cy { width: 100%; height: 100%; }
    #empty { display: none; position: absolute; top: 50%; left: 50%; transform: translate(-50%,-50%); font-size: 14px; }
    #error { display: none; position: absolute; top: 8px; left: 8px; color: #e74c3c; font-size: 12px; }
  </style>
</head>
<body>
  <div id="cy"></div>
  <div id="empty">No Kubernetes manifests found in workspace.</div>
  <div id="error"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

export function deactivate() {
  clearTimeout(debounceTimer);
}
