# UPC to Meta

Scan the barcode on a DVD and get its title, year, plot, cast, poster and a Jellyfin-ready folder with an NFO file. Built for working through a shelf of discs quickly.

- **Rapid scanning.** Keep the page open and scan disc after disc with a USB barcode scanner. Sure matches save themselves, with a beep. Anything uncertain waits in a Review queue.
- **A real database.** Your library is one SQLite file on disk, with automatic backups, one-click restore and CSV import/export.
- **Jellyfin integration.** Creates `Title (Year) [tmdbid-123]` folders with `movie.nfo` (or `tvshow.nfo`) and `poster.jpg`, and can ask Jellyfin which discs you already have.
- **No dependencies.** Python 3.9+ standard library only. One folder, or one Docker image.

## Quick start

```
python3 -m upc_to_meta --open
```

(or double-click `start.bat` on Windows, run `./start.sh` on Linux/macOS, or `python3 server.py`).

It opens http://localhost:8000. Then:

1. **Settings, Title matching:** paste a free [TMDB API key](https://www.themoviedb.org/settings/api) and click **Test**.
2. **Settings, Library folders:** set your Movies (and TV) folder, the one Jellyfin reads.
3. **Scan:** click the box and scan. Fix anything in **Review**. Then **Library, Export new to Jellyfin folders**.

Your data lives in `./data` (change with `--data-dir` or `UPC_DATA_DIR`).

### Docker

```
UPC_PASSWORD='choose-a-password' docker compose up -d
```

Edit `docker-compose.yml` first to mount your media folders. The container runs as uid 1000, so that user must be able to write to them. The image has not been built in CI yet; treat the Docker files as a starting point and report problems.

## How a scan works

1. The UPC is checked (length and check digit) so typos and misreads are caught instantly.
2. The barcode is looked up on [UPCitemdb](https://www.upcitemdb.com/) to get the retail title, for example "Beetlejuice (20th Anniversary Edition) (Deluxe Edition) (DVD)".
3. The title is cleaned (edition, format and disc-count wording removed, a `(1988)` year kept as a hint) and searched on TMDB. If nothing matches, shorter versions of the title are tried.
4. The match is saved automatically only if it is certain: exactly one result has the same title. Remakes, shortened searches and unknown titles go to **Review** with posters to choose from, or a box to type the title yourself.

Lookups are cached, so rescanning never costs another request. Scans survive a restart.

## Jellyfin

- **Export** never overwrites existing media and only replaces an NFO or poster when you ask. Folder names include the TMDB id, which Jellyfin uses to match the title.
- **Check Jellyfin** (needs the Jellyfin address and an API key, created in Jellyfin under Dashboard, API Keys) flags discs Jellyfin already has.
- The exporter makes the folder, NFO and poster so Jellyfin identifies the title correctly. The movie file itself is whatever you rip into that folder.

## Backups and moving to another computer

- A backup is made every day and after every 25 changes; the newest 14 are kept in `data/backups`. Change this in `config.json` (`backup_keep`, `backup_every_changes`).
- **Settings, Backups** can create, download and restore backups (a safety backup is made before every restore).
- **Library, Download CSV** is a portable copy you can **Import CSV** anywhere. It also imports the CSV from the original single-page version of this tool.
- To move machines, copy the `data` folder, or import the CSV.

## Security

- Listens on `127.0.0.1` only by default, and rejects requests with an unexpected `Host` header.
- To use it from other devices (`--host 0.0.0.0`) it refuses to start without a password. Set one in Settings, with `python3 -m upc_to_meta set-password`, or with the `UPC_PASSWORD` environment variable. Passwords are stored as scrypt hashes; sessions are signed cookies that expire, and five wrong passwords in five minutes locks that address out for a while.
- API keys stay on the server and are never sent to the browser. `config.json` is written with owner-only permissions.
- The app uses a strict Content-Security-Policy, no inline scripts, and escapes all data it displays.
- There is no HTTPS built in. Put it behind a reverse proxy (Caddy, nginx) if you expose it beyond your home network.

## Support the project

UPC to Meta is free. If it saved you time, the **Buy me a coffee** button in the app footer shows my permanent donation address(es), which are also listed here so you can check them before sending. Tips are never expected.

<!-- DONATIONS: add one line per coin, matching upc_to_meta/branding.py; tests/test_branding.py checks both agree -->
_(Donation addresses will be listed here.)_

## Bring your own TMDB key

This project ships with no TMDB key and never shares one. Each person creates their own free key at themoviedb.org and enters it in Settings, so each person's use is covered by their own agreement with TMDB. If you plan to charge money for software built on this, read the next section.

## Using it commercially: read this first

This project is open about the services it relies on, because a product built on them inherits their terms:

- **TMDB** is free for non-commercial use with attribution, and says a project is commercial if its primary purpose is to create revenue for its owner. Commercial use needs a separate license from TMDB ([FAQ](https://developer.themoviedb.org/docs/faq), [terms](https://www.themoviedb.org/api-terms-of-use)). The app already shows TMDB's required notice in its footer and Settings; if you sell it, get this sorted with TMDB first.
- **UPCitemdb** free tier: 100 requests per day and 6 per minute, counted per IP address. Paid plans need a key and have higher limits ([plans](https://www.upcitemdb.com/wp/docs/main/plan), [terms](https://upcitemdb.com/terms)). Each user entering their own key is the simplest model. If you bundle a key you carry the cost and the limits.
- No license file is included. Choose one before distributing.

## Development

```
python3 -m unittest discover -s tests -t .     # 68 tests, no network needed
python3 -m tests.dev_server 8123               # full app against a fake internet, no keys needed
```

```
upc_to_meta/
  app.py          wiring: config, database, services, clients
  web.py          HTTP server and JSON API
  scanner.py      background scan pipeline and review actions
  matcher.py      title search and auto-accept rule
  sources.py      UPCitemdb and TMDB clients, rate limiting
  jellyfin.py     NFO/folder export and Jellyfin API client
  db.py           SQLite schema, migrations and queries
  backup.py       backups, rotation, restore
  auth.py         password hashing and sessions
  portability.py  CSV import/export
  cleaning.py     barcode check digits and title cleanup
  static/         the web app (plain HTML, CSS and JS; no build step)
```

### API

JSON over HTTP; everything under `/api/` except `/api/health`, `/api/state` and `/api/login` needs a signed-in session when a password is set. Write requests must send `Content-Type: application/json` (or `text/csv` for import). Main endpoints: `POST /api/scan`, `GET /api/scans`, `POST /api/scans/<id>/confirm`, `GET /api/discs`, `PUT /api/discs/<id>`, `POST /api/export-all`, `POST /api/jellyfin/sync`, `GET /api/export.csv`, `POST /api/import`, `GET|POST /api/backups`.

## Troubleshooting

- **"Barcode database has no entry"**: not every disc is listed. Open **Review**, type the title, or search TMDB by name.
- **"Rate limiting"**: the free UPCitemdb tier is slow on purpose (one disc per 10 seconds, 100 a day). Scans wait and retry on their own.
- **"Refusing to listen on ... without a password"**: see Security above.
- Logs are in `data/logs/app.log`.
