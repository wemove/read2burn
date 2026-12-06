const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { openDatabase, ensureIndexes } = require('../lib/db');
const { runMigrations } = require('../lib/migrate');
const { createLogger } = require('../lib/logger');

const logger = createLogger({ silent: true });
const projectRoot = path.resolve(__dirname, '..');

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch (err) {
    return false;
  }
}

async function withTempDir(prefix, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// Isolated runner: never touches the repo's ./data or a umzug.json in the cwd.
async function migrate(dir, { legacyDataDir = path.join(dir, 'legacy'), legacyStatePaths = [], db } = {}) {
  const database = db || await openDatabase({ filename: path.join(dir, 'read2burn.db') });
  const executed = await runMigrations({ db: database, dataDir: dir, legacyDataDir, logger, legacyStatePaths });
  await ensureIndexes(database);
  return { db: database, executed };
}

test('migrations run on a fresh data dir, keep umzug state there, and are idempotent', () =>
  withTempDir('read2burn-mig-', async (dir) => {
    const { db, executed } = await migrate(dir);
    assert.equal(executed.length, 3, 'all three migrations should execute on first run');
    assert.equal(await exists(path.join(dir, 'umzug.json')), true, 'state file must live in the data dir');

    const second = await migrate(dir, { db });
    assert.deepEqual(second.executed, [], 'second run must execute nothing');
  }));

test('existing DB with duplicate keys can still be migrated (index is created afterwards)', () =>
  withTempDir('read2burn-dup-', async (dir) => {
    await fs.writeFile(path.join(dir, 'read2burn.db'), [
      JSON.stringify({ _id: '1', key: 'abcd1234', timestamp: 1, encrypted: 'old' }),
      JSON.stringify({ _id: '2', key: 'abcd1234', timestamp: 2, encrypted: 'new' }),
      ''
    ].join('\n'));

    const { db } = await migrate(dir);
    const docs = await db.findAsync({ key: 'abcd1234' });
    assert.equal(docs.length, 1);
    assert.equal(docs[0].encrypted, 'new', 'newest entry is kept');
    await assert.rejects(db.insertAsync({ key: 'abcd1234' }), /unique/i, 'unique index must exist afterwards');
  }));

test('legacy file-layout secrets are imported into NeDB and removed from disk', () =>
  withTempDir('read2burn-legacy-', async (dir) => {
    // Legacy layout: <legacyDataDir>/<3-char dir>/<8-char key> containing { encrypted }.
    const legacyDir = path.join(dir, 'legacy', 'abc');
    await fs.mkdir(legacyDir, { recursive: true });
    await fs.writeFile(path.join(legacyDir, 'LegacyK1'), JSON.stringify({ encrypted: 'cipher:00' }));

    const { db } = await migrate(dir);

    const doc = await db.findOneAsync({ key: 'LegacyK1' });
    assert.ok(doc, 'legacy secret should be imported');
    assert.equal(doc.encrypted, 'cipher:00');
    assert.equal(await exists(legacyDir), false, 'emptied legacy directory should be removed');
  }));

test('legacy file whose key already holds a different secret is kept, not deleted', () =>
  withTempDir('read2burn-collide-', async (dir) => {
    const db = await openDatabase({ filename: path.join(dir, 'read2burn.db') });
    await db.insertAsync({ key: 'LegacyK2', timestamp: 1, encrypted: 'other:00' });
    const legacyFile = path.join(dir, 'legacy', 'abc', 'LegacyK2');
    await fs.mkdir(path.dirname(legacyFile), { recursive: true });
    await fs.writeFile(legacyFile, JSON.stringify({ encrypted: 'mine:00' }));

    await migrate(dir, { db });

    assert.equal(await exists(legacyFile), true, 'colliding legacy secret must not be destroyed');
    assert.equal((await db.findOneAsync({ key: 'LegacyK2' })).encrypted, 'other:00');
  }));

test('legacy migrations never touch the directory holding the DB file', () =>
  withTempDir('read2burn-shared-', async (dir) => {
    // An operator points READ2BURN_DB_FILE into a shared directory with unrelated content.
    await fs.mkdir(path.join(dir, 'backups'));
    await fs.writeFile(path.join(dir, 'backups', 'keepme'), 'x');
    await fs.mkdir(path.join(dir, 'cache'));

    await migrate(dir);

    assert.equal(await exists(path.join(dir, 'backups', 'keepme')), true, 'backups/ must not be renamed');
    assert.equal(await exists(path.join(dir, 'bac')), false);
    assert.equal(await exists(path.join(dir, 'cache')), true, 'empty cache/ must not be deleted');
  }));

test('state from the old <cwd>/umzug.json location is adopted, so nothing re-runs', () =>
  withTempDir('read2burn-adopt-', async (dir) => {
    const oldState = path.join(dir, 'old-umzug.json');
    await fs.writeFile(oldState, JSON.stringify([
      '01_migrate_data_directories.js',
      '02_migrate2nedb.js',
      '03_dedupe_keys_and_enforce_unique_index.js'
    ]));

    const { executed } = await migrate(dir, { legacyStatePaths: [oldState] });
    assert.deepEqual(executed, []);
    assert.equal(await exists(path.join(dir, 'umzug.json')), true);
    assert.equal(await exists(oldState), true, 'old state file is left in place');
  }));

test('migration 01 tolerates a missing legacy data directory', async () => {
  const migration = require('../migrations/01_migrate_data_directories');
  const missing = path.join(os.tmpdir(), `read2burn-missing-${Date.now()}`);
  await migration.up({ legacyDataDir: missing, logger });
  assert.equal(await exists(missing), false, 'must not create the directory as a side effect');
});

test('failed migration is logged by name without leaking the DB error message', () =>
  withTempDir('read2burn-faillog-', async (dir) => {
    // A directory where the state file should be makes umzug fail before any migration.
    await fs.mkdir(path.join(dir, 'umzug.json'));
    const stderr = await new Promise((resolve) => {
      const child = spawn(process.execPath, ['scripts/migrate.js'], {
        cwd: projectRoot,
        env: { ...process.env, READ2BURN_DB_FILE: path.join(dir, 'read2burn.db') },
        stdio: ['ignore', 'ignore', 'pipe']
      });
      let out = '';
      child.stderr.on('data', (chunk) => { out += chunk; });
      child.on('exit', (code) => resolve({ code, out }));
    });
    assert.equal(stderr.code, 1);
    const line = JSON.parse(stderr.out.trim().split('\n').pop());
    assert.equal(line.event, 'migrate_failed');
    assert.equal(line.errorName, 'MigrationError');
    assert.equal(line.cause.errorCode, 'EISDIR');
    assert.equal('reason' in line, false, 'raw error messages must not be logged');
  }));
