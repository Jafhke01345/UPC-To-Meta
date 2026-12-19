# UPC to Meta

Scan or type the UPC from a DVD and get the title, year, runtime, genres, rating, director, cast, plot and poster filled in automatically, plus a Jellyfin-ready folder name like `Shrek 2 (2004) [tmdbid-809]`.

It is a single HTML page plus a tiny Python helper. No dependencies beyond Python 3.

## How it works

1. The UPC is looked up on [UPCitemdb](https://www.upcitemdb.com/) (free trial API, about 100 lookups per day) to get the retail title.
2. The title is cleaned up (strips "DVD", "Widescreen", "Special Edition" and similar) and matched against [TMDB](https://www.themoviedb.org/) for the real metadata.
3. You review the result, fix anything that is wrong, and add it to your list.

`server.py` exists because the barcode API blocks requests made directly from a web page. The helper makes that request for the page and serves the HTML.

## Setup

1. Get a free TMDB API key at https://www.themoviedb.org/settings/api (either the "API Key" or the "API Read Access Token" works).
2. Put `server.py` and `DVD-UPC-Lookup.html` in the same folder.
3. In that folder run:
   ```
   python3 server.py
   ```
4. Open http://localhost:8000/DVD-UPC-Lookup.html
5. Open **Settings** at the bottom of the page, paste your TMDB key and click **Save key**. It is stored only in your browser.

Stop the server with Ctrl+C. If you get "Address already in use", something else is on port 8000; stop it (for example `pkill -f http.server`) or change `PORT` in `server.py`.

## Using it

- Type or scan the UPC and press Enter. USB barcode scanners work because they type the digits and press Enter.
- Choose **Movie** or **TV show** before looking up.
- Wrong match? Click **Show other matches** or edit any field by hand.
- **Add to my list** saves the disc and clears the box for the next one.
- Use **Copy name** to copy the folder name, then name your Jellyfin folder with it.
- **Download CSV** exports the whole list. **Import CSV** loads a previously downloaded file back in, so you can restore your list on another computer or after clearing your browser data. Discs with the same UPC are updated; new ones are added.

If a UPC is not in the barcode database, type the title yourself, then click **Show other matches** to pull the metadata from TMDB.

## Notes

- Your list, cached lookups and TMDB key live in your browser's local storage on this computer. Download the CSV now and then as a backup; it can be re-imported anywhere.
- Metadata is provided by TMDB. This project is not endorsed or certified by TMDB.
