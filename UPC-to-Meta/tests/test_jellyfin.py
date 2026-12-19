import os
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET

from tests.helpers import AppCase
from upc_to_meta.jellyfin import ExportError, export_disc, nfo_xml
from upc_to_meta.sources import SourceError


class Exporter(AppCase):
    def setUp(self):
        super().setUp()
        self.movies = Path(self.tmp) / "Movies"
        self.movies.mkdir()
        self.app.config.update({"movies_dir": str(self.movies)})
        self.scan("883929003556")
        self.disc = self.app.db.find_disc_by_upc("883929003556")

    def test_writes_folder_nfo_poster(self):
        res = self.app.export_one(self.disc)
        folder = self.movies / "Beetlejuice (1988) [tmdbid-605]"
        self.assertTrue(res["created"])
        self.assertEqual(sorted(os.listdir(folder)), ["movie.nfo", "poster.jpg"])
        root = ET.parse(folder / "movie.nfo").getroot()  # must be well-formed XML
        self.assertEqual(root.findtext("title"), "Beetlejuice")
        self.assertEqual(root.findtext("year"), "1988")
        self.assertEqual(root.findtext("runtime"), "92")
        self.assertEqual(root.find("uniqueid").attrib["type"], "tmdb")
        self.assertEqual(root.find("uniqueid").text, "605")
        self.assertEqual([a.findtext("name") for a in root.findall("actor")], ["Michael Keaton", "Geena Davis"])
        self.assertIn("<bio-exorcists>", root.findtext("plot"))  # escaped on disk, restored on parse
        self.assertIsNotNone(self.app.db.get_disc(self.disc["id"])["exported_at"])

    def test_never_overwrites_without_asking(self):
        self.app.export_one(self.disc)
        nfo = self.movies / "Beetlejuice (1988) [tmdbid-605]" / "movie.nfo"
        nfo.write_text("my edits")
        res = self.app.export_one(self.disc)
        self.assertFalse(res["created"])
        self.assertEqual(nfo.read_text(), "my edits")
        self.app.export_one(self.disc, overwrite=True)
        self.assertIn("<movie>", nfo.read_text())

    def test_poster_failure_is_a_warning_not_a_failure(self):
        def boom(_):
            raise SourceError("no poster")
        res = export_disc(self.disc, self.movies, boom, overwrite=True)
        self.assertEqual(res["warnings"], ["no poster"])
        self.assertIn("movie.nfo", res["files"])

    def test_missing_or_unset_folder(self):
        self.app.config.update({"movies_dir": str(self.movies / "nope")})
        with self.assertRaises(ExportError):
            self.app.export_one(self.disc)
        self.app.config.update({"movies_dir": ""})
        with self.assertRaises(ExportError):
            self.app.export_one(self.disc)

    def test_cannot_escape_library_folder(self):
        evil = dict(self.disc, folder="../escaped")
        with self.assertRaises(ExportError):
            export_disc(evil, self.movies)
        self.assertFalse((Path(self.tmp) / "escaped").exists())
        # titles with slashes are sanitized at save time anyway
        d = self.app.db.add_disc({"title": "../../etc/passwd", "upc": "5"})
        self.assertNotIn("/", d["folder"])

    def test_tv_uses_tvshow_nfo(self):
        tv = Path(self.tmp) / "TV"
        tv.mkdir()
        self.app.config.update({"tv_dir": str(tv)})
        d = self.app.db.add_disc({"title": "Show", "kind": "tv", "year": "2001", "tmdb_id": 9})
        self.app.export_one(d)
        self.assertTrue((tv / "Show (2001) [tmdbid-9]" / "tvshow.nfo").exists())

    def test_nfo_escapes_xml(self):
        xml = nfo_xml({"kind": "movie", "title": "A & B <C>", "plot": "x ]]> y", "genres": "", "tmdb_id": None})
        self.assertEqual(ET.fromstring(xml).findtext("title"), "A & B <C>")


class JellyfinSync(AppCase):
    def test_ping_and_flags(self):
        self.app.config.update({"jellyfin_url": "http://jf.local:8096/", "jellyfin_api_key": "jfkey"})
        self.assertEqual(self.app.jellyfin().ping()["name"], "TestJF")
        self.scan("883929003556")
        self.scan("025192225628")
        res = self.app.sync_jellyfin()
        self.assertEqual(res["matched"], 1)
        self.assertTrue(self.app.db.find_disc_by_upc("883929003556")["in_jellyfin"])
        self.assertFalse(self.app.db.find_disc_by_upc("025192225628")["in_jellyfin"])
        # removed from Jellyfin later -> flag clears on next sync
        self.web.jellyfin_items["Movie"] = []
        self.app.sync_jellyfin()
        self.assertFalse(self.app.db.find_disc_by_upc("883929003556")["in_jellyfin"])

    def test_wrong_key_and_unconfigured(self):
        with self.assertRaises(SourceError):
            self.app.jellyfin().ping()
        self.app.config.update({"jellyfin_url": "http://jf.local", "jellyfin_api_key": "wrong"})
        with self.assertRaises(SourceError) as cm:
            self.app.jellyfin().ping()
        self.assertIn("rejected", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
