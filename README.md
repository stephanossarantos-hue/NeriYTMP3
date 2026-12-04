# NeriYTMP3

A responsive video-to-MP3 website. The static interface is published on GitHub Pages; conversion requires the included Node.js backend, FFmpeg, and yt-dlp.

## Run locally

Requirements: Node.js 20+, FFmpeg, and yt-dlp available on your `PATH`.

```sh
npm install
npm start
```

Open <http://localhost:3000>. You can configure alternate executable paths with `FFMPEG_PATH` and `YTDLP_PATH`.

## Deploy the converter backend

GitHub Pages only hosts static files—it cannot run Node.js, FFmpeg, or yt-dlp. This repository includes a `Dockerfile` and `render.yaml` for the backend:

1. In Render, create a new Blueprint from this repository and deploy the `neriytmp3-api` service.
2. The service builds the Docker image with Node.js, FFmpeg, and yt-dlp. The Blueprint sets `ALLOWED_ORIGIN` to this site's GitHub Pages origin.
3. Set the `api-base` meta tag in `index.html` to the backend's public URL if Render assigns a URL other than `https://neriytmp3.onrender.com`.
4. Commit that change to the Pages branch and wait for the Pages deployment. Check `<backend-url>/api/health` to verify the API is up.

If you host the front end on another origin, set the backend's `ALLOWED_ORIGIN` environment variable to that origin (scheme and hostname, no path).

## YouTube links, AI help, and usage

The backend accepts individual public YouTube watch, Shorts, embed, and `youtu.be` video links, as well as direct public video-file URLs. Playlists and live streams are not supported. The error panel includes links to ChatGPT and Claude with the error context, and the Help section includes common troubleshooting steps. No AI API key is used or stored; the links open the providers' websites in a new tab.

Only convert content you own or are authorized to use, and follow the applicable platform terms and copyright rules. The backend downloads and converts videos temporarily and removes its temporary files after the response.

## Notes

The direct-file fetcher blocks private/reserved IP targets and re-checks redirects. The YouTube downloader only accepts recognized YouTube hostnames and a single video ID. The backend caps direct uploads at 500 MB and conversion time; hosting providers may impose their own CPU, memory, or request-duration limits.
