'use strict';

// Wire format V2 (72-char id, AES-256-CBC). Decrypt-only compatibility path:
// new secrets are created with CryptorV3. Do not change the format (AGENTS.md invariant 4).

const crypto = require('crypto');
const { Cryptor } = require('./cryptor');

class CryptorV2 extends Cryptor {

	static KEY_LENGTH = 8;
	static PASSWORD_LENGTH = 32;
	static IV_LENGTH = 16;
	static SALT_LENGTH = 16;
	static ID_LENGTH = this.KEY_LENGTH + this.PASSWORD_LENGTH + this.IV_LENGTH + this.SALT_LENGTH;
	CIPHER_ALGORITHM = "aes-256-cbc"

	password = null;
	iV = null;
	salt = null;

	constructor() {
		super();
		this.KEY_LENGTH = CryptorV2.KEY_LENGTH;
	}

	encrypt( message ) {
		// store in members to be used later to create the parameter 'id'
		this.password  = Buffer.from(this.uid(CryptorV2.PASSWORD_LENGTH)).subarray(0, 32);
		this.iV = Buffer.from(this.uid(CryptorV2.IV_LENGTH)).subarray(0, 16);
		this.salt = Buffer.from(this.uid(CryptorV2.SALT_LENGTH)).subarray(0, 16);

		const passKey = crypto.scryptSync(this.password, this.salt, 32);
		const cipher = crypto.createCipheriv(this.CIPHER_ALGORITHM, passKey, this.iV);
		return cipher.update(message, 'utf8', 'hex') + cipher.final('hex');
	}

	decrypt(message, id ) {
		const baseBuf = Buffer.from(id);
		const password = baseBuf.subarray(CryptorV2.KEY_LENGTH, CryptorV2.KEY_LENGTH + CryptorV2.PASSWORD_LENGTH)
		const iV = baseBuf.subarray(CryptorV2.KEY_LENGTH + CryptorV2.PASSWORD_LENGTH, CryptorV2.KEY_LENGTH + CryptorV2.PASSWORD_LENGTH + CryptorV2.IV_LENGTH)
		const salt = baseBuf.subarray(CryptorV2.KEY_LENGTH + CryptorV2.PASSWORD_LENGTH + CryptorV2.IV_LENGTH, CryptorV2.KEY_LENGTH + CryptorV2.PASSWORD_LENGTH + CryptorV2.IV_LENGTH + CryptorV2.SALT_LENGTH)

		const passKey = crypto.scryptSync(password, salt, 32);
		const decipher = crypto.createDecipheriv(this.CIPHER_ALGORITHM, passKey, iV);
		return decipher.update(message, 'hex', 'utf8') + decipher.final('utf8');
	}

	getId() {
		return this.key.toString() + this.password.toString() + this.iV.toString() + this.salt.toString();
	}

	validateId(id) {
		return id.length == CryptorV2.ID_LENGTH && id.match(/^[a-zA-Z0-9]+$/);
	}

}

module.exports = { CryptorV2 };
