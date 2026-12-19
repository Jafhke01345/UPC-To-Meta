#!/bin/sh
cd "$(dirname "$0")" && exec python3 -m upc_to_meta --open "$@"
