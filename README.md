# nano-migrations

Zero-dependency schema and data migration runner with paired `.up`/`.down` files, SHA-256 checksum tamper verification, and rollback support.

## Features
- **SQL & JavaScript Migrations**: Supports both `.sql` statements (via custom executor callbacks) and async `.js` migration functions.
- **SHA-256 Checksum Guard**: Detects post-apply edits to historical `.up` files before running new migrations.
- **Deterministic Rollbacks**: Tracks applied order in a JSON state ledger and reverts cleanly via `down --steps N`.

## Usage
Generate migrations with `node bin/cli.js create add_users`, apply with `node bin/cli.js up`, and run tests with `npm test`.
