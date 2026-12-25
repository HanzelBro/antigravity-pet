import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyTool } from '../server/state-engine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-pet-test-'));
const serverPath = path.join(repoRoot, 'server', 'mcp-server.mjs');
const hookScriptPath = path.join(repoRoot, 'server', 'pet-hook.mjs');
const hookExe = path.join(repoRoot, 'dist', 'bin', 'pet-hook.exe');
const overlayExe = path.join(repoRoot, 'dist', 'bin', 'pet-overlay.exe');
const spritesPath = path.join(repoRoot, 'shared', 'pet-sprites.json');
const IS_WINDOWS = process.platform === 'win32';

function runHookWith(command, args, payloadObj, dataDir = tempDataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, PLUGIN_DATA: dataDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d.toString()));
    child.stderr.on('data', (d) => (err += d.toString()));
    child.on('exit', (code) => {
      resolve({ code, out: out.trim(), err });
    });
    child.on('error', reject);
    child.stdin.end(JSON.stringify(payloadObj));
  });
}

function runHook(payloadObj) {
  return runHookWith(process.execPath, [hookScriptPath], payloadObj);
}

function runHookExe(payloadObj) {
  return runHookWith(hookExe, [], payloadObj);
}

async function waitFor(fn, timeoutMs = 4000, stepMs = 80) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fn();
    if (res) return res;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error('Timed out waiting for condition');
}

let serverProc = null;
let secondaryProc = null;
let overlayProc = null;

try {
  // 1. Spawn MCP Server in --no-overlay mode first
  serverProc = spawn(
    'node',
    [serverPath, `--data-dir=${tempDataDir}`, `--plugin-root=${repoRoot}`, '--no-overlay'],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );

  let serverStderr = '';
  serverProc.stderr.on('data', (d) => (serverStderr += d.toString()));

  const pending = new Map();
  let nextId = 1;
  const rl = readline.createInterface({ input: serverProc.stdout });
  rl.on('line', (line) => {
    const msg = JSON.parse(line);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      serverProc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  // 2. MCP handshake & capabilities
  const initRes = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'verify', version: '1.0' } });
  assert.ok(initRes.capabilities?.resources, 'Server must declare resources capability');
  assert.ok(initRes.capabilities?.tools, 'Server must declare tools capability');
  serverProc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

  // 3. tools/list verification
  const toolsRes = await rpc('tools/list');
  const toolNames = toolsRes.tools.map((t) => t.name);
  for (const reqTool of ['pet_open_panel', 'pet_say', 'pet_react', 'pet_get_status', 'pet_app_action']) {
    assert.ok(toolNames.includes(reqTool), `Missing tool: ${reqTool}`);
  }
  const openTool = toolsRes.tools.find((t) => t.name === 'pet_open_panel');
  assert.equal(openTool._meta?.ui?.resourceUri, 'ui://antigravity-pet/panel.html');
  assert.deepEqual(
    openTool._meta?.['com.google.antigravity/ui']?.entrypoints?.map((e) => e.type),
    ['aux_pane', 'global'],
  );
  const appTool = toolsRes.tools.find((t) => t.name === 'pet_app_action');
  assert.deepEqual(appTool._meta?.ui?.visibility, ['app']);

  // 4. resources/read verification
  const resRead = await rpc('resources/read', { uri: 'ui://antigravity-pet/panel.html' });
  const content = resRead.contents?.[0];
  assert.equal(content?.mimeType, 'text/html;profile=mcp-app');
  assert.ok(content?.text?.length > 1000 && Buffer.byteLength(content.text, 'utf8') < 10 * 1024 * 1024);
  assert.ok(!content.text.includes('<script src='), 'HTML must be self-contained without external script src');

  // 5. Tool calls & state persistence
  const openRes = await rpc('tools/call', { name: 'pet_open_panel', arguments: {} });
  assert.equal(openRes.structuredContent.character, 'astro');
  assert.equal(openRes.structuredContent.renderStyle, 'smooth');
  assert.equal(openRes.structuredContent.petScale, 1);
  assert.equal(openRes.structuredContent.muted, true);
  assert.equal(openRes.structuredContent.overlaySupported, IS_WINDOWS);

  await rpc('tools/call', { name: 'pet_say', arguments: { text: 'Halo dunia test!', mood: 'happy' } });
  const reactRes = await rpc('tools/call', { name: 'pet_react', arguments: { mood: 'celebrate' } });
  assert.equal(reactRes.structuredContent.mood, 'celebrate');

  await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'pet' } });
  await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'snack' } });
  const charRes = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_character', character: 'fox' } });
  assert.equal(charRes.structuredContent.character, 'fox');
  assert.equal(charRes.structuredContent.palette, 'autumn');
  assert.equal(charRes.structuredContent.stats.pets, 1);
  assert.equal(charRes.structuredContent.stats.snacks, 1);

  const pixelRes = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_render_style', style: 'pixel' } });
  assert.equal(pixelRes.structuredContent.renderStyle, 'pixel');
  const smoothRes = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_render_style', style: 'smooth' } });
  assert.equal(smoothRes.structuredContent.renderStyle, 'smooth');

  const scaleLow = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_scale', scale: 0.1 } });
  assert.equal(scaleLow.structuredContent.petScale, 0.5);
  const scaleHigh = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_scale', scale: 5.0 } });
  assert.equal(scaleHigh.structuredContent.petScale, 2.0);
  const scaleCustom = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_scale', scale: 1.35 } });
  assert.equal(scaleCustom.structuredContent.petScale, 1.35);

  const offRes = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'save_offset', dx: -40, dy: -24 } });
  assert.deepEqual(offRes.structuredContent.overlayOffset, { dx: -40, dy: -24 });
  const resetOffRes = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'reset_offset' } });
  assert.deepEqual(resetOffRes.structuredContent.overlayOffset, { dx: -18, dy: -12 });

  // Dock mode state & action tests
  assert.equal(openRes.structuredContent.overlayDockMode, 'docked');
  const dockStandalone = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_overlay_dock_mode', mode: 'standalone' } });
  assert.equal(dockStandalone.structuredContent.overlayDockMode, 'standalone');
  const dockDocked = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_overlay_dock_mode', mode: 'docked' } });
  assert.equal(dockDocked.structuredContent.overlayDockMode, 'docked');
  const dockToggleOn = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_overlay_dock_mode' } });
  assert.equal(dockToggleOn.structuredContent.overlayDockMode, 'standalone');
  const dockToggleOff = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'set_overlay_dock_mode' } });
  assert.equal(dockToggleOff.structuredContent.overlayDockMode, 'docked');

  const bridgeJson = await waitFor(() => {
    const p = path.join(tempDataDir, 'bridge.json');
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  });
  assert.ok(bridgeJson.port > 0, 'bridge.json must record active port');
  assert.ok(typeof bridgeJson.token === 'string' && bridgeJson.token.length >= 32, 'bridge.json must record auth token');
  const authHeaders = { Authorization: `Bearer ${bridgeJson.token}` };

  // Verify unauthorized and cross-origin requests are rejected
  const unauthRes = await fetch(`http://127.0.0.1:${bridgeJson.port}/state`);
  assert.equal(unauthRes.status, 401, 'Unauthenticated request must return 401');
  const crossOriginRes = await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, {
    headers: { ...authHeaders, Origin: 'https://evil.example' },
  });
  assert.equal(crossOriginRes.status, 403, 'Cross-origin request must return 403');

  // 6. Test cross-OS server/pet-hook.mjs automatic Task Tracker & lifecycle events
  const missingBridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-pet-nobridge-'));
  try {
    const hkMissing = await runHookWith(process.execPath, [hookScriptPath], { hookEventName: 'SessionStart' }, missingBridgeDir);
    assert.equal(hkMissing.code, 0);
    assert.equal(hkMissing.out, '{}');
    assert.equal(hkMissing.err, '');
  } finally {
    fs.rmSync(missingBridgeDir, { recursive: true, force: true });
  }

  const hkStart = await runHook({ hookEventName: 'SessionStart' });
  assert.equal(hkStart.code, 0);
  assert.equal(hkStart.out, '{}');

  const hkPre = await runHook({
    hookEventName: 'PreInvocation',
    lastUserInput: 'Refactor auth middleware',
  });
  assert.equal(hkPre.code, 0);
  assert.equal(hkPre.out, '{}');
  const statePre = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(statePre.taskTracker.active, true);
  assert.equal(statePre.taskTracker.goal, 'Refactor auth middleware');
  assert.ok(statePre.bubbleText.includes('Refactor auth middleware'));

  const hkSteps = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: {
      name: 'update_steps',
      args: {
        steps: [
          { title: 'Inspect routes', status: 'done' },
          { title: 'Edit auth middleware', status: 'in_progress' },
          { title: 'Run unit tests', status: 'pending' },
        ],
      },
    },
  });
  assert.equal(hkSteps.code, 0);
  const stateSteps = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(stateSteps.taskTracker.steps.length, 3);
  assert.ok(stateSteps.bubbleText.includes('[1/3]') && stateSteps.bubbleText.includes('Edit auth middleware'));

  const hkFocus = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: { name: 'update_focus', args: { focus: 'Memvalidasi token JWT' } },
  });
  assert.equal(hkFocus.code, 0);
  const stateFocus = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(stateFocus.taskTracker.currentFocus, 'Memvalidasi token JWT');

  const hkCoding = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: { name: 'edit_file', args: { Path: 'C:\\repo\\src\\auth.ts' } },
  });
  assert.equal(hkCoding.code, 0);
  assert.equal(hkCoding.out, '{}');
  const stateCoding = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(stateCoding.mood, 'coding');
  assert.ok(stateCoding.bubbleText.includes('auth.ts'));

  const hkCmd = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: { name: 'run_command', args: { toolSummary: 'Unit test execution', CommandLine: 'npm test' } },
  });
  assert.equal(hkCmd.code, 0);
  assert.equal(hkCmd.out, '{}');

  const hkErr = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: { name: 'run_command', args: { CommandLine: 'npm run lint' } },
    error: 'exit status 1',
  });
  assert.equal(hkErr.code, 0);
  assert.equal(hkErr.out, '{}');

  const hkStop = await runHook({ hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL' });
  assert.equal(hkStop.code, 0);
  assert.equal(hkStop.out, '{}');

  const stateAfterHooks = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(stateAfterHooks.stats.sessions, 1);
  assert.equal(stateAfterHooks.stats.edits, 1);
  assert.equal(stateAfterHooks.stats.commands, 2);
  assert.equal(stateAfterHooks.stats.turnsCompleted, 1);
  assert.equal(stateAfterHooks.mood, 'celebrate');
  assert.equal(stateAfterHooks.taskTracker.active, false);
  assert.ok(stateAfterHooks.taskTracker.recentHistory.length >= 1);
  assert.equal(stateAfterHooks.taskTracker.recentHistory[0].status, 'done');
  assert.ok(stateAfterHooks.taskTracker.lastCompleted.includes('Refactor auth middleware'));

  const statusTool = await rpc('tools/call', { name: 'pet_get_status', arguments: {} });
  assert.ok(statusTool.content[0].text.includes('Style: smooth') && statusTool.content[0].text.includes('135%'));

  // 6b. Pattern-based dynamic tool matcher unit & E2E tests
  assert.equal(classifyTool('mcp_agy-fast_fast_apply_edits'), 'coding');
  assert.equal(classifyTool('mcp_agy-fast_fast_run_checks'), 'terminal');
  assert.equal(classifyTool('mcp_agy-fast_fast_batch_search'), 'inspect');
  assert.equal(classifyTool('custom_browser_navigate'), 'browsing');
  assert.equal(classifyTool('web_search'), 'browsing');
  assert.equal(classifyTool('search_web'), 'browsing');
  assert.equal(classifyTool('custom_confirm_dialog'), 'approval');
  assert.equal(classifyTool('run_workflow'), 'subagent');

  // Advance past Lv.1->Lv.2 (86 + 15 -> 1/160 XP) so 6b hooks don't trigger a levelup override mid-sequence
  const preLevelUp = await rpc('tools/call', { name: 'pet_app_action', arguments: { action: 'snack' } });
  assert.ok(preLevelUp.structuredContent.level >= 2 && preLevelUp.structuredContent.xpToNext >= 160);

  // Start a new turn so tracker.steps from the previous turn is cleared
  await runHook({
    hookEventName: 'PreInvocation',
    lastUserInput: 'Verify dynamic tool matcher',
  });

  const hkFastEdit = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: {
      name: 'mcp_agy-fast_fast_apply_edits',
      args: { edits: [{ path: 'C:\\repo\\alpha.mjs' }, { path: 'C:\\repo\\beta.mjs' }] },
    },
  });
  assert.equal(hkFastEdit.code, 0);
  const stateFastEdit = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(stateFastEdit.mood, 'coding');
  assert.ok(stateFastEdit.bubbleText.includes('alpha.mjs (+1)'), `Unexpected fast edit bubble: ${stateFastEdit.bubbleText}`);

  const hkFastCheck = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: {
      name: 'mcp_agy-fast_fast_run_checks',
      args: { commands: [{ name: 'typecheck', command: 'tsc --noEmit' }] },
    },
  });
  assert.equal(hkFastCheck.code, 0);
  const stateFastCheck = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(stateFastCheck.mood, 'terminal');
  assert.ok(stateFastCheck.bubbleText.includes('typecheck'), `Unexpected fast check bubble: ${stateFastCheck.bubbleText}`);

  const hkFastSearch = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: {
      name: 'mcp_agy-fast_fast_batch_search',
      args: { queries: [{ pattern: 'classifyTool' }] },
    },
  });
  assert.equal(hkFastSearch.code, 0);
  const stateFastSearch = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(stateFastSearch.mood, 'thinking');
  assert.ok(stateFastSearch.bubbleText.includes('classifyTool'), `Unexpected fast search bubble: ${stateFastSearch.bubbleText}`);

  const hkBrowserNav = await runHook({
    hookEventName: 'PostToolUse',
    toolCall: {
      name: 'custom_browser_navigate',
      args: { url: 'https://example.com/docs' },
    },
  });
  assert.equal(hkBrowserNav.code, 0);
  const stateBrowserNav = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(stateBrowserNav.mood, 'browsing');
  assert.ok(stateBrowserNav.bubbleText.includes('example.com/docs'), `Unexpected browser bubble: ${stateBrowserNav.bubbleText}`);

  assert.equal(stateBrowserNav.stats.edits, 2);
  assert.equal(stateBrowserNav.stats.commands, 3);

  // 6c. Multi-instance bridge safety (secondary forwards to primary without clobbering bridge.json)
  secondaryProc = spawn(
    'node',
    [serverPath, `--data-dir=${tempDataDir}`, `--plugin-root=${repoRoot}`, '--no-overlay'],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let secondaryStderr = '';
  secondaryProc.stderr.on('data', (d) => (secondaryStderr += d.toString()));

  const secPending = new Map();
  let secNextId = 1;
  const secRl = readline.createInterface({ input: secondaryProc.stdout });
  secRl.on('line', (line) => {
    const msg = JSON.parse(line);
    if (msg.id && secPending.has(msg.id)) {
      const { resolve, reject } = secPending.get(msg.id);
      secPending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const secRpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = secNextId++;
      secPending.set(id, { resolve, reject });
      secondaryProc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  await secRpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'verify-secondary', version: '1.0' } });
  secondaryProc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

  const bridgeAfterSec = JSON.parse(fs.readFileSync(path.join(tempDataDir, 'bridge.json'), 'utf8'));
  assert.deepEqual(bridgeAfterSec, bridgeJson, 'Secondary must not overwrite bridge.json');

  const secSayRes = await secRpc('tools/call', { name: 'pet_say', arguments: { text: 'Halo dari secondary!', mood: 'happy' } });
  assert.equal(secSayRes.structuredContent.bubbleText, 'Halo dari secondary!');
  const primaryAfterSecSay = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(primaryAfterSecSay.bubbleText, 'Halo dari secondary!');

  const bridgeAfterSecCall = JSON.parse(fs.readFileSync(path.join(tempDataDir, 'bridge.json'), 'utf8'));
  assert.deepEqual(bridgeAfterSecCall, bridgeJson, 'Secondary must not overwrite bridge.json after startBridge completes');

  const secPetRes = await secRpc('tools/call', { name: 'pet_app_action', arguments: { action: 'pet' } });
  assert.equal(secPetRes.structuredContent.stats.pets, 2);

  const primaryAfterSec = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
  assert.equal(primaryAfterSec.stats.pets, 2);

  const secExited = new Promise((resolve) => secondaryProc.once('exit', (code) => resolve(code)));
  secondaryProc.stdin.end();
  const secExitCode = await Promise.race([
    secExited,
    new Promise((_, rej) => setTimeout(() => rej(new Error('Secondary did not exit cleanly')), 4000)),
  ]);
  secondaryProc = null;
  assert.equal(secExitCode, 0);
  assert.equal(secondaryStderr.trim(), '', `Unexpected secondary stderr: ${secondaryStderr}`);

  const bridgeAfterSecExit = JSON.parse(fs.readFileSync(path.join(tempDataDir, 'bridge.json'), 'utf8'));
  assert.deepEqual(bridgeAfterSecExit, bridgeJson, 'Shutting down secondary must preserve primary bridge.json');
  const primaryHealthStillOk = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/health`, { headers: authHeaders })).json();
  assert.equal(primaryHealthStillOk.ok, true);

  // Verify pet-state.json persisted and overlaySupported is not persisted as stale config
  const persistedRaw = await waitFor(() => {
    const p = path.join(tempDataDir, 'pet-state.json');
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  });
  assert.equal('overlaySupported' in persistedRaw, false, 'overlaySupported must be computed dynamically, not persisted');

  // 7. Windows-only native binary verification (pet-hook.exe + pet-overlay.exe)
  if (IS_WINDOWS) {
    const beforeExeToolCalls = (await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json()).stats.toolCalls;
    const hkExeRes = await runHookExe({
      hookEventName: 'PostToolUse',
      toolCall: { name: 'read_file', args: { Path: 'C:\\repo\\README.md' } },
    });
    assert.equal(hkExeRes.code, 0);
    assert.equal(hkExeRes.out, '{}');
    const afterExeState = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/state`, { headers: authHeaders })).json();
    assert.equal(afterExeState.stats.toolCalls, beforeExeToolCalls + 1);

    overlayProc = spawn(overlayExe, ['--port', String(bridgeJson.port), '--sprites', spritesPath], {
      env: { ...process.env, PLUGIN_DATA: tempDataDir },
      stdio: 'ignore',
      windowsHide: false,
    });

    const healthConnected = await waitFor(async () => {
      const h = await (await fetch(`http://127.0.0.1:${bridgeJson.port}/health`, { headers: authHeaders })).json();
      return h.overlayConnected ? h : null;
    }, 5000);
    assert.equal(healthConnected.overlayConnected, true);

    // Measure pet-overlay.exe RAM usage
    const memOut = execSync(
      `powershell -NoProfile -Command "(Get-Process -Id ${overlayProc.pid}).WorkingSet64"`,
      { encoding: 'utf8' },
    ).trim();
    const workingSetMB = Number(memOut) / (1024 * 1024);
    console.log(`pet-overlay.exe WorkingSet RAM: ${workingSetMB.toFixed(2)} MB`);
    assert.ok(workingSetMB > 0 && workingSetMB < 28, `Unexpected overlay RAM usage: ${workingSetMB.toFixed(2)} MB`);

    // Close MCP server stdin -> must send shutdown SSE and cause overlay to exit cleanly
    const overlayExited = new Promise((resolve) => overlayProc.once('exit', (code) => resolve(code)));
    serverProc.stdin.end();
    const ovCode = await Promise.race([
      overlayExited,
      new Promise((_, rej) => setTimeout(() => rej(new Error('Overlay did not exit after server shutdown')), 5000)),
    ]);
    console.log(`pet-overlay.exe exited cleanly with code ${ovCode}`);
  } else {
    const serverExited = new Promise((resolve) => serverProc.once('exit', (code) => resolve(code)));
    serverProc.stdin.end();
    const srvCode = await Promise.race([
      serverExited,
      new Promise((_, rej) => setTimeout(() => rej(new Error('Server did not exit cleanly')), 5000)),
    ]);
    assert.equal(srvCode, 0);
    console.log('Non-Windows platform: skipped native .exe overlay tests');
  }
  assert.equal(serverStderr.trim(), '', `Unexpected server stderr: ${serverStderr}`);

  console.log('ALL END-TO-END VERIFICATIONS PASSED!');
} finally {
  try { overlayProc?.kill(); } catch {}
  try { secondaryProc?.kill(); } catch {}
  try { serverProc?.kill(); } catch {}
  fs.rmSync(tempDataDir, { recursive: true, force: true });
}
