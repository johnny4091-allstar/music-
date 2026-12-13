/* YouTube / YouTube Music for Tunely, through YouTube's official embedded player (IFrame Player API).
 * Search and playlist listing use the YouTube Data API v3 with the listener's own free API key.
 * Pasted links work without a key. YouTube requires the player to stay visible while it plays.
 */
(() => {
  'use strict';

  const KEY = 'tunely:youtubeApiKey';
  const API = 'https://www.googleapis.com/youtube/v3';

  // A key the listener saved on this device wins; otherwise use the one built into the app (if any).
  const builtInKey = String(window.TUNELY_CONFIG?.youtubeApiKey || '').trim();
  const ownKey = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  const apiKey = () => ownKey() || builtInKey;
  const setApiKey = (k) => { try { k.trim() ? localStorage.setItem(KEY, k.trim()) : localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };

  class YouTubeError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }

  // ---------- Data API ----------
  async function api(path, params) {
    if (!apiKey()) throw new YouTubeError('NO_KEY', 'Add a YouTube API key to search');
    const res = await fetch(`${API}/${path}?${new URLSearchParams({ ...params, key: apiKey() })}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = data.error?.errors?.[0]?.reason || '';
      const msg = data.error?.message || `YouTube request failed (${res.status})`;
      if (/keyInvalid|badRequest/.test(reason) && /key/i.test(msg)) throw new YouTubeError('BAD_KEY', "YouTube didn't accept that API key. Check it was copied fully.");
      if (/accessNotConfigured|SERVICE_DISABLED/i.test(reason + msg)) throw new YouTubeError('BAD_KEY', 'The YouTube Data API v3 is not enabled for this key yet (step 2). It can take a few minutes after enabling.');
      if (/quotaExceeded|dailyLimitExceeded/.test(reason)) throw new YouTubeError('QUOTA', "Today's free YouTube search limit is used up. It resets at midnight Pacific time; pasted links still work.");
      if (reason === 'playlistNotFound') throw new YouTubeError('NOT_FOUND', "That playlist is private or doesn't exist.");
      throw new YouTubeError('API', msg);
    }
    return data;
  }

  const cleanArtist = (channel) => (channel || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/, '').trim() || 'YouTube';
  const thumb = (s) => s?.thumbnails?.high?.url || s?.thumbnails?.medium?.url || s?.thumbnails?.default?.url || '';
  const isoSeconds = (iso) => {
    const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
    return m ? ((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)) : 0;
  };
  const decode = (s) => { const t = document.createElement('textarea'); t.innerHTML = s || ''; return t.value; };

  const toTrack = (videoId, snippet, duration = 0) => ({
    id: 'youtube:' + videoId,
    videoId,
    title: decode(snippet?.title) || 'YouTube video',
    artist: cleanArtist(snippet?.videoOwnerChannelTitle || snippet?.channelTitle),
    art: thumb(snippet) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    duration,
    source: 'youtube',
  });

  /** Fill in durations (and titles for bare IDs) with one cheap videos.list call per 50 videos. */
  async function details(ids) {
    const out = new Map();
    for (let i = 0; i < ids.length; i += 50) {
      const data = await api('videos', { part: 'snippet,contentDetails', id: ids.slice(i, i + 50).join(','), maxResults: '50' });
      (data.items || []).forEach((v) => out.set(v.id, toTrack(v.id, v.snippet, isoSeconds(v.contentDetails?.duration))));
    }
    return out;
  }

  async function search(q) {
    // Music category + embeddable only, so results play inside Tunely. Costs 100 of the 10,000 free daily units.
    const data = await api('search', { part: 'snippet', type: 'video', videoCategoryId: '10', videoEmbeddable: 'true', maxResults: '25', q });
    const ids = (data.items || []).map((it) => it.id?.videoId).filter(Boolean);
    if (!ids.length) return [];
    const full = await details(ids).catch(() => new Map());
    return ids.map((id) => full.get(id) || toTrack(id, data.items.find((it) => it.id.videoId === id).snippet));
  }

  async function playlistTracks(playlistId) {
    const meta = await api('playlists', { part: 'snippet', id: playlistId });
    const title = decode(meta.items?.[0]?.snippet?.title) || 'YouTube playlist';
    const items = [];
    let pageToken = '';
    do {
      const data = await api('playlistItems', { part: 'snippet', playlistId, maxResults: '50', ...(pageToken ? { pageToken } : {}) });
      items.push(...(data.items || []));
      pageToken = data.nextPageToken || '';
    } while (pageToken && items.length < 200);
    const playable = items.filter((it) => it.snippet?.resourceId?.videoId && !/^(Private|Deleted) video$/.test(it.snippet.title));
    const full = await details(playable.map((it) => it.snippet.resourceId.videoId)).catch(() => new Map());
    return { title, tracks: playable.map((it) => full.get(it.snippet.resourceId.videoId) || toTrack(it.snippet.resourceId.videoId, it.snippet)) };
  }

  /** Understands youtube.com, music.youtube.com, youtu.be, shorts, and playlist/album links. */
  function parseLink(text) {
    const raw = (text || '').trim();
    if (/^[\w-]{11}$/.test(raw)) return { videoId: raw };
    let u;
    try { u = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw); } catch { return null; }
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$/i.test(u.hostname)) return null;
    let videoId = u.searchParams.get('v') || '';
    if (/youtu\.be$/i.test(u.hostname)) videoId = u.pathname.slice(1).split('/')[0];
    const pathId = /^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(u.pathname);
    if (pathId) videoId = pathId[1];
    const list = u.searchParams.get('list') || '';
    // "RD…" lists are auto-generated mixes that can't be opened as playlists; play the song instead.
    const playlistId = list && !/^RD/.test(list) ? list : '';
    if (playlistId && (!videoId || /\/playlist$/.test(u.pathname))) return { playlistId };
    if (/^[\w-]{11}$/.test(videoId)) return { videoId, playlistId };
    return playlistId ? { playlistId } : null;
  }

  // ---------- Embedded player ----------
  let player = null;
  let ready = null;
  const listeners = { state: () => {}, error: () => {} };

  function ensurePlayer(container) {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      const create = () => {
        player = new window.YT.Player(container, {
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => resolve(player),
            onStateChange: (e) => listeners.state(e.data),
            onError: (e) => listeners.error(e.data),
          },
        });
      };
      if (window.YT?.Player) return create();
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev?.(); create(); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { ready = null; reject(new YouTubeError('NETWORK', "Couldn't load YouTube. Check your connection.")); };
      document.head.appendChild(s);
    });
    return ready;
  }

  window.TunelyYouTube = {
    YouTubeError,
    apiKey,
    ownKey,
    hasBuiltInKey: !!builtInKey,
    setApiKey,
    search,
    details,
    playlistTracks,
    parseLink,
    ensurePlayer,
    onState: (cb) => { listeners.state = cb; },
    onError: (cb) => { listeners.error = cb; },
    get player() { return player; },
    /** Error codes from the IFrame API that mean "this video can't play here". */
    errorText: (code) => ({
      2: 'That YouTube link looks broken',
      5: "This video can't play in the app",
      100: 'That video was removed or is private',
      101: "The owner doesn't allow this video outside YouTube",
      150: "The owner doesn't allow this video outside YouTube",
      153: 'YouTube refused to play inside the app (player configuration error)',
    }[code] || `YouTube error ${code}`),
  };
})();
