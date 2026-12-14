const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function sha256(content) {
  return crypto.createHash("sha256").update(String(content), "utf8").digest("hex");
}

function sanitizeSlug(name) {
  return String(name || "migration")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "migration";
}

class Migrator {
  constructor(opts = {}) {
    if (!opts.dir) throw new Error("migrations dir is required");
    this.dir = path.resolve(opts.dir);
    this.stateFile = path.resolve(opts.stateFile || path.join(this.dir, ".migrations-state.json"));
    this.executor = opts.executor || (async () => {});
    this.verifyChecksums = opts.verifyChecksums !== false;
  }

  ensureDir() {
    if (!fs.existsSync(this.dir)) {
      fs.mkdirSync(this.dir, { recursive: true });
    }
  }

  loadState() {
    if (!fs.existsSync(this.stateFile)) {
      return { applied: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(this.stateFile, "utf8"));
    return { applied: Array.isArray(parsed.applied) ? parsed.applied : [] };
  }

  saveState(state) {
    const parent = path.dirname(this.stateFile);
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
    fs.writeFileSync(this.stateFile, JSON.stringify(state, null, 2));
  }

  create(name, ext = "sql") {
    this.ensureDir();
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const id = stamp + "_" + sanitizeSlug(name);
    const upPath = path.join(this.dir, id + ".up." + ext);
    const downPath = path.join(this.dir, id + ".down." + ext);

    if (ext === "js") {
      fs.writeFileSync(upPath, "module.exports = async function up(ctx) {\n  // TODO: apply migration\n};\n");
      fs.writeFileSync(downPath, "module.exports = async function down(ctx) {\n  // TODO: revert migration\n};\n");
    } else {
      fs.writeFileSync(upPath, "-- Migration UP: " + id + "\n");
      fs.writeFileSync(downPath, "-- Migration DOWN: " + id + "\n");
    }
    return { id, upPath, downPath };
  }

  discover() {
    if (!fs.existsSync(this.dir)) return [];
    const files = fs.readdirSync(this.dir).sort();
    const map = new Map();

    for (const file of files) {
      const match = /^(.+)\.(up|down)\.(sql|js)$/.exec(file);
      if (!match) continue;
      const [, id, dirType, ext] = match;
      if (!map.has(id)) {
        map.set(id, { id, ext, upFile: null, downFile: null, checksum: null });
      }
      const entry = map.get(id);
      const fullPath = path.join(this.dir, file);
      if (dirType === "up") {
        entry.upFile = fullPath;
        entry.checksum = sha256(fs.readFileSync(fullPath, "utf8"));
      } else {
        entry.downFile = fullPath;
      }
    }

    return Array.from(map.values())
      .filter((m) => m.upFile !== null)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  status() {
    const discovered = this.discover();
    const state = this.loadState();
    const appliedMap = new Map(state.applied.map((a) => [a.id, a]));

    return discovered.map((m) => {
      const record = appliedMap.get(m.id);
      const checksumMismatch = Boolean(record && record.checksum !== m.checksum);
      return {
        id: m.id,
        ext: m.ext,
        applied: Boolean(record),
        appliedAt: record ? record.appliedAt : null,
        checksumMismatch,
        hasDown: Boolean(m.downFile)
      };
    });
  }

  async #runFile(filePath, direction, migration, context) {
    if (migration.ext === "js") {
      delete require.cache[require.resolve(filePath)];
      const fn = require(filePath);
      if (typeof fn !== "function") {
        throw new Error("JS migration must export a function: " + filePath);
      }
      await fn({ direction, id: migration.id, ...context });
    } else {
      const sql = fs.readFileSync(filePath, "utf8");
      await this.executor(sql, { direction, id: migration.id, filePath, ...context });
    }
  }

  async up(opts = {}) {
    const steps = opts.steps !== undefined ? Math.max(1, Number(opts.steps)) : Infinity;
    const discovered = this.discover();
    const state = this.loadState();
    const appliedMap = new Map(state.applied.map((a) => [a.id, a]));

    if (this.verifyChecksums) {
      for (const m of discovered) {
        const prev = appliedMap.get(m.id);
        if (prev && prev.checksum !== m.checksum) {
          throw new Error("Checksum mismatch for applied migration: " + m.id);
        }
      }
    }

    const pending = discovered.filter((m) => !appliedMap.has(m.id)).slice(0, steps);
    const executed = [];

    for (const m of pending) {
      const start = Date.now();
      await this.#runFile(m.upFile, "up", m, opts.context || {});
      const record = {
        id: m.id,
        checksum: m.checksum,
        appliedAt: new Date().toISOString(),
        durationMs: Date.now() - start
      };
      state.applied.push(record);
      this.saveState(state);
      executed.push(record);
    }

    return executed;
  }

  async down(opts = {}) {
    const steps = Math.max(1, Number(opts.steps ?? 1));
    const discoveredMap = new Map(this.discover().map((m) => [m.id, m]));
    const state = this.loadState();
    const rolledBack = [];

    for (let i = 0; i < steps && state.applied.length > 0; i += 1) {
      const last = state.applied[state.applied.length - 1];
      const m = discoveredMap.get(last.id);
      if (!m || !m.downFile) {
        throw new Error("Missing .down migration file for: " + last.id);
      }
      await this.#runFile(m.downFile, "down", m, opts.context || {});
      state.applied.pop();
      this.saveState(state);
      rolledBack.push(last.id);
    }

    return rolledBack;
  }
}

module.exports = { Migrator, sha256 };
