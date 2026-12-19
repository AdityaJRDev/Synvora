# Nexus

A local workspace for students and small teams. Edit a website across multiple files, run standalone JavaScript and share saved changes, console output and chat with trusted teammates on the same computer.

**0.3.0-beta.1 · Windows desktop preview and browser app · ISC**

![Campus events in the Nexus project editor with HTML, CSS and JavaScript tabs](docs/project.png)

## Try a website

Open **Campus events** on the dashboard. Change the event names in `main.js`, save with Ctrl+S and click **Run** to print the schedule. Edit `styles/site.css` or `index.html` and save each file. From the HTML tab choose **Export site → Source files (.zip)**, extract the ZIP and open `index.html` in your browser. Try the Arts filter. Only run sites whose code you trust. In-app website preview is planned for 0.4.

See [Project files](docs/PROJECTS.md) for tabs, recovery, source exports and the upgrade from a single script.

## Windows desktop preview

The Windows x64 build includes the app, local server, SQLite and JavaScript runner. It runs offline and requires no separate developer tools. This preview is unsigned. Only use a build you trust and respect your device's software policies.

1. Run the verified Nexus installer or [build it from source](docs/DESKTOP.md). Choose a folder for Nexus, leave **Run Nexus** checked and click **Finish**. Reopen it from the desktop shortcut or the Windows Start menu.
2. Choose **Continue on this device** and open **Quiz scorer**. Click **Run** to see your score. You can also import a copy of a UTF-8 `.js` file.
3. Use **Libraries** to back up your work or import your existing browser library as a separate copy. Use **New window** for another local session.

Desktop and browser installations have separate data by default. The desktop app supports local sessions on one PC. Campus and internet sharing are still planned. See the [desktop guide](docs/DESKTOP.md) for backup, recovery, installation and testing.

## Run the browser version for ₹0

Use an existing computer with Node.js 22.13+ and npm. Node 22.20 was used for the local checks. The first setup downloads dependencies. The default installation requires no subscription, card, paid API, external database, Docker or AI model.

```sh
npm run setup
npm run dev
```

Open [Nexus on this machine](http://127.0.0.1:5000). Keep the terminal open. After the first build, `npm start` serves the existing build. Use Ctrl+C to stop. Node 22 may print an experimental SQLite warning.

If Nexus is already running, a second start prints the existing URL and exits. Restart the original process to load backend or configuration changes. If another app owns the port, see [port troubleshooting](docs/LOCAL.md#troubleshooting).

## Try it in two minutes

1. Create a local account and a workspace. Choose **Run** to save and execute the sample. Try `6 * 7` in the console.
2. Open the same URL in a private browser window and register a second account. The server listens on loopback. Both windows must reach the same server.
3. In the owner's window, click **Invite** and add the second email. In the other window, refresh the workspace list and open the project. This adds an existing account directly. There is no email service.
4. On wider screens, switch both windows to **Canvas**. Drag a panel by its header and release. The other person sees the new position. Pan by dragging the background. Scroll on the background to zoom. Use the fit button to find all tiles. Choose **Editor** to return to the file tree. Phone layouts stack the panels.
5. Edit `main.js` and use Ctrl+S or Ctrl+Enter. Saved revisions sync. If both people edit, the second person chooses which version to keep. Copy any draft you need before replacing it.
6. Send `@agent check` in chat to check saved `main.js` syntax locally or `@agent help` for tips. Commands in chat never run in the shell.

## What persists

Users, memberships, workspace names, saved code, chat and panel positions live in `backend/data/nexus.sqlite`. The latest 100 messages load on entry. Unsaved edits, console history and camera position are local to a tab. Sessions expire after 12 hours or a server restart. Back up the data directory with the server stopped. Keep it private.

The console evaluates synchronous JavaScript in a fresh QuickJS worker per run. Use `console.log` for file output. No imports, filesystem, browser APIs, Node APIs, installed packages or persistent globals are provided in this mode. Use `run` or `clear` as console shortcuts. Source is limited to 64,000 characters. Output is capped at 16,000 characters.

## Optional features

See [local integrations](docs/LOCAL.md) for a local model, Python bot, MongoDB or Docker. Existing installations now default to SQLite even with a MongoDB URI present. To use existing MongoDB data explicitly set `NEXUS_DB=mongo`. Switching stores does not migrate data. The old shared sandbox folder is untouched.

## Project status

This preview is for trusted people on a local machine. Browser server registration is open to anyone who can reach that server. Email addresses are unverified identifiers. Members can change and execute code. Do not expose this server to the public internet. See [security and limitations](SECURITY.md).

- [Product plan and Windows-first roadmap](docs/ROADMAP.md)
- [Desktop architecture, team connections and engineering backlog](docs/BUILD-PLAN.md)
- [Release and recovery checklist](docs/RELEASE.md)
- [Contributing and testing](CONTRIBUTING.md)
- [License explained with examples](docs/LICENSE-GUIDE.md)
- [ISC license](LICENSE)
