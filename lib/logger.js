'use strict';

/**
 * Minimal JSON-line logger (one event per line, easy to grep/ship). `silent` is for tests. Error logs carry only the error name/type/code,
 * never the message or any request/DB data (AGENTS.md invariant 1).
 */
// Error messages are never logged: NeDB messages embed lookup keys.
function describeError(err) {
	return {
		errorName: err && err.name,
		errorType: err && err.errorType,
		errorCode: err && err.code,
	};
}

function createLogger({ stdout = process.stdout, stderr = process.stderr, silent = false } = {}) {
	const write = (stream, level, event, fields) => {
		if (silent) return;
		stream.write(`${JSON.stringify({ time: new Date().toISOString(), level, event, ...fields })}\n`);
	};

	return {
		info: (event, fields = {}) => write(stdout, 'info', event, fields),
		warn: (event, fields = {}) => write(stdout, 'warn', event, fields),
		error: (event, err, fields = {}) => write(stderr, 'error', event, {
			...fields,
			...describeError(err),
			migration: err && err.migration,
			cause: err && err.cause ? describeError(err.cause) : undefined,
		}),
	};
}

module.exports = { createLogger };
