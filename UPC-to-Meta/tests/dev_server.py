"""Run the full app against a fake internet (no keys or network needed): python -m tests.dev_server [port]
Handy for trying the UI and for the browser smoke test."""
import os
import sys
import tempfile

from tests.helpers import FakeWeb
from upc_to_meta import branding
from upc_to_meta.app import App
from upc_to_meta.web import make_server

if __name__ == "__main__":
    if os.environ.get("DEV_DONATE"):
        branding.DONATIONS.append({"coin": "Bitcoin", "symbol": "BTC", "address": "bc1qexampleexampleexampleexample0000"})
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
    app = App(tempfile.mkdtemp(), fetch=FakeWeb(), sleep=lambda s: None)
    app.config.update({"tmdb_api_key": "k" * 32, "upc_min_interval": 0, "movies_dir": tempfile.mkdtemp()})
    app.limiter.interval = 0
    srv = make_server(app, "127.0.0.1", port)
    print("ready", port, flush=True)
    srv.serve_forever()
