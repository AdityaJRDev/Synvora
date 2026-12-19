# Contributing to Synvora

Start with [the local setup](README.md) or the [Windows packaging and testing guide](docs/DESKTOP.md). Keep the default path usable without paid services, external accounts, Docker or a model. Use a feature branch, describe the problem in your pull request, and include a regression test or a reproducible manual check. Include desktop and narrow-screen screenshots for interface changes. Never include real workspace content or credentials.

## How it works

- Express serves the production assets and the account and workspace APIs. A random HTTP-only cookie identifies an in-memory session.
- Socket.IO checks the session and membership at connection time. One connection belongs to one workspace. The server derives the sender and target room. The client requests a snapshot on connect and reconnect.
- The database adapter implements the same operations for SQLite and MongoDB. Saves compare the previous revision atomically. Position updates are per tile and last-write-wins.
- The default runner uses a worker and QuickJS. The optional Docker runner calls the Docker CLI directly. Chat cannot submit terminal commands.
- The browser keeps the draft separate from the last saved file so a remote update can trigger a conflict prompt.

## Verification

```sh
npm run setup
npm test
npm run e2e
```

The test command runs backend integration tests, frontend lint and a production build. Browser tests require that build. Windows defaults to installed Chrome. On other platforms, run `npx playwright install chromium` inside frontend first. Set `BROWSER_CHANNEL=msedge` to use installed Edge. Playwright starts a disposable server on 127.0.0.1 port 5098 with an in-memory store. It uses two browser contexts. Screenshots are in frontend/test-results.

To exercise MongoDB set TEST_MONGO_URI to a disposable test database. The test writes users and workspaces. To exercise Docker, build the runner, set TEST_DOCKER=1 and run `npm test --prefix backend`. The Docker test removes its own temporary named volumes. The public-repository workflow runs these checks on standard Ubuntu runners without publishing artifacts.

For frontend live reload see [frontend development](frontend/README.md). For reporting vulnerabilities see [SECURITY.md](SECURITY.md). Contributions are accepted under the [ISC license](LICENSE). Only contribute work you have permission to share.
