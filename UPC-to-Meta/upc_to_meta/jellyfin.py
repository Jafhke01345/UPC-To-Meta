"""Jellyfin side: write folders + .nfo + poster for each disc, and ask Jellyfin what it already has."""
import re
import urllib.parse
from pathlib import Path
from xml.sax.saxutils import escape

from .sources import SourceError, parse_json


class ExportError(Exception):
    pass


def _tags(name, values):
    return "".join("  <%s>%s</%s>\n" % (name, escape(v), name) for v in values if v)


def nfo_xml(disc):
    """Kodi/Jellyfin-style NFO. Jellyfin reads this and uses the TMDB id to fetch images and credits."""
    root = "movie" if disc["kind"] == "movie" else "tvshow"
    runtime = re.sub(r"\D", "", disc.get("runtime") or "")
    split = lambda s: [x.strip() for x in (s or "").split(",") if x.strip()]
    out = ['<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<%s>\n' % root]
    out.append(_tags("title", [disc["title"]]))
    out.append(_tags("year", [disc.get("year")]))
    out.append(_tags("plot", [disc.get("plot")]))
    out.append(_tags("runtime", [runtime]))
    out.append(_tags("mpaa", [disc.get("rating")]))
    out.append(_tags("genre", split(disc.get("genres"))))
    if disc["kind"] == "movie":
        out.append(_tags("director", split(disc.get("director"))))
    for actor in split(disc.get("cast_names")):
        out.append("  <actor>\n    <name>%s</name>\n  </actor>\n" % escape(actor))
    if disc.get("tmdb_id"):
        out.append('  <uniqueid type="tmdb" default="true">%d</uniqueid>\n' % disc["tmdb_id"])
        out.append(_tags("tmdbid", [str(disc["tmdb_id"])]))
    out.append("</%s>\n" % root)
    return "".join(out)


def root_for(config, kind):
    key = "movies_dir" if kind == "movie" else "tv_dir"
    path = config.get(key)
    if not path:
        raise ExportError("Set your %s folder in Settings first" % ("Movies" if kind == "movie" else "TV"))
    root = Path(path)
    if not root.is_dir():
        raise ExportError("That folder does not exist: %s" % path)
    return root


def export_disc(disc, root, get_poster=None, overwrite=False):
    """Create <root>/<folder>/ with the NFO and poster. Never overwrites existing media."""
    folder = disc.get("folder")
    if not folder:
        raise ExportError("This disc has no title to build a folder name from")
    root = root.resolve()
    target = (root / folder).resolve()
    if target.parent != root:
        raise ExportError("Refusing to write outside the library folder")
    result = {"path": str(target), "created": not target.exists(), "files": [], "warnings": []}
    try:
        target.mkdir(exist_ok=True)
        nfo = target / ("movie.nfo" if disc["kind"] == "movie" else "tvshow.nfo")
        if overwrite or not nfo.exists():
            nfo.write_text(nfo_xml(disc), encoding="utf-8")
            result["files"].append(nfo.name)
        poster = target / "poster.jpg"
        if get_poster and disc.get("poster_path") and (overwrite or not poster.exists()):
            try:
                poster.write_bytes(get_poster(disc["poster_path"]))
                result["files"].append(poster.name)
            except SourceError as exc:
                result["warnings"].append(str(exc))
    except OSError as exc:
        raise ExportError("Could not write to %s (%s)" % (target, exc.strerror or exc))
    return result


class JellyfinClient:
    def __init__(self, fetch, url, key):
        self.fetch = fetch
        self.url = (url or "").rstrip("/")
        self.key = key or ""

    def _get(self, path, params=None):
        if not self.url or not self.key:
            raise SourceError("Set the Jellyfin URL and API key in Settings first")
        url = self.url + path + (("?" + urllib.parse.urlencode(params)) if params else "")
        status, _, body = self.fetch(url, {"X-Emby-Token": self.key, "Accept": "application/json"})
        if status in (401, 403):
            raise SourceError("Jellyfin rejected the API key")
        if status >= 400:
            raise SourceError("Jellyfin error (HTTP %d)" % status)
        return parse_json(body)

    def ping(self):
        info = self._get("/System/Info")
        return {"name": info.get("ServerName", "Jellyfin"), "version": info.get("Version", "")}

    def tmdb_ids(self, kind):
        """TMDB ids of everything of this kind already in the Jellyfin library."""
        types = "Movie" if kind == "movie" else "Series"
        ids, start = set(), 0
        while True:
            page = self._get("/Items", {"Recursive": "true", "IncludeItemTypes": types,
                                        "Fields": "ProviderIds", "StartIndex": start, "Limit": 500})
            items = page.get("Items") or []
            for it in items:
                tid = (it.get("ProviderIds") or {}).get("Tmdb")
                if tid and str(tid).isdigit():
                    ids.add(int(tid))
            start += len(items)
            if not items or start >= int(page.get("TotalRecordCount", 0)):
                return ids
