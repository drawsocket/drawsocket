'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, sleep } = require('./helpers');

describe('cache file', () => {
  let srv, dir;
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drawsocket-test-'));
    srv = await startServer();
  });
  after(async () => {
    if (srv) await srv.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('writecache writes cached items to an absolute path', async () => {
    srv.input({ '/cf': { key: 'svg', val: { id: 'fileItem99', new: 'rect' } } });
    await sleep(300);
    const file = path.join(dir, 'cache.json');
    srv.input({ '/drawsocket/server': ['writecache', file] });
    const start = Date.now();
    while (!fs.existsSync(file) || fs.statSync(file).size === 0) {
      if (Date.now() - start > 3000) throw new Error('cache file not written: ' + file);
      await sleep(25);
    }
    await sleep(100);
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.includes('fileItem99'), text.slice(0, 300));
    assert.ok(JSON.parse(text)['/cf']);
  });
});
