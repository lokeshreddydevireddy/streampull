# StreamPull 🎵

> Download YouTube videos and audio — fast, clean, ad-free.

A local web app to download YouTube videos and audio without ads or wait times. Supports single videos, playlists, and shorts. Built with Node.js, yt-dlp, and a clean animated UI.

## Screenshots

![StreamPull Home]("C:\Users\lokes\.gemini\antigravity\scratch\yt-downloader\screenshots\home.png.png")
![Playlist Download]("C:\Users\lokes\.gemini\antigravity\scratch\yt-downloader\screenshots\playlist.png.png")

## Features

- Single video or audio download (MP4 / M4A / MP3)
- Full playlist support with item selection
- Up to 3 parallel downloads with progress bar
- Native Save As dialog (no forced download location)
- Animated Vanta.js fog background
- Docker support — works on Windows, Linux, macOS

## Roadmap

- [ ] Spotify track/playlist download support
- [ ] JioSaavn song download support
- [ ] Instagram Reels download
- [ ] Browser extension for one-click download

## Setup — Docker (Recommended)

`ash
git clone https://github.com/lokeshreddydevireddy/streampull.git
cd streampull
docker compose up -d --build
`

Open http://127.0.0.1:3000

## Setup — Manual

**Requirements:** Node.js 18+, yt-dlp, ffmpeg

`ash
pip install "yt-dlp[default]"
npm install
npm start
`

## Update yt-dlp

`ash
pip install -U yt-dlp
`

## Legal

Download only content you own or have explicit permission to download. This tool does not bypass DRM or access private content.

## License

MIT — © 2026 Lokesh Reddy Devireddy
