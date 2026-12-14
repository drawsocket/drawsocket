'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');

describe('websocket', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(async () => { if (srv) await srv.stop(); });

  it('timesync replies with id and server time', async () => {
    const c = await srv.connect('/ts');
    c.send({ timesync: { id: 7 } });
    const m = await c.next((x) => x.timesync);
    assert.equal(m.timesync.id, 7);
    assert.equal(typeof m.timesync.result, 'number');
    assert.ok(Math.abs(m.timesync.result - Date.now()) < 5000);
  });

  it('routes input to matching url only', async () => {
    const foo = await srv.connect('/foo');
    const bar = await srv.connect('/bar');
    srv.input({ '/foo': { key: 'hello', val: { n: 1 }, cache: 0 } });
    const m = await foo.next((x) => x.key === 'hello');
    assert.deepEqual(m.val, { n: 1 });
    assert.equal(typeof m.timetag, 'number');
    await bar.expectNothing((x) => x.key === 'hello', 400);
  });

  it('/* reaches all clients', async () => {
    const a = await srv.connect('/all1');
    const b = await srv.connect('/all2');
    srv.input({ '/*': { key: 'bcast', val: 5, cache: 0 } });
    assert.equal((await a.next((x) => x.key === 'bcast')).val, 5);
    assert.equal((await b.next((x) => x.key === 'bcast')).val, 5);
  });

  it('statereq returns cached state for the url', async () => {
    srv.input({ '/cached': { key: 'svg', val: { id: 'cachedItem42', new: 'rect' } } });
    await new Promise((r) => setTimeout(r, 300));
    const c = await srv.connect('/cached');
    c.send({ key: 'statereq' });
    const m = await c.next((x) => JSON.stringify(x).includes('cachedItem42'), 3000);
    assert.ok(m);
  });

  it('client message goes to outlet with from info', async () => {
    const c = await srv.connect('/foo');
    c.send({ key: 'mouse', val: { x: 1 } });
    const o = await srv.waitForOutlet((x) => x && x.key === 'mouse');
    assert.deepEqual(o.val, { x: 1 });
    assert.equal(o.from.url, '/foo');
    assert.ok(o.from.uniqueid !== undefined);
    assert.ok('ip' in o.from);
  });

  it('getPeers reply shape', async () => {
    const c = await srv.connect('/peerA');
    await srv.connect('/peerB');
    c.send({ key: 'getPeers' });
    const m = await c.next((x) => x.key === 'peers');
    assert.ok(Array.isArray(m.val));
    assert.equal(typeof m.timetag, 'number');
  });

  it('signalPeer delivers to target url with from', async () => {
    const a = await srv.connect('/sigA');
    const b = await srv.connect('/sigB');
    a.send({ key: 'signalPeer', url: '/sigB', val: { key: 'ping', val: 3 }, cache: 0 });
    const m = await b.next((x) => x.key === 'ping');
    assert.equal(m.val, 3);
    assert.equal(m.from.url, '/sigA');
    assert.equal(typeof m.timetag, 'number');
  });

  it('invalid JSON is logged and the connection survives', async () => {
    const c = await srv.connect('/bad');
    c.send('{not json');
    const start = Date.now();
    while (!srv.posts.some((p) => p.includes('json failed to parse'))) {
      if (Date.now() - start > 3000) throw new Error('no "json failed to parse" post; posts: ' + JSON.stringify(srv.posts.slice(-5)));
      await new Promise((r) => setTimeout(r, 25));
    }
    c.send({ timesync: { id: 1 } });
    assert.equal((await c.next((x) => x.timesync)).timesync.id, 1);
  });

  it('close emits disconnected status event', async () => {
    const c = await srv.connect('/closer');
    c.send({ timesync: { id: 1 } });
    await c.next((x) => x.timesync);
    c.close();
    const o = await srv.waitForOutlet((x) => x && x.event && x.event.key === 'status' && x.event.from.url === '/closer');
    assert.equal(o.event.val.connected, 0);
  });
});
