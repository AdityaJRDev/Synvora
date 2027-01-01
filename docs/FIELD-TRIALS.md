# Synvora field trial sheet

Use one copy per session. Record the candidate version and commit below. Use a new sample project and a disposable profile. Keep this record local. Do not paste contact information, addresses, codes or user projects. Stop if a step requires payment, elevated access you do not have or an unapproved network change.

## Offline checklist

The maintainer can run [`npm run release:field`](RELEASE.md#verify-a-tagged-bundle-before-uploading) with a verified local bundle. Open the generated `Synvora-<version>-field-test.html` in Chrome or Edge. Select the setup file on each PC before running it. The page compares its size and SHA-256 locally. If either differs, stop. Check the publisher and source independently.

Select a trial. Use **Pass** only for an observed result. Use **Issue** for a failed step and **Blocked** for a step you could not try. Selecting the same result again clears it. **Save report** downloads the current trial with pending items included. Save each trial separately before closing or refreshing. The page keeps no history and sends no files or reports. Keep reproduction steps and device details separately using the table below.

| Record | Entry |
| --- | --- |
| Version and commit | |
| Date and elapsed time | |
| Installer SHA-256 on both machines | |
| Host and guest OS and device class | |
| Trial type | Campus / separate homes / Windows standard user / student |
| Cost in rupees | |
| First problem and steps to reproduce | |
| Overall result | Pending |

## Two-person trial

Repeat on campus and from different homes. Use an existing, approved private route for the second trial. Follow the [team guide](TEAMS.md) and record pass, fail or blocked for each row. A blocked route remains open.

After closing Synvora, reopen the existing project under **All workspaces**. The **Campus events** starter above the list creates a new copy with the original example files.

| Action | Expected result | Observed |
| --- | --- | --- |
| Start Campus events and invite a viewer. Decline the first request. | No files shared before approval. Reusing the first invite fails. | |
| Send a new viewer code and compare the six digits on each screen. | Viewer can read and follow the demo. Editing and Run are unavailable. | |
| Remove the viewer and send a new editor invite. | Editor can chat, run, watch typing and inspect the preview. | |
| Save different files, then attempt conflicting saves to one file. | Both changes survive or the conflict is clearly shown. | |
| Present a saved site, follow, change pages and save. | Both see the selected page. Saving ends the demo. | |
| Co-edit the same line, then undo one writer's edit. | Both see the same result and the other writer's change remains. | |
| Interrupt guest connectivity briefly with both apps open. Type HOST and GUEST separately and reconnect. | Both edits appear once on each computer and survive reopening. | |
| Let the host sleep briefly. Wake it and reconnect. | Recovery is clear. Pending work survives or can be recovered as a draft. | |
| Remove the guest, send another message and stop sharing. | Guest receives no later messages. Old invites fail. Host can reopen the saved project. | |

## Standard Windows user

Use a clean, non-admin Windows account without development tools. Back up first. Record setup prompts, whether Start search finds Synvora, both shortcuts, launch after closing, previous-version upgrade, retained code, chat and history, restore into a separate library, uninstall and reinstall. Note any process still running after close.

## Student trial

On a lower-resource device, ask a first-time user to rename an event, preview and export the site. Verify filters in the extracted ZIP. Record help needed, latency, keyboard navigation, zoom, visible focus, screen reader behavior and restart recovery. See the [first site guide](FIRST-SITE.md#pilot-checklist).
