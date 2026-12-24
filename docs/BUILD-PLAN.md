# Synvora engineering plan

[Product and roadmap](ROADMAP.md) · [Release process](RELEASE.md)

This document proposes how to deliver the product. Phase IDs are ready to use as issue titles. No phase is marked shipped by this document.

## Architecture decision

**Start with a Windows Electron application and keep the browser client.** Reuse React, CodeMirror, Express, Socket.IO, SQLite and QuickJS. Keep one workspace protocol and one project format across desktop and browser.

| Approach | Advantage for Synvora | Main cost or limitation | Decision |
| --- | --- | --- | --- |
| Electron with a packaged local service | Can reuse the existing Node backend, UI and JS tooling. Supports an install-and-open experience | Runtime size, memory, updates, process isolation and Windows signing | Prototype first. Measure on a student laptop |
| Tauri with a packaged Node sidecar | Useful alternative if resource measurements rule out Electron | Native toolchain and separate server packaging still required | Compare if the first prototype fails resource or distribution checks |
| Browser or installable web client | Useful for a guest who cannot install an editor | A reachable host must provide the service. A browser installation does not start the current Node backend | Retain as the guest and contributor route |

References for the feasibility test include [Electron utility processes](https://www.electronjs.org/docs/latest/api/utility-process), [Electron Forge](https://www.electronforge.io/), [Tauri sidecars](https://v2.tauri.app/develop/sidecar/) and [installable web apps](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).

```mermaid
flowchart LR
  subgraph Host["Project owner's computer"]
    Desktop["Windows app"] --> Hub["Synvora service"]
    Gateway["Private sharing gateway"] --> Hub
    Hub --> Store["SQLite and project snapshots"]
    Hub --> Run["Bounded JS worker"]
    Hub -. optional .-> Model["Local assistant"]
  end
  Peer["Desktop teammate"] -->|Paired private connection| Gateway
  Web["Browser teammate"] -->|Trusted HTTPS| Gateway
  Desktop --> P1["Isolated local preview"]
  Peer --> P2["Isolated local preview"]
  Web --> P3["Isolated local preview"]
```

### Process and data boundaries

- **Desktop shell.** Package a local UI. Own the window, system dialogs and lifecycle. Run the existing hub out of the renderer. Keep Node integration off in renderers, enable sandboxing and context isolation, and limit the bridge to explicit operations with sender and payload checks. Never give a guest page a privileged desktop bridge. Follow the [Electron security checklist](https://www.electronjs.org/docs/latest/tutorial/security).
- **Service.** Separate startup from the reusable hub factory in `backend/server.js`. Keep loopback as default. A single-instance lock focuses the running app. Start a private service on an available port and verify readiness, version and ownership before opening a window. Never treat a generic health response or title as authority to attach a privileged client. Close child processes reliably. Preserve the existing CLI workflow.
- **Storage.** Place data under per-user application storage, outside the installation folder. Show the path and a backup action. Offer an explicit copy/import of the old database while the old server is stopped. Do not silently adopt a development database. Keep project source private to the project and exclude secrets from export.
- **Sharing.** A separate, explicitly enabled private endpoint forwards only supported workspace operations. Local owner, machine settings, filesystem dialogs and administration stay on the host. Remote guests never gain a host terminal by joining. Preserve separate account and session scopes for each host.
- **Execution.** The shared run references a saved immutable snapshot. Preview code executes in a separate restricted context on each participant's device after they opt in. Browser previews and QuickJS console runs have different capabilities. Label them clearly.

## Connectivity

**0.9 beta implementation.** The [guided project](FIRST-SITE.md) follows the saved project version and uses the regular editor, sandboxed preview and source export. Help and window preferences run locally. Automated tests cover the walkthrough, keyboard navigation and manual refresh. Student observation and physical device trials remain open.

**0.8 beta implementation.** A presenter selects a page and width for one saved project version. Followers approve that snapshot locally. A new version or presenter disconnect ends the demo. Canvas users can keep tile positions private for a session. See the [team guide](TEAMS.md#team-website-demos).

**0.7 beta implementation.** Saved workspace versions persist alongside the project, with separate limits for automatic versions and named checkpoints. Restoring advances revisions and records the displaced project. Private drafts use local browser storage or a separate desktop database. See [history and recovery](RECOVERY.md).

**0.6 beta implementation.** Co-editing runs through the authenticated workspace socket and the existing private team bridge. CodeMirror's collaboration extension tracks each editor's unconfirmed transactions. The host serializes project writes, rebases incoming changes over recent edits, validates the result and persists each batch atomically before broadcasting it. A file revision counts accepted text transactions. The workspace sequence counts committed batches. Each writer can undo their own changes. The temporary log is for reconnects. The 0.7 beta adds durable project history. Team preview selection arrived in 0.8.

**0.5 beta implementation.** Each participant uses their own Synvora installation. The main HTTP app remains on loopback, including for browser users. A dedicated temporary Socket.IO endpoint accepts encrypted WebSockets on the owner's chosen private interface. The guest's local service verifies the host certificate against the invitation. This also works over a permitted private VPN without requiring a separate HTTPS server. See [pairing and pilot checks](TEAMS.md). Direct browser-only guest access and physical network trials remain future work.

An invitation grants permission to request access. It cannot make two unreachable computers communicate. Make the connection test a separate UI step from sign-in and authorization.

| Route | Proposed implementation | Required evidence |
| --- | --- | --- |
| Nearby desktop pair | Host opts into a chosen private interface and temporary sharing endpoint. Use established TLS libraries and a verified, host-specific pairing flow, with bootstrapping material delivered over a trusted channel. Scope trust to that host and refuse mismatches | Works without an external account on an allowed LAN. A wrong host, replayed invitation or changed identity fails. No permanent firewall change without consent |
| Cross-home desktop pair | Reuse the same protocol over an approved private network that can route between devices. Pilot with an existing institution-provided route or an eligible personal network. Choose access rules that expose only the intended service | Complete a session from two separate home internet connections. Record which other software, accounts, permissions and routing features are required |
| Browser guest | Use a trusted HTTPS endpoint for UI, API and secure sockets on the private network. Verify the configured origin and certificate. No skipped certificate warnings or desktop-only credentials in browser code | Test from a second device, including sign-out and invitation expiry. Show a desktop option when the browser cannot establish trust |
| Connection blocked | Identify whether the host is running, address is reachable, identity matches and membership is valid. Never assume campus Wi-Fi permits peers. Offer an approved private route or source handoff | A student can explain the failure and recover their own authorized changes without a public tunnel, router changes or bypassing network rules |

**Remote pilot candidate.** [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) can provide a private HTTPS route where the team is eligible and has set up the network. The [Personal plan](https://tailscale.com/pricing) is restricted to noncommercial use. Do not make it a product dependency, start a trial or promise that every student, institution or business qualifies. Test a provider-independent route using an existing permitted private network as well. A managed HTTPS endpoint requires a verifiable trust chain on guest devices. See [local HTTPS trust](https://caddyserver.com/docs/automatic-https#local-https).

If the live pilot cannot meet the required budget, keep remote sharing in preview and revisit the design. Universal internet connectivity would involve additional infrastructure and operation. A WebRTC design can still require a [TURN relay](https://webrtc.org/getting-started/turn-server). A handoff file is useful offline but does not pass the live remote requirement.

### Identity and permissions

Make the existing local profile the starting point. Each host owns its accounts. Use a separate host administrator capability for device settings. Avoid a mandatory central account or email service. Do not treat an unverified email address as proof of identity.

1. The host selects a workspace, role and expiry. Create a single-use invitation, store only the verifier, and keep secrets out of logs, analytics, browser history and referrers. Display the intended host identity to the joiner.
2. Verify the private connection, redeem the invitation atomically, and have the owner confirm the joining device and person. Bind the resulting membership to that project. Reject expired, revoked, duplicate or wrong-project claims.
3. Disable open remote registration before any shared mode is enabled. Restrict origins, protect state-changing requests, limit attempts and payloads, and verify membership for every HTTP and socket operation. Validate roles on the server. Derive sender and room from the authenticated connection.
4. Removing a user invalidates pending workspace actions and pending grants, disconnects all of their project sockets and rejects later reconnects. A role downgrade takes effect immediately. Do not claim the ability to retract copies someone already downloaded.
5. Provide per-device sign-out, session expiry recovery, host-local recovery instructions and a **Stop sharing** action. Stop accepting guests immediately while preserving the host's work.

| Action | Project owner | Editor | Viewer | Outsider |
| --- | --- | --- | --- | --- |
| Read project, chat and shared output | Yes | Yes | Yes | No |
| Speak in chat and open an optional local preview | Yes | Yes | Yes | No |
| Modify files, save, create snapshots and run bounded JS | Yes | Yes | No | No |
| Stop execution | Any run | Own run | No | No |
| Download project source | Yes | Yes | No bulk export | No |
| Restore shared revision, manage access, archive, create private backup | Yes | No | No | No |
| Launch arbitrary host commands through team mode | No | No | No | No |

Treat viewers as people trusted to see the source. Hiding a download button is not copy protection. Model the checks on [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) and [WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html). Require review before enabling network sharing in a release build.

## Project model and recovery

| Record | Proposed responsibilities |
| --- | --- |
| Host, user, device, session | Local identity, session lifetime and revocation. Each server and account gets a separate local cache namespace |
| Workspace, membership, invitation | Stable workspace ID, owner, project name, role, archive flag, grant status and expiry |
| File and file revision | Stable file ID independent of path, project-relative name, type, content, version, author and change time |
| Snapshot and run | Saved file revisions, entry point, runtime, requester, state, cancellation and bounded output. Runs reference the exact snapshot |
| Edit log and draft | Persisted collaborative updates plus separate device-local unsent work. Presence and cursors are ephemeral |
| Chat, personal layout and security events | Project messages, layout preferences and minimal access history. Avoid prompt, source, token or terminal content in diagnostic logs |

**Migration.** Add a schema version, dry-run report and rollback copy. Create one `main.js` file from each legacy workspace's code, preserving empty strings, revision identifiers, owner, memberships, chats and layout. Preserve existing member permissions as editors only in local mode, with explicit owner review before sharing. Make interrupted migration safe to retry. Never discard old fields before the new project and backup have been verified. Exercise SQLite first. Run the same contract tests for MongoDB or keep that adapter behind an explicit compatibility boundary. For live SQLite copies evaluate the [SQLite backup API](https://www.sqlite.org/backup.html).

**File handling.** Treat imported paths as data. Normalize relative paths, enforce project boundaries, and reject absolute paths, traversal, symlinks, case collisions, reserved device names and oversized archives. Stage imports and report errors before committing. Start with UTF-8 source and a small allowlist of local image types. Store assets separately from text updates. Test limit enforcement before reading large payloads into memory.

**Synchronization.** First add file-scoped revision checks with collision review and a copy option. Then trial [Yjs](https://docs.yjs.dev/) with CodeMirror for simultaneous text edits. Apply authorization and limits before accepting document updates. Persist before acknowledging. Keep rename, delete, membership and snapshot operations server-authoritative. Preserve the previous revision path for recovery. Compact logs after verifying replay. Resolve edits to deleted files as recoverable copies. On a restored snapshot, use a new collaboration generation so old queued edits cannot reapply silently.

**Export types.** A website ZIP contains only the files required to run the site and instructions. A Synvora project backup preserves source, settings and chosen revisions with a format version. Exclude credentials, invitations, machine paths, live sessions and chat by default. A full host backup is a separate private administrative operation. Preview what each export contains and warn that handoff creates an independent copy. Never execute code on import.

## Running a real project

Use one starter throughout development. The campus events app contains `index.html`, `styles.css`, `main.js`, `lib/filter.js`, local event data and an image. It supports filtering by category, an empty state and a mobile layout. A runnable test checks the filter logic. Changing the data or code must affect preview and export consistently.

- Resolve only supported project-relative modules and assets from the authorized snapshot. Report unsupported imports, missing paths and syntax errors with a filename. Explain the difference between browser APIs and the QuickJS console.
- The preview must have no privileged bridge, host cookies, file access or application permissions. Use a sandboxed, isolated origin, strict content policy, restricted navigation and validated messages. Do not automatically open a teammate's code. Test network, popup and resource restrictions and provide a killable execution context. Review [MDN iframe sandbox behavior](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox).
- Run IDs tie errors, console output and cancellation to one workspace and snapshot. Limit simultaneous jobs, runtime, memory, storage and output. Cancel children on stop and clean up after crashes. A timeout must not freeze the next run.
- Keep Docker off by default. If expanded, mount only a disposable project snapshot, isolate writable scratch space and never expose a Docker socket to a project. The current shell does not qualify as a safe team runner.
- Keep built-in syntax and error guidance free. Optional local AI shows the model and selected context before sharing code with it. Proposed changes appear as a diff. Applying and executing are separate actions. No model may grant permissions, run host commands or silently use a paid fallback.

## First iteration

These are planning tasks. No application changes are part of this document.

| ID | Work | Evidence and decision |
| --- | --- | --- |
| A1 | Review tracked and untracked source, preserve the working alpha and verify a clean install from the candidate revision. Record supported versions, create synthetic legacy data and run the existing tests | A repeatable baseline with no private database, secrets or missing modules |
| A2 | Build a disposable Windows packaging prototype. Start one hub, reopen an existing test workspace, run QuickJS from packaged assets, quit, relaunch, then uninstall and reinstall | Report installer size, startup time, idle and active memory, OS warnings, data location and orphan processes. Compare a Tauri sidecar only if the result is unsuitable |
| A3 | Prove connectivity using a disposable authenticated test service with no project data, shell or execution. Test a permitted LAN, isolated Wi-Fi, two home connections and a browser guest. Verify a revoked test grant cannot reconnect | Record time, accounts, cost, network prerequisites, failure explanations and host sleep behavior. Choose the supported routes before advertising a remote feature |

A2 and A3 depend on A1 and can be evaluated independently. Their findings determine whether the delivery estimate, packaging technology or supported network modes must change.

## Build backlog

Each line can become a pull request or a small series. Every item needs tests, user-facing errors, updated docs and a demonstration before closure.

| ID | Depends on | Deliverable and acceptance test |
| --- | --- | --- |
| B1 | A2 | Package the Windows shell and private service. A second launch focuses the existing app. A different app holding port 5000 remains undisturbed |
| B2 | B1 | Add first run, app data directory, backup, version display and upgrade path. Install without developer tools, keep user data across an upgrade and restore it separately |
| C1 | A1, B2 | Version the schema and convert legacy projects. Restart migration halfway and verify exact source, permissions, layout and history |
| C2 | C1 | Build the file tree, tabs, search, editing, archive and recovery UI. Rename an open file without losing its draft. Confirm destructive actions |
| C3 | C2 | Import and export safe project copies. Restore a backup into a fresh account. Invalid files or paths cause a clean rejection with no partial writes |
| D1 | C2 | Create the events project template and snapshot resolver. A module imported from a subdirectory produces the expected test output |
| D2 | D1, C3 | Isolate preview, wire in console, error navigation, cancel and responsive modes. Verify the exported site outside Synvora and test a runaway script |
| E1 | A3, C1 | Implement invitations, role enforcement, session recovery, removal and stop-sharing controls. Test every permission through HTTP and sockets independently of UI |
| E2 | E1, D2 | Add the private gateway, browser route, connectivity checks, join flow and safe disconnect. Complete campus and cross-home trials with real devices |
| E3 | E2 | Share saved revisions, chat links, run status and presence. Verify no project data appears in an unrelated room. Exercise file conflicts, host sleep and link expiry |
| F1 | E3 | Add simultaneous text editing, presence, local undo, per-device drafts and resync. Two users edit the same line offline and reconnect in both orders. Verify convergence and recovery |
| F2 | F1 | Add change comparison, checkpoint restore, personal layouts and explicit follow mode. Restore while another client is offline without silently losing either version |
| G1 | F2 | Run accessibility, low-resource and onboarding pilots. Fix blockers. Validate model-free guidance. Evaluate optional model assistance separately |
| H1 | G1 | Repeat the clean-device, access, recovery, network and dependency checks. Review distribution rights and Windows signing. Publish a release candidate only after review |
| H2 | H1 | Repeat the public download journey with new users, address critical reports, release 1.0 when the product criteria pass, then bring the suite to macOS and Linux |

Critical path for a single developer runs through A, B, C, D, E, F, G and H. Begin access policy work after C1 if capacity allows. No live network sharing of user projects until E1 and preview isolation pass.

## Risk register

| Risk | Early signal | Response |
| --- | --- | --- |
| Home or campus connection fails | Same-machine tests pass but a peer cannot join | Prioritize A3, document a supported private route and keep local work usable. Do not count file exchange as live collaboration |
| Installer blocked or too heavy | Clean student machine warns, exceeds resources or needs administrator rights | Test per-user packaging, review [signing](https://www.electronjs.org/docs/latest/tutorial/code-signing) and check eligibility for [SignPath Foundation](https://signpath.org/). Never promise approval or instruct users to disable protection |
| Losing access or data during migration | Counts differ, old draft reappears or a save is acknowledged before persistence | Stop rollout, isolate data, recover from verified backup and add a regression case |
| A shared preview affects the host | Access to workspace credentials, network or filesystem is observed | Disable preview sharing, preserve local editor and require a reviewed fix before release |
| Optional tools dominate the project | A basic assignment requires Docker, an API key or a model | Keep the default project independent. Defer optional tools before sacrificing the core flow |

Use the [release playbook](RELEASE.md) for evidence, publication, support and rollback.
