# Project files in Nexus 0.3

Choose **Campus events** on the home screen to start from a working website. Use **Create workspace** for a single JavaScript starter. Either project can grow into a tree of source files.

## Work in the editor

- Use the file and folder buttons above **Explorer**. Create a folder first, then type a path such as `styles/theme.css`. Hover over a folder or focus it with the keyboard for a shortcut to create a file there.
- Open files in tabs. Ctrl+S saves the active tab. A dot marks a local draft. The search box filters paths and text, including local edits. Use Ctrl+F in the editor for individual matches.
- Use the pencil beside a file or folder to rename it or move it to an existing folder. Names change across all sessions. References inside code stay as written. Update links and script paths yourself.
- **Run** and Ctrl+Enter save and run the active standalone JavaScript file. The console has no DOM or project-wide imports. The chat assistant reads the saved root `main.js`. Browser projects run outside Nexus in this release.
- Select **Canvas** on a wide screen to rearrange the editor, console and chat. Select **Editor** to return to the file tree. Use the sidebar button to reveal the tree on a narrow screen.

## Recover work

Saving checks the selected file's revision. If a teammate saves the same file first, use **Save a copy** to keep your draft in another file, **Load theirs** to discard your changes, or **Replace with mine** to save over their latest version. There is no saved revision history yet. Drafts stay in the current window only. Save each tab before leaving.

Use the archive icon beside a file or folder and confirm. Open **Archive** to restore a group together. Restore its parent folder first and move aside any item using the same path. Only the owner can permanently delete an archived group. Keep at least one active file. If a teammate archives a file while you edit it, the tab keeps your draft so you can save a copy.

## Share a copy

Use the download icon at the top of **Explorer**. Review the listed files and remove any secrets from the code. Both formats include saved, active source only. Neither includes chat, identities, session credentials, archives, unsaved text or prior versions.

| Choose | Use it for |
| --- | --- |
| **Nexus copy (.nexus.json)** | Select **Import project** on the dashboard to create a new independent workspace under the current account. All paths and sizes are checked before creation. Imports do not run code. |
| **Source files (.zip)** | Extract the ZIP and open the sample's `index.html` in a browser. Select **Arts** to try the filter. Only open sites you trust. The ZIP is for external use. Nexus imports its own project format. |

The download button below the editor exports just the active text, including unsaved changes. The desktop **Libraries** menu creates a separate private backup of all accounts and workspaces.

The preview accepts UTF-8 `.js`, `.html`, `.css`, `.json`, `.txt` and `.md`. Limits include 100 entries, 64,000 characters per file, 512,000 UTF-8 bytes total including archived files, and paths of up to 180 characters and 10 levels. Names are unique without regard to case. Binary assets and hidden paths are unsupported.

## Upgrade and rollback

Save and back up a library before upgrading. Close the old app or server. Use the new backend and frontend together. For the browser edition, restart the existing server and reload clients.

On first opening a populated legacy SQLite database, Nexus creates a private sibling copy ending in `.pre-project.sqlite` before adding a nullable project column. Allow enough free space for this additional copy. Keep it private. It is excluded from the normal library switcher. A legacy workspace opens as `main.js` with its existing revision. Its original source stays in place when the first project edit commits the new versioned record. Membership, chat and layout stay independent. The optional MongoDB adapter uses the same record on first write. Back up MongoDB separately before upgrading.

Older versions cannot read new edits. For rollback, export new projects first, close Nexus, keep a copy of the upgraded library, then import the pre-upgrade backup as a separate copy in the previous desktop version. Browser users can point the previous server's `SQLITE_FILE` at a separate copy of the backup. Avoid running different versions against the same store.
