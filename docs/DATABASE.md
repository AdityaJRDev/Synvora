# Database Engine 2.0

Synvora 1.10.0 Beta 1 runs SQLite on the host computer. The Windows package includes the engine. The browser edition uses the same backend. No hosted database, subscription, API key or new paid service is required.

## Control database access

Open **Database → Access** as the workspace owner. Choose **Only me** and then **Save access** before importing private data. To collaborate, set a level for each group separately. A local member is a Synvora account added via **Invite**. Guest editors and viewers join via **Share**. A code editor can continue editing source files without any database permission.

![Database access settings showing browse-only members and editors and hidden tables for viewers](database-access.png)

| Level | Browse tables and structure | Run against the saved database, import or edit rows | Manage access, restore and connect PostgreSQL |
| --- | --- | --- | --- |
| No access | No | No | No |
| Browse only | Yes | No | No |
| Browse and edit | Yes | Yes | No |
| Owner | Yes | Yes | Yes |

Default access preserves the earlier collaboration workflow. Members and guest editors can browse and edit. Guest viewers can browse or be denied access. The owner can restrict access at any time. Changes apply to connected clients. Current permissions survive reloads and checkpoint restores.

- **Share project database results** is on by default. Only people with at least browse access receive persistent SQL and Python commands, results, errors and generated files. Turn this off to send those messages only to the person running the script. The saved table changes still follow the database access rules.
- **Include small databases in their Synvora exports** is off by default. When enabled, participants with database access may embed up to 256 KiB of data in a portable copy. Anyone who can see values can still copy them. Earlier downloads cannot be recalled.
- **Queries → Remember queries on this device** controls local history. Uncheck it to stop recording new queries. Clear existing history separately.
- Source files, temporary output, chat and CSVs added to the project remain shared. Review scripts before running them with your permissions. The database is stored unencrypted. These controls do not protect against someone with access to the host's files.

## Connect PostgreSQL

The connector is optional. SQLite still works offline. A local PostgreSQL instance needs no paid hosting account. Use a trusted database with a dedicated login that can read only the intended tables. No cloud signup, managed endpoint or billing change is needed.

1. **Windows desktop** uses `127.0.0.1:5432` by default. If your PostgreSQL server uses another port or host, fully close Synvora, set the variables below in PowerShell and start the app from that shell.
2. **Browser server** requires an explicit workspace. Open **Database → PostgreSQL** as the owner, copy the displayed `SYNVORA_PG_WORKSPACE` line into the local `backend/.env` file and restart the server. Only that workspace's owner can connect. The workspace ID alone grants no database credentials.
3. In **Database → PostgreSQL**, confirm the displayed host and port. Enter the database name, username and password. Choose **Connect** and select a source table. The preview stays in your own session. No credentials are saved in the project.
4. Review the page, set a new table name and choose **Copy page to project** if you want a snapshot. Confirm who can read the new table. The current page becomes a new SQLite table with text columns and preserved NULL values. Use **New SQL query** or **New Python report** with that local table. Local edits do not change PostgreSQL.
5. Choose **Disconnect** or close the panel when finished. Idle connections close after five minutes. Reconnect after a timeout.

Optional Windows desktop endpoint settings for a local server on a different port follow. Adjust the installed application path if you chose a custom folder.

```powershell
$env:SYNVORA_PG_HOST = "127.0.0.1"
$env:SYNVORA_PG_PORT = "5433"
Start-Process -FilePath "$env:LOCALAPPDATA\Programs\Synvora\Synvora.exe"
```

For a remote PostgreSQL server, set the host to a trusted DNS name with a valid TLS certificate. The browser backend reads the same host and port settings from its environment. Do not paste connection strings, passwords or keys into source files or chat. Use only an endpoint you have permission to access.

This beta lists up to 100 ordinary readable tables and previews 25 rows at a time. It supports 1–24 columns, 2,048 characters per cell and a 64,000-byte serialized preview. The preview uses physical row order, so pages may shift when the source changes. Only the currently previewed rows can be copied. Use CSV import for larger extracts. The connector issues catalog and preview queries only and requests [read-only transactions](https://www.postgresql.org/docs/18/sql-set-transaction.html). Nonlocal endpoints use [verified TLS through node-postgres](https://node-postgres.com/features/ssl).

### Verify the connector locally

After the normal setup and frontend build, run `node scripts/verify-postgres.cjs` with Chrome and PostgreSQL binaries installed. For a packaged desktop test, add the path to the unpacked Synvora executable as an argument. Set `SYNVORA_PG_BIN` to your PostgreSQL bin directory if it differs from the Windows PostgreSQL 18 default. The test creates an isolated cluster on a random local port and a restricted role, checks the preview and snapshot, then removes its temporary cluster. It does not use an existing database.

## A shared analysis in five minutes

1. Back up an existing Windows library with **Libraries → Save backup** before upgrading. Use the same Synvora build on the team’s computers.
2. Open **Database → Import CSV**. Choose a UTF-8 file from the device. Check the headings and sample. Use **Keep every column as text** for identifiers, dates and values that must retain exact formatting.
3. Select **Create table**. Synvora uploads chunks, checks all the rows, infers types and inserts into a new table. A bad row cancels the import. A project save during the operation can make the preview stale. Refresh and retry.
4. Browse the table, jump to a row or open **Structure**. Choose **Edit** to correct a record. Other open explorers refresh automatically. A pending form stays open if the project has changed. Review and reapply it after refreshing.
5. Select **New SQL query** or **New Python report**. Both use the same saved data. See the [example queries](PROJECTS.md#project-database). Temporary execution remains available. A workspace default and per-file switches are remembered in local storage.
6. **Queries** shows ten distinct SQL scripts on the current device for local users. It includes failed attempts. Guests have no query history. Elapsed time includes round-trip time. Turn off **Remember queries on this device** to stop recording new statements. Use **Clear history** to remove previous entries on shared PCs. Reopening a script creates a shared file. Review its text first.
7. Before destructive changes, use **Back up**. In **History**, the owner can choose **Restore database only** to preserve newer code or **Restore version** to restore the whole project. Both create a safety copy.

## Where the data lives

The host automatically checks an older 1.8 inline image in WebAssembly on workspace open, saves it as a new version and retains the old project in rolling history. If verification fails, the older image remains available. Keep the original library backup. Avoid opening upgraded libraries with older app versions.

In the default SQLite setup, `engine_versions` and `engine_blocks` are inside the same library as the project. Each version references 64 KiB blocks. Unchanged blocks can be shared by several versions. The host stages writes privately and checks the project sequence before publishing a reference. Checkpoints keep referenced blocks available. Removed versions are reclaimed when history rolls over. A process crash can leave unreferenced blocks. SQLite may reuse freed space without shrinking the file.

The optional MongoDB adapter stores references in MongoDB and data in `backend/data/project-databases.sqlite` on the host. Keep this file on persistent disk. Stop writes and back up both stores together. This mode requires a single host with access to those files.

A checkpoint is in the same library as the live data. For an independent backup use **Libraries → Save backup** on Windows. Protect this file because it contains the entire library. Browser hosts should stop Synvora before copying their SQLite library together with any journal files. Portable `.synvora.json` copies embed databases up to 256 KiB. Above that size the copy button is disabled. Source ZIP exports exclude data.

## Tested limits and tradeoffs

| Operation | Bound |
| --- | --- |
| Active logical database | 1 GiB per project, including indexes and free pages |
| Device CSV | Up to 1 GiB of UTF-8 input, 512 columns, 1,048,576 characters per record |
| CSV processing | Five minutes after upload. Available disk, schema and final database size also constrain imports |
| Explorer | 100 tables and views, 25 rows and 20 visible columns per page, 24,000-byte row and header budget |
| SQL | Five seconds per script, 64 statements, up to six result tables with 24 columns and 100 rows each, 24,000 bytes total |
| History | Up to 10 named checkpoints and 20 rolling snapshots subject to compressed history budgets |
| Grid edits | Ordinary tables with a usable rowid. Use SQL for views, generated values, binary data and tables without a rowid |

Allow extra space for uploads, staged changes, library journals, older versions and backups. A 1 GiB CSV can exceed the database limit after SQLite adds its own structure. A wide or very large cell can exceed a preview budget. Select fewer or smaller fields in SQL. Use indexed predicates for busy tables. Deep offsets and counts can cost more on large tables or complex views.

Access is managed per role for the entire project database. The PostgreSQL connector is read-only. Per-table grants, external SQL scripts, write-back and continuous replication are outside this beta.

## Reproduce the benchmarks

Run `npm run benchmark:database` after setup. It generates three-column sales files on the host and verifies counts, sums and the final row with separate workers. Times include worker startup and omit UI upload and network latency. These are single runs on one Windows PC with Node 22.20.0.

| Data rows | Database bytes | Import | Count and sum | Last 25 rows |
| ---: | ---: | ---: | ---: | ---: |
| 10,000 | 180,224 | 287 ms | 110 ms | 128 ms |
| 100,000 | 1,867,776 | 857 ms | 130 ms | 130 ms |
| 1,000,000 | 19,062,784 | 6,585 ms | 316 ms | 327 ms |

The separate browser test used a 30,777,791-byte inventory CSV with two columns and one million rows. On this PC, upload, import and first-page display took 12,338 ms from the click on **Create table**. Two local Chrome windows verified live changes, stale edit protection and restoring the checkpoint without replacing a newer SQL file. This timing includes local transfer. Internet latency depends on the connection.

To run the same test in PowerShell with Chrome installed, build the frontend and run the following in the repository root.

```powershell
npm run build
$env:SYNVORA_MILLION_ROWS = '1'
try {
    npm run e2e --prefix frontend -- database.spec.js -g "large upload"
} finally {
    Remove-Item Env:SYNVORA_MILLION_ROWS
}
```

For the optional disk boundary test, allow at least 4 GiB free and run `node backend/capacity.cjs`. This generates 64 KiB binary values in a temporary database and deliberately requests more space than allowed. SQLite reported full at 1,073,704,960 bytes. The last committed record remained readable. The test removed the temporary database afterward. A separate 512-column test verified the last group of columns. These tests exercise different limits independently.
