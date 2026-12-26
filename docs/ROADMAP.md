# Synvora • Product plan through 1.0

**0.4 live website preview.** The Windows and browser clients can edit, preview and export a multi-file website. Full Windows lifecycle checks and cross-device connections remain open. [Project guide](PROJECTS.md) · [Desktop guide](DESKTOP.md) · [Engineering plan and backlog](BUILD-PLAN.md) · [Release checklist](RELEASE.md) · [Current setup](../README.md)

## What a successful project looks like

Two students start a campus events website in the afternoon lab. One writes the event cards. The other adds a filter and styles. They see each other's edits, discuss a failing filter in chat and preview the same saved version. That evening they reconnect from different homes, recover a draft after a dropped connection, fix the filter and export a website they can run without Synvora.

**Synvora should make that whole journey possible without buying a subscription, renting a server, pasting code into chat or asking every teammate to set up a development environment.**

### Decisions and assumptions

| Confirmed with the project owner | Proposed for the first release |
| --- | --- |
| Students and small developer teams first | Design and test for 2–5 people per active project initially. Measure before expanding this target |
| Build and run real web projects together | Support portable front-end sites with HTML, CSS, JavaScript modules and local images. Test a complete site export |
| Windows first, then macOS and Linux | Start with Windows x64 and a browser guest route. Bring native macOS and Linux clients after the Windows experience is reliable |
| Work on campus Wi-Fi and across homes | One teammate hosts. Desktop guests can pair directly on reachable networks. Provide a private remote connection guide and a browser option where trusted HTTPS is available |
| Required software and service spend of ₹0 | Local storage and execution, optional local AI, no mandatory cloud account for core local use, no metered fallback |
| Open-source distribution | Retain the existing ISC license. Publish the code, tested builds, a demo project and a contribution guide after review |

## How people will use it

1. **Install or join.** On Windows, open a per-user installer and launch Synvora. No separate Node, npm, database, Docker or Python setup for normal desktop users. Show **Create project**, **Join team** and **Recent projects**. An invited guest can use a compatible browser if the host has a trusted HTTPS address.
2. **Make something.** Choose a working template, import a local project copy or start blank. Show an editable website and a preview immediately for the template. Explain where data lives before importing anything.
3. **Share deliberately.** Private by default. The host chooses a project, network mode and role. Share a short-lived invitation privately. The guest checks the host and project. The host confirms the guest. Show who can edit and a visible **Stop sharing** control.
4. **Build together.** Edit separate files or the same file. Show named cursors, saved status, errors with file and line, team chat and optional follow mode. Personal zoom, layout, cursor and selected file stay private unless shared intentionally.
5. **Run and review.** Run a saved revision. Everyone can identify the version and see the output. Each teammate chooses whether to open the interactive preview. Show a stale indicator when newer edits exist. A failure should leave the editor usable.
6. **Leave and return.** Warn connected people before ending hosting. Preserve unsent drafts per user and device. On reconnect, reconcile edits, show conflicts and allow a local copy. Do not claim an offline change is on the host.
7. **Keep the result.** Export a clean, usable website ZIP or a separate Synvora project backup. Restore into a new workspace. Make it possible to finish an assignment or hand the code to another developer even if Synvora disappears.

### Product boundaries

The Windows experience should feel familiar to a desktop editor user. Keep the distinctive movable canvas, with a default **Editor** layout for file-heavy work and **Canvas** for teaching, debugging and team discussion. Both views use the same project, chat and revisions.

| Surface | What it must enable |
| --- | --- |
| Home | Create, join, search recent projects, see local or hosted status, archive, restore and import |
| Editor | File tree, tabs, search, rename, keyboard shortcuts, undo, drafts, change comparison and history |
| Canvas | Arrange, resize, focus and reset panels. Offer keyboard and menu alternatives to dragging |
| Run and preview | Run, stop, reload, choose narrow or wide preview, inspect console errors and find their source |
| Team | Presence, chat, file references, invite, roles, reconnect state and access removal |
| Settings | Data location, storage usage, backup, active devices, network diagnostics, local AI status and version |
| Help | First project walkthrough, connection guide, recovery instructions and privacy-safe diagnostics |

**Scope proposal for 1.0.** A complete web project means a working client-side app that can be shared and served independently. Console exercises remain available. Arbitrary package installation, hosted databases, server frameworks, a public deployment service, a general-purpose shared shell, extensions and arbitrary-language support would each widen the execution and support burden. Consider those as separate follow-on projects. Keep the existing Docker, MongoDB, Python and Ollama paths optional and explicitly labeled by test coverage.

## What connects the computers

Installation gives each person an editor. The team connects to a chosen host that stores one authoritative project. A second installation by itself starts a separate library.

| Situation | Planned route | What the user should expect |
| --- | --- | --- |
| Solo, offline | Local app and SQLite | Create, edit, run, reopen and export after installation with no network |
| Campus or home Wi-Fi | Desktop app to a private sharing endpoint on the host | Works when device-to-device traffic is permitted. Verify an invite before admitting a guest. Stop sharing without closing the local project |
| Different homes or isolated campus Wi-Fi | An approved private network between the machines, with the same Synvora roles and invitations | A private network client or institution-provided VPN may be required on both devices. The host remains online. No router port forwarding in the normal guide |
| Guest cannot install Synvora | Browser on a reachable, trusted HTTPS origin | Useful in labs where software installation is restricted. Browser access still requires a route to the host and network permission |
| No permitted route or host asleep | Save local draft, export accessible work, reconnect later or use an authorized project handoff | No live sync during the outage. A copied project is an independent fork until changes are reconciled |

A free connection route must be tested on **two different home networks** as well as campus Wi-Fi. Test a campus network that blocks peer traffic. Provide actionable diagnostics for wrong address, absent private network, expired invite, transport trust failure and host offline. Do not ask students to weaken device security or bypass campus policy. See [connectivity design and tradeoffs](BUILD-PLAN.md#connectivity).

## What exists today

| Current evidence | Remaining gap |
| --- | --- |
| Separate private TLS listener, roles, shared output, co-editing with named cursors, local undo, team demos and bounded reconnect recovery | Two services tested on one machine. Physical campus and cross-home pilots remain open. See [team guide](TEAMS.md) |
| SQLite migration, optional MongoDB, project tree, history, checkpoint restore, device drafts, Synvora copies and ZIP export | Binary assets, broader imports and additional physical device recovery tests remain open |
| QuickJS runs standalone scripts. Website preview supports local pages, styles, modules, browser errors, responsive widths and stop/restart | Review preview isolation independently and test resource limits on low-memory devices. The optional Docker shell and editor do not share one project snapshot |
| Local accounts and temporary remote guests. Guest invites expire and hosts can remove viewers and editors | Local email ownership is unverified. Local registration is open and persistent local members still lack a removal UI |
| Backend tests, Playwright browser and desktop checks, Windows installer, library backups and restore as a copy | Clean-PC installation and upgrade, real-device collaboration, independent permission review and public release remain open |

## Delivery order

The numbers below are proposed milestones. They replace the original feature order so desktop and real-device risks are addressed early. Each row needs a demonstrable outcome before it is called complete.

| Milestone | Demonstration | Engineering effort |
| --- | --- | --- |
| 0.1 baseline and feasibility | Preserve the current work. Prove a packaged server can open SQLite and QuickJS. Demonstrate a private connection with synthetic data on separate networks | 1–2 person-weeks |
| 0.2 Windows preview | Install on a clean Windows machine, create and recover a project, restart safely, update without deleting data and open a second time without a port conflict | 2–3 |
| 0.3 Project files | Import, edit, rename, search, recover, archive, restore and export multiple files. Migrate an existing single-file workspace | 2–3 |
| 0.4 Web builder | Build and run the campus events site, inspect errors, stop a failing run and open the exported result outside Synvora | 2–3 |
| 0.5 Private team beta | Two physical devices join on campus and from different homes. Edit separate files, chat, share output, revoke access and recover from disconnects | 3–5 |
| 0.6 Live collaboration | Concurrent editing in the same file, offline reconciliation and local undo | 3–5 |
| 0.7 History and recovery | Compare and restore saved versions, undo restores and recover local drafts after an interruption | Beta |
| 0.8 Team website demos | Present saved HTML pages and responsive widths, follow by choice and arrange a personal canvas | Beta |
| 0.9 Student pilot tools | Guided first website, searchable help, manual refresh and keyboard access | Beta |
| Student pilot | First-time teams finish and submit the demo unaided. Use the [pilot checklist](FIRST-SITE.md#pilot-checklist) to verify accessibility, local help and low-resource behavior | 1–2 |
| 1.0 RC1 | Deferred editor loading, local request checks, sync retry and Windows installation verification | [Candidate](RC1.md) |
| 1.0 RC2 | Help keyboard fix, upgrades from the beta and RC1, non-admin installation, team and recovery checks | [Candidate](RC2.md) |
| 1.0 stable | Finish independent installation, networking and accessibility trials. Verify the final Windows and source artifacts before publication | [In validation](V1.md) |

**Planning estimate** — 16–26 person-weeks of focused work for the Windows and browser path, assuming one developer, reuse of the current stack and access to test machines. This is an estimate to recalibrate after the first two prototypes. Part-time work, signing approval, device access, user feedback and external review can extend elapsed time. Do not attach a shipping date before those results. A useful solo website builder arrives at 0.4. The first useful cross-device team beta is 0.5.

After Windows stabilizes, test native macOS and Linux builds separately with the same data and protocol tests. Recruit platform maintainers and arrange test hardware without purchasing new devices. Keep browser access available where supported. Review a bounded full-stack project runner, Git integration and optional AI-assisted edits using pilot feedback.

## How to decide if Synvora helps

These are proposed pass criteria, not measured results. Run facilitated trials with volunteer students and a small developer team. Use synthetic projects and record timings and problems with consent. No analytics service is necessary.

| Trial | Proposed pass condition |
| --- | --- |
| First use | At least 4 of 5 first-time Windows users launch a template and preview a change within 10 minutes without terminal instructions |
| Team setup | At least 4 of 5 pairs join and see the same saved result within 5 minutes once network access is ready. Record private-network setup time separately |
| Real output | Three independent teams complete the events site and run their exported ZIP on a separate machine using a static web server |
| Recovery | All scripted disconnect, restart, duplicate save and restore cases preserve acknowledged work. Unsent drafts are recoverable or clearly identified |
| Trust | A viewer cannot edit or trigger host execution. A removed user cannot read new content or write through existing, reconnecting or new sessions |
| Accessibility | A keyboard-only user can create, join, edit, run, navigate errors, leave and export. Check screen reader labels, visible focus and 200% zoom |
| Affordability | Complete the core scenario without entering payment details, starting a trial, renting compute or calling a paid model. Report any prerequisite account or network tool |

If users struggle to join, recover or export, prioritize that failure before adding more AI or canvas panels.

## Budget and sustainability

- **Required incremental software and service budget** — ₹0. Use existing machines, internet access, storage and electricity. A teammate's computer does the hosting. There is no promise of round-the-clock availability.
- **Core** — open-source client and server, local SQLite, a bounded runner, local previews and built-in help. Do not require a commercial account to start a local project.
- **Remote** — support a private route the team may already have. Offer a documented eligible personal option. Never assume a personal plan covers a business, club or institution. If no allowed free route exists, explain the limitation before onboarding.
- **Distribution** — public source and tested release artifacts. Use standard public-repository automation or build locally. Avoid payment cards, free trials and chargeable storage. Pursue free open-source signing where eligible. If signing is unavailable, document platform restrictions honestly.
- **Support** — one maintainer owns release decisions. Contributors can take individual tasks with test criteria. Seek volunteer classroom pilots and platform reviewers. Do not commit to uptime or response guarantees the project cannot support.

## Next verification

Finish the [baseline and feasibility checks](BUILD-PLAN.md#first-iteration) on a clean Windows account and two actual networks. Record memory, setup steps, network results and failures. Keep the private-network trial independent of the current local server. Verify the upgrade with backups from older releases and independently review preview isolation before enabling network sharing.

[Technical choices, tasks and tests](BUILD-PLAN.md) · [Publication and rollback](RELEASE.md) · [Current security limitations](../SECURITY.md)
