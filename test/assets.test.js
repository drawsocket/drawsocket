'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, root } = require('./helpers');

// url -> reason, for assets that are known to be broken (reported as todo, not failure)
const KNOWN_BROKEN = {};

const html = fs.readFileSync(path.join(root, 'lib/drawsocket-page.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const assets = new Set();
for (const m of html.matchAll(/<script[^>]*\ssrc\s*=\s*["']([^"']+)["']/gi)) assets.add(m[1]);
for (const m of html.matchAll(/<link[^>]*\shref\s*=\s*["']([^"']+)["']/gi)) assets.add(m[1]);

// Loaded with import() by loadPdfjs() in lib/drawsocket-client.js, not by a <script> tag.
const PDFJS_DIR = 'scripts/pdfjs-dist/legacy/build/';
const PDFJS_FILES = ['pdf.min.mjs', 'pdf.worker.min.mjs'];
for (const f of PDFJS_FILES) assets.add(PDFJS_DIR + f);

const clientSrc = fs.readFileSync(path.join(root, 'lib/drawsocket-client.js'), 'utf8');

function diskPath(url) {
  if (url.startsWith('scripts/')) return path.join(root, 'node_modules', url.slice('scripts/'.length));
  return path.join(root, url);
}

function expectedType(url) {
  if (/\.m?js$/.test(url)) return /javascript/; // module scripts are rejected unless served as JS
  if (/\.css$/.test(url)) return /text\/css/;
  return null;
}

describe('assets referenced by the page template and client', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(async () => { if (srv) await srv.stop(); });

  it('found assets to check', () => assert.ok(assets.size >= 8, `only found ${[...assets]}`));

  it('client still loads pdf.js from the paths checked here', () => {
    assert.ok(clientSrc.includes(`'${PDFJS_DIR}'`), `client no longer references ${PDFJS_DIR}`);
    for (const f of PDFJS_FILES) assert.ok(clientSrc.includes(`'${f}'`), `client no longer references ${f}`);
  });

  for (const url of assets) {
    const opts = KNOWN_BROKEN[url] ? { todo: KNOWN_BROKEN[url] } : {};
    it(`serves /${url} matching the file on disk`, opts, async () => {
      const file = diskPath(url);
      assert.ok(fs.existsSync(file), `missing on disk: ${file}`);
      const r = await fetch(`${srv.baseUrl}/${url}`);
      assert.equal(r.status, 200);
      const type = expectedType(url);
      if (type) assert.match(r.headers.get('content-type') || '', type);
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), fs.readFileSync(file));
    });
  }
});
