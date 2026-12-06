'use strict';

/**
 * Composition root. Builds config -> logger -> db -> migrations -> service -> app -> listen.
 * Nothing in the project requires this file (AGENTS.md: dependency rule).
 *   node app.js       start the server (signal-aware)
 *   require('./app') { createApp, start } for tests and embedding
 */

const http = require('node:http');
const path = require('node:path');
const express = require('express');
const bodyParser = require('body-parser');
const cron = require('node-cron');
const i18n = require('i18n');

const { loadConfig } = require('./lib/config');
const { createLogger } = require('./lib/logger');
const { openDatabase, ensureIndexes } = require('./lib/db');
const { runMigrations } = require('./lib/migrate');
const { createSecretsService } = require('./services/secrets');
const { createIndexHandler } = require('./routes');

const SHUTDOWN_GRACE_MS = 5000;

/** Builds the Express app from already-constructed dependencies. No I/O happens here. */
function createApp({ config, service, logger }) {
	const app = express();

	i18n.configure({
		locales: ['en', 'de'],
		directory: path.join(__dirname, 'locales'),
		defaultLocale: 'en'
	});

	// default: using 'accept-language' header to guess language settings
	app.use(i18n.init);
	app.set('views', path.join(__dirname, 'views'));
	app.set('view engine', 'ejs');
	app.locals.maxSecretChars = config.maxSecretChars;
	app.locals.maxSecretCharsWarning = config.maxSecretCharsWarning;
	app.use(express.static(path.join(__dirname, 'public')));
	app.use(bodyParser.urlencoded({ extended: false, limit: `${config.maxRequestBodyBytes}b` }));
	app.enable('trust proxy');
	app.disable('x-powered-by');

	const index = createIndexHandler({ service, config, logger });
	app.get('/', index);
	app.post('/', index);

	return app;
}

/**
 * Boots the application: opens the DB, runs migrations (awaited, so a failure keeps the
 * server from listening), starts HTTP, schedules the purge and installs signal handlers.
 * Resolves with a handle whose close() shuts everything down.
 */
async function start(config = loadConfig(), { logger = createLogger() } = {}) {
	if (!config.publicBaseUrl) {
		logger.warn('public_url_unset', { message: 'READ2BURN_PUBLIC_URL is not set; share links use the request host.' });
	}

	// Startup order matters; each step only runs if the previous one succeeded:
	//   1. open DB (no index yet)  2. migrations  3. unique index  4. listen  5. schedule purge
	// Because everything is awaited, a failed migration rejects start() and the process
	// exits(1) *without ever listening* (previously the server started regardless).
	const db = await openDatabase({ filename: config.dbFile });

	// The unique index on `key` is created only AFTER the migrations: an older DB may still
	// contain duplicate keys, and migration 03 is what removes them. Creating the index first
	// would make startup fail on exactly the data the migration is meant to repair.
	const migrations = await runMigrations({
		db,
		dataDir: config.dataDir,
		legacyDataDir: config.legacyDataDir,
		logger
	});
	await ensureIndexes(db);
	logger.info('migrations_ready', { executed: migrations.length });

	// Dependencies are passed down explicitly (db -> service -> routes); no module requires
	// this file back, which is what removed the old app.js <-> routes/migrations cycle.
	const service = createSecretsService({ db, logger, retentionMs: config.retentionMs });
	const app = createApp({ config, service, logger });

	const server = http.createServer(app);
	await new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(config.port, () => {
			server.removeListener('error', reject);
			resolve();
		});
	});
	const port = server.address().port;
	logger.info('server_listening', { port });

	const purgeTask = cron.schedule(config.cleanupCron, async () => {
		try {
			const deleted = await service.purgeExpired();
			logger.info('purge_completed', { deleted });
		} catch (err) {
			logger.error('purge_failed', err);
		}
	});

	// close() is idempotent (the same promise is returned on repeated calls), so a SIGTERM
	// racing with a manual close() in a test cannot shut things down twice. It also removes
	// the signal handlers, so in-process tests that call start() repeatedly don't leak them.
	let closing = null;
	const close = () => {
		if (!closing) {
			closing = (async () => {
				process.off('SIGTERM', onSignal);
				process.off('SIGINT', onSignal);
				purgeTask.stop();
				// Let in-flight requests finish: a reveal has already deleted its secret,
				// so cutting its response would lose the secret for good. Idle keep-alive
				// sockets are closed now; anything still busy is forced after a grace period
				// (below Docker's default 10 s stop timeout).
				const closed = new Promise((resolve) => server.close(resolve));
				server.closeIdleConnections();
				const force = setTimeout(() => server.closeAllConnections(), SHUTDOWN_GRACE_MS);
				force.unref();
				await closed;
				clearTimeout(force);
				// Final compaction rewrites the append-only datafile so it holds no stale entries.
				await db.compactDatafileAsync();
				logger.info('server_stopped');
			})();
		}
		return closing;
	};

	function onSignal(signal) {
		logger.info('shutdown_requested', { signal });
		close().then(
			() => process.exit(0),
			(err) => {
				logger.error('shutdown_failed', err);
				process.exit(1);
			}
		);
	}
	process.on('SIGTERM', onSignal);
	process.on('SIGINT', onSignal);

	return { app, server, db, service, port, close };
}

// Only run when executed directly (`node app.js`, Docker CMD). Requiring this file from a
// test must not start a server as a side effect; tests call start()/createApp() themselves.
if (require.main === module) {
	const logger = createLogger();
	let config;
	try {
		config = loadConfig();
	} catch (err) {
		// Config errors are our own fixed messages (no secret material), so the reason is safe
		// to log; it is what tells the operator which env var is wrong.
		logger.error('config_invalid', err, { reason: err.message });
		process.exit(1);
	}
	start(config, { logger }).catch((err) => {
		logger.error('startup_failed', err);
		process.exit(1);
	});
}

module.exports = { createApp, start };
