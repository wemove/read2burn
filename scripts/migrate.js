'use strict';

// Runs pending migrations without starting the HTTP server: `npm run migrate`.

const { loadConfig } = require('../lib/config');
const { createLogger } = require('../lib/logger');
const { openDatabase, ensureIndexes } = require('../lib/db');
const { runMigrations } = require('../lib/migrate');

const logger = createLogger();

async function main() {
	let config;
	try {
		config = loadConfig();
	} catch (err) {
		// Config errors are our own messages and contain no secret material.
		logger.error('config_invalid', err, { reason: err.message });
		process.exit(1);
	}
	const db = await openDatabase({ filename: config.dbFile });
	const executed = await runMigrations({
		db,
		dataDir: config.dataDir,
		legacyDataDir: config.legacyDataDir,
		logger
	});
	await ensureIndexes(db);
	await db.compactDatafileAsync();
	logger.info('migrate_completed', { executed: executed.length });
}

main().catch((err) => {
	// Never log err.message here: NeDB messages embed lookup keys.
	logger.error('migrate_failed', err);
	process.exit(1);
});
