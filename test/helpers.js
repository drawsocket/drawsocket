'use strict';
const { fork } = require('node:child_process');
const path = require('node:path');
const dgram = require('node:dgram');
const WebSocket = require('ws');

const root = path.resolve(__dirname, '..');

function timeoutPromise(ms, msg) {
  let t;
  const p = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); });
  return { p, clear: () => clearTimeout(t) };
}

function freeTcpPort() {
  return new Promise((resolve, reject) => {
    const s = require('node:net').createServer();
    s.once('error', reject);
    s.listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

async function startServer(opts = {}) {
  // With the default (UDP) outlet the port message goes to UDP, not to us:
  // pick the http port ourselves and poll until it answers.
  if (opts.useDefaultOutlet && !opts.http_port) opts = { ...opts, http_port: await freeTcpPort() };
  const child = fork(path.join(__dirname, 'harness', 'server-process.js'), [], {
    env: { ...process.env, DRAWSOCKET_TEST_OPTS: JSON.stringify(opts) },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  const posts = [];
  const outlets = [];
  const waiters = [];
  const clients = [];
  let exited = false;
  const exitP = new Promise((res) => child.once('exit', () => { exited = true; res(); }));

  child.on('message', (m) => {
    if (m.type === 'post') posts.push(m.args.join(' '));
    else if (m.type === 'outlet') {
      outlets.push(m.val);
      for (const w of [...waiters]) {
        if (w.pred(m.val)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m.val); }
      }
    }
  });

  function waitForOutlet(pred, ms = 3000) {
    const found = outlets.find(pred);
    if (found) return Promise.resolve(found);
    const t = timeoutPromise(ms, `timed out after ${ms}ms waiting for outlet message; got: ${JSON.stringify(outlets).slice(0, 500)}`);
    const w = { pred };
    const p = new Promise((res) => { w.resolve = res; });
    waiters.push(w);
    return Promise.race([p, t.p]).finally(t.clear);
  }

  async function stop() {
    for (const c of clients) c.close();
    if (!exited) { child.kill('SIGKILL'); }
    await exitP;
  }

  let port;
  try {
    if (opts.useDefaultOutlet) {
      port = opts.http_port;
      const t0 = Date.now();
      for (;;) {
        try { await fetch(`http://localhost:${port}/`); break; } catch {}
        if (exited) throw new Error('server process exited before listening');
        if (Date.now() - t0 > 8000) throw new Error('timed out waiting for http server to listen on ' + port);
        await new Promise((r) => setTimeout(r, 50));
      }
    } else {
      const portMsg = await Promise.race([
        waitForOutlet((o) => o && o['/port/localhost'], 8000),
        exitP.then(() => { throw new Error('server process exited before reporting its port'); }),
      ]);
      port = Number(new URL(portMsg['/port/localhost']).port);
    }
  } catch (e) {
    await stop();
    throw e;
  }
  const baseUrl = `http://localhost:${port}`;

  function connect(urlPath) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${port}${urlPath}`);
      const queue = [];
      const pending = [];
      ws.on('message', (data) => {
        let msg;
        try { msg = JSON.parse(data.toString()); } catch { msg = { __raw: data.toString() }; }
        for (const w of [...pending]) {
          if (w.pred(msg)) { pending.splice(pending.indexOf(w), 1); w.resolve(msg); return; }
        }
        queue.push(msg);
      });
      const wrapper = {
        ws,
        send: (obj) => ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)),
        next(pred = () => true, ms = 3000) {
          const i = queue.findIndex(pred);
          if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
          const t = timeoutPromise(ms, `timed out after ${ms}ms waiting for ws message on ${urlPath}; queued: ${JSON.stringify(queue).slice(0, 500)}`);
          const w = { pred };
          const p = new Promise((res) => { w.resolve = res; });
          pending.push(w);
          return Promise.race([p, t.p]).finally(t.clear);
        },
        async expectNothing(pred = () => true, ms = 300) {
          const hit = queue.find(pred);
          if (hit) throw new Error(`unexpected ws message on ${urlPath}: ${JSON.stringify(hit)}`);
          const w = { pred };
          const p = new Promise((res) => { w.resolve = res; });
          pending.push(w);
          const got = await Promise.race([p, new Promise((r) => setTimeout(() => r(undefined), ms))]);
          const i = pending.indexOf(w);
          if (i >= 0) pending.splice(i, 1);
          if (got !== undefined) throw new Error(`unexpected ws message on ${urlPath}: ${JSON.stringify(got)}`);
        },
        close() { try { ws.close(); } catch {} },
        closed: () => new Promise((res) => (ws.readyState === 3 ? res() : ws.once('close', res))),
      };
      clients.push(wrapper);
      ws.once('open', () => resolve(wrapper));
      ws.once('error', (e) => reject(new Error(`ws connect to ${urlPath} failed: ${e.message}`)));
    });
  }

  return {
    port, baseUrl, posts, outlets, waitForOutlet, connect, stop,
    input: (obj) => child.send({ type: 'input', obj }),
    call: (fn, ...args) => child.send({ type: 'call', fn, args }),
  };
}

function freeUdpPort() {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    s.once('error', reject);
    s.bind(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { startServer, freeUdpPort, sleep, root };
