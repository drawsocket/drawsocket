'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, root } = require('./helpers');

describe('http', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(async () => { if (srv) await srv.stop(); });

  it('/ serves the info page', async () => {
    const r = await fetch(srv.baseUrl + '/');
    assert.equal(r.status, 200);
    assert.equal(await r.text(), fs.readFileSync(path.join(root, 'lib/drawsocket-info.html'), 'utf8'));
  });

  for (const p of ['/someprefix', '/a/b/c']) {
    it(`${p} serves the page template`, async () => {
      const r = await fetch(srv.baseUrl + p);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-type'), /text\/html/);
      assert.equal(await r.text(), fs.readFileSync(path.join(root, 'lib/drawsocket-page.html'), 'utf8'));
    });
  }

  it('/lib/drawsocket-client.js has javascript content-type and file bytes', async () => {
    const r = await fetch(srv.baseUrl + '/lib/drawsocket-client.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), fs.readFileSync(path.join(root, 'lib/drawsocket-client.js')));
  });

  it('gzips large files when Accept-Encoding: gzip', async () => {
    const res = await new Promise((resolve, reject) => {
      http.get(srv.baseUrl + '/scripts/tone/build/Tone.js', { headers: { 'Accept-Encoding': 'gzip' } }, (r) => {
        r.resume(); r.on('end', () => resolve(r));
      }).on('error', reject);
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['content-encoding'], 'gzip');
  });

  it('POST /form-post echoes parsed urlencoded body and calls outlet', {
    todo: 'app.post("/form-post") is registered after the app.use("*") catch-all, which sends the page HTML first, so the route is unreachable',
  }, async () => {
    const r = await fetch(srv.baseUrl + '/form-post', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'a=1&b[c]=2',
    });
    assert.deepEqual(await r.json(), { a: '1', b: { c: '2' } });
    await srv.waitForOutlet((o) => o && o.a === '1');
  });
});
