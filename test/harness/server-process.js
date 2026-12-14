'use strict';
// Child process wrapper around drawsocket-server.js (the server forks a cache
// worker on require and cannot be stopped in-process, so tests kill this process).
const path = require('node:path');
const root = path.resolve(__dirname, '..', '..');
const drawsocket = require(path.join(root, 'drawsocket-server.js'));

const opts = JSON.parse(process.env.DRAWSOCKET_TEST_OPTS || '{}');
const { useDefaultOutlet, ...rest } = opts;

const initObj = {
  http_port: 0,
  node_path: path.join(root, 'node_modules'),
  ...rest,
  post: (...a) => process.send({ type: 'post', args: a.map(String) }),
};
if (!useDefaultOutlet) initObj.outlet = (o) => process.send({ type: 'outlet', val: o });

drawsocket.init(initObj);
drawsocket.start();

process.on('message', (m) => {
  if (m.type === 'input') drawsocket.processInputObj(m.obj);
  else if (m.type === 'call') drawsocket[m.fn](...(m.args || []));
});
