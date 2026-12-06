'use strict';

// Wire format V3 (68-char id, AES-256-GCM, payload `cipherHex:tagHex`).
// Frozen: changing the format requires a new CryptorV4 (AGENTS.md invariant 4).

const crypto = require('crypto');
const { Cryptor } = require('./cryptor');

class CryptorV3 extends Cryptor {

	static KEY_LENGTH = 8;
	static PASSWORD_LENGTH = 32;
	static IV_LENGTH = 12;
	static SALT_LENGTH = 16;
	static TAG_LENGTH = 16;
	static ID_LENGTH = this.KEY_LENGTH + this.PASSWORD_LENGTH + this.IV_LENGTH + this.SALT_LENGTH;
	CIPHER_ALGORITHM = "aes-256-gcm"

	password = null;
	iV = null;
	salt = null;

	constructor() {
		super();
		this.KEY_LENGTH = CryptorV3.KEY_LENGTH;
	}

	encrypt(message) {
		// store in members to be used later to create the parameter 'id'
		this.password = Buffer.from(this.uid(CryptorV3.PASSWORD_LENGTH)).subarray(0, 32);
		this.iV = Buffer.from(this.uid(CryptorV3.IV_LENGTH)).subarray(0, 12);
		this.salt = Buffer.from(this.uid(CryptorV3.SALT_LENGTH)).subarray(0, 16);

		const passKey = crypto.scryptSync(this.password, this.salt, 32);
		const cipher = crypto.createCipheriv(this.CIPHER_ALGORITHM, passKey, this.iV);
		const cipherHex = cipher.update(message, 'utf8', 'hex') + cipher.final('hex');
		const authTagHex = cipher.getAuthTag().toString('hex');
		return `${cipherHex}:${authTagHex}`;
	}

	decrypt(message, id) {
		const baseBuf = Buffer.from(id);
		const password = baseBuf.subarray(CryptorV3.KEY_LENGTH, CryptorV3.KEY_LENGTH + CryptorV3.PASSWORD_LENGTH);
		const iV = baseBuf.subarray(CryptorV3.KEY_LENGTH + CryptorV3.PASSWORD_LENGTH, CryptorV3.KEY_LENGTH + CryptorV3.PASSWORD_LENGTH + CryptorV3.IV_LENGTH);
		const salt = baseBuf.subarray(CryptorV3.KEY_LENGTH + CryptorV3.PASSWORD_LENGTH + CryptorV3.IV_LENGTH, CryptorV3.KEY_LENGTH + CryptorV3.PASSWORD_LENGTH + CryptorV3.IV_LENGTH + CryptorV3.SALT_LENGTH);

		const separatorIdx = message.lastIndexOf(':');
		if (separatorIdx < 1 || separatorIdx >= message.length - 1) {
			throw new Error('Invalid encrypted payload format.');
		}
		const cipherHex = message.slice(0, separatorIdx);
		const authTagHex = message.slice(separatorIdx + 1);
		if (authTagHex.length !== CryptorV3.TAG_LENGTH * 2 || !authTagHex.match(/^[a-f0-9]+$/i)) {
			throw new Error('Invalid authentication tag format.');
		}

		const passKey = crypto.scryptSync(password, salt, 32);
		const decipher = crypto.createDecipheriv(this.CIPHER_ALGORITHM, passKey, iV);
		decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
		return decipher.update(cipherHex, 'hex', 'utf8') + decipher.final('utf8');
	}

	getId() {
		return this.key.toString() + this.password.toString() + this.iV.toString() + this.salt.toString();
	}

	validateId(id) {
		return id.length == CryptorV3.ID_LENGTH && id.match(/^[a-zA-Z0-9]+$/);
	}

}

module.exports = { CryptorV3 };
