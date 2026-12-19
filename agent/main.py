"""Optional local example bot. Reply to @stats without executing workspace code."""
from getpass import getpass

import requests
import socketio

URL = "http://127.0.0.1:5000"


def connect(session, workspace):
    client = socketio.Client(http_session=session, reconnection=False)

    @client.on("chat-message")
    def on_chat_message(message):
        if message["message"].strip().lower() != "@stats":
            return
        snapshot = client.call("snapshot", {}, timeout=8)
        if "code" in snapshot:
            code = snapshot["code"]
            text = (f"main.js · v{snapshot['revision']} · "
                    f"{len(code.splitlines())} lines · {len(code)} characters")
            client.emit("chat-message", {"text": text})

    client.connect(URL, auth={"workspace": workspace}, transports=["polling"])
    return client


def main():
    with requests.Session() as session:
        credentials = {"email": input("Bot account email: "), "password": getpass()}
        response = session.post(URL + "/api/login", json=credentials, timeout=10)
        response.raise_for_status()
        try:
            workspaces = session.get(URL + "/api/workspaces", timeout=10).json()
            if not workspaces:
                print("Add this account to a workspace first.")
                return
            for index, workspace in enumerate(workspaces, 1):
                print(index, workspace["name"])
            choice = int(input("Workspace number: "))
            if not 1 <= choice <= len(workspaces):
                raise ValueError("Invalid workspace")
            client = connect(session, workspaces[choice - 1]["_id"])
            print("Listening for @stats. Press Ctrl+C to stop.")
            try:
                client.wait()
            except KeyboardInterrupt:
                client.disconnect()
        finally:
            session.post(URL + "/api/logout", json={}, timeout=5)


if __name__ == "__main__":
    main()
