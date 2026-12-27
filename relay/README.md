# Synvora Relay v1

Synvora Relay is an ISC-licensed WebSocket service for Synvora 1.1. The community endpoint is `wss://synvora-relay-v1.delulusolulu.workers.dev`. Check [service health](https://synvora-relay-v1.delulusolulu.workers.dev/health) for the protocol version. Health alone cannot confirm that a room is free.

Hosts can choose **Share → Internet → Use another relay** and enter a trusted address such as `wss://relay.example.org`. Use a lowercase domain with a public IPv4 record, a trusted TLS certificate and port 443. Omit paths, trailing slashes, port numbers and credentials. To change the default, set `SYNVORA_RELAY_URL` before launching Synvora. The invitation carries the address. Guests should verify the domain before requesting access.

## Run on your own machine

Use Node.js 22.13 or newer. From this directory run the following commands.

```sh
npm ci
npm start
```

From the full repository, the equivalent commands are `npm run relay:setup` and `npm run relay:start`. Check `http://127.0.0.1:8787/health`. Set `PORT` to change the loopback port. Use a single Node process because the rooms live in memory.

For internet access, point your DNS record to the server and use an HTTPS reverse proxy with WebSocket support. For example, a Caddyfile on that machine can contain

```caddyfile
relay.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

Only proxy the relay. Keep the Synvora workspace server, team listener and database private. Preserve the WebSocket upgrade and room header. Disable header logging and set suitable connection limits. The Node service sees a local proxy as one source address, so all clients behind it share a connection attempt limit. Restarting the process disconnects live rooms. Hosting and DNS may cost money if you do not already have these resources.

## Deploy your own Cloudflare Worker

The community instance uses Workers Free and one SQLite-backed Durable Object with WebSocket hibernation. The code does not require paid features. Check the account's Workers plan, [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Durable Objects quotas](https://developers.cloudflare.com/durable-objects/platform/pricing/) before deploying. For a ₹0 setup use only a verified free account. Stay on Free if a quota is exhausted. Other apps on the account can share those limits.

1. Use Node.js 22.20 or newer. From this directory run `npx wrangler@4.177.0 login` and confirm the target account with `npx wrangler@4.177.0 whoami`.
2. Change `name` in `wrangler.toml` to a unique, unused Worker name on your account. An existing name could overwrite a deployment. Keep the binding and SQLite migration.
3. Run `npx wrangler@4.177.0 deploy`. If prompted to enable a paid plan, cancel.
4. Visit the resulting HTTPS address followed by `/health`. Use the same hostname with `wss://` in Synvora. Start a test room, create a one-time invite, join from another instance and compare the six digits before approving. Stop sharing when finished.

To exercise the Worker locally, run `npx wrangler@4.177.0 dev --local --ip 127.0.0.1 --port 8896`. With the full project dependencies installed, run these PowerShell commands from the repository root in a second terminal.

```powershell
$env:TEST_SYNVORA_RELAY = 'ws://127.0.0.1:8896'
node --test --test-name-pattern="relay:" backend/test/team.test.js
Remove-Item Env:TEST_SYNVORA_RELAY
```

Replace the test address with your own public WSS endpoint to exercise the deployed route with synthetic data. Plain loopback WebSockets are supported for testing only.

## Capacity and privacy

- The current service allows up to 12 rooms, each with one host and four guest connections. Pending connections consume slots. Sessions last up to eight hours and require the project host to stay online. The free service has no availability guarantee.
- A public instance accepts room creation without an account. Others can use its capacity. The switch limits valid upgrade attempts to 40 per observed address per minute in memory. Hibernation or restarts reset this counter. Review provider usage and restrict access at the edge if needed.
- The relay sees connection metadata including IPs, timing, traffic sizes and a random room identifier. Avoid recording invites or the `X-Synvora-Room` header. The Worker keeps channel and expiry metadata in WebSocket attachments and schedules an expiry alarm. Relay code does not write project contents or chat to storage.
- Hosts connect to `/v1/host` and guests to `/v1/join`. The switch forwards opaque TLS bytes in chunks up to 64 KiB with a four-byte channel ID on the host side. Synvora checks the host certificate against the invite inside the tunnel. A relay can interrupt traffic. Share invitations privately and only approve trusted people. Guests can copy content they receive.
- If service is unavailable, keep local drafts, try again later or start a new session on another trusted relay or a permitted private network. Create new invites after changing routes.
