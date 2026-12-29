# Database Engine 2.0

Synvora 1.9.0 Beta 1 runs SQLite on the host computer. The Windows package includes the engine. The browser edition uses the same backend. No hosted database, subscription, API key or new paid service is required.

## A shared analysis in five minutes

1. Back up an existing Windows library with **Libraries → Save backup** before upgrading. Use the same Synvora build on the team’s computers.
2. Open **Database → Import CSV**. Choose a UTF-8 file from the device. Check the headings and sample. Use **Keep every column as text** for identifiers, dates and values that must retain exact formatting.
3. Select **Create table**. Synvora uploads chunks, checks all the rows, infers types and inserts into a new table. A bad row cancels the import. A project save during the operation can make the preview stale. Refresh and retry.
4. Browse the table, jump to a row or open **Structure**. Choose **Edit** to correct a record. Other open explorers refresh automatically. A pending form stays open if the project has changed. Review and reapply it after refreshing.
5. Select **New SQL query** or **New Python report**. Both use the same saved data. See the [example queries](PROJECTS.md#project-database). Temporary execution remains available. A workspace default and per-file switches are remembered in local storage.
6. **Queries** shows ten distinct SQL scripts on the current device for local users. It includes failed attempts. Guests have no query history. Elapsed time includes round-trip time. Use **Clear history** on shared PCs. Reopening a script creates a shared file. Review its text first.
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

All participants can read saved data. Owners and editors can change tables. Only the owner can restore versions. Keep sensitive data out of shared projects. External database connections and table-specific permissions are outside this beta.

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
