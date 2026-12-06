'use strict';

// Pre-NeDB layout: long directory names under the data dir are shortened to 3 characters.
// Idempotent: once shortened (or missing), nothing matches on the next run.

const fs = require('node:fs/promises');
const path = require('node:path');

const SAFE_NAME = /^[A-Za-z0-9]+$/;

async function listDirectory(dir) {
	try {
		return await fs.readdir(dir);
	} catch (err) {
		if (err.code === 'ENOENT') return []; // no data dir, nothing to migrate
		throw err;
	}
}

async function isEmptyDirectory(dir) {
	return (await fs.readdir(dir)).length === 0;
}

async function statOrNull(p) {
	try {
		return await fs.stat(p);
	} catch (err) {
		if (err.code === 'ENOENT') return null;
		throw err;
	}
}

module.exports = {
	// Only the fixed legacy dir (<app>/data) is scanned, never the configured DB directory.
	up: async ({ legacyDataDir: dataDir, logger }) => {
		for (const name of await listDirectory(dataDir)) {
			if (!SAFE_NAME.test(name)) continue;
			const dir = path.join(dataDir, name);
			const stat = await statOrNull(dir);
			if (!stat || !stat.isDirectory()) continue;

			if (await isEmptyDirectory(dir)) {
				await fs.rmdir(dir);
				logger.info('migration_removed_empty_dir');
				continue;
			}
			if (name.length <= 3) continue;

			const target = path.join(dataDir, name.slice(0, 3));
			const targetStat = await statOrNull(target);
			if (!targetStat) {
				await fs.rename(dir, target);
				logger.info('migration_renamed_dir');
				continue;
			}
			if (!targetStat.isDirectory()) {
				logger.warn('migration_target_not_directory');
				continue;
			}

			// Target already exists: move the files over, then drop the emptied source directory.
			for (const file of await fs.readdir(dir)) {
				const dst = path.join(target, file);
				if (await statOrNull(dst)) logger.warn('migration_overwriting_file');
				await fs.rename(path.join(dir, file), dst);
			}
			if (await isEmptyDirectory(dir)) await fs.rmdir(dir);
			logger.info('migration_merged_dir');
		}
	},

	down: async () => {
		throw new Error('Migration 01 cannot be reverted.');
	}
};
