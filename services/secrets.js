'use strict';

const { CryptorFactory } = require('../lib/crypto');

const MAX_INSERT_RETRIES = 10;

function isDuplicateKeyError(err) {
	if (!err) return false;
	if (err.errorType === 'uniqueViolated') return true;
	const message = String(err.message || '').toLowerCase();
	return message.includes('unique') && message.includes('key');
}

/**
 * Secret lifecycle: create, exists, reveal (read-once), purge.
 * Results are typed so the HTTP layer decides how to render them:
 *   { ok: true, ... } | { error: 'INVALID_ID' | 'NOT_FOUND' | 'KEY_CONFLICT' }
 * Expected to be used only by routes and scripts; never logs decryption material.
 */
function createSecretsService({ db, logger, retentionMs }) {
	const factory = new CryptorFactory();

	function parseId(id) {
		const cryptor = factory.createFromId(id);
		if (!cryptor.validateId(id)) return null;
		return { cryptor, key: cryptor.parseKey(id) };
	}

	// Key collisions: the 8-char lookup key is random, so two secrets can (rarely) draw the
	// same one. The unique index rejects the second insert; we then draw a fresh key AND
	// re-encrypt (new password/IV/salt) so the share id always matches the stored document.
	async function createSecret(plaintext) {
		for (let attempt = 1; attempt <= MAX_INSERT_RETRIES; attempt++) {
			const cryptor = factory.createCurrent();
			const key = cryptor.createKey();
			const encrypted = cryptor.encrypt(plaintext);
			try {
				await db.insertAsync({ key, timestamp: Date.now(), encrypted });
			} catch (err) {
				if (isDuplicateKeyError(err)) continue; // unlikely key collision: draw a new key
				throw err;
			}
			return { ok: true, id: cryptor.getId() };
		}
		logger.error('key_allocation_failed', new Error('Exhausted key retries'));
		return { error: 'KEY_CONFLICT' };
	}

	/** Non-consuming lookup used by the confirmation page (GET). */
	async function exists(id) {
		const parsed = parseId(id);
		if (!parsed) return { error: 'INVALID_ID' };
		try {
			const doc = await db.findOneAsync({ key: parsed.key, consumed: { $ne: true } });
			return doc && doc.encrypted ? { ok: true } : { error: 'NOT_FOUND' };
		} catch (err) {
			logger.error('db_lookup_failed', err);
			return { error: 'NOT_FOUND' };
		}
	}

	/**
	 * Read-once reveal. The atomic claim happens before decryption. Once claimed, the
	 * document is always removed and the datafile compacted, even if decryption fails.
	 */
	async function reveal(id) {
		const parsed = parseId(id);
		if (!parsed) return { error: 'INVALID_ID' };
		const { cryptor, key } = parsed;

		// Step 1 - atomic claim. The query only matches a not-yet-consumed document and flips
		// `consumed` in the same operation, so of two concurrent reveals exactly one gets
		// numAffected === 1. The other sees nothing and reports NOT_FOUND. (Read-once.)
		// `encrypted: $exists` keeps us from claiming (and later deleting) malformed docs.
		let claimed = null;
		try {
			const result = await db.updateAsync(
				{ key, consumed: { $ne: true }, encrypted: { $exists: true } },
				{ $set: { consumed: true, consumedAt: Date.now() } },
				{ returnUpdatedDocs: true }
			);
			claimed = result.numAffected ? result.affectedDocuments : null;
		} catch (err) {
			logger.error('db_claim_failed', err);
			return { error: 'NOT_FOUND' };
		}
		if (!claimed) return { error: 'NOT_FOUND' };

		// Step 2 - decrypt only AFTER winning the claim. A failure here (wrong key part,
		// tampered ciphertext) is logged by error type only and surfaced to the caller as the
		// same NOT_FOUND as every other failure, so responses can't be used to tell cases apart.
		let secret = null;
		try {
			secret = cryptor.decrypt(claimed.encrypted, id);
		} catch (err) {
			logger.error('decrypt_failed', err);
		}

		// Step 3 - always delete, success or failure. Previously the removal sat inside the
		// success path, so a failed decrypt left the ciphertext on disk (marked consumed)
		// for up to 100 days even though it could never be read again.
		await removeClaimed(claimed._id);

		return secret === null ? { error: 'NOT_FOUND' } : { ok: true, secret };
	}

	async function removeClaimed(_id) {
		try {
			await db.removeAsync({ _id }, {});
			await db.compactDatafileAsync();
		} catch (err) {
			logger.error('db_remove_failed', err);
		}
	}

	/** Deletes secrets older than the retention period. Returns the number removed. */
	async function purgeExpired(now = Date.now()) {
		const expireTime = now - retentionMs;
		const numDeleted = await db.removeAsync({ timestamp: { $lte: expireTime } }, { multi: true });
		await db.compactDatafileAsync();
		return numDeleted;
	}

	return { createSecret, exists, reveal, purgeExpired };
}

module.exports = { createSecretsService };
