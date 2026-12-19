@echo off
cd /d "%~dp0"
py -3 -m upc_to_meta --open %*
