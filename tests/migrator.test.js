const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { Migrator } = require("../src/migrator");

const execFileAsync = promisify(execFile);

test("Migrator applies up migrations, detects SHA-256 tampering, and rolls back down", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nano-migrate-"));
  const executedSql = [];

  const migrator = new Migrator({
    dir: tmpDir,
    executor: async (sql, meta) => {
      executedSql.push({ dir: meta.direction, sql: sql.trim() });
    }
  });

  const m1 = migrator.create("create_users", "sql");
  fs.writeFileSync(m1.upPath, "CREATE TABLE users (id INT);");
  fs.writeFileSync(m1.downPath, "DROP TABLE users;");

  const m2 = migrator.create("add_posts", "js");
  fs.writeFileSync(m2.upPath, "module.exports = async (ctx) => { ctx.log.push('up:' + ctx.id); };");
  fs.writeFileSync(m2.downPath, "module.exports = async (ctx) => { ctx.log.push('down:' + ctx.id); };");

  const jsLog = [];
  const applied = await migrator.up({ context: { log: jsLog } });
  assert.equal(applied.length, 2);
  assert.equal(executedSql[0].sql, "CREATE TABLE users (id INT);");
  assert.deepEqual(jsLog, ["up:" + m2.id]);

  const origSql = fs.readFileSync(m1.upPath, "utf8");
  fs.writeFileSync(m1.upPath, origSql + " -- tampered");
  await assert.rejects(() => migrator.up(), /Checksum mismatch/);
  fs.writeFileSync(m1.upPath, origSql);

  const reverted = await migrator.down({ steps: 2, context: { log: jsLog } });
  assert.equal(reverted.length, 2);
  assert.equal(migrator.status().every((s) => !s.applied), true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("CLI --help exits 0 and prints usage", async () => {
  const { stdout } = await execFileAsync(process.execPath, ["bin/cli.js", "--help"], { encoding: "utf8" });
  assert.match(stdout, /Usage: nano-migrate/);
});
