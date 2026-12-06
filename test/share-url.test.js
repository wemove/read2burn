'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildShareUrl } = require('../lib/share-url');

const ID = 'a'.repeat(68);

test('buildShareUrl appends id to a root base URL', () => {
	assert.equal(buildShareUrl({ baseUrl: 'https://safe.example/', id: ID }), `https://safe.example/?id=${ID}`);
});

test('buildShareUrl keeps a context path', () => {
	assert.equal(
		buildShareUrl({ baseUrl: 'https://safe.example/read2burn/', id: ID }),
		`https://safe.example/read2burn/?id=${ID}`
	);
});

test('buildShareUrl accepts a URL object', () => {
	assert.equal(buildShareUrl({ baseUrl: new URL('http://localhost:3300/'), id: ID }), `http://localhost:3300/?id=${ID}`);
});

test('buildShareUrl replaces any query or fragment on the base URL', () => {
	assert.equal(buildShareUrl({ baseUrl: 'https://safe.example/?x=1#frag', id: ID }), `https://safe.example/?id=${ID}`);
});
