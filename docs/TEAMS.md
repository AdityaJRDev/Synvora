# Synvora 1.0 RC2 · Pair two computers for ₹0

Use the same build on both computers. Each person opens their own Synvora installation. Windows users can choose **Continue on this device**. Browser users [run Synvora locally](../README.md#run-the-browser-version-for-0) on their own computer and open their own loopback URL. You do not need to share a login, database, desktop credentials or the web server address.

The host's computer holds the saved project. Keep it powered on and awake with the workspace open. There is no hosted Synvora account, subscription, paid API or cloud database. You need existing devices and a permitted network path between them.

## Choose a route

**On campus Wi-Fi** connect both machines to a network that permits direct connections. The host chooses the Wi-Fi adapter in Share. Ethernet works if the network routes traffic between the two devices. Some campuses block device-to-device communication even on the same Wi-Fi. Ask campus IT about an approved private network if the direct route is blocked.

**From different homes** use an existing private VPN that allows the guest to reach the host. If eligible for personal use, [Tailscale Personal](https://tailscale.com/pricing) is a ₹0 option for up to six users. Synvora allows one host plus four guests. Schools and commercial teams should check eligibility or use an existing authorized network at no extra cost. Avoid paid trials. If no free route is available, cross-home live sessions will need to wait.

1. Both people [install Tailscale](https://tailscale.com/download) and sign in with separate accounts. Skip this step if using an approved VPN already.
2. On separate personal networks, the host can [share just the host machine](https://tailscale.com/docs/features/sharing) with the guest. Use a single-use invitation. The guest accepts it. If you already share a private network with permission to reach this host, skip the machine invitation.
3. Review network permissions first. VPN access can make other services reachable too. Restrict access to the intended host and Synvora TCP port using your network's access controls. The current port appears after starting a session. Do not enable an exit node, public tunnel or router port forwarding.
4. In Synvora choose the host's **VPN adapter** (usually a Tailscale 100.x address) instead of the home Wi-Fi adapter. Create a separate Synvora invite below. Stop sharing and revoke temporary VPN access when finished.

Synvora offers local IPv4 addresses in 10/8, 172.16/12, 192.168/16 and 100.64/10. Choose an adapter you recognize. A private address alone cannot establish that a network is trusted. There is no automatic firewall configuration.

## Host and join

1. The owner opens a workspace and selects **Share → Network → Start sharing**. **Invite** is for persistent local accounts on the same server.
2. Choose **Viewer** for a demonstration or **Editor** for a coding partner. Click **Create invite → Copy invite**. Send the entire code privately to one person. If clipboard access is unavailable, select the code and press Ctrl+C.
3. On the other computer choose **Join team** on the dashboard. Enter a display name, paste the code, check the host address and choose **Request access**. Only accept invites from a trusted host.
4. Ask the guest to read their six digits to you. Compare them with the request in the sharing panel and choose **Approve** only if they match. A name alone proves nothing. If the panel is closed, click **1 waiting**. Each code can be used once within 10 minutes. Pending requests expire in two minutes.
5. Close the panel to work. Create a new code for each additional guest. Use **Sharing → Remove** to revoke one guest or **Stop sharing** to disconnect everyone. Leaving the host workspace, signing out or reaching eight hours ends sharing. Guests leave via the back arrow.

## Work together

![A host watching a teammate's unsaved changes in the editor](team-watch.png)

| Task | Viewer | Editor | Host |
| --- | --- | --- | --- |
| See active files, member names, recent chat and live console output | Yes | Yes | Yes |
| Chat, watch shared typing and open a private website preview | Yes | Yes | Yes |
| Follow a saved website demo and arrange a personal canvas | Yes | Yes | Yes |
| Present a saved website | No | Yes | Yes |
| Share typing, create, move, edit, save and export files | No | Yes | Yes |
| Run saved standalone JavaScript | No | QuickJS | Yes |
| Manage guest access and archived files | No | No | Yes |

A viewer can copy visible text. Shared messages and saves persist in the host library. Past console output is not replayed. Guests cannot control the host's desktop, shell, AI or workspace layout. Check [security limits](../SECURITY.md) before sharing.

- **Try it** with Campus events. One person edits main.js while another changes styles/site.css. Each presses Ctrl+S. Changes arrive in the other person's editor. Open **Preview** on each device separately. Review incoming changes before reloading a running site.
- **Watch live** by enabling **Share typing** on the writer's device. The current unsaved file is visible to participants while sharing is on. A teammate can choose **Watch live** to follow the text read-only. **Stop watching** returns to their own draft. To stop broadcasting click **Typing shared**. Only saved versions persist.
- **Manual saves** still use per-file conflict checks. If a newer save arrives, use **Save a copy**, **Load theirs** or deliberately replace it after review. While someone is co-editing, manual replacement and archiving are blocked for that file.
- **Recovery** after a brief network drop is automatic while the guest window stays open. The host holds the guest slot for up to 90 seconds. The guest retries up to ten times. Copy or export important drafts before leaving, refreshing, closing or requesting a fresh code. Revocation cannot recall existing copies.

## After the host wakes

If the host sleeps long enough for the owner's connection to expire, sharing ends. Guests should choose **Keep as draft** for pending changes, save a separate copy of important work and confirm that local draft storage succeeded when returning to the dashboard. Check **Drafts** there. After waking, the host should reopen the saved project and start sharing again. Use a fresh invitation, compare the six digits and confirm the last saved edit before copying any recovered changes back.

## Team website demos

Try this exercise in **Campus events** with one teammate. Use version 1.0 RC2 on each device. This works with two local windows or an approved private team session. It uses the existing connection and requires no streaming service or paid account.

1. Finish co-editing, wait for **Synced** and save the files you want to show. Review all pages, scripts and styles. A demo runs saved project code on each participating computer.
2. As an editor or owner, open **Preview**. If **Load changes** appears, inspect the changes first. Choose **Present → Present saved site**. If your preview includes a private draft, it switches to the saved version and keeps the draft in the editor.
3. As a teammate, review the code and choose **Follow demo → Follow saved site** only if you trust the whole site. You can also stay in your own preview. A late joiner sees the same choice. Viewers can follow.
4. Ask the presenter to switch to **Phone width** and back to **Fit width**. Try a filter on one computer and check that the other computer keeps its own selection. The presenter can use the page menu to switch between saved HTML files. In-page links cannot switch pages during a demo.
5. Choose **Leave demo** to leave independently, **Stop presenting** to finish or **End for all** as the owner. The owner can also open **Follow demo** and end the demo without running the site. **Stop preview** pauses execution locally until you restart it.

The demo shares the presenter's name, a session ID, saved version, page selection and width mode. Actual width depends on the available space. No video, form input, browser console, cursor or scroll position is streamed by this feature. **Share typing**, **Co-edit** and console **Run** have separate sharing rules.

One presenter can lead at a time. Any project save, including a co-edit batch, file change or restore, ends the demo. A presenter disconnect also ends it. After a follower reconnects, they must choose to follow again. To try a new version, review it and start another demo.

## Co-editing and recovery

Use 1.0 RC2 on both computers for team demos, checkpoints and draft recovery. Invitations from 0.5 are incompatible. Upgrade both installations, then start a fresh private session. The same feature works with local accounts and desktop windows. No third-party collaboration service is required.

1. Give your teammate **Editor** access. Open the same file and save or copy any outstanding private drafts. Each writer selects **Co-edit** in the editor footer. This starts automatic saving to the host and shares your cursor on that file.
2. Type on the same line. Names and colored cursors identify other writers. Synvora merges concurrent insertions and deletions. Check the combined code before running it. A successful merge can still contain a programming mistake.
3. Use **Undo my edit** or Ctrl+Z to undo your own typing. **Redo my edit** reapplies it. The undo history lasts for the current co-editing session in that tab. Watch for **Synced** before running a saved script, switching tabs or leaving.
4. Preview stays local. Select **Load changes** to review and run the updated site. Viewers can read synced text and use their own preview. They cannot co-edit or run the host's scripts.
5. Choose **Leave co-edit** to return to manual editing. Switching files also ends co-editing for the current file. Other writers can continue.

**If the network drops**, keep the window open. Edits made offline wait in memory, with periodic recovery copies on this device. When the same session reconnects, the editor requests missing changes and merges pending work. The host retains up to 512 recent edits or 2 MiB of change records per open workspace, whichever limit comes first. Normal file saves, archiving, closing the last workspace connection and restarting the host can invalidate this history.

**If recovery fails**, choose **Keep as draft**. Export the file to your computer before reloading, or use **Save a copy** when connected. Compare the result with the latest saved text. An in-flight edit may already have reached the host. After closing a tab, look for **Drafts** on your local dashboard. See [history, checkpoints and offline recovery](RECOVERY.md).

## If it won't connect

| What you see | What to check |
| --- | --- |
| No private IPv4 address | Join the permitted Wi-Fi or VPN, then reopen Share. IPv6-only networks are unsupported. |
| Cannot reach or verify host | Check that sharing is still active, the adapter matches the route, both clocks are correct and the network allows the displayed TCP port. Ask IT about isolation or firewall rules. Keep the firewall enabled. |
| Invalid or expired invite | Copy the entire fresh code, including the beginning and end. Codes stop working after use, cancellation or stopping the host. |
| Host address changes or laptop sleeps | Reconnect the network. If the session cannot resume, export drafts, restart sharing and issue fresh codes. |
| No working private route | Exchange a reviewed project copy from Explorer for offline work. This does not sync changes. |

## Pilot checklist

The automated tests pair independent local services over encrypted loopback and exercise guest roles. Before declaring cross-network support verified, repeat the following on two actual computers on campus and again from two different homes.

- Record app versions, OS, route, setup time and any cost. Keep invites and network identifiers out of public reports.
- Confirm the numbers match. Decline one request, then admit a viewer and an editor with new codes.
- Save different files, test a conflicting save, watch live typing, chat, run a script and preview the site independently.
- Present a saved site, follow from a second computer, switch pages and check that a new save closes the demo. Confirm a viewer can follow and only an editor or host can start a demo.
- Co-edit the same line, confirm both editors converge, undo one writer's edit and verify the other edit remains. Repeat after a brief connection interruption.
- Interrupt the guest connection briefly, save a change on the host and verify recovery. Remove a guest and check that they receive no further updates.
- Stop sharing. Confirm the host can reopen its saved project and an old invite fails. Record blocked routes and recovery steps.
