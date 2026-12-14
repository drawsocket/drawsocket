'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const { startServer, freeUdpPort, sleep, root } = require('./helpers');
const { obj2osc, osc2obj } = require(root + '/lib/o.js');

function sendUdp(buf, port) {
  return new Promise((res, rej) => {
    const s = dgram.createSocket('udp4');
    s.send(buf, port, '127.0.0.1', (e) => { s.close(); e ? rej(e) : res(); });
  });
}

describe('udp input', () => {
  let srv, listen;
  before(async () => {
    listen = await freeUdpPort();
    const send = await freeUdpPort();
    srv = await startServer({ enable_udp: true, udp_listen_port: listen, udp_send_port: send, udp_send_ip: '127.0.0.1' });
    await sleep(300); // let the udp socket bind
  });
  after(async () => { if (srv) await srv.stop(); });

  it('JSON datagram reaches ws client', async () => {
    const c = await srv.connect('/u1');
    await sendUdp(Buffer.from(JSON.stringify({ '/u1': { key: 'viaJson', val: 1, cache: 0 } })), listen);
    assert.equal((await c.next((x) => x.key === 'viaJson')).val, 1);
  });

  it('OSC bundle reaches ws client', async () => {
    const c = await srv.connect('/u2');
    await sendUdp(obj2osc({ '/u2': { key: 'viaOsc', val: 2, cache: 0 } }), listen);
    assert.equal((await c.next((x) => x.key === 'viaOsc')).val, 2);
  });
});

describe('udp output (default outlet)', () => {
  let srv, rx;
  before(async () => {
    rx = dgram.createSocket('udp4');
    await new Promise((r) => rx.bind(0, '127.0.0.1', r));
    const listen = await freeUdpPort();
    srv = await startServer({
      useDefaultOutlet: true, enable_udp: true, udp_listen_port: listen,
      udp_send_port: rx.address().port, udp_send_ip: '127.0.0.1',
    });
  });
  after(async () => { rx.close(); if (srv) await srv.stop(); });

  it('ws client message arrives as OSC bundle on send port', async () => {
    const msgs = [];
    rx.on('message', (m) => msgs.push(m));
    const c = await srv.connect('/out');
    c.send({ key: 'mouse', val: { x: 1 } });
    const start = Date.now();
    let found;
    while (!found) {
      found = msgs.map((m) => { try { return osc2obj(m); } catch { return null; } })
        .find((o) => o && JSON.stringify(o).includes('mouse'));
      if (found) break;
      if (Date.now() - start > 3000) throw new Error(`no OSC mouse message; got ${msgs.length} datagrams`);
      await sleep(25);
    }
    assert.ok(JSON.stringify(found).includes('"x":1'), JSON.stringify(found));
  });
});
