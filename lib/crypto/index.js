'use strict';

const { Cryptor } = require('./cryptor');
const { CryptorV2 } = require('./v2');
const { CryptorV3 } = require('./v3');

class CryptorFactory {
	V2_ID_LENGTH = CryptorV2.ID_LENGTH;
	V3_ID_LENGTH = CryptorV3.ID_LENGTH;

	createFromId(id) {
		switch (id.length) {
			case this.V2_ID_LENGTH:
				return new CryptorV2();
			case this.V3_ID_LENGTH:
				return new CryptorV3();
			default:
				return new CryptorV3();
		}
	}

	createCurrent() {
		return new CryptorV3();
	}

}

module.exports = { Cryptor, CryptorFactory, CryptorV2, CryptorV3 };
