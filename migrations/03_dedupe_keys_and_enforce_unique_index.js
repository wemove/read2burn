'use strict';

// Removes duplicate keys (keeping one per key) and ensures the unique index on `key`.
// Idempotent: on a clean DB it only re-asserts the index.

function consumedRank(doc) {
	return doc && doc.consumed === true ? 1 : 0;
}

function timestampValue(doc) {
	return Number.isFinite(doc && doc.timestamp) ? doc.timestamp : 0;
}

function chooseEntryToKeep(entries) {
	// Keep-policy for duplicate keys:
	// 1) prefer unconsumed entries (still readable),
	// 2) then keep the newest by timestamp,
	// 3) then choose deterministically by _id.
	const sorted = entries.slice().sort(function (a, b) {
		const consumedDiff = consumedRank(a) - consumedRank(b);
		if (consumedDiff !== 0) return consumedDiff;

		const timestampDiff = timestampValue(b) - timestampValue(a);
		if (timestampDiff !== 0) return timestampDiff;

		return String(a._id).localeCompare(String(b._id));
	});
	return sorted[0];
}

module.exports = {
	up: async ({ db, logger }) => {
		const docs = await db.findAsync({});

		const entriesByKey = new Map();
		for (const doc of docs) {
			if (!doc || !doc.key) continue;
			const group = entriesByKey.get(doc.key) || [];
			group.push(doc);
			entriesByKey.set(doc.key, group);
		}

		const idsToRemove = [];
		for (const entries of entriesByKey.values()) {
			if (entries.length <= 1) continue;
			const entryToKeep = chooseEntryToKeep(entries);
			for (const entry of entries) {
				if (entry._id !== entryToKeep._id) idsToRemove.push(entry._id);
			}
		}

		if (idsToRemove.length) {
			const numRemoved = await db.removeAsync({ _id: { $in: idsToRemove } }, { multi: true });
			logger.info('duplicate_entries_removed', { numRemoved });
		} else {
			logger.info('no_duplicate_entries');
		}

		// Re-ensure uniqueness after cleanup so future writes cannot recreate duplicates.
		await db.ensureIndexAsync({ fieldName: 'key', unique: true });
	},

	down: async () => {
		throw new Error('Migration 03 cannot be reverted.');
	}
};
