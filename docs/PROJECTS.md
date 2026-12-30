# Project files and live preview in Synvora

Choose **Campus events** on the home screen to start from a working website. Use **Create workspace** for a single JavaScript starter. Either project can grow into a tree of source files.

## Start by language

Choose **Start by language** on the dashboard. Search by name or primary extension, review the example and create a workspace. Select **Blank file** to start from scratch. Choose **Import source** to open a copy of an existing UTF-8 file with its filename preserved.

![The language picker with the TypeScript sample and its run requirements](languages.png)

| What you can do | Supported file types |
| --- | --- |
| Run a SQLite script and export results | SQL (`.sql`) |
| Run multi-file projects | Python (`.py`) with CSV (`.csv`), JSON and text data |
| Edit, co-edit, export and run standalone scripts | JavaScript (`.js`) and TypeScript (`.ts`) |
| Build a website with Preview | HTML (`.html`), CSS (`.css`) and JavaScript (`.js`) |
| Edit, co-edit and export for external tools | Java (`.java`), C (`.c`, `.h`), C++ (`.cpp`, `.cc`, `.cxx`, `.hpp`), C# (`.cs`), Go (`.go`), Rust (`.rs`), JSX (`.jsx`), TSX (`.tsx`), Kotlin (`.kt`), Dart (`.dart`), Swift (`.swift`) and Ruby (`.rb`) |
| Write data, configuration and notes | JSON (`.json`), YAML (`.yaml`, `.yml`), Markdown (`.md`) and plain text (`.txt`) |

Try **TypeScript → Create TypeScript project → Run**. The console shows `Average temperature 30`. Change the first reading from 29 to 33 and run again to get 32.

TypeScript runs in QuickJS even on hosts with Docker enabled. A worker uses the experimental Node.js type stripping API before execution. You can use annotations, interfaces and type aliases. Synvora skips type checking. Avoid enums, parameter properties, JSX and runtime imports. Declaration files ending in `.d.ts` are edit-only. Website preview does not compile TypeScript or JSX.

For a mixed project, use **New file** in Explorer to add another supported file. Use **Export project → Source files (.zip)** to take the project to your own compiler or interpreter. Review exported code before running it. Use the same Synvora version on both devices. Older versions may reject project copies with new extensions.

## Project database

Each workspace can keep one SQLite database on the host, up to 1 GiB. No separate server, Python installation or account with a database provider is needed. Owners can [restrict access](DATABASE.md#control-database-access) before importing. By default all participants can read saved tables. Use sample data when teaching or sharing a project.

1. Open **Database → Import CSV** in any workspace. Choose a local file or a saved CSV from the project. The preview shows the first five records and proposed column types. Choose **Keep every column as text** if exact formatting matters.
2. Give the new table a name such as `students`. Select **Create table**. Import never replaces another table. **Data** shows up to 25 rows per page. **Structure** shows types, required columns and primary keys. The search field filters the current page. Use **Go to row** for direct navigation and the column selector for wide tables. Open pages refresh after shared changes. An open edit is kept for review if the project changes.
3. **New SQL query** creates a saved SQL file for the selected table. **New Python report** creates a Python file that reads it. Both start with database access enabled in this window. Review the generated code and choose **Run**.
4. For any other SQL or Python file, check **Project database** below the console before running. This device remembers the choice per file. The switch at the bottom of Database sets the default for every SQL and Python file in this project and resets earlier overrides. The tables remain in the workspace. With the switch off, SQL runs in a fresh database and Python cannot access saved tables.

5. **Add row** and **Edit** work on ordinary SQLite tables with a usable row identifier. Set NULL explicitly or leave new fields untouched for defaults. Delete inside the edit form. Views and tables without rowids use SQL for changes. Wide tables show 20 columns per page. Use explicit column lists in queries over 24 columns.
6. Choose **Queries** to review the last ten distinct SQL scripts run locally, see elapsed time, clear the list or open a script as a new shared file. Review the text before sharing. The history is stored unencrypted in this browser profile, separate from checkpoints. Guest queries are excluded.

![Synvora Database explorer with imported student scores](database.png)

Try the [sample students.csv](examples/students.csv) shown above or save these three records as `students.csv` and import them.

```csv
roll,name,score
001,"Mira, Ana",91
002,Sam,88
003,Neha,95
```

In Python, use one statement per call. Pass values separately with question mark placeholders. Both functions return a list of dictionaries for queries and an empty list for statements without rows.

```python
from synvora import query, execute

execute("UPDATE students SET score = ? WHERE roll = ?", (99, "001"))
for row in query("SELECT name, score FROM students ORDER BY score DESC"):
    print(row["name"], row["score"])
```

Then run this SQL against the same project database. The highest score should be 99.

```sql
SELECT MAX(score) AS highest FROM students;
```

**Saving and recovery.** A successful script saves its database changes for the whole team. Close explicit transactions before the script ends. A failed run, cancellation or concurrent project change prevents the database update. Even a caught error returned by the Python SQL bridge prevents saving that run. Review the current project before retrying. **History** restores files and tables together. Make a checkpoint before a destructive change. Use **Database → Back up** to create a named checkpoint. The owner can choose **Restore database only** in History to leave code untouched. For an independent backup on Windows use **Libraries → Save backup**.

**Limits.** Imports accept comma-separated UTF-8 with one header row, up to 512 unique columns, 1,048,576 characters per record and a 1 GiB device upload limit. Saved project files retain the 64,000-character limit. The resulting database must fit in 1 GiB, and processing must complete within five minutes. See [storage and benchmarks](DATABASE.md). Quoted commas, double quotes and multiline fields are supported. Blank numeric fields become NULL. Numeric IDs with leading zeros remain text. Explorer lists up to 100 tables and views. The Python bridge accepts 256 calls per run and up to 256 scalar parameters per call. Use unique output names, integers within 53 bits for parameters, and LIMIT/OFFSET for large reads. A Python query raises an error if its result exceeds the SQL display budget.

## Run SQL

1. Choose **Start by language → SQL → Create SQL project**. Press **Run** or Ctrl+Enter to save and run `query.sql`. The campus store example shows two notebook orders worth 80 in total.
2. Add `SELECT SUM(amount) AS daily_total FROM sales;` at the end. Run again and choose **Statement 4** in the console to see 130. Switch back to **Statement 3** for the product breakdown.
3. Choose **Explore & export**. Filter by `sketch`. **Export CSV** downloads the filtered rows locally. **Add to project** saves a new shared file, `result-3.csv`. Choose another name if that file already exists.
4. Create `report.py` in Explorer and run this script to print `Sketchbook 30`.

```python
import csv

with open("result-3.csv", encoding="utf-8") as source:
    for row in csv.DictReader(source):
        print(row["product"], row["revenue"])
```

![A campus store SQL script and the resulting sales table](sql.png)

In temporary mode the host runs the saved script in a fresh SQLite database using sql.js. Include setup, inserts and queries in one file. Temporary mode discards even committed changes. To retain data, enable **Project database** below the console. The project retains your script and any CSV files you explicitly add. SQL cannot query Synvora's own storage, open project files or connect to an external database. Use the [owner-only PostgreSQL and MySQL panels](DATABASE.md#connect-postgresql) for a private preview. Edits to a [two-way linked table](DATABASE.md#live-sync) can reach the source after explicit owner review. ATTACH, DETACH, PRAGMA and VACUUM are unavailable.

Temporary output is shared. For project databases, the owner decides who can see the results or error messages. Filters stay local. Only the person running the script can stop it. Each run lasts up to five seconds and accepts up to 64 statements. A script can return six tables with up to 24 columns and 100 rows each. The total budget for serialized column names and rows is 24,000 bytes. For partial results, narrow your selection or use a consistent ORDER BY with LIMIT and OFFSET. Only returned rows are available to filter and export.

CSV uses quoted fields, empty fields for NULL and hex notation for binary values. Formula-like text gets a leading apostrophe. If you need to preserve the digits of large integers, import the column as text in your spreadsheet.

## Run Python

Choose **Start by language → Python → Create Python project**. Click **Run** or press Ctrl+Enter. The editor saves the active file before running it. Save changes in other tabs first. In co-editing mode, wait for **Synced**.

1. Run `main.py`. It imports `tracker.py` to read `hours.csv` and write `report.json`. Expect `Daily average 3` and `Weekly total 15`.
2. Choose **Review files** in the console. Inspect the JSON, then choose **Add to project**. Editors can keep a result under a new path in an existing folder. Synvora prevents overwriting an existing file.
3. In `hours.csv`, change `Mon,2` to `Mon,7` and save. Run `main.py` again. The total is now 20. Save the changed report as `week-two.json` to compare both versions.

![Reviewing the generated JSON report before saving it in Synvora](python-project.png)

Every run starts in the virtual project root. Import a module next to your script or a package from the project root. Resolve data paths from the root, or use `Path(__file__).parent` for paths relative to a nested script. Archived files and private drafts never enter the snapshot. If a teammate changes the project before execution, review the saved files and run again.

Writes and deletions only affect the temporary copy. Only successful runs offer results for review. The console shows up to 16 new or changed supported UTF-8 files totaling 128,000 bytes. Unsupported, oversized or binary results are skipped. Deleted files stay in the original project. Adding a file is an ordinary shared project edit. Save results you need before clearing the console, leaving, or running more commands, since the console keeps only recent entries.

For a program that asks for answers, replace the sample with this script.

```python
name = input()
score = int(input())
print(f"{name} scored {score * 2}")
```

Open **Program input** below the console. Enter `Mira` on the first line and `41` on the second, choose **Apply input** and click **Run**. The result should be `Mira scored 82`. Supply all answers before running. Too few answers cause an EOFError. Use **Clear input → Apply input** to remove the answers.

![Python code in Synvora using two input lines and printing Mira scored 82](python.png)

- Program input is kept in memory for this file in this window. Leaving the workspace or reloading clears it. Each run sends up to 4,000 characters to the host. Output and tracebacks are shared, so keep secrets out of code and input.
- The person who started a run can press **Stop** in the console. A run also stops if that connection closes. Other editors can run the next script after this one finishes. Viewers can read shared output.
- The runtime supports project imports, offline packages and bundled modules such as `statistics`, `math`, `json`, `random` and `datetime`. Python cannot access your computer's files or open network connections.
- A fresh CPython 3.14.11 interpreter runs on the host in WebAssembly, even in Docker mode. Choose **5 s · 64 MiB** or **10 s · 128 MiB** below the console. The memory limit covers WebAssembly linear memory. Console output stops at 16,000 bytes. The temporary filesystem caps cumulative writes and growth at 1,024,000 bytes. Symbolic links and renames are unsupported. Keep all devices on the same v1.17 build.

## Python packages

![Synvora showing the installed Markdown library and its mdurl dependency](python-packages.png)

1. Open a `.py` file and choose **Packages** below the console. Search by library or import name. **Install** pins a version in the root `requirements.txt` and saves it for the team.
2. Open **requirements.txt** inside Packages to import a file or paste text. Review the list before selecting **Save requirements**. Saving replaces the shared list. You can also edit the file in Explorer.
3. **In project** shows the full set, including dependencies. Remove a direct package to drop dependencies that nothing else needs. Cached copies remain available for other projects.

For example, save this list and run the script below.

```text
# Prepare a short report
python-dateutil==2.9.0.post0
tabulate==0.10.0
```

```python
from dateutil.parser import parse
from tabulate import tabulate

day = parse("2026-06-05").date()
print(tabulate([[day, 3]], headers=["Day", "Hours"]))
```

The host adds `six` for `python-dateutil` and `mdurl` for `markdown-it-py`. The [catalog](../backend/python-packages.json) also includes attrs, humanize, inflection, more-itertools, packaging, sortedcontainers, sqlparse, tomli-w and toolz. Check the import name on each row. Features that need operating-system services may be unavailable in WebAssembly.

Use one name or `name==version` per line. Bare names use the bundled version. Blank lines and # comments are supported. Paths, links, version ranges, extras, pip flags, native extensions and packages outside the catalog are unsupported. Invalid requirements stop the run with a line number. For other libraries, export the project and use a separate Python environment.

The saved root file travels with project exports and history. Nested and archived lists are ignored. Save your requirements draft before running. A new run sees only that project's selected packages in a read-only directory. If a cached wheel is missing or damaged, reinstall the Windows build or run `node backend/install-python.js` in the source checkout.

## Work in the editor

- Use the file and folder buttons above **Explorer**. Create a folder first, then type a path such as `styles/theme.css`. Hover over a folder or focus it with the keyboard for a shortcut to create a file there.
- Open files in tabs. Ctrl+S saves the active tab. A dot marks a local draft. The search box filters paths and text, including local edits. Use Ctrl+F in the editor for individual matches.
- Use the pencil beside a file or folder to rename it or move it to an existing folder. Names change across all sessions. References inside code stay as written. Update links and script paths yourself.
- **Run** and Ctrl+Enter save and run the active Python file or standalone JavaScript or TypeScript file. QuickJS has no DOM or project-wide imports. The chat assistant reads the saved root `main.js`. Choose **Preview** for a website.
- Select **Canvas** on a wide screen to rearrange the editor, console and chat. Select **Editor** to return to the file tree. Use the sidebar button to reveal the tree on a narrow screen.
- Click **Shared layout** to make a personal copy for this window. Guests start in **My layout**. Drag a tile by its handle or focus it and press an arrow key to move by 10 units. Hold Shift for 50. **Reset my layout** restores the default positions in this window. Switch back to see the latest shared layout. Personal positions expire when you leave or reload. Only local members can change the shared layout.

## Live website preview

Press **F1** outside the preview frame or open **Help and settings**. Turn on **Manual refresh** to keep typing without reloading the website. In **Manual · drafts**, use **Reload preview** when you want to run the current drafts. **Saved only** still excludes drafts. The [first website guide](FIRST-SITE.md) covers the other window settings.

![Editing the Campus events website beside its private preview](preview.png)

To demonstrate saved pages to your team, see [Team website demos](TEAMS.md#team-website-demos).

1. In a trusted project with an HTML file, click **Preview** in the top bar. The current HTML tab opens first, followed in preference by `index.html` and then the first available page. The website temporarily takes the place of team chat. Close the preview to return to chat.
2. **Live edits** includes your local drafts across files. Pause typing for half a second to reload the page. Reloading resets page state. The version beside the control refers to the saved project, while the editor shows the current file's own revision.
3. Click **Live edits** to switch to **Saved only**. This holds a snapshot of the saved project. Click **Reload preview** to load the latest saved state or switch back to live editing. Your drafts stay in the editor.
4. Each teammate starts a preview independently. A save from another session pauses automatic refresh. Inspect the changed files before choosing **Load changes**. If a file has conflicting edits, resolve them first or use saved mode to exclude local drafts.
5. Use the page picker or a local HTML link to change pages. Choose **Phone width** for a viewport up to 375 pixels wide. **Expand preview** gives the site the full workspace. Use **Stop preview** to remove the running frame and restart after editing.
6. The **Browser console** is private to the current preview. It opens on errors. Click a source link to open the file and jump to the reported line when available. Messages reset on reload. An unresponsive preview is stopped after about five seconds without a heartbeat in the foreground.

The preview supports linked local stylesheets, inline CSS and JavaScript, local scripts, browser DOM events and relative JavaScript module imports such as `import { sum } from './lib/math.js'`. Include the extension. Code runs after the page markup is assembled. Script timing can differ from a normal browser load. Use inline SVG or data images. External resources, network requests, packages, nested frames, form submissions, CSS imports and binary project assets are unsupported. A site that uses modules may require a static HTTP server after export. The included Campus events example opens directly from disk.

If preview fails to start, use the current desktop build or restart the matching local browser server and reload the editor. Both `localhost` and `127.0.0.1` must reach the same loopback service. Use desktop or Chrome on Windows for the tested isolation behavior. Avoid running untrusted projects. See [security limits](../SECURITY.md).

## Recover work

For simultaneous editing, open a saved file and choose **Co-edit** on each device. The host merges edits and saves batches automatically. Wait for **Synced** before leaving. See [co-editing and recovery](TEAMS.md#co-editing-and-recovery).

Manual saving checks the selected file's revision. If a teammate saves the same file first, use **Save a copy** to keep your draft in another file, **Load theirs** to discard your changes, or **Replace with mine** to save over their latest version after co-editing ends. The owner can compare earlier saves in **History**. Open **Drafts** on the dashboard to inspect local recovery copies. See [history and recovery](RECOVERY.md).

Use the archive icon beside a file or folder and confirm. Open **Archive** to restore a group together. Restore its parent folder first and move aside any item using the same path. Only the owner can permanently delete an archived group. Doing so removes every history entry that contains the deleted items. Keep at least one active file. If a teammate archives a file while you edit it, the tab keeps your draft so you can save a copy.

## Share a copy

Use the download icon at the top of **Explorer**. Review the listed files and remove any secrets from the code. Both formats include saved, active source. Owner exports embed databases up to 256 KiB. Others need explicit permission to include a database. Above that size, the copy button is disabled. Use a library backup to preserve larger databases. A source ZIP excludes it. Review the data before sharing. Neither includes chat, identities, session credentials, archives, unsaved text or prior versions.

Use **Import project** to open older `.nexus.json` copies. New project copies use `.synvora.json`. You can keep your original files unchanged.

| Choose | Use it for |
| --- | --- |
| **Synvora copy (.synvora.json)** | Select **Import project** on the dashboard to create a new independent workspace under the current account. All paths and sizes are checked before creation. Imports do not run code. |
| **Source files (.zip)** | Extract the ZIP and open the sample's `index.html` in a browser. Select **Arts** to try the filter. Only open sites you trust. The ZIP is for external use. Synvora imports its own project format. |

The download button below the editor exports just the active text, including unsaved changes. The desktop **Libraries** menu creates a separate private backup of all accounts and workspaces.

Project files use UTF-8 text. Limits include 100 entries, 64,000 characters per file, 512,000 UTF-8 bytes total including archived files, and paths of up to 180 characters and 10 levels. Names are unique without regard to case. Binary assets and hidden paths are unsupported.

## Upgrade and rollback

Save and back up a library before upgrading. Close the old app or server. Use the new backend and frontend together. For the browser edition, restart the existing server and reload clients.

On first opening a populated legacy SQLite database, Synvora creates a private sibling copy ending in `.pre-project.sqlite` before adding a nullable project column. Allow enough free space for this additional copy. Keep it private. It is excluded from the normal library switcher. A legacy workspace opens as `main.js` with its existing revision. Its original source stays in place when the first project edit commits the new versioned record. Membership, chat and layout stay independent. The optional MongoDB adapter uses the same record on first write. Back up MongoDB separately before upgrading.

Older versions cannot read new edits. For rollback, export new projects first, close Synvora, keep a copy of the upgraded library, then import the pre-upgrade backup as a separate copy in the previous desktop version. Browser users can point the previous server's `SQLITE_FILE` at a separate copy of the backup. Avoid running different versions against the same store.
