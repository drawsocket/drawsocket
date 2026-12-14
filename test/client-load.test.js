'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { root } = require('./helpers');

// DRAWSOCKET_CLIENT_PATH overrides the client under test (e.g. to check an older revision).
const clientPath = process.env.DRAWSOCKET_CLIENT_PATH || path.join(root, 'lib/drawsocket-client.js');
const source = fs.readFileSync(clientPath, 'utf8');

// Permissive stub for libraries the page loads with <script> tags: any property, call or
// construct yields another stub, and it coerces to a string/number.
function makeStub() {
  const target = function () {};
  const stub = new Proxy(target, {
    get(_, prop) {
      if (prop === Symbol.toPrimitive) return (hint) => (hint === 'number' ? 0 : '');
      if (prop === 'toString') return () => '';
      return stub;
    },
    set() { return true; },
    apply() { return stub; },
    construct() { return stub; },
  });
  return stub;
}

// A browser-ish global. Only things that are really loaded by the page are defined; anything else
// (e.g. window['pdfjs-dist/build/pdf']) must stay undefined so a missing library is detected.
function makePageContext(pathname) {
  const listeners = [];
  const context = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, // URLSearchParams: top-level query-string parsing
    // libraries from <script> tags in lib/drawsocket-page.html
    d3: makeStub(), gsap: makeStub(), TweenMax: makeStub(), TimelineMax: makeStub(),
    Tone: makeStub(), timesync: makeStub(), SVGPoints: makeStub(),
    document: makeStub(),
    location: { pathname, host: 'localhost:3002', protocol: 'http:', search: '', href: `http://localhost:3002${pathname}` },
    addEventListener: (type, fn) => listeners.push({ type, fn }),
  };
  context.window = context;
  context.self = context;
  return { context: vm.createContext(context), listeners };
}

describe('client script load', () => {
  it('defines drawsocket without throwing at the top level', () => {
    const { context } = makePageContext('/foo');
    let err = null;
    try {
      vm.runInContext(source, context, { filename: 'lib/drawsocket-client.js' });
    } catch (e) {
      err = e;
    }
    if (err) {
      const line = String(err.stack || '').split('\n').find((l) => l.includes('drawsocket-client')) || '';
      assert.fail(`client threw at load: ${err.message}\n${line.trim()}`);
    }
    const ds = vm.runInContext('typeof drawsocket === "undefined" ? undefined : drawsocket', context);
    assert.ok(ds, 'drawsocket is undefined after load');
    for (const name of ['send', 'input', 'setInputListener', 'setConnectionCallback']) {
      assert.equal(typeof ds[name], 'function', `drawsocket.${name} should be a function`);
    }
    assert.equal(ds.url, '/foo');
    assert.equal(ds.oscprefix, '/foo');
  });
});
