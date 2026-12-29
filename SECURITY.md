# Security and intended use

This beta is for trusted teams. Keep the main Synvora service on loopback. Never expose the app or its team listener through public DNS, router forwarding or a public tunnel. For [team sharing](docs/TEAMS.md), use a permitted private network or the separate, outbound Internet relay mode.

**Internet sharing** opens a temporary team listener only on the host's loopback address. Both installations connect out to a relay using WSS. An inner TLS 1.3 session authenticates the host certificate in the invitation. The relay handles encrypted records, an opaque room identifier and channel numbers. Operators and hosting providers can observe endpoint IPs, timing and traffic volumes, disrupt connections or deny service. Anyone with the invite can try to connect. Confirm the displayed server independently and compare the six digits. Treat the whole invite as a secret. A replaced invite can point to an impersonator.

Production relays use a public DNS name, port 443, a trusted TLS certificate and no redirects. The only plain WebSocket exception is a loopback fixture in test mode. Operators should review [relay limits and privacy](relay/README.md) before opening access. A remote guest cannot choose a TCP destination. Internet sharing does not grant remote filesystem access or make the SQLite library public.

The production browser service checks the HTTP Host and any supplied Origin for application and Socket.IO requests. Use a consistent local address. The development proxy uses port 5173 with the default service on port 5000. The app restricts scripts to its own origin and loads website previews in a separate sandbox. See the [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security) and [connection policy reference](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src).

**Team sharing** starts a separate WebSocket listener on the selected IPv4 address. The guest's local service verifies the temporary TLS certificate included in the invite. Anyone who substitutes an entire invite can impersonate a host. Exchange codes over a trusted private channel and compare the six digits before approving. A guest display name is self-selected. Do not log, commit or screenshot invites.

Guest access lasts for this session only. Revocation stops future operations. Reads, accepted writes, runs already in progress and downloaded copies cannot be recalled. Viewers receive active source text and could copy it. The role limits writes on the server. All approved guests can see chat history, names, shared output and any typing explicitly shared in the room. Keep secrets out of shared projects. The sharing service has no account registration, library, filesystem, Docker shell or AI controls.

The Windows desktop app uses a private loopback service with a temporary credential inside an isolated Electron session. It does not join the browser server on port 5000. Anyone with access to the same Windows profile can open the device workspace, switch libraries or back up all local profiles. Use separate operating system accounts for privacy. Only import trusted library files. A backup includes password hashes, source and private chat. Use JavaScript export to share code without sharing the database.

The preview installer is unsigned. Verify its source and checksum, follow Windows and organizational security policies and report unexpected binaries. Do not turn off security controls to install Synvora.

## Boundaries

- Local account registration is open. Email identifiers are unverified. **Invite** grants an existing local account ongoing edit, execution and chat access. There is no local member removal UI yet. **Share** grants temporary guest access that the host can remove.
- Passwords are salted and hashed with scrypt. Sessions live in memory. Signing out revokes that session and disconnects its sockets. Restarting the server signs out everyone. Do not reuse real account passwords.
- Python uses a pinned unofficial CPython 3.14.11 WASI build. Setup and first use verify the archive digest in `backend/install-python.js`. Review the memory declaration in `backend/python.js` when changing versions. The worker has no host directories, network adapter or inherited host environment. It sees the whole saved, unarchived project, program input and a read-only library. Python can copy project data or input into shared output or generated files. Keep secrets out of the project. Review files before adding them. The 64 or 128 MiB cap covers WebAssembly linear memory only. It excludes the engine, virtual filesystem, adapter and worker overhead. Each run has a separate filesystem with write and file limits. Workers stop after five or ten seconds or on initiating socket disconnect. Use only trusted projects and collaborators.
- QuickJS has time, memory and output limits. This is defense in depth for local collaborators. Treat hostile code as outside the supported threat model. Docker mode puts a privileged Docker client on the backend host. Do not mount a host directory or Docker socket inside runners.
- Project data is stored locally in plaintext. Account passwords are hashed. Opt-in saved external logins have separate encrypted storage. Protect database files, volumes, backups and browser access. Chat history is retained. There is no automatic deletion or quota. Use synthetic data and keep secrets out of code, chat, prompts and terminal commands.
- Local model answers can be wrong. Review suggestions before applying them. The assistant receives a portion of the saved file when enabled. Do not configure a hosted model.

## SQL playground

Temporary SQL uses sql.js in a fresh WebAssembly worker with a 16 MiB SQLite heap. Persistent SQL uses the bundled SQLite Wasm build, a 64 MiB SQLite heap limit and a single-file virtual filesystem. Native library operations use fixed SQL and bound values. Project SQL cannot select native library tables. SQL runs have a five-second deadline. The Python bridge keeps its own runtime limits. These limits exclude worker overhead, native caches and disk use.

The host stages uploads in random temporary files. Only editors and the owner can import, run scripts and change data. Processing uploaded files can take up to five minutes. A failed or stale save never replaces the active version. Database blocks, backups and checkpoints are unencrypted. A crash can leave temporary uploads or unreferenced data on disk. Use trusted files, teammates and devices. By default every workspace participant can browse saved data. Only the owner may change access. Database rights are independent of code access. The host checks project database operations, filters saved project metadata and routes persistent outputs, errors and generated files only to eligible clients. Portable database exports are owner-only by default. A checkpoint restore keeps the current policy. Changing permissions cannot revoke previously seen values, local copies, screenshots or earlier backups.

The [PostgreSQL and MySQL panels](docs/DATABASE.md#connect-postgresql) are owner-only. Operators choose endpoints and browser hosts must enable a specific workspace. Use trusted servers and dedicated, least-privileged accounts. Nonlocal endpoints require verified TLS. For local MySQL, use the public key supplied by the server administrator when needed. Row controls use catalog identifiers and bound values. PostgreSQL and MySQL writes require explicit opt-in on each connection and confirmation of each change. They can fire triggers and cascades and cannot be reversed by a project restore. Check the actual source state after interrupted requests.

Direct SQL executes owner-supplied reads in a separate connection and read-only transaction with statement and output limits. The statement filter is conservative. Do not rely on it as a sandbox. Restrict database accounts to the necessary tables and deny administrative, filesystem and side-effecting routine privileges. The preview list is a convenience, and direct queries can reach other objects the login can read. Only run trusted SQL. Database servers can log statements and values independently of Synvora.

Saved connections are optional and scoped by owner, workspace, database engine and library. Synvora uses Node's authenticated AES-256-GCM implementation with a fresh nonce for each stored record. The encrypted login, table identity and last comparison baseline live in a separate `.synvora-links` file. They are excluded from the project and portable library backup. Protect this file, the host account and its key. The Windows desktop uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) to wrap the key. Other apps under the same Windows account may access it. Browser operators must provide a private `SYNVORA_SYNC_KEY` to enable persistence. Anyone with access to the owner session can use a saved login. Avoid saving credentials on a shared device. See [setup and removal](docs/DATABASE.md#saved-connections-and-background-sync).

Two-way sync is opt-in. Treat every local change as potentially supplied by another editor, including restored data. Review every proposed insert, update and deletion before confirming. Use dedicated least-privilege credentials and test against disposable data first. Source-side triggers, cascades and sequence advances may affect data outside the reviewed table. A project restore cannot undo external writes. The source commit and project save are separate. Verify both sides if interrupted.

Live sync repeatedly reads the entire source table, including future data. Review access before linking a table. Session-only links require the owner connection. Saved background links continue until stopped, the last participating owner session ends, or the host exits. Reopening a workspace resumes its saved links. Check source and project data before resuming after an interruption. Stopping sync retains the last SQLite copy and any snapshots or backups. Remote changes and deletions may propagate to that copy while sync is active.

Individual access follows a local account or a guest session. Table restrictions apply by name and are enforced by the SQLite authorizer. Restrict edit access to trusted people. Unrestricted editors can copy data, create views or change names. Review scripts before running them with private data. The private SQL panel sends queries to the host and shares database writes. Files added to the project remain shared. Clear local query history in Database → Queries on shared computers.

Activity records include account or guest labels. Protect backups and host storage. Full imports stage unencrypted snapshots in the host temporary directory. A crash may leave files behind. Host administrators and users with access to those files are outside these controls.

Results and errors go to the team. Keep secrets out of queries. CSV exports quote fields and prefix formula-like text with an apostrophe. Treat team data as untrusted and inspect it before opening in a spreadsheet.

## Python packages

Only source setup fetches pinned pure-Python wheels from the URLs in `backend/python-packages.json`. Setup checks the SHA-256 of each file before caching it. The Windows installer includes those wheels. Each run verifies the selected archives before reading them into the worker's read-only virtual library. The host ignores client-supplied package locations and resolves only saved project requirements. No pip commands or installation scripts run. Review third-party code before changing the catalog, including transitive dependencies and licensing.

Editors can change the shared requirements and project files. Review both before running a teammate's changes. A project module can shadow an installed library. The sandbox limits still apply to imported code.

## Team demos

Only follow a demo after reviewing the entire saved website. Participants explicitly approve a saved project version. The presenter can switch between its HTML pages and width modes. Each participant runs the code in their own preview frame. A code change ends the session. Leaving or pausing stops the local frame. A personal canvas layout only changes tile positions and has no effect on permissions, shared edits or chat.

## History and private drafts

Historical versions include archived source and can contain earlier sensitive text. Owners can read and restore them. Editors can create checkpoints. Full library backups include retained versions. A restore may make previously removed content visible to the whole team. Inspect it first.

Unsaved text can persist on the device after a restart or sign-out, including text from a guest session. Desktop drafts use a separate local SQLite database. Browser drafts use local storage. They are unencrypted and separated by account for convenience. Anyone with access to the same operating system or browser profile may be able to read them. Use separate profiles and delete unneeded copies. See [retention and recovery](docs/RECOVERY.md).

## Running a website

**Co-edit** publishes changes to the workspace and saves them on the host automatically. The host keeps a bounded in-memory log for synchronization. Treat all participants with editor access as trusted writers. Co-editing broadcasts display names, file identifiers and cursor positions. Avoid entering secrets even briefly. Shared commits pause preview refresh until you explicitly load changes.

Only open **Preview** for trusted code. Each user opts in locally. An authenticated workspace socket can request a short-lived, single-use frame URL. That endpoint serves the preview runtime and parser only. The editor checks the opaque frame's source and one-time proof before sending active project text over a dedicated message port. Manual drafts stay on the editing device unless the author enables Share typing or shares their changes. The preview has a different loopback hostname, a sandbox without same-origin privileges, a restrictive content policy and no desktop bridge. Incoming diagnostic messages are treated as text.

The preview supports ordinary development mistakes, including a busy loop. The watchdog discards an unresponsive frame. It depends on browser process isolation and foreground timers. There is no hard per-frame memory quota or general containment guarantee for hostile code. Preview code can read the source files in its snapshot. Keep credentials out of projects and inspect changes before loading another session's version. Closing the preview removes its frame. Exported files run under the policies of the application that opens them.

## Reporting

Use private vulnerability reporting on the project's GitHub Security tab if enabled. If it is unavailable, open an issue requesting a private contact without any exploit, private data or reproduction details. Send affected versions, expected behavior and a minimal reproduction privately. There is no guaranteed response time. Only the latest development version is currently maintained.
