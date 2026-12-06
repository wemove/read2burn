'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const Umzug = require('umzug');

const APP_ROOT = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(APP_ROOT, 'migrations');
const STATE_FILE = 'umzug.json';

class MigrationError extends Error {
	constructor(migration, cause) {
		super(`Migration ${migration} failed.`, { cause });
		this.name = 'MigrationError';
		this.migration = migration;
	}
}

async function fileExists(p) {
	try {
		await fs.access(p);
		return true;
	} catch (err) {
		return false;
	}
}

/**
 * Before the state file moved into the data dir, umzug kept it at <cwd>/umzug.json.
 * Adopt such a file once so existing installs do not re-run every migration.
 */
async function adoptLegacyState({ statePath, legacyStatePaths, logger }) {
	if (await fileExists(statePath)) return;
	for (const candidate of legacyStatePaths) {
		if (path.resolve(candidate) === path.resolve(statePath)) continue;
		if (await fileExists(candidate)) {
			await fs.copyFile(candidate, statePath);
			logger.info('migration_state_adopted');
			return;
		}
	}
}

/**
 * Runs all pending migrations. The umzug state file lives in the data directory
 * (the Docker volume), not in the current working directory.
 * Resolves with the file names of the migrations that were executed in this run.
 *
 * legacyDataDir: where the pre-NeDB file layout lived (<app>/data). Migrations 01/02
 * only ever touch this directory, never an arbitrary directory holding the DB file.
 */
async function runMigrations({
	db,
	dataDir,
	legacyDataDir,
	logger,
	legacyStatePaths = [path.join(process.cwd(), STATE_FILE), path.join(APP_ROOT, STATE_FILE)],
}) {
	// umzug's default is <cwd>/umzug.json, which in Docker is /app/umzug.json: outside the
	// data volume, so a recreated container forgot what had run and re-ran every migration.
	// We pin the state file next to the DB instead, so it persists with the data.
	const statePath = path.join(dataDir, STATE_FILE);
	await adoptLegacyState({ statePath, legacyStatePaths, logger });

	const umzug = new Umzug({
		storage: 'json',
		storageOptions: { path: statePath },
		logging: false,
		migrations: {
			path: MIGRATIONS_DIR,
			pattern: /^\d+[\w-]+\.js$/,
			// umzug calls each migration's up/down with these params.
			params: [{ db, legacyDataDir, logger }],
		},
	});

	// Track which migration is running so a failure can be reported by name. We attach it to
	// a MigrationError instead of logging err.message, because NeDB messages embed lookup keys.
	let current = null;
	umzug.on('migrating', (name) => {
		current = name;
		logger.info('migration_started', { migration: name });
	});

	try {
		const executed = await umzug.up();
		return executed.map((migration) => path.basename(migration.file));
	} catch (err) {
		throw new MigrationError(current || 'state', err);
	}
}

module.exports = { runMigrations, MigrationError, MIGRATIONS_DIR };
