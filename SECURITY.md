# Security and intended use

This release candidate is for trusted teams. Keep the main Synvora service on loopback. Never forward ports, enable public tunnels or attach a public domain. Only enable [team sharing](docs/TEAMS.md) on a permitted private network.

The production browser service checks the HTTP Host and any supplied Origin for application and Socket.IO requests. Use a consistent local address. The development proxy uses port 5173 with the default service on port 5000. The app restricts scripts to its own origin and loads website previews in a separate sandbox. See the [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security) and [connection policy reference](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src).

**Team sharing** starts a separate WebSocket listener on the selected IPv4 address. The guest's local service verifies the temporary TLS certificate included in the invite. Anyone who substitutes an entire invite can impersonate a host. Exchange codes over a trusted private channel and compare the six digits before approving. A guest display name is self-selected. Do not log, commit or screenshot invites.

Guest access lasts for this session only. Revocation stops future operations. Reads, accepted writes, runs already in progress and downloaded copies cannot be recalled. Viewers receive active source text and could copy it. The role limits writes on the server. All approved guests can see chat history, names, shared output and any typing explicitly shared in the room. Keep secrets out of shared projects. The sharing service has no account registration, library, filesystem, Docker shell or AI controls.

The Windows desktop app uses a private loopback service with a temporary credential inside an isolated Electron session. It does not join the browser server on port 5000. Anyone with access to the same Windows profile can open the device workspace, switch libraries or back up all local profiles. Use separate operating system accounts for privacy. Only import trusted library files. A backup includes password hashes, source and private chat. Use JavaScript export to share code without sharing the database.

The preview installer is unsigned. Verify its source and checksum, follow Windows and organizational security policies and report unexpected binaries. Do not turn off security controls to install Synvora.

## Boundaries

- Local account registration is open. Email identifiers are unverified. **Invite** grants an existing local account ongoing edit, execution and chat access. There is no local member removal UI yet. **Share** grants temporary guest access that the host can remove.
- Passwords are salted and hashed with scrypt. Sessions live in memory. Signing out revokes that session and disconnects its sockets. Restarting the server signs out everyone. Do not reuse real account passwords.
- QuickJS has time, memory and output limits. This is defense in depth for local collaborators. Treat hostile code as outside the supported threat model. Docker mode puts a privileged Docker client on the backend host. Do not mount a host directory or Docker socket inside runners.
- Data is stored locally in plaintext except password hashes. Protect database files, volumes, backups and browser access. Chat history is retained. There is no automatic deletion or quota. Use synthetic data and keep secrets out of code, chat, prompts and terminal commands.
- Local model answers can be wrong. Review suggestions before applying them. The assistant receives a portion of the saved file when enabled. Do not configure a hosted model.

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
