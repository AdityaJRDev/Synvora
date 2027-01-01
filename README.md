# Synvora

*A new space to build together.*

A workspace for students and small teams. Co-edit code across computers, preview websites and run Python projects, SQL queries and standalone JavaScript and TypeScript files.

**2.0.0 · Windows and browser · ISC** · [Validation status](docs/V2-VALIDATION.md)

**[Draft recovery](docs/V2-RC1.md#try-the-recovery-flow)** · Save a private draft to a text file from **Drafts → Save text copy**. Confirm before discarding your edits or replacing a shared version. If a Git or Sync Center panel fails to load, dismiss the warning and keep working.

**[Workspace navigation](docs/V2-BETA.md)** · Find and pin workspaces, archive them for your profile and restore them later. In the editor, press **Ctrl+K** for Quick open, **Ctrl+Shift+O** for file paths or **Ctrl+Shift+F** to jump to a matching line across saved files and drafts. Try **Focus editor** for a larger writing area.

**[Pull requests and team reviews](docs/GIT.md#review-github-pull-requests)** · Share one reviewed GitHub patch with Synvora editors and read local feedback alongside the GitHub review. Inspect GitHub changes, request a reviewer, submit a review or merge from the personal Windows session. For a local project, share a file difference and let editors propose branches on a live board. Git runs on the host. Local reviews work without GitHub or a paid service.

**[Sync Center](docs/DATABASE.md#sync-center)** lets workspace owners manage saved PostgreSQL and MySQL tables from one dashboard. Set a check interval for each table, choose which links start at sign-in and see which edits need review. Owners approve writes to the source in the workspace. Local operation costs ₹0.

**Database Engine 2.0** brings shared SQLite tables to the host’s disk. Open **Database → Import CSV**, preview your file and choose **Create table**. Edit rows, use SQL or Python to analyze the data, and restore a checkpoint without reverting newer code. [Project databases](docs/PROJECTS.md#project-database) work offline with a 1 GiB logical limit. By default all participants can browse saved data. Review access before importing. [Benchmark and storage notes](docs/DATABASE.md).

**Run SQL together offline.** Choose **Start by language → SQL → Create SQL project** and press **Run**. The campus store example groups sales by product. Open **Explore & export** to filter the shared results, download CSV or [save rows for a Python report](docs/PROJECTS.md#run-sql). SQL uses a temporary database unless you enable **Project database** below the console.

**Use Python packages offline.** Open a Python file, choose **Packages** under the console and install `more-itertools`. Try `from more_itertools import chunked` and `print(list(chunked(range(6), 2)))`. Editors can also [import requirements.txt](docs/PROJECTS.md#python-packages). The project stores dependencies in plain text. The host supplies 14 bundled libraries, including Markdown rendering, SQL formatting, date parsing and table output.

**Run multi-file Python projects offline.** Choose **Start by language → Python → Create Python project** and click **Run**. The study tracker imports `tracker.py`, reads `hours.csv` and generates `report.json`. Click **Review files** to inspect the report before adding it to the project. Try [a script with input](docs/PROJECTS.md#run-python) or co-edit a file with a teammate. The host runs the saved script and shares the output. No separate Python installation, API key or paid service is required.

Explore [23 languages and file formats](docs/PROJECTS.md#start-by-language). Java, C++, Go and Rust support editing, collaboration and export. Run those files with your own tools.

You can still use [offline merge review](docs/RECOVERY.md#review-offline-edits). When two editors replace the same text during a disconnect, the first accepted edit stays shared and the other editor can compare a private draft with the saved file. Synvora checks the revision again before saving the reviewed result.

Use **Share → Internet** with the free community relay or a compatible [Synvora Relay](relay/README.md) you operate. The project stays on the host computer. Live sharing needs the host online. No hosting account is required to join.

**Before upgrading**, save your work, select **Libraries → Save backup** on desktop and close the previous version. Use matching versions on both devices. The Windows installer is unsigned.

## Build your first website

On an empty dashboard, select **Start walkthrough**. If you already have workspaces, press **F1** and select **Start website walkthrough**. Synvora creates a separate project where you rename an event, save your change, preview the site and export a ZIP.

![The guided project showing a renamed event in the editor and the saved preview](docs/walkthrough.png)

Choose **Help and settings** in the header to search instructions offline, increase the editor text size or switch to manual refresh. See the [student guide and pilot checklist](docs/FIRST-SITE.md).

## Present a website together

Open **Campus events** in a shared workspace. Choose **Preview → Present → Present saved site**. Teammates can select **Follow demo → Follow saved site** after reviewing the code. Switch between phone and full width or choose another page. Each participant runs a separate local preview. A new save ends the demo.

![Following a teammate’s Campus events demo in Synvora](docs/demo.png)

In **Canvas**, click **Shared layout** to switch to **My layout**. Drag a tile or focus its handle and press the arrow keys. Personal positions last until you leave the workspace. See the [team demo guide](docs/TEAMS.md#team-website-demos).

## Recover your work

Open **History** to name a checkpoint, compare saved versions and restore the project. Every restore saves a safety copy first. Open **Drafts** on the dashboard to recover work after closing a window, even if the team host is unavailable.

![Compare a saved checkpoint with the current version](docs/history.png)

Read the [recovery guide](docs/RECOVERY.md) for permissions, retention limits and how to undo a restore. Back up your library before upgrading.

## Pair two computers

1. Run this version on both devices. For different networks, choose **Share → Internet → Synvora Community**. To stay on a private network, choose **Wi-Fi / VPN** and select its adapter.
2. The owner clicks **Start sharing**, chooses **Editor** or **Viewer**, creates a one-time invite and sends it privately.
3. The teammate selects **Join team** on their own dashboard and pastes the code. Compare the six digits before the owner selects **Approve**.
4. To type together, both editors open the same file and select **Co-edit**. Changes merge as you type and save automatically on the host. Wait for **Synced** before leaving. Select **Sharing → Stop sharing** when finished.

Read the [₹0 network setup, permissions and troubleshooting guide](docs/TEAMS.md). The public relay passed a five-instance test from one PC. Physical campus and cross-home trials remain open. Community capacity is shared and can run out.

## Edit one file together

![Two editors making changes on the same line with a named cursor](docs/coedit.png)

Choose **Editor** when inviting a coding partner. Use the same Synvora version on both computers. Save private drafts first. In **Co-edit**, colored cursors show where teammates are typing. Undo and redo apply to your changes. A brief network interruption can be reconciled while the window stays open. If sync cannot resume, use **Keep as draft** and export the file before leaving. See [co-editing and recovery](docs/TEAMS.md#co-editing-and-recovery).

## Try a website

Open **Campus events** on the dashboard and click **Preview**. Change an event name in `main.js` and pause to see the result. Try the Arts filter and phone view. Save each file with Ctrl+S. From the HTML tab choose **Export site → Source files (.zip)**, extract the ZIP and open `index.html` in a browser. Only preview projects you trust.

See [Project files and live preview](docs/PROJECTS.md) for supported features, troubleshooting, recovery, exports and the upgrade from a single script.

## Windows desktop preview

The Windows x64 build includes the app, local server, SQLite library and the SQL, Python, JavaScript and TypeScript runtimes. It runs offline and requires no separate developer tools. This preview is unsigned. Only use a build you trust and respect your device's software policies.

1. Run the verified Synvora installer or [build it from source](docs/DESKTOP.md). Choose a folder for Synvora, leave **Run Synvora** checked and click **Finish**. Reopen it from the desktop shortcut or the Windows Start menu.
2. Choose **Continue on this device** and open **Quiz scorer**. Click **Run** to see your score. Choose **Import source** to open a copy of a supported UTF-8 file.
3. Use **Libraries** to back up your work or import your existing browser library as a separate copy. Use **New window** for another local session.

Desktop and browser installations have separate data by default. Shared saves go to the host's library. See the [desktop guide](docs/DESKTOP.md) for backup, recovery, installation and testing.

## Run the browser version for ₹0

Setup downloads the [pinned CPython WASI archive](https://github.com/brettcannon/cpython-wasi-build/releases/tag/v3.14.11) from GitHub and [14 pinned wheels](backend/python-packages.json) from PyPI. It checks SHA-256 digests before caching these files under `backend/runtime/`. To use local copies, set `SYNVORA_PYTHON_ARCHIVE` to the archive path and `SYNVORA_WHEELHOUSE` to the directory of wheels before setup. The Windows installer includes both. Adding packages and running Python need no downloads.

Use an existing computer with Node.js 22.13+ and npm. Node 22.20 was used for the local checks. The first setup downloads dependencies. The default installation requires no subscription, card, paid API, external database, Docker or AI model.

```sh
npm run setup
npm run dev
```

Open [Synvora on this machine](http://127.0.0.1:5000). Keep the terminal open. After the first build, `npm start` serves the existing build. Use Ctrl+C to stop. Node 22 may print an experimental SQLite warning.

If the same version is running, a second start prints its URL and version. If the version differs, save your work and restart the original service. Press **F1** to compare the app with the local service. See [port troubleshooting](docs/LOCAL.md#troubleshooting).

## Try it in two minutes

1. Create a local account and a workspace. Choose **Run** to save and execute the sample. Try `6 * 7` in the console.
2. Open the same URL in a private browser window and register a second account. The server listens on loopback. Both windows must reach the same server.
3. In the owner's window, click **Invite** and add the second email. In the other window, refresh the workspace list and open the project. This adds an existing account directly. There is no email service.
4. On wider screens, switch both windows to **Canvas**. Drag a panel by its header and release. The other person sees the new position. Pan by dragging the background. Scroll on the background to zoom. Use the fit button to find all tiles. Choose **Editor** to return to the file tree. Phone layouts stack the panels.
5. Edit `main.js` in both windows with **Co-edit**, or work privately and use Ctrl+S or Ctrl+Enter. In manual mode, simultaneous saves can conflict. Copy any draft you need before replacing it.
6. Send `@agent check` in chat to check saved `main.js` syntax locally or `@agent help` for tips. Commands in chat never run in the shell.

## What persists

**Upgrading from Nexus?** Close the older app or server first. Synvora recognizes existing browser databases at `backend/data/nexus.sqlite` and imports earlier `.nexus.json` project copies. Existing `NEXUS_DB` and `NEXUS_RUNNER` settings remain supported when their `SYNVORA_` replacements are absent. See [desktop upgrades](docs/DESKTOP.md#upgrading-from-nexus) for library selection.

Users, memberships, workspace names, saved code, chat and panel positions live in `backend/data/synvora.sqlite`. The latest 100 messages load on entry. Version history stays with the host library. Draft recovery copies stay on the editing device. Console history and camera position are local to a tab. Sessions expire after 12 hours or a server restart. Back up the data directory with the server stopped. Keep it private.

The Python console uses CPython 3.14.11 in WebAssembly. It runs a temporary copy of saved project files with a 5 s / 64 MiB or 10 s / 128 MiB limit and up to 16,000 bytes of console output. Generated files stay temporary until an editor saves a copy. The bundled standard library is a subset. There is no pip, network or host filesystem access. Use trusted projects and teammates. See [Python runtime notices](backend/PYTHON-NOTICE.txt).

The console evaluates synchronous JavaScript in a fresh QuickJS worker per run. For standalone `.ts` files, the worker removes erasable TypeScript syntax first. It does no type checking. Use `console.log` for file output. No imports, filesystem, browser APIs, Node APIs, installed packages or persistent globals are provided in this mode. Use `run` or `clear` as console shortcuts. Source is limited to 64,000 characters. Output is capped at 16,000 characters.

## Optional features

See [local integrations](docs/LOCAL.md) for a local model, Python bot, MongoDB or Docker. Existing installations now default to SQLite even with a MongoDB URI present. To use existing MongoDB data explicitly set `SYNVORA_DB=mongo`. Switching stores does not migrate data. The old shared sandbox folder is untouched.

## Project status

This preview is for trusted teammates. The browser app and registration stay on loopback. Local email addresses and guest names are unverified identifiers. Keep both the local service and private team port off the public internet. See [security and limitations](SECURITY.md).

- [Product plan and Windows-first roadmap](docs/ROADMAP.md)
- [Desktop architecture, team connections and engineering backlog](docs/BUILD-PLAN.md)
- [Release and recovery checklist](docs/RELEASE.md)
- [Contributing and testing](CONTRIBUTING.md)
- [License explained with examples](docs/LICENSE-GUIDE.md)
- [ISC license](LICENSE)
