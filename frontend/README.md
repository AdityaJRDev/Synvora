# Synvora browser client

*A new space to build together.*

![Synvora account setup](../docs/welcome.png)

For team sessions, run the [local setup](../README.md) on each computer and follow the [private pairing guide](../docs/TEAMS.md).

Run the [root setup](../README.md) first. For live frontend edits, start the backend with `npm start` in the repository root and run `npm run dev` here. Open http://127.0.0.1:5173. Vite proxies API and Socket.IO traffic to the loopback server on port 5000.

The workspace is lazy loaded. The app holds the account and room selection, the workspace hook handles Socket.IO, Canvas owns draft revisions and gestures, and Tile contains the editor, console and chat views. Production assets include locally bundled fonts and dependency notices.
