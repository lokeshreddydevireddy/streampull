# StreamPull

> Download YouTube, Spotify, JioSaavn and Instagram media. Fast, clean, no ads.

A local web app (plus a one-click browser extension) to download videos, songs, playlists and reels without ads or wait times. Built with Node.js, yt-dlp and a clean animated UI.

## Screenshots

![StreamPull Home](screenshots/home.png)
![Playlist Download](screenshots/playlist.png)

## Features

| Site | What you can download | Output |
| --- | --- | --- |
| **YouTube** | Videos, shorts, playlists | MP4 (best / 1080p / 720p / 480p), M4A, MP3 |
| **Spotify** | Tracks, albums, playlists | M4A or MP3, tagged with Spotify title, artist and cover art |
| **JioSaavn** | Songs, albums, playlists | M4A or MP3 with album, artist and cover art |
| **Instagram** | Reels and video posts (carousels become a ZIP) | MP4, or audio only |

- Paste a link and the site is detected automatically - paste, fetch and download in two clicks
- Playlists and albums with per-track selection, up to 3 parallel downloads and a ZIP at the end
- Live progress, cancel at any time, native *Save As* dialog (no forced download folder)
- **One-click browser extension** for Chrome, Edge and Brave (download it from the app, or load the `extension/` folder)
- Light and dark theme, works on phones, recent-downloads list
- Docker support - works on Windows, Linux, macOS

### How Spotify downloads work

Spotify audio is DRM protected, so StreamPull never touches Spotify's streams. It reads the public track list from the link, finds the matching song on YouTube (by duration, title and channel) and downloads that audio, then tags the file with Spotify's title, artist and cover. The audio is the YouTube version of the song, so length can differ by a few seconds from Spotify's.

## Setup - Docker (Recommended)

```bash
git clone https://github.com/lokeshreddydevireddy/streampull.git
cd streampull
docker compose up -d --build
```

Open http://127.0.0.1:3000

## Setup - Manual

**Requirements:** Node.js 20+, yt-dlp, ffmpeg (Deno is optional - StreamPull uses its own Node.js when Deno is missing)

```bash
pip install -U "yt-dlp[default]"
npm install
npm run build
npm start
```

StreamPull finds yt-dlp on your `PATH`, or via `python -m yt_dlp` if pip put it somewhere else. Use `YTDLP_BIN` to point at a specific binary.

## Browser extension

Works in Chrome, Edge and Brave. Setup is one time.

1. Open the app and click **Download extension (.zip)**. The file `streampull-extension.zip` lands in your Downloads folder. (If you cloned the repo you can skip this and use the `extension/` folder directly.)
2. **Extract** the zip. On Windows right-click it and choose *Extract All*, on Mac double-click it. Chrome cannot load a zip, it needs the extracted folder.
3. Open `chrome://extensions` (Edge: `edge://extensions`) in a new tab. Browsers do not let a website open this page, so type or paste it.
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked**, select the extracted folder (the one containing `manifest.json`) and press *Select Folder*.
6. Click the puzzle icon in the toolbar and pin **StreamPull**.

Now open any YouTube, Spotify, JioSaavn or Instagram page, click the extension and press **Download**. The file goes straight to your browser's Downloads folder. Playlists and albums open in the app so you can pick tracks, and right-clicking any link offers **Open link in StreamPull**.

StreamPull must be running (`http://127.0.0.1:3000` by default, change it with the gear icon in the popup). Keep the extracted folder in place, the browser loads the extension from it.

## Instagram and logins

Public reels usually work as-is. If Instagram (or an age-restricted YouTube video) asks for a login, give yt-dlp your cookies:

- put a Netscape-format `cookies.txt` in the project folder (it is git-ignored), or
- set `COOKIES_FILE=/path/to/cookies.txt`, or
- set `COOKIES_FROM_BROWSER=chrome` (any browser name yt-dlp understands).

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | Where the server listens |
| `YTDLP_BIN` | `yt-dlp` | Path to the yt-dlp binary |
| `JS_RUNTIME` | auto (Deno, else Node) | JavaScript runtime for YouTube, e.g. `deno` or `node:/path/to/node` |
| `COOKIES_FILE`, `COOKIES_FROM_BROWSER` | - | Login cookies, see above |
| `NO_OPEN=1` or `--no-open` | - | Don't open the browser on start |

## Development

```bash
npm run dev:client   # Vite dev server with /api proxied to :3000 (run `npm start` too)
npm test             # backend tests
npm run typecheck    # TypeScript check for the client
```

## Update yt-dlp

Sites change often. If a download suddenly fails, update yt-dlp first:

```bash
pip install -U "yt-dlp[default]"
```

## Legal

Download only content you own or have explicit permission to download. This tool does not bypass DRM or access private content. You are responsible for following the terms of the sites you use.

## License

MIT - © 2026 Lokesh Reddy Devireddy
