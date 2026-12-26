# Optional local integrations

Skip this entire page for the default ₹0 workflow. All settings are read from environment variables or `backend/.env`. Existing environment variables take priority. Keep your existing file and edit only the keys you need. Use [the example](../backend/.env.example) as a reference. Restart Synvora after edits.

## JavaScript syntax help and local AI

The built-in `@agent check` compiles the saved file without executing it. No model is involved.

For natural-language help, use an already installed Ollama model that fits your hardware and whose license permits your use. Disable cloud features in Ollama with `OLLAMA_NO_CLOUD=1` on the **Ollama process** and restart it. See [Ollama's local FAQ](https://docs.ollama.com/faq). Choose a local model from `ollama list`, set `OLLAMA_MODEL` in Synvora to its exact name, then restart Synvora. Don't select a cloud-backed model.

Try `@agent Explain greet in two sentences`. Synvora sends the question and the first 12,000 characters of saved code to the Ollama generate endpoint on 127.0.0.1 port 11434. The response is shared and saved in chat. No model tools can execute code. If the server or model is unavailable, chat reports the problem. Remove the setting to return to built-in help. Models are separate downloads with their own terms. None is bundled.

## Python bot

For an example of a custom participant, create a separate local account for the bot and add it to one workspace. Install the requirements in a Python virtual environment and run the client from the repository root.

```sh
python -m pip install -r agent/requirements.txt
python agent/main.py
```

Sign in interactively and choose a workspace. Send `@stats` in chat. The bot reports the saved revision, lines and characters. It uses regular member permissions, so only run trusted clients. Restart the bot if the server restarts. It expects the default loopback address.

## MongoDB

Use a local MongoDB server or run `docker compose up -d mongo` if you already have a suitable container engine. This Compose configuration binds the database to loopback with no authentication. Use it only on a trusted development machine. Set these values for Synvora.

```ini
SYNVORA_DB=mongo
MONGO_URI=mongodb://127.0.0.1:27017/synvora
```

To switch back, set `SYNVORA_DB=sqlite`. Stop the optional database with `docker compose stop mongo`. The database volume persists.

## Docker execution

For trusted local teams with Docker Engine and Compose available, run `docker compose build runner` and set `SYNVORA_RUNNER=docker`. Run executes saved JavaScript via Node on stdin. The console accepts Bash commands, e.g. `python3 --version`. Each invocation has a fresh process and starts in /workspace. Files written there persist in a named volume per workspace. The saved editor file stays in the database. A shell file called main.js is independent of the editor.

The runner uses a non-root user, read-only root filesystem, disabled networking, resource limits, a short timeout and no host directory mounts. Docker management privileges remain sensitive. The volume has no disk quota. Never give untrusted users access to this server. Switch back with `SYNVORA_RUNNER=quickjs`. The old global container is no longer used. Docker is optional, and no commercial desktop subscription is required for the core workflow.

## Troubleshooting

- After an upgrade, open **Help and settings** with F1. If the app and local service versions differ, save or export pending work, close the old service in its terminal with Ctrl+C and run `npm run dev` from the updated checkout. Reload the browser. A second start reports a mismatched or unknown version without stopping the original service.
- If another app uses port 5000, run `$env:PORT="5100"; npm start` in PowerShell after building and open http://127.0.0.1:5100. The separate Vite development proxy assumes port 5000.
- If you see a blank or missing page, run `npm run build` in the repository root.
- If you see Access denied, sign in again and confirm workspace membership. Use the same hostname across windows. Cookies are specific to the host.
- If Node cannot load node:sqlite, upgrade to Node 22.13+ and check that your Node build includes SQLite.
