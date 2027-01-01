const test = require('node:test');
const assert = require('node:assert/strict');
const { contentPolicy } = require('../srv/content-policy');

const connect = (url) => contentPolicy(url).split('; ').find((rule) => rule.startsWith('connect-src'));

test('the web app may only call the configured assistant service', () => {
  assert.match(connect('https://assistant.example/base'), / https:\/\/assistant\.example blob:/);
  assert.doesNotMatch(connect('https://assistant.example/base'), /\/base/);
  assert.equal(connect(''), connect(undefined));
  assert.doesNotMatch(connect(''), /assistant/);
});
