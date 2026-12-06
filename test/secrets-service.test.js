const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { openDatabase, ensureIndexes } = require('../lib/db');
const { createLogger } = require('../lib/logger');
const { createSecretsService } = require('../services/secrets');

const RETENTION_MS = 8640000000;

async function setup() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'read2burn-svc-'));
  const db = await openDatabase({ filename: path.join(dir, 'read2burn.db') });
  await ensureIndexes(db);
  const logger = createLogger({ silent: true });
  const service = createSecretsService({ db, logger, retentionMs: RETENTION_MS });
  return { dir, db, service };
}

test('a secret can be revealed exactly once and then disappears from the DB', async () => {
  const { dir, db, service } = await setup();
  try {
    const created = await service.createSecret('in-process-secret');
    assert.equal(created.ok, true);

    assert.deepEqual(await service.exists(created.id), { ok: true });
    assert.deepEqual(await service.reveal(created.id), { ok: true, secret: 'in-process-secret' });
    assert.deepEqual(await service.reveal(created.id), { error: 'NOT_FOUND' });
    assert.equal(await db.countAsync({}), 0);
  } finally {
    await db.removeAsync({}, { multi: true });
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('exists() never consumes a secret (GET must be safe)', async () => {
  const { dir, db, service } = await setup();
  try {
    const created = await service.createSecret('still-here');
    await service.exists(created.id);
    await service.exists(created.id);
    assert.deepEqual(await service.reveal(created.id), { ok: true, secret: 'still-here' });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('claimed secret is removed from disk even when decryption fails', async () => {
  const { dir, db, service } = await setup();
  try {
    const created = await service.createSecret('will-be-tampered');
    const key = created.id.slice(0, 8);

    // Simulate on-disk tampering of the ciphertext after creation.
    await db.updateAsync({ key }, { $set: { encrypted: 'deadbeef:00000000000000000000000000000000' } });

    assert.deepEqual(await service.reveal(created.id), { error: 'NOT_FOUND' });
    assert.equal(await db.countAsync({ key }), 0, 'claimed document must be removed');

    const datafile = await fs.readFile(path.join(dir, 'read2burn.db'), 'utf8');
    assert.equal(datafile.includes('deadbeef'), false, 'ciphertext must not linger in the datafile');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('purgeExpired removes only secrets older than the retention period', async () => {
  const { dir, db, service } = await setup();
  try {
    const fresh = await service.createSecret('fresh');
    const now = Date.now();
    await db.insertAsync({ key: 'OLDKEY01', timestamp: now - RETENTION_MS - 1000, encrypted: 'x:00' });

    const deleted = await service.purgeExpired(now);
    assert.equal(deleted, 1);
    assert.deepEqual(await service.exists(fresh.id), { ok: true });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('invalid ids are rejected without touching the database', async () => {
  const { dir, service } = await setup();
  try {
    assert.deepEqual(await service.exists('not-a-valid-id'), { error: 'INVALID_ID' });
    assert.deepEqual(await service.reveal('not-a-valid-id'), { error: 'INVALID_ID' });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
