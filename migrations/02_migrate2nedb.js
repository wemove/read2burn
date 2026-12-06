'use strict';

// Pre-NeDB file layout -> NeDB. Each legacy file is <dataDir>/<dir>/<key> containing
// JSON { encrypted }. Imported entries are removed from disk once stored.
// Idempotent: a file whose secret is already stored under its key is just removed.
// If the key holds a *different* secret, the file is kept and a warning logged.

const fs = require('node:fs/promises');
const path = require('node:path');

const SAFE_NAME = /^[A-Za-z0-9]+$/;

async function listDirectory(dir) {
	try {
		return await fs.readdir(dir);
	} catch (err) {
		if (err.code === 'ENOENT') return [];
		throw err;
	}
}

async function isEmptyDirectory(dir) {
	return (await fs.readdir(dir)).length === 0;
}

function isDuplicateKeyError(err) {
	return err && err.errorType === 'uniqueViolated';
}

async function importFile(db, filePath, key, logger) {
	const stat = await fs.stat(filePath);
	if (!stat.isFile()) return;

	let encrypted;
	try {
		encrypted = JSON.parse(await fs.readFile(filePath, 'utf8')).encrypted;
	} catch (err) {
		logger.warn('legacy_file_unreadable');
		return;
	}
	if (typeof encrypted !== 'string') {
		logger.warn('legacy_file_without_secret');
		return;
	}

	// No unique index exists yet while migrations run, so check for the key explicitly.
	const existing = await db.findAsync({ key });
	if (existing.length === 0) {
		try {
			await db.insertAsync({ key, timestamp: new Date(stat.ctime).getTime(), encrypted });
			logger.info('legacy_secret_imported');
		} catch (err) {
			if (!isDuplicateKeyError(err)) throw err;
			logger.warn('legacy_key_collision_file_kept');
			return;
		}
	} else if (!existing.some((doc) => doc.encrypted === encrypted)) {
		// Same key, different secret: keep the file rather than destroy a secret.
		logger.warn('legacy_key_collision_file_kept');
		return;
	} else {
		logger.info('legacy_secret_already_present');
	}
	await fs.rm(filePath, { force: true });
}

module.exports = {
	// Only the fixed legacy dir (<app>/data) is scanned, never the configured DB directory.
	up: async ({ db, legacyDataDir: dataDir, logger }) => {
		for (const name of await listDirectory(dataDir)) {
			if (!SAFE_NAME.test(name)) continue;
			const dirPath = path.join(dataDir, name);
			const stat = await fs.stat(dirPath);
			if (!stat.isDirectory()) continue;

			if (await isEmptyDirectory(dirPath)) {
				await fs.rmdir(dirPath);
				logger.info('migration_removed_empty_dir');
				continue;
			}

			for (const file of await fs.readdir(dirPath)) {
				if (!SAFE_NAME.test(file)) continue;
				await importFile(db, path.join(dirPath, file), file, logger);
			}
			if (await isEmptyDirectory(dirPath)) await fs.rmdir(dirPath);
		}
	},

	down: async () => {
		throw new Error('Migration 02 cannot be reverted.');
	}
};
