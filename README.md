# Tunely 🎵

A Spotify-style music player for **Android** and the web. No account, no API key.

## 📱 Install on Android

1. On your phone, open this repo on GitHub → **Releases** → **Tunely (latest build)** → tap **Tunely.apk**.
2. Open the downloaded file. If Android asks, allow your browser/Files app to **install unknown apps**.
3. Tap **Install**, then open **Tunely**.

A new APK is built automatically by GitHub Actions every time code changes (see the **Actions** tab).
New builds install as an update over the old one, so your likes and playlists are kept.

## Features

- **Home**: trending songs, filterable by genre
- **Search**: full-length songs from [Audius](https://audius.co), [Jamendo](https://www.jamendo.com) or the
  [Internet Archive](https://archive.org/details/audio)
- **YouTube Music**: paste any YouTube / YouTube Music song, playlist or album link, or search (free API key), and
  it plays through YouTube's official player inside Tunely
- **Live Radio**: 50,000+ real stations worldwide (Top 40, hip-hop, country, news…) from [Radio Browser](https://www.radio-browser.info)
- **Liked Songs** and **Playlists**: create, rename, delete, add/remove songs (saved in your browser)
- **Local Files**: play MP3/M4A/WAV/FLAC/OGG files from your own device
- **Player**: play/pause, next/previous, shuffle, repeat (all / one), seek, volume, queue panel
- Lock-screen and headphone controls (Media Session API)
- Keyboard: `Space` play/pause, `Shift+→` next, `Shift+←` previous
- Works on Android (APK), phones and desktops
- Android back button goes back to Home, then moves the app to the background so music keeps playing

## Run it in a browser

Open `www/index.html`, or serve the folder:

```bash
npm run serve
# then open http://localhost:8000
```

## Build the APK yourself

Needs Node 22, JDK 21 and the Android SDK (easiest: install Android Studio).

```bash
npm install
npm run build:apk
# → android/app/build/outputs/apk/debug/app-debug.apk
```

Or run `npx cap open android` to open the project in Android Studio and press ▶ with your phone plugged in.

The app is signed with a test key stored in the repo (`android/app/tunely-debug.keystore`) so every build can update the
installed app. Make your own private key before publishing to the Google Play Store.

## Where the music comes from

All sources are free and legal, and everything plays inside Tunely.

| Source | What you get | Setup |
| --- | --- | --- |
| **YouTube / YouTube Music** | The full YouTube catalog via YouTube's official embedded player | Links: none. Search: free API key, see below |
| **Audius** | Full songs from independent artists, trending charts by genre | None |
| **Live Radio** (Radio Browser) | 50,000+ live stations, including mainstream hits stations | None |
| **Jamendo** | 600,000+ full songs from independent artists (Creative Commons) | Free Client ID, see below |
| **Internet Archive** | Live concerts (e.g. Grateful Dead), classic and public-domain recordings | None |
| **Your files** | MP3/M4A/WAV/FLAC/OGG from your device | None |

### YouTube Music

Open the **YouTube** tab and paste a link from the YouTube or YouTube Music app (Share → Copy link). Songs, playlists
and albums all work, no setup needed. To **search** inside Tunely, add a free YouTube Data API key once:

1. At [console.cloud.google.com](https://console.cloud.google.com/projectcreate) create a project (no billing needed).
2. Enable the [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
3. [Credentials](https://console.cloud.google.com/apis/credentials) → **Create credentials** → **API key**
   (optionally restrict it to the YouTube Data API v3).
4. Paste it in the YouTube tab and tap **Save**. It's stored only on your device.

**Building a key into the APK** (so people who install it don't need their own): add a repository secret named
`YOUTUBE_API_KEY` (Settings → Secrets and variables → Actions) and re-run the Android build. The key is written into
`www/config.js` at build time only, never committed. Anyone with the APK can extract it, and everyone shares its
daily quota, so restrict it to the YouTube Data API v3. A key a listener saves in the app overrides the built-in one.

The free quota allows about 100 searches a day; playing and pasted links don't use it up. YouTube's rules require
its player to stay visible while it plays, so a video panel shows while YouTube is the source, and YouTube can't
keep playing with the app hidden the way radio and other sources can. Some videos (mostly official music videos)
are blocked from playing outside YouTube by their owners; Tunely skips those. Search prefers songs that allow it.

### Jamendo Client ID (one time, free)

1. Sign up at [devportal.jamendo.com](https://devportal.jamendo.com/) and create an app (any name).
2. Copy its **Client ID**.
3. In Tunely: **Search → Jamendo**, paste it and tap **Save**. It's stored on your device.

Spotify, Apple Music and Deezer aren't included: they only allow full songs inside their own apps (or for paying
developers), so a third-party app can't play them.

### Radio note

Many stations stream over plain `http://`. The Android app plays them all; the website version only lists `https://`
stations, because browsers block insecure audio on secure pages.

## Files

| File | What it does |
| --- | --- |
| `www/index.html` | Page layout: sidebar, main area, queue, player bar |
| `www/styles.css` | Dark Spotify-like theme and phone layout |
| `www/app.js` | Audius, playback, screens, playlists, likes, local files, Android back button |
| `www/sources.js` | Live radio, Jamendo and Internet Archive |
| `www/youtube.js` | YouTube search/links (Data API) and the official embedded player |
| `android/` | Android app project ([Capacitor](https://capacitorjs.com) wraps the web app into an APK) |
| `assets/` | Source app icon and splash image |
| `.github/workflows/android.yml` | Builds the APK on GitHub and publishes it to Releases |
