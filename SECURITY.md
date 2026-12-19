# Security and intended use

This is a local, trusted-team preview. Keep Synvora on loopback. Do not forward its port, enable public tunnels or attach a public domain. A public source repository can be used to distribute the code without operating a public server.

The Windows desktop app uses a private loopback service with a temporary credential inside an isolated Electron session. It does not join the browser server on port 5000. Anyone with access to the same Windows profile can open the device workspace, switch libraries or back up all local profiles. Use separate operating system accounts for privacy. Only import trusted library files. A backup includes password hashes, source and private chat. Use JavaScript export to share code without sharing the database.

The preview installer is unsigned. Verify its source and checksum, follow Windows and organizational security policies and report unexpected binaries. Do not turn off security controls to install Synvora.

## Boundaries

- Registration is open. Email identifiers are unverified. Confirm the account with a teammate before granting access. Invitations grant full editing, code execution and chat access. There is no member removal UI yet.
- Passwords are salted and hashed with scrypt. Sessions live in memory. Signing out revokes that session and disconnects its sockets. Restarting the server signs out everyone. Do not reuse real account passwords.
- QuickJS has time, memory and output limits. This is defense in depth for local collaborators. Treat hostile code as outside the supported threat model. Docker mode puts a privileged Docker client on the backend host. Do not mount a host directory or Docker socket inside runners.
- Data is stored locally in plaintext except password hashes. Protect database files, volumes, backups and browser access. Chat history is retained. There is no automatic deletion or quota. Use synthetic data and keep secrets out of code, chat, prompts and terminal commands.
- Local model answers can be wrong. Review suggestions before applying them. The assistant receives a portion of the saved file when enabled. Do not configure a hosted model.

## Running a website

Only open **Preview** for trusted code. Each user opts in locally. An authenticated workspace socket can request a short-lived, single-use frame URL. That endpoint serves the preview runtime and parser only. The editor checks the opaque frame's source and one-time proof before sending active project text over a dedicated message port. Drafts stay in that window. The preview has a different loopback hostname, a sandbox without same-origin privileges, a restrictive content policy and no desktop bridge. Incoming diagnostic messages are treated as text.

The preview supports ordinary development mistakes, including a busy loop. The watchdog discards an unresponsive frame. It depends on browser process isolation and foreground timers. There is no hard per-frame memory quota or general containment guarantee for hostile code. Preview code can read the source files in its snapshot. Keep credentials out of projects and inspect changes before loading another session's version. Closing the preview removes its frame. Exported files run under the policies of the application that opens them.

## Reporting

Use private vulnerability reporting on the project's GitHub Security tab if enabled. If it is unavailable, open an issue requesting a private contact without any exploit, private data or reproduction details. Send affected versions, expected behavior and a minimal reproduction privately. There is no guaranteed response time. Only the latest development version is currently maintained.
