'use strict';

/**
 * Builds the share link from an absolute base URL (origin + optional context
 * path ending in '/'). Pure: knows nothing about HTTP requests; the caller
 * decides where the base URL comes from.
 */
function buildShareUrl({ baseUrl, id }) {
	return new URL(`?id=${id}`, baseUrl).toString();
}

module.exports = { buildShareUrl };
