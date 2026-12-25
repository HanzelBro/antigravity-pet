import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const MAX_STDIN_BYTES = 262144;
const TIMEOUT_MS = 450;

let finished = false;
function finish() {
  if (finished) return;
  finished = true;
  process.stdout.write('{}\n');
  process.exitCode = 0;
}

function resolveBridgePath() {
  const dataDir = process.env.PLUGIN_DATA
    ? process.env.PLUGIN_DATA
    : path.join(os.homedir(), '.gemini', 'antigravity', 'plugin-data', 'antigravity-pet');
  return path.join(dataDir, 'bridge.json');
}

function readStdinBounded(maxBytes) {
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    let overflowed = false;

    process.stdin.on('data', (chunk) => {
      if (overflowed) return;
      total += chunk.length;
      if (total > maxBytes) {
        overflowed = true;
        chunks.length = 0;
        process.stdin.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    process.stdin.on('end', () => {
      if (overflowed) return;
      resolve(Buffer.concat(chunks));
    });
    process.stdin.on('error', () => resolve(null));
  });
}

function postEvent(port, token, bodyBuf) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': bodyBuf.length,
    };
    if (typeof token === 'string' && token.length > 0) {
      headers.Authorization = `Bearer ${token}`;
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/event',
        method: 'POST',
        headers,
      },
      (res) => {
        res.resume();
        res.on('end', done);
        res.on('error', done);
      },
    );

    req.setTimeout(TIMEOUT_MS, () => {
      req.destroy();
      done();
    });
    req.on('error', done);
    req.write(bodyBuf);
    req.end();
  });
}

async function main() {
  try {
    const rawBuf = await readStdinBounded(MAX_STDIN_BYTES);
    if (!rawBuf || rawBuf.length === 0) return;

    const rawText = rawBuf.toString('utf8').trim();
    if (!rawText) return;
    // Validate JSON before forwarding
    JSON.parse(rawText);

    const bridgePath = resolveBridgePath();
    if (!fs.existsSync(bridgePath)) return;

    const bridge = JSON.parse(fs.readFileSync(bridgePath, 'utf8'));
    const port = Number(bridge?.port);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return;

    const token = typeof bridge?.token === 'string' ? bridge.token : '';
    await postEvent(port, token, Buffer.from(rawText, 'utf8'));
  } catch {
    // Never block Antigravity hook execution on bridge/network/parse errors.
  } finally {
    finish();
  }
}

await main();
