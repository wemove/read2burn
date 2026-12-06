'use strict';

/**
 * Thin HTTP layer: parse + validate the request, call the secrets service, render.
 * All lifecycle logic (claim, decrypt, delete) lives in services/secrets.js; crypto lives
 * in lib/crypto. Dependencies are injected by app.js, this module requires nothing back.
 *
 * Never log req.url / req.query / req.body / the id / the secret (AGENTS.md invariant 1).
 */

const { buildShareUrl } = require('../lib/share-url');

const ERR_NO_SUCH_ENTRY = 'ERR_NO_SUCH_ENTRY';

/** Returns the value only if it is a non-empty string (repeated params arrive as arrays). */
function str(value) {
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function createIndexHandler({ service, config, logger }) {
	const maxSecretChars = config.maxSecretChars;

	// Prefer the configured canonical base URL. Without it, fall back to the request
	// (Host / X-Forwarded-*), which is spoofable; app.js warns about that at startup.
	function shareBaseUrl(req) {
		return config.publicBaseUrl || `${req.protocol}://${req.get('host')}/`;
	}

	function render(res, { url = '', secret = false, error, found = false, id } = {}) {
		return res.render('index', { url, secret, error, found, id });
	}

	function renderNotFound(res) {
		return render(res, { error: ERR_NO_SUCH_ENTRY });
	}

	function invalidArgument(res) {
		return res.status(422).send('Invalid argument.');
	}

	function serverError(res) {
		return res.status(500).send('Unexpected server error.');
	}

	async function handleCreate(req, res, secret) {
		if (secret.length > maxSecretChars) {
			return res.status(413).send('Argument too large.');
		}
		const result = await service.createSecret(secret);
		if (!result.ok) return serverError(res);
		const url = buildShareUrl({ baseUrl: shareBaseUrl(req), id: result.id });
		return render(res, { url, secret });
	}

	async function handleId(req, res, id) {
		// Two-step reveal (invariant 3): only POST with `show` consumes. GET only checks
		// existence, so link previewers and mail scanners can't burn the secret.
		const reveal = req.method === 'POST' && req.body && req.body.show;
		const result = reveal ? await service.reveal(id) : await service.exists(id);

		if (result.error === 'INVALID_ID') return invalidArgument(res);
		// Uniform failure (invariant 5): not found, already read and decrypt failure look the same.
		if (!result.ok) return renderNotFound(res);
		if (reveal) return render(res, { secret: result.secret, found: true });
		return render(res, { found: true, id });
	}

	return async function index(req, res) {
		// Every response may carry a secret or a share link: never cache.
		res.set('Cache-Control', 'no-store');
		try {
			const body = req.body || {};
			const query = req.query || {};

			if (body.secret !== undefined) {
				const secret = str(body.secret);
				if (secret === undefined) {
					// Empty textarea: show the blank form as before; anything else is malformed.
					return body.secret === '' ? render(res) : invalidArgument(res);
				}
				return await handleCreate(req, res, secret);
			}

			// `key` is the deprecated name of `id`, kept so old links keep working.
			const rawId = query.key ?? query.id ?? body.id;
			if (rawId !== undefined) {
				const id = str(rawId);
				if (id === undefined) return invalidArgument(res);
				return await handleId(req, res, id);
			}

			return render(res);
		} catch (err) {
			logger.error('request_failed', err);
			if (!res.headersSent) return serverError(res);
		}
	};
}

module.exports = { createIndexHandler };
