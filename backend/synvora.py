"""Run one parameterized SQLite statement on the current project database."""
import json
import os


def execute(sql, params=()):
    """Return rows as dictionaries. Changes save only when the script succeeds."""
    if not isinstance(sql, str) or not isinstance(params, (tuple, list)):
        raise TypeError("Use SQL text and a tuple or list of parameters.")
    request = json.dumps([sql, params], allow_nan=False, ensure_ascii=False).encode()
    if len(request) > 64000:
        raise ValueError("SQL request exceeds 64,000 bytes.")
    os.write(5, request)
    result = json.loads(os.read(5, 32000))
    if "error" in result:
        raise ValueError(result["error"])
    return [dict(zip(result["columns"], row)) for row in result["rows"]]


query = execute
