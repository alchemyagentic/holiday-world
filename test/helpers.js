'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startTestServer(extraEnv = {}) {
  const port = await getFreePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holiday-world-test-'));
  const rootDir = path.resolve(__dirname, '..');

  const env = {
    ...process.env,
    PORT: String(port),
    DATA_DIR: dataDir,
    DEMO_MODE: 'true',
    HOLIDAY_WORLD_SKIP_DOTENV: '1',
    DEFAULT_VILLAGE_SLUG: 'holiday-village',
    REQUIRE_GIFT_CODE: 'false',
    ...extraEnv,
  };
  // Strip provider keys and PUBLIC_URL unless explicitly passed by a test
  if (!('PUBLIC_URL' in extraEnv)) delete env.PUBLIC_URL;
  if (!('FAL_KEY' in extraEnv)) delete env.FAL_KEY;
  if (!('GEMINI_API_KEY' in extraEnv)) delete env.GEMINI_API_KEY;
  if (!('ELEVENLABS_API_KEY' in extraEnv)) delete env.ELEVENLABS_API_KEY;
  if (!('TOYBOX_LAUNCH_ENABLED' in extraEnv)) delete env.TOYBOX_LAUNCH_ENABLED;
  if (!('TOYBOX_APP_URL' in extraEnv)) delete env.TOYBOX_APP_URL;
  if (!('TOYBOX_INTEGRATION_SECRET' in extraEnv)) delete env.TOYBOX_INTEGRATION_SECRET;

  const child = spawn(process.execPath, [path.join(rootDir, 'server.js')], {
    cwd: rootDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let logs = '';
  child.stdout.on('data', (d) => {
    logs += d.toString();
  });
  child.stderr.on('data', (d) => {
    logs += d.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  // Poll /health until ready
  const deadline = Date.now() + 15000;
  let ready = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Test server exited early (${child.exitCode}):\n${logs}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch (_) {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!ready) {
    child.kill('SIGKILL');
    throw new Error(`Test server timed out waiting for /health:\n${logs}`);
  }

  async function stop() {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          resolve();
        }, 3000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  return { port, baseUrl, wsUrl, dataDir, stop, getLogs: () => logs };
}

async function jsonReq(baseUrl, reqPath, { method = 'GET', body = undefined, headers = {} } = {}) {
  const init = {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
  const res = await fetch(`${baseUrl}${reqPath}`, init);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (_) {
    data = text;
  }
  return { status: res.status, ok: res.ok, headers: res.headers, data };
}

module.exports = { startTestServer, jsonReq };
