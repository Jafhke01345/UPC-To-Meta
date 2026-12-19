# Changelog

## 1.0.0

First product release, rebuilt from the single-page prototype.

- Web app with Scan, Review, Library and Settings screens; installable as a PWA.
- Rapid batch scanning with a background queue, sound feedback, duplicate and typo detection.
- Automatic matching with a strict auto-accept rule; everything else goes to a Review queue.
- SQLite storage with schema migrations, automatic backups, rotation and restore.
- Jellyfin: folder, NFO and poster export; "already in Jellyfin" check.
- CSV export and import, including the prototype's CSV format.
- Optional password, signed sessions, Host-header and CSRF protections, strict CSP.
- Docker image, CI workflow and a 68-test suite.

The prototype is kept in `legacy/`.
