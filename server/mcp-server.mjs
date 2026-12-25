import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PetStateEngine, VALID_MOODS } from './state-engine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PLUGIN_ROOT = path.resolve(__dirname, '..');
const IS_WINDOWS = process.platform === 'win32';

function parseArgs(argv) {
  const opts = {
    dataDir: process.env.PLUGIN_DATA || path.join(DEFAULT_PLUGIN_ROOT, '.data'),
    pluginRoot: process.env.PLUGIN_ROOT || DEFAULT_PLUGIN_ROOT,
    noOverlay: false,
  };
  for (const arg of argv) {
    if (arg.startsWith('--data-dir=')) opts.dataDir = arg.slice('--data-dir='.length);
    else if (arg.startsWith('--plugin-root=')) opts.pluginRoot = arg.slice('--plugin-root='.length);
    else if (arg === '--no-overlay') opts.noOverlay = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const spritesPath = path.join(opts.pluginRoot, 'shared', 'pet-sprites.json');
const defaultHtmlPath = fs.existsSync(path.join(opts.pluginRoot, 'ui', 'panel.html'))
  ? path.join(opts.pluginRoot, 'ui', 'panel.html')
  : path.join(opts.pluginRoot, 'dist', 'panel.html');
const overlayExePath = fs.existsSync(path.join(opts.pluginRoot, 'bin', 'pet-overlay.exe'))
  ? path.join(opts.pluginRoot, 'bin', 'pet-overlay.exe')
  : path.join(opts.pluginRoot, 'dist', 'bin', 'pet-overlay.exe');

const spritesData = JSON.parse(fs.readFileSync(spritesPath, 'utf8'));
const bridgeFilePath = path.join(opts.dataDir, 'bridge.json');

const sseClients = new Set();
let bridgePort = 48765;
const bridgeToken = crypto.randomBytes(32).toString('hex');
let bridgeRole = 'starting'; // 'starting' | 'primary' | 'secondary'
let primaryBridge = null;
let promotionPromise = null;
let overlayChild = null;
let shuttingDown = false;

function sendSseEvent(res, eventName, dataObj) {
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(dataObj)}\n\n`);
}

function broadcastState(snapshot) {
  for (const client of sseClients) {
    try {
      sendSseEvent(client, 'state', snapshot);
    } catch {
      sseClients.delete(client);
    }
  }
}

const engine = new PetStateEngine({
  dataDir: opts.dataDir,
  spritesData,
  onChange: broadcastState,
});

function spawnOverlayIfNeeded() {
  if (!IS_WINDOWS || opts.noOverlay || shuttingDown) return;
  if (!engine.state.overlayEnabled) return;
  if (sseClients.size > 0) return;
  if (!fs.existsSync(overlayExePath)) return;
  if (overlayChild && !overlayChild.killed) return;

  try {
    const child = spawn(
      overlayExePath,
      ['--port', String(bridgePort), '--sprites', spritesPath],
      {
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          PLUGIN_DATA: opts.dataDir,
          ANTIGRAVITY_PET_TOKEN: bridgeToken,
        },
      },
    );
    overlayChild = child;
    child.unref();
    child.on('exit', () => {
      if (overlayChild === child) overlayChild = null;
    });
  } catch (err) {
    process.stderr.write(`[antigravity-pet] Could not launch overlay: ${err?.message || err}\n`);
  }
}

function stopOverlayClients() {
  for (const client of sseClients) {
    try {
      sendSseEvent(client, 'shutdown', { reason: 'disabled_or_exit' });
      client.end();
    } catch {
      // ignore
    }
  }
  sseClients.clear();
  engine.setOverlayConnected(false);

  if (overlayChild && !overlayChild.killed) {
    const childRef = overlayChild;
    setTimeout(() => {
      try {
        process.kill(childRef.pid);
      } catch {
        // already exited
      }
    }, 500);
  }
}

function syncOverlayState() {
  if (engine.state.overlayEnabled) {
    spawnOverlayIfNeeded();
  } else {
    stopOverlayClients();
  }
}

function readJsonBody(req, maxBytes = 262144) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function writeJsonResponse(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function isAuthorizedRequest(req) {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return false;
  const provided = Buffer.from(auth.slice('Bearer '.length).trim(), 'utf8');
  const expected = Buffer.from(bridgeToken, 'utf8');
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

const httpServer = http.createServer(async (req, res) => {
  if (req.headers.origin !== undefined) {
    return writeJsonResponse(res, 403, { ok: false, error: 'forbidden_origin' });
  }
  if (!isAuthorizedRequest(req)) {
    return writeJsonResponse(res, 401, { ok: false, error: 'unauthorized' });
  }

  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/health') {
    return writeJsonResponse(res, 200, {
      ok: true,
      port: bridgePort,
      pid: process.pid,
      overlayConnected: sseClients.size > 0,
    });
  }

  if (req.method === 'GET' && urlPath === '/state') {
    return writeJsonResponse(res, 200, engine.getSnapshot());
  }

  if (req.method === 'GET' && urlPath === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    sseClients.add(res);
    engine.setOverlayConnected(sseClients.size > 0);
    sendSseEvent(res, 'state', engine.getSnapshot());

    req.on('close', () => {
      sseClients.delete(res);
      engine.setOverlayConnected(sseClients.size > 0);
    });
    return;
  }

  if (req.method === 'POST' && urlPath === '/event') {
    try {
      const payload = await readJsonBody(req);
      const snapshot = engine.applyHookEvent(payload);
      return writeJsonResponse(res, 200, { ok: true, state: snapshot });
    } catch {
      return writeJsonResponse(res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (req.method === 'POST' && urlPath === '/say') {
    try {
      const payload = await readJsonBody(req);
      const snapshot = engine.say(payload?.text || '', payload?.mood || null, payload?.durationMs || 5000);
      return writeJsonResponse(res, 200, { ok: true, state: snapshot });
    } catch {
      return writeJsonResponse(res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (req.method === 'POST' && urlPath === '/react') {
    try {
      const payload = await readJsonBody(req);
      const snapshot = engine.react(payload?.mood || 'happy', payload?.text || '', payload?.durationMs || 5000);
      return writeJsonResponse(res, 200, { ok: true, state: snapshot });
    } catch {
      return writeJsonResponse(res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  if (req.method === 'POST' && urlPath === '/interact') {
    try {
      const payload = await readJsonBody(req);
      const action = String(payload?.action || '');
      if (action === 'overlay_closed') {
        engine.state.overlayEnabled = false;
        const snapshot = engine.commit({ persistImmediate: true });
        stopOverlayClients();
        return writeJsonResponse(res, 200, { ok: true, state: snapshot });
      }
      const { snapshot, overlayChanged } = engine.applyAction(action, payload);
      if (overlayChanged) syncOverlayState();
      return writeJsonResponse(res, 200, { ok: true, state: snapshot });
    } catch {
      return writeJsonResponse(res, 400, { ok: false, error: 'invalid_json' });
    }
  }

  return writeJsonResponse(res, 404, { ok: false, error: 'not_found' });
});

function readBridgeFile() {
  try {
    if (!fs.existsSync(bridgeFilePath)) return null;
    const raw = JSON.parse(fs.readFileSync(bridgeFilePath, 'utf8'));
    return raw && typeof raw === 'object' ? raw : null;
  } catch {
    return null;
  }
}

function bridgeRequest(cfg, method, urlPath, bodyObj = null, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    const bodyStr = bodyObj === null ? null : JSON.stringify(bodyObj);
    const headers = {
      Authorization: `Bearer ${cfg.token}`,
    };
    if (bodyStr !== null) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = Buffer.byteLength(bodyStr, 'utf8');
    }
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(cfg.port),
        path: urlPath,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (!text) return done(null, { status: res.statusCode || 0, data: null });
          try {
            done(null, { status: res.statusCode || 0, data: JSON.parse(text) });
          } catch (err) {
            done(err);
          }
        });
        res.on('error', (err) => {
          err.isNetworkError = true;
          done(err);
        });
      },
    );
    req.setTimeout(timeoutMs, () => {
      const err = new Error('Bridge request timed out');
      err.code = 'ETIMEDOUT';
      err.isNetworkError = true;
      req.destroy(err);
      done(err);
    });
    req.on('error', (err) => {
      err.isNetworkError = true;
      done(err);
    });
    if (bodyStr !== null) req.write(bodyStr);
    req.end();
  });
}

async function probeBridgeHealth(cfg) {
  if (!cfg || !cfg.port || !cfg.token) return null;
  try {
    const res = await bridgeRequest(cfg, 'GET', '/health', null, 450);
    return res.status === 200 && res.data?.ok === true ? res.data : null;
  } catch {
    return null;
  }
}

function writeBridgeFile(port) {
  fs.mkdirSync(opts.dataDir, { recursive: true });
  const tmp = `${bridgeFilePath}.${process.pid}.tmp`;
  fs.writeFileSync(
    tmp,
    JSON.stringify({ port, pid: process.pid, startedAt: Date.now(), token: bridgeToken }, null, 2),
    'utf8',
  );
  fs.renameSync(tmp, bridgeFilePath);
}

function removeOwnedBridgeFile() {
  try {
    if (!fs.existsSync(bridgeFilePath)) return;
    const raw = JSON.parse(fs.readFileSync(bridgeFilePath, 'utf8'));
    if (raw?.pid === process.pid) {
      fs.unlinkSync(bridgeFilePath);
    }
  } catch {
    // ignore
  }
}

async function bindAsPrimary() {
  const tryListen = (port) =>
    new Promise((resolve, reject) => {
      const onError = (err) => {
        httpServer.off('error', onError);
        reject(err);
      };
      httpServer.once('error', onError);
      httpServer.listen(port, '127.0.0.1', () => {
        httpServer.off('error', onError);
        const addr = httpServer.address();
        resolve(typeof addr === 'object' && addr ? addr.port : port);
      });
    });

  try {
    bridgePort = await tryListen(48765);
  } catch {
    bridgePort = await tryListen(0);
  }
  if (shuttingDown) {
    try {
      httpServer.close();
    } catch {
      // ignore
    }
    return;
  }
  bridgeRole = 'primary';
  primaryBridge = null;
  writeBridgeFile(bridgePort);
  if (engine.state.overlayAutoStart && engine.state.overlayEnabled) {
    spawnOverlayIfNeeded();
  }
}

function promoteOrRefreshPrimary() {
  if (promotionPromise) return promotionPromise;
  promotionPromise = (async () => {
    if (bridgeRole === 'primary') return 'primary';

    const candidate = readBridgeFile();
    if (
      candidate?.pid &&
      candidate.pid !== process.pid &&
      candidate.port &&
      candidate.token
    ) {
      const health = await probeBridgeHealth(candidate);
      if (health?.ok) {
        bridgeRole = 'secondary';
        primaryBridge = candidate;
        return 'secondary';
      }
    }

    engine.reloadFromDisk();
    await bindAsPrimary();
    return 'primary';
  })().finally(() => {
    promotionPromise = null;
  });
  return promotionPromise;
}

async function forwardToPrimary(method, urlPath, bodyObj = null) {
  if (bridgeRole !== 'secondary' || !primaryBridge) {
    return { forwarded: false, data: null };
  }
  try {
    const res = await bridgeRequest(primaryBridge, method, urlPath, bodyObj, 2000);
    if (res.status >= 200 && res.status < 300) {
      return { forwarded: true, data: res.data };
    }
    if (res.status !== 401) {
      throw new Error(res.data?.error || `Primary bridge returned HTTP ${res.status}`);
    }
  } catch (err) {
    if (!err?.isNetworkError) throw err;
  }

  const role = await promoteOrRefreshPrimary();
  if (role === 'secondary' && primaryBridge) {
    const retry = await bridgeRequest(primaryBridge, method, urlPath, bodyObj, 2000);
    if (retry.status >= 200 && retry.status < 300) {
      return { forwarded: true, data: retry.data };
    }
    throw new Error(retry.data?.error || `Primary bridge returned HTTP ${retry.status}`);
  }
  return { forwarded: false, data: null };
}

async function startBridge() {
  const existing = readBridgeFile();
  if (
    existing?.pid &&
    existing.pid !== process.pid &&
    existing.port &&
    existing.token
  ) {
    const health = await probeBridgeHealth(existing);
    if (health?.ok) {
      bridgeRole = 'secondary';
      primaryBridge = existing;
      return;
    }
  }
  await bindAsPrimary();
}

// --- MCP JSON-RPC 2.0 over stdio ---

const APP_URI = 'ui://antigravity-pet/panel.html';

const TOOLS = [
  {
    name: 'pet_open_panel',
    title: 'Antigravity Pet',
    description: 'Open the Antigravity Pet live companion panel.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Antigravity Pet' },
          { type: 'global', title: 'Antigravity Pet' },
        ],
      },
    },
  },
  {
    name: 'pet_say',
    title: 'Pet Say',
    description: 'Make Antigravity Pet display a short speech bubble message.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Short message to show in speech bubble (max 140 chars).' },
        mood: { type: 'string', enum: VALID_MOODS, description: 'Optional mood expression.' },
        durationMs: { type: 'number', description: 'Optional display duration in ms (1500-15000).' },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'pet_react',
    title: 'Pet React',
    description: 'Trigger an animated mood reaction on Antigravity Pet.',
    inputSchema: {
      type: 'object',
      properties: {
        mood: { type: 'string', enum: VALID_MOODS, description: 'Animation state to display.' },
        text: { type: 'string', description: 'Optional custom speech bubble text.' },
        durationMs: { type: 'number', description: 'Optional display duration in ms.' },
      },
      required: ['mood'],
      additionalProperties: false,
    },
  },
  {
    name: 'pet_get_status',
    title: 'Get Pet Status',
    description: 'Read Antigravity Pet current character, level, XP, energy, mood, and coding stats.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'pet_app_action',
    title: 'Pet App Internal Action',
    description: 'Internal UI action tool for Antigravity Pet panel.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'get_state',
            'pet',
            'snack',
            'set_character',
            'set_palette',
            'set_accessory',
            'set_language',
            'set_muted',
            'set_overlay_enabled',
            'set_overlay_autostart',
            'set_overlay_dock_mode',
            'save_position',
            'save_offset',
            'reset_offset',
            'set_render_style',
            'set_scale',
            'clear_task_history',
          ],
        },
        character: { type: 'string' },
        palette: { type: 'string' },
        accessory: { type: 'string' },
        style: { type: 'string', enum: ['smooth', 'pixel'] },
        scale: { type: 'number' },
        language: { type: 'string' },
        muted: { type: 'boolean' },
        enabled: { type: 'boolean' },
        autoStart: { type: 'boolean' },
        mode: { type: 'string', enum: ['docked', 'standalone'] },
        x: { type: 'number' },
        y: { type: 'number' },
        dx: { type: 'number' },
        dy: { type: 'number' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
];

function writeRpc(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function sendResult(id, result) {
  writeRpc({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  writeRpc({ jsonrpc: '2.0', id, error: { code, message } });
}

function readPanelHtml() {
  const target = process.env.ANTIGRAVITY_PET_HTML || defaultHtmlPath;
  return fs.readFileSync(target, 'utf8');
}

async function handleToolCall(name, args = {}) {
  await bridgeReady;
  switch (name) {
    case 'pet_open_panel': {
      const fwd = await forwardToPrimary('GET', '/state');
      const snapshot = fwd.forwarded ? fwd.data : engine.getSnapshot();
      return {
        content: [
          {
            type: 'text',
            text: `Antigravity Pet (${snapshot.character}, Lv.${snapshot.level}, mood: ${snapshot.mood}) panel ready.`,
          },
        ],
        structuredContent: snapshot,
      };
    }
    case 'pet_say': {
      const payload = { text: args.text || '', mood: args.mood || null, durationMs: args.durationMs || 5000 };
      const fwd = await forwardToPrimary('POST', '/say', payload);
      const snapshot = fwd.forwarded
        ? (fwd.data?.state ?? fwd.data)
        : engine.say(payload.text, payload.mood, payload.durationMs);
      return {
        content: [{ type: 'text', text: `Pet says: "${snapshot.bubbleText}" (mood: ${snapshot.mood})` }],
        structuredContent: snapshot,
      };
    }
    case 'pet_react': {
      const payload = { mood: args.mood || 'happy', text: args.text || '', durationMs: args.durationMs || 5000 };
      const fwd = await forwardToPrimary('POST', '/react', payload);
      const snapshot = fwd.forwarded
        ? (fwd.data?.state ?? fwd.data)
        : engine.react(payload.mood, payload.text, payload.durationMs);
      return {
        content: [{ type: 'text', text: `Pet reacted with mood "${snapshot.mood}": ${snapshot.bubbleText}` }],
        structuredContent: snapshot,
      };
    }
    case 'pet_get_status': {
      const fwd = await forwardToPrimary('GET', '/state');
      const snapshot = fwd.forwarded ? fwd.data : engine.getSnapshot();
      const tracker = snapshot.taskTracker || {};
      const taskSummary = tracker.active
        ? `Active task: "${tracker.currentFocus || tracker.goal || 'working'}"`
        : tracker.lastCompleted
          ? `Last completed: "${tracker.lastCompleted}"`
          : 'Idle';
      return {
        content: [
          {
            type: 'text',
            text: `Character: ${snapshot.character}, Style: ${snapshot.renderStyle}, Scale: ${Math.round((snapshot.petScale || 1) * 100)}%, Level: ${snapshot.level} (${snapshot.xp}/${snapshot.xpToNext} XP), Energy: ${snapshot.energy}%, Mood: ${snapshot.mood}, ${taskSummary}, Overlay: ${snapshot.overlayConnected ? 'connected' : 'off'}.`,
          },
        ],
        structuredContent: snapshot,
      };
    }
    case 'pet_app_action': {
      const fwd = await forwardToPrimary('POST', '/interact', args);
      let snapshot;
      if (fwd.forwarded) {
        snapshot = fwd.data?.state ?? fwd.data;
      } else {
        const applied = engine.applyAction(args.action, args);
        snapshot = applied.snapshot;
        if (applied.overlayChanged) syncOverlayState();
      }
      return {
        content: [{ type: 'text', text: `Action ${args.action} applied.` }],
        structuredContent: snapshot,
      };
    }
    default:
      return null;
  }
}

async function handleRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return;
  }

  if (!hasId) return;

  try {
    switch (method) {
      case 'initialize': {
        const protocolVersion = params?.protocolVersion || '2025-03-26';
        return sendResult(id, {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: 'antigravity-pet',
            version: '1.0.0',
          },
        });
      }
      case 'ping':
        return sendResult(id, {});
      case 'tools/list':
        return sendResult(id, { tools: TOOLS });
      case 'tools/call': {
        const result = await handleToolCall(params?.name, params?.arguments || {});
        if (!result) return sendError(id, -32602, `Unknown tool: ${params?.name}`);
        return sendResult(id, result);
      }
      case 'resources/list':
        return sendResult(id, {
          resources: [
            {
              uri: APP_URI,
              name: 'Antigravity Pet Panel',
              description: 'Live pixel-art coding companion UI',
              mimeType: 'text/html;profile=mcp-app',
            },
          ],
        });
      case 'resources/read': {
        if (params?.uri !== APP_URI) {
          return sendError(id, -32602, `Resource not found: ${params?.uri}`);
        }
        const html = readPanelHtml();
        return sendResult(id, {
          contents: [
            {
              uri: APP_URI,
              mimeType: 'text/html;profile=mcp-app',
              text: html,
              _meta: {
                ui: { prefersBorder: false },
              },
            },
          ],
        });
      }
      default:
        return sendError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    return sendError(id, -32603, err?.message || 'Internal error');
  }
}

const heartbeatTimer = setInterval(() => {
  if (bridgeRole !== 'primary') return;
  engine.tickTimers();
  for (const client of sseClients) {
    try {
      client.write(': ping\n\n');
    } catch {
      sseClients.delete(client);
    }
  }
}, 2000);
heartbeatTimer.unref();

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(heartbeatTimer);
  if (bridgeRole === 'primary') {
    engine.persistNow();
    stopOverlayClients();
    removeOwnedBridgeFile();
    try {
      httpServer.close();
    } catch {
      // ignore
    }
  }
  setTimeout(() => process.exit(0), 100);
}

let rpcChain = Promise.resolve();
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    rpcChain = rpcChain
      .then(() => handleRpcMessage(parsed))
      .catch((err) => {
        process.stderr.write(`[antigravity-pet] Unhandled RPC error: ${err?.message || err}\n`);
      });
  } catch (err) {
    process.stderr.write(`[antigravity-pet] Invalid JSON-RPC line: ${err?.message || err}\n`);
  }
});
rl.on('close', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

const bridgeReady = startBridge();
await bridgeReady;
