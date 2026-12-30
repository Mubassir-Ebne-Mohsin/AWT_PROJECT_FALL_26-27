const test = require('node:test'), assert = require('node:assert/strict');
const { inside, allowedSocket } = require('./support.cjs');
const path = require('node:path');
const c = { pgPort: 55439, httpPort: 55440 };
test('permits only the two loopback fixture sockets', () => {
  for (const host of ['127.0.0.1', 'localhost', '::1']) for (const port of [55439,55440]) assert.equal(allowedSocket(c, port, host), true);
});
test('rejects owner ports, outside hosts, pipes and model endpoints', () => {
  for (const port of [3000,5001,5432,5433,6379,11434,443]) assert.equal(allowedSocket(c,port,'127.0.0.1'),false);
  for (const host of ['example.com','192.168.1.1','127.0.0.1.evil.invalid','0.0.0.0']) assert.equal(allowedSocket(c,55439,host),false);
  assert.equal(allowedSocket(c,55439,'127.0.0.1','\\\\.\\pipe\\dockerDesktopLinuxEngine'),false);
});
test('owned-path validation rejects parent escapes, siblings and the root itself', () => {
  const root = path.resolve('owned'); assert.equal(inside(root,path.join(root,'child')),true);
  for(const other of [root,path.resolve('owned-other'),path.resolve('elsewhere'),path.resolve('owned','..')]) assert.equal(inside(root,other),false);
});
