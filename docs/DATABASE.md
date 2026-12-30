# Database Engine 2.0

Synvora 1.15.0 Beta 1 runs SQLite on the host computer. The Windows package includes the engine. The browser edition uses the same backend. No hosted database, subscription, API key or new paid service is required.

## Control database access

Open **Database → Access** as the workspace owner. Choose **Only me** and then **Save access** before importing private data. To collaborate, set a level for each group separately. A local member is a Synvora account added via **Invite**. Guest editors and viewers join via **Share**. A code editor can continue editing source files without any database permission.

![Database access settings showing browse-only members and editors and hidden tables for viewers](database-access.png)

| Level | Browse tables and structure | Run against the saved database, import or edit rows | Manage access, restore and use connectors |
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

## Individual and table permissions

Choose **Access → Refresh people** to find local accounts and connected guests. An individual override takes priority over the group setting. A guest viewer can never become a database editor through this control. The same guest can resume an existing session. A fresh invitation gives them a new identity and role defaults. Use **No access** as the group default for private workspaces, then grant access to particular people. **Only me** clears individual exceptions and table rules.

Choose **Add restriction**, pick a table, select a person or group and choose **Hidden** or **Read only**. Save the policy. The strictest applicable rule wins. A rule applies to a table name, including after restore or reuse of the name. Renaming a table requires reviewing its rules. The owner retains full access. Unrestricted editors can rename tables and copy data, so grant that role only to trusted teammates.

For people with table restrictions, SQLite checks reads and writes during statement preparation, including calls from Python. The explorer excludes views and hidden tables. Schema changes, imports, portable database copies and shared database output are disabled for those people. Some statements involving triggers, related tables or views will fail. These controls cannot conceal data already copied into a different table, code, chat or a previous download.

## Private SQL workspace

Choose **Database → SQL workspace** with edit access. The editor targets saved project SQLite. Run the whole script or select a fragment and press **Ctrl+Enter**. **Explain** requests a query plan for one statement. To bind parameters, use one statement with question marks and a JSON array of numbers, strings or nulls. For example, run the following with `[80]` after copying a marks table.

```sql
SELECT * FROM marks WHERE CAST(score AS INTEGER) >= ? LIMIT 25;
```

The last ten successful queries remain in the open panel. Closing it clears that list. Results stay with the runner. Successful writes persist for everyone with access. Back up the project before changing data. SQL scripts in shared files still follow the separate console sharing and local query history settings.

## Activity

The owner can open **Database → Activity** and filter the latest 500 logged operations by time, account or guest label, operation and outcome. The log includes database access changes, queries, persistent runs, imports, restores and connector actions. SQL text, row values, passwords and driver errors are excluded. Records live in the host database, outside project exports and project checkpoint rollback. Protect library backups because they include participant identifiers. This local log is best effort. It is neither immutable nor a compliance record.

## Connect PostgreSQL

1. Use a dedicated login on a trusted PostgreSQL server. Windows desktop defaults to `127.0.0.1:5432`. The optional host and port settings are `SYNVORA_PG_HOST` and `SYNVORA_PG_PORT`.
2. For browser hosting, open **Database → PostgreSQL** as the owner and copy the displayed `SYNVORA_PG_WORKSPACE` line into the host's local `backend/.env`. Restart Synvora. The desktop app reads its settings from the environment at launch.
3. Verify the displayed server and enter the database name, user and password. Connect and select a table. The default connection is read-only. Credentials stay in memory unless you opt into a [saved login](#saved-connections-and-background-sync).
4. For direct changes, grant only the necessary source privileges, reconnect and explicitly select **Allow PostgreSQL writes for this connection**. Choose **Add source row** or **Edit**. Check the server, table and action in the confirmation. Updates and deletes compare the previewed row version, address and values. Refresh if the source changed. If a connection drops during a write, check PostgreSQL before retrying.
5. Changes affect the source directly and can trigger constraints, cascades and other database actions. Synvora checkpoints cannot undo them. Back up the source separately.

## Connect MySQL

Use **Database → MySQL** with a MySQL 8 account granted SELECT on the intended tables. The Windows app defaults to `127.0.0.1:3306`. For the browser server, set `SYNVORA_MYSQL_WORKSPACE` to the ID shown in that panel. Set `SYNVORA_MYSQL_HOST` and `SYNVORA_MYSQL_PORT` when needed.

Local MySQL 8 password authentication may need a trusted copy of the server's **public** key. Set `SYNVORA_MYSQL_PUBLIC_KEY` to the absolute path to that server's public_key.pem before starting the host. Never supply a private key. Automatic key retrieval is disabled. Binary and spatial columns are unsupported.

For source edits, grant only the required INSERT, UPDATE or DELETE privileges on the intended tables alongside SELECT. Reconnect with **Allow MySQL writes for this connection** checked. Editing requires an InnoDB table with a primary key. Tables with a composite primary key are supported. Other tables remain available for browsing and copying within the preview limits.

Choose **Add source row** or **Edit**, then confirm the change. A transaction checks the original key and all previewed values before an update or delete. A mismatch or warning prevents the save. If your preview becomes stale, reconnect and review the latest data. Source triggers and cascades can affect additional records. Project history cannot undo changes to MySQL. Back up the source separately.

## Run direct SQL

Connect as the workspace owner, then select **Direct SQL**. The editor starts with a sample query for the previewed table. Run one SELECT or a read-only WITH statement with **Run external SQL** or **Ctrl+Enter**. The query goes to the connected server, so you can join tables and aggregate data without importing them first.

For example, use a table named `marks` with columns `student` and `score`. Enter `[80]` in **Query parameters**. For MySQL use a question mark.

```sql
SELECT student, score FROM marks WHERE score >= ? ORDER BY score DESC LIMIT 20;
```

For PostgreSQL use numbered parameters. Qualify tables outside the public schema and quote mixed-case identifiers.

```sql
SELECT student, score FROM public.marks WHERE score >= $1 ORDER BY score DESC LIMIT 20;
```

- Supply up to 100 string, number or null parameters in a JSON array. Use binds for arbitrary text. The SQL and parameter limits are 32,000 characters and 32,000 serialized bytes respectively.
- Give result columns unique aliases. Synvora wraps the query to limit results, so it must also work as a derived table. Comments, multiple statements, file operations, variable syntax and selected keywords and functions are blocked. This conservative check also applies inside string literals.
- The grid shows up to 100 rows and 64 columns within a 64,000-byte output budget. Narrow your result if clipped. Database statements have a five-second budget and the connection has a twelve-second overall deadline.
- Direct SQL uses a separate read-only transaction, even when row editing is enabled. Only the requesting owner sees the result. The host and database server still process the statement. Server logging policies apply. Use a dedicated, low-privilege account and avoid functions with side effects.
- **Database → SQL workspace** continues to query project SQLite. Use that workspace for local writes or query plans.

## Saved connections and background sync

You can use PostgreSQL and MySQL without saving a password. Each workspace owner can optionally save one login per engine per workspace. The saved login is available to anyone using that owner account on this host, including anyone with access to **Continue on this device** in the same Windows profile. Use a dedicated database account and restrict its permissions.

### Set up the host

- **Windows desktop** uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) to protect a randomly generated key in the Synvora user profile. No paid service or cloud account is required. Windows login protection does not isolate other applications running as the same Windows user.
- **Browser server** keeps connections in memory by default. To opt in, generate a private key on the server once using the command below. Put the output in the server's private `backend/.env` as `SYNVORA_SYNC_KEY=<output>` or set the equivalent environment variable. Restart the host. Keep the same key across restarts, restrict file access and never commit or send it to teammates. The host must also enable the engine for this workspace.
- If secure storage is unavailable, the login form stays in session-only mode. Losing the original key or moving the library can leave saved profiles locked. Restore the key or forget the affected login and set up a fresh connection.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

### Save, use and remove a login

1. Open **Database → PostgreSQL** or **MySQL** as owner. Check the configured host, enter the database name, username and password, then select **Save login on this host for this workspace** and **Connect**. Failed logins are not saved.
2. The next time, choose **Connect with saved login**. Interactive connections default to read-only each time. **Use another login** opens a temporary connection. Synvora refuses to reuse credentials if the configured endpoint changes.
3. To save a live link as well, preview a table and select **Keep syncing in the background and save this link**. Choose a new destination, direction and interval. Wait for the first successful check before leaving the workspace. Saving a login alone does not start polling.
4. **Forget connection** removes the saved login and its link records for that engine in this workspace. It stops the engine's live links and closes this panel's connection. Close any other interactive sessions separately. Existing project data, versions and exported backups retain their copies.

### What happens when you leave

- Saved background links run on the host while you work in another project or minimize Synvora. Refresh **All workspaces** on the dashboard to see the latest status. This does not keep a team sharing session open.
- After the last participating owner session signs out or expires, polling stops. Quitting the app or server stops the host. After signing in again, open the workspace to resume saved links or use [Sync Center](#sync-center) to start individual links. Links set to start at sign-in resume automatically unless paused or blocked. There is no installed Windows background service. Ordinary links still end when their initiating connection closes.
- Each saved link remembers the original source identity, columns, access revision and last successful comparison. Reopening checks the existing destination. It does not create another copy. Pending two-way edits return for owner review. Unsaved review choices are discarded.
- For a temporary read outage, automatic retries wait 5, 10, 20, 40 and 80 seconds. **Retry now** requests an earlier attempt. After six consecutive failures the link pauses. **Pause sync** keeps the last copy and baseline. **Resume sync** reconnects and compares again. **Stop sync** removes the link, leaving the saved login and project table.
- External writes always require owner approval. If an interrupted transaction is flagged, inspect both databases before stopping and recreating the link. Synvora does not replay a submitted write automatically.

## Sync Center

Open **Sync Center** on the dashboard while signed in as the workspace owner. It lists your saved PostgreSQL and MySQL links across workspaces on this host. Temporary links stay inside their workspace. Saving a login alone does not add a table here.

1. Search by workspace, source, destination or engine. **Needs attention** includes pending reviews, connection problems and blocked links. **Paused or ready** shows links you can start or resume. The list refreshes every 10 seconds while visible. **Refresh saved links** updates the list without requesting a new source check.
2. Set **Check every** for each table. Choose 5 seconds, 15 seconds, 1 minute, 5 minutes, 15 minutes or 1 hour. Every check reads the whole source table. A longer interval can reduce load. **Sync now** requests an extra check.
3. Enable **Start at sign-in** for the tables you want running the next time you sign in to Synvora. You can also select **Start this link automatically at sign-in** when creating a saved link. Existing links from v1.14 keep this setting off. Use **Start sync** to begin a ready link now. Turning off automatic start leaves the current check schedule running.
4. **Pause** suspends checks across restarts until you choose **Resume sync**. **Stop sync** asks for confirmation and removes the link. It keeps the project copy and saved login. To remove the credentials too, open the workspace and use **Forget connection**.
5. For a pending two-way review, choose **Open for review**, then **Review changes** inside the workspace. Sync Center shows counts and status only. It cannot approve external writes. If a link is blocked, check permissions, schema and both copies before stopping it and linking again.

Starting at sign-in means signing in to Synvora on a running host. It does not launch Synvora at Windows startup. Signing in to multiple windows on the same host shares a single scheduler per workspace. The limit remains four live links per workspace.

## Live sync

### Link up to four tables

1. Check **Database → Access**. People with read access can see future source data and may keep copies. Choose **Only me** for private data. Back up both databases before trying two-way sync.
2. As owner, connect to MySQL or PostgreSQL. Leave writes off for a one-way copy. For two-way sync, enable writes at sign-in and use a dedicated account with only the necessary privileges.
3. Preview a table, enter an unused **New project table** name and optionally select **Two-way sync with owner review**. Choose 5 or 15 seconds (default), 1, 5 or 15 minutes, or 1 hour, then confirm **Start live sync**.
4. Repeat with a fresh connection for each additional table. Up to four links per workspace can mix engines, directions and intervals. The first check creates a SQLite table of text values and SQL NULLs. Keys, types and constraints stay at the source.
5. Close the explorer and keep working. Each link has its own **Sync now** and **Stop sync**. Changes to an unrelated project table no longer end a link. Checks can wait for busy projects. The Database button shows when a review is pending.

Every check reads a complete source snapshot. Source-only additions, changes and deletions flow into the project. Identical snapshots skip the save. Row reordering can count as a change for one-way links. Changing the linked data locally stops a one-way link to protect those edits.

### Review project changes

Two-way sync requires a primary key and supports composite keys. MySQL requires InnoDB. Generated columns and PostgreSQL GENERATED ALWAYS identity columns are excluded. Keep primary key values unique and non-NULL in the project. A key change is a delete and an insert. The project copy uses text, so enter values exactly as the source will return them.

1. Edit the copy in the explorer, with project SQL or through Python. Other permitted editors can change the copy. Only the owner who opened the link can review and approve changes to the source.
2. Wait for the next check or choose **Sync now**. If the project has outbound changes, polling pauses for that link. Open **Review changes** to see **Last sync**, **Project**, **Source** and **Proposed**. The other links keep running.
3. Independent edits to different fields combine. For example, if the team updates a score and the source corrects a name, the proposal contains both. For the same field, choose the project value, source value, custom text or SQL NULL. Concurrent inserts with the same key and edits against deleted rows require a whole-row choice. To discard all project changes for this row, choose the source row.
4. Visit every changed row and resolve each conflict. **Apply reviewed changes** asks for confirmation before writing. **Check again** discards the pending decisions and compares current data again. Closing the review leaves the project edits intact.
5. Synvora rechecks access and project rows, prepares any local replacement, then locks and rechecks the source in a transaction. A stale comparison is rejected. Reopen the latest comparison before approving. If constraints or value conversions reject a batch, correct the project values and check again.

If **Apply reviewed changes** reports **Database busy. Try again shortly.**, another check or task is using the project database. This message appears before the write starts. Wait for the other task to finish or pause the other table, then review and confirm again. If Synvora instead reports an interrupted transaction, check both copies before taking further action.

### Try a conflict with disposable data

Use an empty local test database in MySQL 8 with InnoDB or PostgreSQL. Run the following in the server's own SQL client. Synvora's Direct SQL panel accepts reads only.

```sql
CREATE TABLE sync_practice (
  id INTEGER PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  score INTEGER
);
INSERT INTO sync_practice VALUES (1, 'Asha', 80), (2, 'Ravi', 70);
```

1. Connect in Synvora as the owner with writes enabled. Link `sync_practice` to a new project table named `practice_local`. Turn on two-way sync, choose 60 seconds and wait for **Live** with two rows.
2. In **Database → SQL workspace**, run the first statement below on the project. In the server's own SQL client, run the second statement on the source. Commit each change if your client requires it.

```sql
-- Project SQLite
UPDATE practice_local SET score = '90' WHERE id = '1';
```

```sql
-- External test database
UPDATE sync_practice SET name = 'Asha Rao', score = 85 WHERE id = 1;
```

3. Choose **Sync now** or **Check again** if a review is already waiting. Open **Review changes**. The score should show 80 at the last sync, 90 in the project and 85 at the source. The proposed name should already be Asha Rao.
4. Choose **Custom text** for the score and enter `95`. Apply and confirm. Inspect both tables. Each should show Asha Rao with score 95. Ravi should still have 70.
5. For a second live link, create another test table with a distinct name and repeat the connection steps with another destination. Stop the first link and check that the second remains active. Use **Stop sync** on both before closing the test database.

### Limits and recovery

- One-way links allow up to 16 MiB per snapshot and 1 MiB per row. Two-way links allow 2,000 rows, 1 MiB total, 16 KiB per row and 100 changed project rows per review. Sizes include JSON serialization. Both modes allow up to 24 columns and remain subject to preview, time and project capacity limits. A full one-time copy is available for larger sources.
- A duplicate or NULL project key pauses comparison until corrected. Keep the project table structure unchanged. Triggers on the copy and foreign keys pointing to it block refresh. Changes to access or detected schema changes stop the link. After about five minutes, an open review expires. A saved background link rechecks the data and prepares a fresh review. An ordinary link ends. **Stop sync** leaves the copy intact. Creating a replacement link requires a fresh destination. Reconcile any pending edits first.
- The source transaction and project save are separate. Source-side triggers, cascades or sequence changes may affect other data. If a commit is uncertain or the project save fails after a source commit, check both databases before retrying. Project history cannot undo source changes. Stop links before restoring backups.
- Polling uses host storage for temporary snapshots and consumes bandwidth and source resources. Use local MySQL or PostgreSQL for ₹0 operation. Check quotas before connecting to a hosted service.

## Import a snapshot

Both connectors are optional. The local SQLite engine works offline without any subscription. For remote sources use a trusted DNS name and a valid TLS certificate. Use credentials only in the owner's panel. Disconnect or close it when finished. Interactive connections expire after five idle minutes. Saved profiles and active sync links have separate lifetimes.

- Choose **Copy page to project** to import the displayed rows, or **Copy full table** to read the source again from the beginning, even from a later preview page. Choose an unused destination name. Review access before confirming.
- Copies contain text and preserve NULL. They omit keys, indexes and source column types. A snapshot does not sync subsequent changes. Use **New SQL query** or **New Python report** to analyze the copy.
- The catalog lists up to 100 ordinary tables. Preview pages hold 25 rows, 1–24 columns, up to 2,048 characters per cell and 64,000 serialized bytes per page. Source changes can shift page boundaries. A valid preview is required to import.
- Full imports stage newline-delimited JSON in a temporary host file, limited to 1 MiB per serialized row and 1 GiB total. The destination must fit the project's 1 GiB SQLite budget. Allow extra disk space. The source stage has a two-minute deadline and SQLite import has five minutes. Source query timeouts can stop work sooner. Cancel or retry on a fresh preview if the project changes. Failed copies leave the current project version intact.

### Verify the connectors locally

After setup and the frontend build, run `node scripts/verify-postgres.cjs` or, on Windows, `node scripts/verify-mysql.cjs`. Both use Chrome and isolated temporary servers on loopback. For packaged testing, append the unpacked Synvora executable path. Set `SYNVORA_PG_BIN` to the PostgreSQL binary directory or `SYNVORA_MYSQL_HOME` to the MySQL installation root if they differ from the PostgreSQL 18 and MySQL Server 8.0 Windows defaults. Tests create and remove temporary data directories and use generated credentials.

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

Direct SQL supports individual reads. Multi-statement external scripts, continuous change feeds and two-way replication remain outside this beta.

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
