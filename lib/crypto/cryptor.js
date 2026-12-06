'use strict';

const crypto = require('crypto');
const BASE62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const base62 = require('base-x')(BASE62);

class Cryptor {

	KEY_LENGTH = 8;

	key = null;

	encrypt( message ) {
		throw new Error('This method must be implemented by concrete classes.');
	}

	decrypt( message, key ) {
		throw new Error('This method must be implemented by concrete classes.');
	}

	getId( id ) {
		throw new Error('This method must be implemented by concrete classes.');
	}

	validateId( id ) {
		throw new Error('This method must be implemented by concrete classes.');
	}

	parseKey(id) {
		return id.substr(0, this.KEY_LENGTH);
	}

	createKey() {
		this.key = this.uid(this.KEY_LENGTH);
		return this.key;
	}

	uid(len) {
		return base62.encode(crypto.randomBytes(len)).slice(0, len);
	}

}

module.exports = { Cryptor };
