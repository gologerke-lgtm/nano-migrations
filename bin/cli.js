#!/usr/bin/env node
const { parseArgs } = require("node:util");
const { Migrator } = require("../src/migrator");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    dir: { type: "string", short: "d", default: "./migrations" },
    state: { type: "string", short: "s", default: "" },
    steps: { type: "string", short: "n", default: "" },
    ext: { type: "string", short: "e", default: "sql" },
    help: { type: "boolean", short: "h", default: false }
  }
});

if (values.help) {
  console.log(`Usage: nano-migrate <command> [arg] [options]

Commands:
  create <name>              Generate timestamped .up and .down migration files
  up                         Apply all pending migrations (or --steps N)
  down                       Roll back the latest migration (or --steps N)
  status                     Print applied, pending, and checksum status

Options:
  -d, --dir <path>           Migrations directory (default: ./migrations)
  -s, --state <file>         State ledger JSON path (default: <dir>/.migrations-state.json)
  -n, --steps <count>        Limit number of migrations for up/down
  -e, --ext <sql|js>         Migration file extension for create (default: sql)
  -h, --help                 Show this help message
`);
  process.exit(0);
}

const cmd = positionals[0] || "status";
const migrator = new Migrator({
  dir: values.dir,
  stateFile: values.state || undefined
});

(async () => {
  if (cmd === "create") {
    const created = migrator.create(positionals[1] || "change", values.ext);
    console.log("Created:\n  " + created.upPath + "\n  " + created.downPath);
  } else if (cmd === "up") {
    const applied = await migrator.up({ steps: values.steps || undefined });
    console.log("Applied " + applied.length + " migration(s)");
  } else if (cmd === "down") {
    const reverted = await migrator.down({ steps: values.steps || 1 });
    console.log("Rolled back " + reverted.length + " migration(s)");
  } else {
    console.log(JSON.stringify(migrator.status(), null, 2));
  }
})();
