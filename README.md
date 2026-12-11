# Anime3rb Arabic for Stremio — Public Catalog

Unofficial community project. It reads public Anime3rb catalog/title/episode page metadata and exposes it as a Stremio series catalog.

## Important limitation

The add-on **does not provide in-app video playback**. When an episode is selected, Stremio opens the corresponding Anime3rb episode page in a browser using Stremio's supported `externalUrl` stream field. The site's own instructions say that video playback inside its Stremio integration is Premium-only; this project does not bypass membership checks, extract protected media URLs, or proxy paid streams.

## Requirements

- Node.js 18 or newer
- Internet access from the machine running the add-on

## Run locally

```bash
npm install
npm start
```

Then install this URL in Stremio on the same device:

```text
http://127.0.0.1:7000/manifest.json
```

For Stremio on a different device, replace `127.0.0.1` with the LAN IP of the computer running the add-on. Some clients require HTTPS for non-local add-on URLs.

## Public hosting

Deploy the project to a Node.js host that supports outbound HTTPS requests, set `PORT` if required, and install:

```text
https://YOUR-HOST/manifest.json
```

Do not publish personal credentials or add private account cookies. Respect Anime3rb's terms, robots policy, copyright notices, and request limits. The scraper uses a 10-minute in-memory cache.

## Configuration

- `PORT` — server port (default `7000`)
- `ANIME3RB_BASE_URL` — optional site base URL (default `https://anime3rb.com`)

## Notes

- The current parser is best-effort and may need selector updates if Anime3rb changes its page structure.
- The search endpoint is best-effort; if the site's search route changes, the catalog's search may return an empty list.
- The add-on only lists publicly visible titles and episode pages. It does not fetch download links or protected player sources.
