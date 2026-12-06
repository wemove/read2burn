'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const Datastore = require('@seald-io/nedb');

/**
 * Opens and loads the NeDB datastore. Deliberately does NOT create the unique index:
 * an existing DB may still contain duplicate keys, which migration 03 removes.
 * Call ensureIndexes() after migrations have run.
 */
async function openDatabase({ filename }) {
	await fs.mkdir(path.dirname(filename), { recursive: true });
	const db = new Datastore({ filename, autoload: false });
	await db.loadDatabaseAsync();
	return db;
}

/** Ensures the unique index on `key` (needed by the atomic read-once claim and the insert retry). */
async function ensureIndexes(db) {
	await db.ensureIndexAsync({ fieldName: 'key', unique: true });
}

module.exports = { openDatabase, ensureIndexes };
