'use strict';

const path = require('path');

const DEFAULT_PORT = 3300;
const DEFAULT_DB_FILE = 'data/read2burn.db';
const DEFAULT_MAX_SECRET_CHARS = 4000;
const DEFAULT_CLEANUP_CRON = '12 1 * * *';
const DEFAULT_RETENTION_MS = 8640000000; // 100 days
const URLENCODED_BYTES_PER_CHAR = 12;
const URLENCODED_FORM_OVERHEAD_BYTES = 8192;

function parsePublicBaseUrl(raw) {
	const value = (raw || '').trim();
	if (!value) return '';

	let parsed;
	try {
		parsed = new URL(value);
	} catch (err) {
		throw new Error('READ2BURN_PUBLIC_URL must be a valid absolute URL.');
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new Error('READ2BURN_PUBLIC_URL must use http or https.');
	}
	// Keep optional base path to support context-path deployments.
	if (!parsed.pathname || parsed.pathname === '') {
		parsed.pathname = '/';
	} else if (!parsed.pathname.endsWith('/')) {
		parsed.pathname = `${parsed.pathname}/`;
	}
	parsed.search = '';
	parsed.hash = '';
	return parsed.toString();
}

function parsePort(raw) {
	if (raw === undefined || raw === '') return DEFAULT_PORT;
	const port = Number(raw);
	if (!Number.isInteger(port) || port < 0 || port > 65535) {
		throw new Error('PORT must be an integer between 0 and 65535.');
	}
	return port;
}

/**
 * Parses and validates all environment configuration. Fails fast on invalid values.
 * Takes the env object as a parameter so tests can build configs without mutating process.env.
 */
function loadConfig(env = process.env) {
	const envMaxSecretChars = Number.parseInt(env.READ2BURN_MAX_SECRET_CHARS || '', 10);
	const maxSecretChars = Number.isInteger(envMaxSecretChars) && envMaxSecretChars > 0
		? envMaxSecretChars
		: DEFAULT_MAX_SECRET_CHARS;

	const dbFile = path.resolve(env.READ2BURN_DB_FILE || DEFAULT_DB_FILE);

	return {
		port: parsePort(env.PORT),
		maxSecretChars,
		maxSecretCharsWarning: Math.max(1, maxSecretChars - Math.max(10, Math.floor(maxSecretChars * 0.01))),
		maxRequestBodyBytes: (maxSecretChars * URLENCODED_BYTES_PER_CHAR) + URLENCODED_FORM_OVERHEAD_BYTES,
		publicBaseUrl: parsePublicBaseUrl(env.READ2BURN_PUBLIC_URL),
		dbFile,
		// Migration state and the DB file share this directory, i.e. the Docker data volume.
		dataDir: path.dirname(dbFile),
		// Pre-NeDB file layout location (fixed, as in the original migrations). Legacy
		// migrations only scan this directory, never wherever READ2BURN_DB_FILE points.
		legacyDataDir: path.resolve(__dirname, '..', 'data'),
		cleanupCron: DEFAULT_CLEANUP_CRON,
		retentionMs: DEFAULT_RETENTION_MS,
	};
}

module.exports = { loadConfig, DEFAULT_RETENTION_MS };
