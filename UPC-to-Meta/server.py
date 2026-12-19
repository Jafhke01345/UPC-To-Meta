#!/usr/bin/env python3
"""Convenience launcher: `python3 server.py` is the same as `python3 -m upc_to_meta --open`."""
import sys

from upc_to_meta.__main__ import main

if __name__ == "__main__":
    sys.exit(main(["--open"] + sys.argv[1:]))
