/* Tunely — a Spotify-style music player.
 * Music comes from Audius (free, full-length, no API key), YouTube (youtube.js), live radio, Jamendo,
 * the Internet Archive (sources.js) and files on your device.
 */
(() => {
  'use strict';

  const APP_NAME = 'tunely';
  const FALLBACK_HOST = 'https://discoveryprovider.audius.co';
  const GENRES = ['All', 'Electronic', 'Hip-Hop/Rap', 'Pop', 'R&B/Soul', 'Rock', 'Alternative', 'Lo-Fi', 'House', 'Ambient', 'Jazz'];

  const Sources = window.TunelySources;
  const YouTube = window.TunelyYouTube;
  const RADIO_TAGS = [['', 'Top stations'], ['top 40', 'Top 40'], ['pop', 'Pop'], ['hiphop', 'Hip-Hop'], ['rnb', 'R&B'], ['rock', 'Rock'],
    ['country', 'Country'], ['dance', 'Dance'], ['latin', 'Latin'], ['jazz', 'Jazz'], ['classical', 'Classical'], ['lofi', 'Lo-Fi'], ['news', 'News']];
  const SEARCH_SOURCES = [['audius', 'Audius'], ['jamendo', 'Jamendo'], ['archive', 'Internet Archive']];
  const SOURCE_LABELS = { audius: 'Audius', youtube: 'YouTube', radio: 'Live radio', jamendo: 'Jamendo', archive: 'Internet Archive', local: 'Your files' };
  // Background colour at the top of each page.
  const HERO = { home: '#1f3d2c', search: '#262626', youtube: '#521520', radio: '#53280f', library: '#25254d', liked: '#3b2a8f', local: '#16394c' };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const main = $('#main');
  const audio = $('#audio');
  const body = document.body;

  // ---------- persistent state ----------
  const store = {
    get(key, fallback) {
      try { return JSON.parse(localStorage.getItem('tunely:' + key)) ?? fallback; } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('tunely:' + key, JSON.stringify(value)); } catch { /* storage unavailable */ }
    },
  };

  const state = {
    liked: store.get('liked', []),
    playlists: store.get('playlists', []),
    localTracks: [],
    queue: [],
    index: -1,
    shuffle: store.get('shuffle', false),
    repeat: store.get('repeat', 'off'), // off | all | one
    view: 'home',
    genre: 'All',
    radioTag: '',
    searchSource: store.get('searchSource', 'audius'),
    host: null,
    visibleTracks: [],
    context: '',
  };

  const save = () => {
    store.set('liked', state.liked);
    store.set('playlists', state.playlists);
    store.set('shuffle', state.shuffle);
    store.set('repeat', state.repeat);
  };

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (sec) => {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };
  const fmtTotal = (tracks) => {
    const sec = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
    if (!sec) return '';
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    return h ? `${h} hr ${m} min` : `${m} min`;
  };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const icon = (name, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const setIcon = (btn, name) => { const use = btn?.querySelector('use'); if (use) use.setAttribute('href', '#i-' + name); };
  const hue = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const tint = (s, light = 30) => `hsl(${hue(s)} 42% ${light}%)`;
  const isLiked = (t) => state.liked.some((x) => x.id === t.id);
  const current = () => state.queue[state.index];
  const isPhone = () => matchMedia('(max-width: 760px)').matches;

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // Shared building blocks for pages
  const emptyState = (ic, title, text = '', extra = '') => `
    <div class="empty-state empty">
      <div class="es-icon">${icon(ic)}</div>
      <div class="es-title">${esc(title)}</div>
      ${text ? `<p>${text}</p>` : ''}${extra}
    </div>`;
  const skCards = (n = 6) => `<div class="grid">${'<div class="sk-card"><div class="sk sk-art"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div>'.repeat(n)}</div>`;
  const skRows = (n = 6) => `<div class="tracks">${'<div class="sk-row"><div class="sk sk-thumb"></div><div class="sk-lines"><div class="sk sk-line"></div><div class="sk sk-line short"></div></div></div>'.repeat(n)}</div>`;
  const searchField = (id, placeholder, value = '', ic = 'search', type = 'search') => `
    <label class="field">${icon(ic)}<input id="${id}" class="search-box" type="${type}" placeholder="${esc(placeholder)}" value="${esc(value)}" autocomplete="off" spellcheck="false"></label>`;
  const viewTitle = (title, extra = '') => `<div class="view-head"><h1 class="view-title">${title}</h1>${extra}</div>`;

  // ---------- Audius API ----------
  async function getHost() {
    if (state.host) return state.host;
    try {
      const res = await fetch('https://api.audius.co');
      const { data } = await res.json();
      state.host = data[Math.floor(Math.random() * data.length)] || FALLBACK_HOST;
    } catch {
      state.host = FALLBACK_HOST;
    }
    return state.host;
  }

  async function api(path, params = {}) {
    const host = await getHost();
    const qs = new URLSearchParams({ ...params, app_name: APP_NAME });
    const res = await fetch(`${host}/v1${path}?${qs}`);
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return (await res.json()).data || [];
  }

  function toTrack(t) {
    return {
      id: 'audius:' + t.id,
      audiusId: t.id,
      title: t.title,
      artist: t.user?.name || 'Unknown artist',
      art: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
      duration: t.duration || 0,
      source: 'audius',
    };
  }

  const trending = (genre) => api('/tracks/trending', genre && genre !== 'All' ? { genre, limit: 30 } : { limit: 30 }).then((d) => d.map(toTrack));
  const searchTracks = (query) => api('/tracks/search', { query, limit: 30 }).then((d) => d.map(toTrack));

  async function srcFor(track) {
    if (track.src) return track.src; // local files, radio, Jamendo, Internet Archive
    const host = await getHost();
    return `${host}/v1/tracks/${encodeURIComponent(track.audiusId)}/stream?app_name=${APP_NAME}`;
  }

  // ---------- playback ----------
  async function playList(list, startIndex = 0) {
    if (!list.length) return;
    state.queue = list.slice();
    state.index = startIndex;
    state.context = state.view === 'home' ? 'Trending' : ($('#main h1')?.textContent.trim() || '');
    if (state.shuffle) shuffleQueueKeepingCurrent();
    await loadAndPlay();
  }

  function shuffleQueueKeepingCurrent() {
    const cur = state.queue[state.index];
    const rest = state.queue.filter((_, i) => i !== state.index);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    state.queue = [cur, ...rest];
    state.index = 0;
  }

  async function loadAndPlay() {
    const t = current();
    if (!t) return;
    if (t.source === 'youtube') return playOnYouTube(t);
    if (yt.active) stopYouTube();
    audio.src = await srcFor(t);
    updateNowPlaying();
    showLive(!!t.live);
    try {
      await audio.play();
      Sources.countRadioClick(t);
    } catch (err) {
      if (err.name !== 'AbortError' && err.name !== 'NotSupportedError') toast("Couldn't play this one");
    }
  }

  function showLive(live) {
    body.classList.toggle('live', live);
    $$('.js-seek').forEach((s) => { s.disabled = live; });
    if (live) {
      $$('.js-seek').forEach((s) => { s.value = 0; paint(s); });
      $$('.js-cur').forEach((el) => { el.textContent = ''; });
      $$('.js-dur').forEach((el) => { el.textContent = '● LIVE'; });
      $('#mini-bar').style.width = '100%';
    }
  }

  function togglePlay() {
    if (!current()) {
      if (state.visibleTracks.length) playList(state.visibleTracks, 0);
      return;
    }
    if (yt.active) return yt.playing ? YouTube.player?.pauseVideo() : YouTube.player?.playVideo();
    audio.paused ? audio.play() : audio.pause();
  }

  const setPlayButton = (playing) => {
    body.classList.toggle('is-playing', playing);
    $$('.js-play').forEach((b) => {
      setIcon(b, playing ? 'pause' : 'play');
      b.title = playing ? 'Pause' : 'Play';
    });
  };

  // ---------- YouTube (official embedded player; it must stay visible while playing) ----------
  const yt = { active: false, playing: false, timer: null, listMode: false, errors: 0 };
  const ytPanel = $('#yt-panel');

  async function playOnYouTube(t) {
    audio.pause();
    yt.active = true;
    yt.listMode = !t.videoId && !!t.playlistId;
    ytPanel.classList.remove('hidden');
    body.classList.add('yt-on');
    showLive(false);
    updateNowPlaying();
    placeYouTube();
    let player;
    try {
      player = await YouTube.ensurePlayer('yt-player');
    } catch (err) {
      toast(err.message);
      return stopYouTube();
    }
    if (current() !== t) return;
    player.setVolume(Math.round(audio.volume * 100));
    audio.muted ? player.mute() : player.unMute();
    if (yt.listMode) player.loadPlaylist({ list: t.playlistId, listType: 'playlist' });
    else player.loadVideoById(t.videoId);
    clearInterval(yt.timer);
    yt.timer = setInterval(() => {
      const p = YouTube.player;
      if (yt.active && p?.getCurrentTime) showProgress(p.getCurrentTime(), p.getDuration());
    }, 500);
  }

  function stopYouTube() {
    yt.active = false;
    yt.playing = false;
    clearInterval(yt.timer);
    YouTube.player?.stopVideo?.();
    ytPanel.classList.add('hidden');
    body.classList.remove('yt-on');
    placeYouTube();
  }

  /** On phones, the full-screen player shows the YouTube video where the cover art would be. */
  function placeYouTube() {
    const box = $('#fp-art-box');
    if (yt.active && body.classList.contains('np-open')) {
      // offset* ignore the sheet's slide-in transform, so this is where the box ends up.
      Object.assign(ytPanel.style, { top: box.offsetTop + 'px', left: box.offsetLeft + 'px', width: box.offsetWidth + 'px', height: box.offsetHeight + 'px', right: 'auto', bottom: 'auto' });
      ytPanel.classList.add('in-fp');
    } else {
      ytPanel.removeAttribute('style');
      ytPanel.classList.remove('in-fp');
    }
  }

  YouTube.onState((s) => {
    if (!yt.active) return;
    const p = YouTube.player;
    if (s === 1) { // playing
      yt.playing = true;
      yt.errors = 0;
      setPlayButton(true);
      const t = current();
      if (!yt.listMode && t?.title === 'YouTube video') {
        // Link opened without an API key: take the real title from the player.
        const d = p.getVideoData?.() || {};
        if (d.title) {
          t.title = d.title;
          t.artist = (d.author || 'YouTube').replace(/\s*-\s*Topic$/i, '');
          t.duration = p.getDuration?.() || 0;
          updateNowPlaying();
          if (state.view === 'youtube') render();
        }
      }
      if (yt.listMode) {
        // Playlist opened without an API key: show whatever song the player is on.
        const d = p.getVideoData?.() || {};
        if (d.title) setNowPlayingText(d.title, (d.author || 'YouTube').replace(/\s*-\s*Topic$/i, '') + ' · YouTube playlist', `https://i.ytimg.com/vi/${d.video_id}/hqdefault.jpg`);
      }
    } else if (s === 2) { // paused
      yt.playing = false;
      setPlayButton(false);
    } else if (s === 0) { // ended
      yt.playing = false;
      setPlayButton(false);
      const list = yt.listMode ? p.getPlaylist?.() || [] : [];
      if (!yt.listMode || p.getPlaylistIndex() >= list.length - 1) next(true);
    }
  });

  YouTube.onError((code) => {
    if (!yt.active) return;
    toast(YouTube.errorText(code) + (state.queue.length > 1 ? ', skipping…' : ''));
    if (++yt.errors >= Math.min(5, state.queue.length)) return;
    if (yt.listMode) YouTube.player?.nextVideo();
    else if (state.queue.length > 1) setTimeout(() => next(true), 1200);
  });

  // ---------- progress bars ----------
  /** Range inputs draw their filled part from --p. */
  const paint = (el) => el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min)) * 100 + '%');

  function showProgress(cur, dur) {
    if (current()?.live) return;
    const pct = isFinite(dur) && dur > 0 ? Math.min(1, cur / dur) : 0;
    if (!seeking) {
      $$('.js-seek').forEach((s) => { s.value = pct * 1000; paint(s); });
      $$('.js-cur').forEach((el) => { el.textContent = fmt(cur); });
    }
    $$('.js-dur').forEach((el) => { el.textContent = fmt(dur); });
    $('#mini-bar').style.width = pct * 100 + '%';
  }

  function next(auto = false) {
    if (!state.queue.length) return;
    if (auto && state.repeat === 'one') {
      if (yt.active) { YouTube.player?.seekTo(0, true); YouTube.player?.playVideo(); return; }
      audio.currentTime = 0;
      audio.play();
      return;
    }
    if (!auto && yt.listMode) {
      const p = YouTube.player;
      if (p && p.getPlaylistIndex() < (p.getPlaylist() || []).length - 1) { p.nextVideo(); return; }
    }
    if (state.index < state.queue.length - 1) {
      state.index++;
    } else if (state.repeat === 'all' || !auto) {
      state.index = 0;
    } else {
      if (yt.active) YouTube.player?.pauseVideo();
      else audio.pause();
      return;
    }
    loadAndPlay();
  }

  function prev() {
    if (!state.queue.length) return;
    if (yt.active) {
      const p = YouTube.player;
      if (p?.getCurrentTime && p.getCurrentTime() > 3) { p.seekTo(0, true); return; }
      if (yt.listMode && p?.getPlaylistIndex() > 0) { p.previousVideo(); return; }
    } else if (audio.currentTime > 3 && !current()?.live) {
      audio.currentTime = 0;
      return;
    }
    state.index = (state.index - 1 + state.queue.length) % state.queue.length;
    loadAndPlay();
  }

  function toggleLike(track) {
    if (!track) return;
    if (isLiked(track)) {
      state.liked = state.liked.filter((x) => x.id !== track.id);
      toast('Removed from Liked Songs');
    } else {
      if (track.source === 'local') { toast("Local files can't be saved"); return; }
      state.liked.unshift(track);
      toast('Added to Liked Songs');
    }
    save();
    updateNowPlaying();
    if (state.view === 'liked') render();
    else refreshLikeButtons();
  }

  function setNowPlayingText(title, artist, art) {
    $('#np-title').textContent = $('#fp-title').textContent = title;
    $('#np-artist').textContent = $('#fp-artist').textContent = artist;
    ['#np-art', '#fp-art'].forEach((sel) => {
      const img = $(sel);
      if (art) img.src = art; else img.removeAttribute('src');
    });
  }

  function updateNowPlaying() {
    const t = current();
    setNowPlayingText(t ? t.title : 'Nothing playing', t ? t.artist : 'Pick a song to start', t?.art || '');
    const liked = !!t && isLiked(t);
    $$('.js-like').forEach((b) => { setIcon(b, liked ? 'heart-fill' : 'heart'); b.classList.toggle('on', liked); b.title = liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'; });
    body.classList.toggle('has-track', !!t);
    if (t) body.style.setProperty('--np-color', tint(t.artist + t.title, 22));
    $('#fp-source').textContent = state.context || SOURCE_LABELS[t?.source] || 'Tunely';
    document.title = t ? `${t.title} · ${t.artist}` : 'Tunely';

    $$('.track').forEach((row) => row.classList.toggle('playing', !!t && row.dataset.id === t.id));
    renderQueue();

    if ('mediaSession' in navigator && t) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title,
        artist: t.artist,
        artwork: t.art ? [{ src: t.art, sizes: '480x480' }] : [],
      });
    }
  }

  function refreshLikeButtons() {
    $$('.track').forEach((row) => {
      const t = state.visibleTracks[row.dataset.index];
      const btn = row.querySelector('.like');
      if (!t || !btn) return;
      setIcon(btn, isLiked(t) ? 'heart-fill' : 'heart');
      btn.classList.toggle('on', isLiked(t));
    });
    const count = $('#liked-count');
    if (count) count.textContent = `Playlist · ${plural(state.liked.length, 'song')}`;
  }

  // ---------- views ----------
  function setView(view) {
    state.view = view;
    $$('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    const p = view.startsWith('playlist:') ? state.playlists.find((x) => 'playlist:' + x.id === view) : null;
    main.style.setProperty('--hero', p ? tint(p.name, 30) : HERO[view] || (view.startsWith('archive:') ? '#3d3a33' : '#2a2a2a'));
    render();
    main.scrollTop = 0;
  }

  function artThumb(t, cls = 't-art') {
    return `<div class="${cls}">${t.art ? `<img src="${esc(t.art)}" alt="" loading="lazy">` : icon(t.live ? 'radio' : 'note')}</div>`;
  }

  function trackRows(tracks, { removable = false, head = false } = {}) {
    state.visibleTracks = tracks;
    if (!tracks.length) return '';
    const cur = current();
    return `<div class="tracks">${head ? `<div class="tracks-head"><span>#</span><span>Title</span><span></span><span>${icon('clock')}</span><span></span></div>` : ''}${tracks.map((t, i) => `
      <div class="track${cur && cur.id === t.id ? ' playing' : ''}" data-index="${i}" data-id="${esc(t.id)}">
        <span class="t-num"><span class="n">${i + 1}</span>${icon('play', 'p')}<span class="eq"><i></i><i></i><i></i></span></span>
        <div class="t-main">
          ${artThumb(t)}
          <div class="t-text"><div class="t-title">${esc(t.title)}</div><div class="t-artist">${t.source === 'youtube' ? '<span class="badge yt">YT</span>' : ''}${esc(t.artist)}</div></div>
        </div>
        <button class="icon-btn like${isLiked(t) ? ' on' : ''}" data-action="like" title="Like">${icon(isLiked(t) ? 'heart-fill' : 'heart')}</button>
        <span class="t-dur">${t.live ? 'LIVE' : t.duration ? fmt(t.duration) : '–'}</span>
        <button class="icon-btn" data-action="${removable ? 'remove' : 'add'}" title="${removable ? 'Remove from playlist' : 'Add to playlist'}">${icon(removable ? 'close' : 'plus-circle')}</button>
      </div>`).join('')}</div>`;
  }

  function cards(tracks) {
    state.visibleTracks = tracks;
    return `<div class="grid">${tracks.map((t, i) => `
      <div class="card" data-index="${i}" data-id="${esc(t.id)}" role="button" tabindex="0">
        <div class="card-art${t.live ? ' contain' : ''}">
          ${t.art ? `<img src="${esc(t.art)}" alt="" loading="lazy">` : `<div class="ph" style="background:${tint(t.title, 26)}">${icon(t.live ? 'radio' : 'note')}</div>`}
          <button class="card-play" title="Play">${icon('play')}</button>
        </div>
        <div class="card-title">${esc(t.title)}</div>
        <div class="card-sub">${esc(t.artist)}</div>
      </div>`).join('')}</div>`;
  }

  /** A card that opens a page rather than playing. `art` is HTML for the square artwork. */
  const openCard = (attrs, art, title, sub) => `
    <div class="card" ${attrs} role="button" tabindex="0">
      <div class="card-art">${art}</div>
      <div class="card-title">${esc(title)}</div><div class="card-sub">${esc(sub)}</div>
    </div>`;
  const tile = (bg, ic) => `<div class="ph" style="background:${bg}">${icon(ic)}</div>`;
  const LIKED_BG = 'linear-gradient(135deg,#4b1ff5,#9ab4e8)';

  function playlistArt(p) {
    const arts = [...new Set(p.tracks.map((t) => t.art).filter(Boolean))];
    if (arts.length >= 4) return `<div class="mosaic">${arts.slice(0, 4).map((a) => `<img src="${esc(a)}" alt="" loading="lazy">`).join('')}</div>`;
    if (arts.length) return `<img src="${esc(arts[0])}" alt="" loading="lazy">`;
    return tile(`linear-gradient(135deg,${tint(p.name, 34)},${tint(p.name + 'x', 18)})`, 'note');
  }

  /** Header for playlist-like pages: big cover, title, details, then the actions. */
  function listPage({ eyebrow, title, meta, cover, rows, emptyIcon = 'note', emptyTitle, emptyText = '', actions = '' }) {
    return `
      <header class="page-head">
        <div class="cover">${cover}</div>
        <div class="page-info">
          <div class="eyebrow">${esc(eyebrow)}</div>
          <h1 class="page-title${title.length > 26 ? ' long' : ''}">${esc(title)}</h1>
          <div class="page-meta">${meta}</div>
        </div>
      </header>
      <div class="action-row">
        ${rows ? `<button class="big-play" data-action="play-all" title="Play">${icon('play')}</button>` : ''}
        ${actions}
      </div>
      ${rows || emptyState(emptyIcon, emptyTitle, emptyText)}`;
  }

  let renderToken = 0;
  async function render() {
    const token = ++renderToken;
    const stale = () => token !== renderToken;
    const v = state.view;

    if (v === 'home') {
      const hour = new Date().getHours();
      const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      const quick = [
        ['liked', LIKED_BG, 'heart-fill', 'Liked Songs'],
        ['youtube', 'linear-gradient(135deg,#ff2445,#8a0f22)', 'youtube', 'YouTube Music'],
        ['radio', 'linear-gradient(135deg,#ff7a2f,#b8340f)', 'radio', 'Live Radio'],
        ['local', 'linear-gradient(135deg,#2a8fbd,#174a66)', 'folder', 'Local Files'],
      ].map(([view, bg, ic, name]) => `<button class="quick" data-view="${view}"><span class="q-art" style="background:${bg}">${icon(ic)}</span><span class="q-name">${name}</span></button>`)
        .concat(state.playlists.slice(0, 4).map((p) => `<button class="quick" data-view="playlist:${esc(p.id)}"><span class="q-art">${playlistArt(p)}</span><span class="q-name">${esc(p.name)}</span></button>`));
      main.innerHTML = `
        ${viewTitle(greeting)}
        <div class="quick-grid">${quick.join('')}</div>
        <div class="section-head"><h2>Trending${state.genre !== 'All' ? ' in ' + esc(state.genre) : ''}</h2><span class="section-sub">Full songs from Audius</span></div>
        <div class="chips">${GENRES.map((g) => `<button class="chip${g === state.genre ? ' active' : ''}" data-genre="${esc(g)}">${esc(g)}</button>`).join('')}</div>
        <div id="home-list">${skCards(6)}</div>
        <div class="section-head"><h2>More free music</h2></div>
        <div class="grid">
          ${openCard('data-open="search" data-source="jamendo"', tile('linear-gradient(135deg,#1f7cf0,#7b4fc9)', 'disc'), 'Jamendo', '600,000+ independent songs')}
          ${openCard('data-open="search" data-source="archive"', tile('linear-gradient(135deg,#6b6457,#2f2c27)', 'archive'), 'Internet Archive', 'Live concerts and classic recordings')}
          ${openCard('data-open="radio"', tile('linear-gradient(135deg,#ff7a2f,#b8340f)', 'radio'), 'Live Radio', 'Top 40, hip-hop, country and more')}
        </div>`;
      try {
        // Audius tracks have no src; the home grid owns visibleTracks.
        const tracks = await trending(state.genre);
        if (stale()) return;
        $('#home-list').outerHTML = tracks.length ? cards(tracks) : emptyState('note', 'No tracks found', 'Try another genre.');
      } catch {
        if (stale()) return;
        $('#home-list').outerHTML = emptyState('note', "Couldn't reach Audius", 'Check your connection, or try <b>Live Radio</b> or <b>Local Files</b>.');
      }
      return;
    }

    if (v === 'youtube') {
      const hasKey = !!YouTube.apiKey();
      main.innerHTML = `
        ${viewTitle(`<span class="yt-mark">${icon('youtube')}</span>YouTube Music`)}
        <div class="input-row">
          ${searchField('yt-link', 'Paste a YouTube or YouTube Music link', '', 'link', 'url')}
          <button class="btn primary" data-action="yt-open">${icon('play')}Play</button>
        </div>
        ${hasKey ? `
          <div class="input-row">
            ${searchField('yt-search', 'Search YouTube Music', state.ytQuery || '')}
            <button class="btn" data-action="yt-search">Search</button>
          </div>
          <p class="muted hint">${YouTube.ownKey() || !YouTube.hasBuiltInKey
            ? 'Search runs when you press Enter. The free key allows about 100 searches a day. <a href="#" data-action="yt-key-edit">Change API key</a>'
            : 'Search runs when you press Enter. Using the key built into Tunely (about 100 searches a day, shared). <a href="#" data-action="yt-key-edit">Use my own key</a>'}</p>`
        : youTubeSetup()}
        <div id="yt-results">${state.yt ? `<div class="section-head"><h2>${esc(state.yt.title)}</h2></div>${trackRows(state.yt.tracks) || emptyState('search', 'Nothing found')}` : ''}</div>`;
      if (!state.yt) state.visibleTracks = [];
      if (state.yt?.tracks.length) $('#yt-results .section-head').insertAdjacentHTML('beforeend', `<button class="big-play small" data-action="play-all" title="Play all">${icon('play')}</button>`);
      return;
    }

    if (v === 'radio') {
      const label = (RADIO_TAGS.find(([t]) => t === state.radioTag) || [, 'Stations'])[1];
      main.innerHTML = `
        ${viewTitle('Live Radio')}
        ${searchField('radio-input', 'Search stations, e.g. BBC, KISS FM, jazz', state.radioQuery || '')}
        <div class="chips">${RADIO_TAGS.map(([t, l]) => `<button class="chip${!state.radioQuery && t === state.radioTag ? ' active' : ''}" data-radio-tag="${esc(t)}">${esc(l)}</button>`).join('')}</div>
        <div class="section-head"><h2>${state.radioQuery ? `Stations matching “${esc(state.radioQuery)}”` : esc(label)}</h2></div>
        <div id="radio-list">${skCards(8)}</div>`;
      state.visibleTracks = [];
      try {
        const stations = await Sources.radioStations(state.radioQuery ? { name: state.radioQuery } : { tag: state.radioTag });
        if (stale()) return;
        $('#radio-list').outerHTML = stations.length ? cards(stations) : emptyState('radio', 'No stations found', 'Try a different name or genre.');
      } catch {
        if (stale()) return;
        $('#radio-list').outerHTML = emptyState('radio', "Couldn't reach the radio directory", 'Check your connection and try again.');
      }
      return;
    }

    if (v.startsWith('archive:')) {
      const id = v.slice('archive:'.length);
      const cover = `<img src="https://archive.org/services/img/${encodeURIComponent(id)}" alt="">`;
      main.innerHTML = listPage({ eyebrow: 'Recording', title: state.archiveTitle || 'Internet Archive', meta: 'Loading…', cover, rows: skRows(8) });
      state.visibleTracks = [];
      try {
        const item = await Sources.archiveItem(id);
        if (stale()) return;
        const total = fmtTotal(item.tracks);
        main.innerHTML = listPage({
          eyebrow: 'Recording · Internet Archive',
          title: item.title,
          meta: [item.creator ? `<b>${esc(item.creator)}</b>` : '', plural(item.tracks.length, 'track'), total].filter(Boolean).join(' · '),
          cover,
          rows: trackRows(item.tracks, { head: true }),
          emptyIcon: 'archive',
          emptyTitle: 'No playable files',
          emptyText: 'This recording has no MP3 files to stream.',
          actions: `<button class="btn ghost" data-view="search">${icon('chevron-left')}Back</button><a class="btn ghost" href="https://archive.org/details/${encodeURIComponent(id)}" target="_blank" rel="noopener">${icon('external')}archive.org</a>`,
        });
      } catch {
        if (stale()) return;
        main.innerHTML = viewTitle('Internet Archive') + emptyState('archive', "Couldn't load this recording", 'Check your connection and try again.');
      }
      return;
    }

    if (v === 'search') {
      const q = state.lastQuery || '';
      main.innerHTML = `
        ${viewTitle('Search')}
        ${searchField('search-input', 'What do you want to listen to?', q)}
        <div class="chips">${SEARCH_SOURCES.map(([k, l]) => `<button class="chip${state.searchSource === k ? ' active' : ''}" data-search-source="${k}">${l}</button>`).join('')}</div>
        <div id="search-results"></div>`;
      const input = $('#search-input');
      if (!isPhone()) input.focus();
      input.setSelectionRange(q.length, q.length);
      runSearch(q);
      return;
    }

    if (v === 'library') {
      main.innerHTML = `
        ${viewTitle('Your Library', `<button class="btn" data-action="new-playlist">${icon('plus')}New playlist</button>`)}
        <div class="grid">
          ${openCard('data-open="liked"', tile(LIKED_BG, 'heart-fill'), 'Liked Songs', `Playlist · ${plural(state.liked.length, 'song')}`)}
          ${openCard('data-open="local"', tile('linear-gradient(135deg,#2a8fbd,#174a66)', 'folder'), 'Local Files', plural(state.localTracks.length, 'song'))}
          ${state.playlists.map((p) => openCard(`data-open="playlist:${esc(p.id)}"`, playlistArt(p), p.name, `Playlist · ${plural(p.tracks.length, 'song')}`)).join('')}
        </div>`;
      state.visibleTracks = [];
      return;
    }

    if (v === 'liked') {
      const total = fmtTotal(state.liked);
      main.innerHTML = listPage({
        eyebrow: 'Playlist',
        title: 'Liked Songs',
        meta: [plural(state.liked.length, 'song'), total].filter(Boolean).join(' · '),
        cover: tile(LIKED_BG, 'heart-fill'),
        rows: trackRows(state.liked, { head: true }),
        emptyIcon: 'heart',
        emptyTitle: 'Songs you like will appear here',
        emptyText: 'Save songs by tapping the heart.',
      });
      return;
    }

    if (v === 'local') {
      main.innerHTML = listPage({
        eyebrow: 'On this device',
        title: 'Local Files',
        meta: plural(state.localTracks.length, 'song'),
        cover: tile('linear-gradient(135deg,#2a8fbd,#174a66)', 'folder'),
        rows: trackRows(state.localTracks, { head: true }),
        emptyIcon: 'folder',
        emptyTitle: 'Play music from your device',
        emptyText: 'Add MP3, M4A, WAV, FLAC or OGG files.',
        actions: `<button class="btn" data-action="add-files">${icon('plus')}Add files</button>`,
      });
      return;
    }

    if (v.startsWith('playlist:')) {
      const p = state.playlists.find((x) => 'playlist:' + x.id === v);
      if (!p) return setView('library');
      main.innerHTML = listPage({
        eyebrow: 'Playlist',
        title: p.name,
        meta: [plural(p.tracks.length, 'song'), fmtTotal(p.tracks)].filter(Boolean).join(' · '),
        cover: playlistArt(p),
        rows: trackRows(p.tracks, { removable: true, head: true }),
        emptyIcon: 'note',
        emptyTitle: 'Let’s find something for your playlist',
        emptyText: 'Tap ＋ next to any song to add it here.',
        actions: `<button class="icon-btn ghost-round" data-action="rename-playlist" title="Rename">${icon('edit')}</button><button class="icon-btn ghost-round" data-action="delete-playlist" title="Delete">${icon('trash')}</button>`,
      });
    }
  }

  function youTubeSetup(message = '') {
    return `
      <div class="setup">
        <h2>${YouTube.hasBuiltInKey ? 'Use your own YouTube key' : 'Turn on YouTube search'}</h2>
        ${message ? `<p class="notice">${esc(message)}</p>` : ''}
        <p class="muted">${YouTube.hasBuiltInKey
          ? 'Tunely has a key built in, shared by everyone who uses this app. If it runs out for the day, add your own free key from your Google account. Clear the box and save to go back to the built-in key.'
          : 'Links work without this. To search, YouTube needs a free API key from your Google account. No payment needed, one time only.'}</p>
        <ol class="steps">
          <li>Open <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">console.cloud.google.com</a> and create a project (any name).</li>
          <li>Open <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">YouTube Data API v3</a> and tap <b>Enable</b>.</li>
          <li>Go to <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Credentials</a> → <b>Create credentials</b> → <b>API key</b>. Recommended: edit the key and under <b>API restrictions</b> choose YouTube Data API v3.</li>
          <li>Copy the key and paste it here:</li>
        </ol>
        <div class="input-row">
          <input id="yt-key" class="search-box plain" placeholder="YouTube API key (starts with AIza…)" value="${esc(YouTube.ownKey())}" autocomplete="off" spellcheck="false">
          <button class="btn primary" data-action="yt-key-save">Save</button>
        </div>
      </div>`;
  }

  function showYouTubeResults(title, tracks) {
    state.yt = { title, tracks };
    if (state.view === 'youtube') render();
  }

  async function openYouTubeLink(text) {
    const link = YouTube.parseLink(text);
    if (!link) return toast("That doesn't look like a YouTube link");
    try {
      if (link.playlistId && !link.videoId) {
        if (!YouTube.apiKey()) {
          // Without a key the player itself plays the whole playlist in order.
          const t = { id: 'youtube-list:' + link.playlistId, playlistId: link.playlistId, title: 'YouTube playlist', artist: 'Plays in order', art: '', duration: 0, source: 'youtube' };
          showYouTubeResults('From your link', [t]);
          return playList([t], 0);
        }
        toast('Opening playlist…');
        const { title, tracks } = await YouTube.playlistTracks(link.playlistId);
        showYouTubeResults(title, tracks);
        return tracks.length ? playList(tracks, 0) : toast('This playlist has no playable songs');
      }
      let t = { id: 'youtube:' + link.videoId, videoId: link.videoId, title: 'YouTube video', artist: 'YouTube', art: `https://i.ytimg.com/vi/${link.videoId}/hqdefault.jpg`, duration: 0, source: 'youtube' };
      if (YouTube.apiKey()) t = (await YouTube.details([link.videoId]).catch(() => new Map())).get(link.videoId) || t;
      showYouTubeResults('From your link', [t]);
      playList([t], 0);
    } catch (err) {
      toast(err.message);
    }
  }

  async function runYouTubeSearch(q) {
    if (!q.trim()) return;
    state.ytQuery = q;
    const box = $('#yt-results');
    if (box) box.innerHTML = skRows(8);
    try {
      showYouTubeResults(`Results for “${q.trim()}”`, await YouTube.search(q.trim()));
    } catch (err) {
      const ownMissing = YouTube.hasBuiltInKey && !YouTube.ownKey();
      if ((err.code === 'BAD_KEY' || (err.code === 'QUOTA' && ownMissing)) && !$('#yt-key')) {
        $('.hint')?.insertAdjacentHTML('afterend', youTubeSetup(ownMissing ? `The built-in key isn't working right now: ${err.message}` : err.message));
      }
      if (box) box.innerHTML = emptyState('youtube', 'Search didn’t work', esc(err.message));
    }
  }

  function jamendoSetup(message = '') {
    return `
      <div class="setup">
        <h2>Connect Jamendo</h2>
        ${message ? `<p class="notice">${esc(message)}</p>` : ''}
        <p class="muted">Jamendo has 600,000+ full-length songs from independent artists, free and legal to stream. It needs a free Client ID, one time only. No payment or Premium.</p>
        <ol class="steps">
          <li>Open <a href="https://devportal.jamendo.com/" target="_blank" rel="noopener">devportal.jamendo.com</a> and sign up (free).</li>
          <li>Create a new app with any name (website can be <code>https://github.com</code>).</li>
          <li>Copy its <b>Client ID</b> and paste it here:</li>
        </ol>
        <div class="input-row">
          <input id="jamendo-id" class="search-box plain" placeholder="Jamendo Client ID" value="${esc(Sources.jamendoClientId())}" autocomplete="off" spellcheck="false">
          <button class="btn primary" data-action="jamendo-save">Save</button>
        </div>
      </div>`;
  }

  let searchTimer;
  let searchToken = 0;
  async function runSearch(q) {
    state.lastQuery = q;
    const box = $('#search-results');
    if (!box) return;
    const token = ++searchToken;
    const source = state.searchSource;
    state.visibleTracks = [];
    if (source === 'jamendo' && !Sources.jamendoClientId()) { box.innerHTML = jamendoSetup(); return; }
    const query = q.trim();
    const hint = { audius: 'Search for songs or artists', jamendo: 'Popular on Jamendo this week', archive: 'Most-played recordings on the Internet Archive' }[source];
    if (!query && source === 'audius') { box.innerHTML = emptyState('search', 'Find your next favourite song', 'Search Audius for songs and artists, or switch source above.'); return; }
    box.innerHTML = source === 'archive' ? skCards(6) : skRows(8);
    try {
      let html;
      if (source === 'archive') {
        const items = await Sources.archiveSearch(query, query ? {} : { collection: 'etree' });
        if (token !== searchToken) return;
        html = items.length ? `<div class="section-head"><h2>${query ? 'Recordings' : hint}</h2></div><div class="grid">${items.map((it) =>
          openCard(`data-open="archive:${esc(it.id)}" data-title="${esc(it.title)}"`, `<img src="${esc(it.art)}" alt="" loading="lazy">`, it.title, it.creator || 'Internet Archive')).join('')}</div>` : '';
      } else {
        const results = source === 'jamendo' ? await (query ? Sources.jamendoSearch(query) : Sources.jamendoPopular()) : await searchTracks(query);
        if (token !== searchToken) return;
        html = results.length ? `<div class="section-head"><h2>${query ? 'Songs' : hint}</h2></div>${trackRows(results)}` : '';
      }
      if (state.view !== 'search') return;
      box.innerHTML = html || emptyState('search', `No results for “${query}”`, 'Check the spelling or try another source.');
    } catch (err) {
      if (token !== searchToken) return;
      box.innerHTML = err.code === 'JAMENDO_KEY' ? jamendoSetup(err.message) : emptyState('search', `Couldn't reach ${SEARCH_SOURCES.find(([k]) => k === source)[1]}`, 'Check your connection and try again.');
    }
  }

  function renderQueue() {
    const panel = $('#queue-panel');
    if (panel.classList.contains('hidden')) return;
    const list = $('#queue-list');
    if (!state.queue.length) { list.innerHTML = emptyState('queue', 'Your queue is empty', 'Play something to see what’s next.'); return; }
    const item = (t, i) => `
      <button class="queue-item${i === state.index ? ' current' : ''}" data-qi="${i}">
        ${artThumb(t, 'q-thumb')}
        <div class="t-text"><div class="t-title">${esc(t.title)}</div><div class="t-artist">${esc(t.artist)}</div></div>
      </button>`;
    const upcoming = state.queue.map((t, i) => [t, i]).slice(state.index + 1);
    list.innerHTML = `
      <div class="q-label">Now playing</div>${current() ? item(current(), state.index) : ''}
      ${upcoming.length ? `<div class="q-label">Next up</div>${upcoming.map(([t, i]) => item(t, i)).join('')}` : ''}`;
  }

  // ---------- playlists ----------
  function createPlaylist(withTrack) {
    const name = prompt('Playlist name', `My Playlist #${state.playlists.length + 1}`);
    if (!name || !name.trim()) return null;
    const p = { id: Date.now().toString(36), name: name.trim(), tracks: withTrack ? [withTrack] : [] };
    state.playlists.push(p);
    save();
    renderPlaylistLinks();
    toast(withTrack ? `Added to ${p.name}` : `Created ${p.name}`);
    return p;
  }

  function renderPlaylistLinks() {
    $('#playlist-list').innerHTML = state.playlists.map((p) => `
      <button class="playlist-link${state.view === 'playlist:' + p.id ? ' active' : ''}" data-view="playlist:${esc(p.id)}">
        <span class="mini-art">${playlistArt(p)}</span>
        <span class="pl-text"><span class="pl-name">${esc(p.name)}</span><span class="pl-sub">Playlist · ${plural(p.tracks.length, 'song')}</span></span>
      </button>`).join('');
    $('#liked-count').textContent = `Playlist · ${plural(state.liked.length, 'song')}`;
  }

  function showAddMenu(track, anchor) {
    closeMenu();
    if (track.source === 'local') { toast("Local files can't be added to playlists"); return; }
    const menu = document.createElement('div');
    menu.id = 'add-menu';
    menu.className = 'menu';
    menu.innerHTML = `<div class="menu-label">Add to playlist</div><button class="menu-item" data-pl="__new">${icon('plus')}New playlist</button>` +
      state.playlists.map((p) => `<button class="menu-item" data-pl="${esc(p.id)}">${icon('note')}${esc(p.name)}</button>`).join('');
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.style.left = Math.max(8, r.right - menu.offsetWidth) + 'px';
    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pl]');
      if (!btn) return;
      closeMenu();
      if (btn.dataset.pl === '__new') { createPlaylist(track); return; }
      const p = state.playlists.find((x) => x.id === btn.dataset.pl);
      if (p.tracks.some((x) => x.id === track.id)) { toast(`Already in ${p.name}`); return; }
      p.tracks.push(track);
      save();
      renderPlaylistLinks();
      toast(`Added to ${p.name}`);
    });
  }
  const closeMenu = () => $('#add-menu')?.remove();

  // ---------- local files ----------
  function addLocalFiles(files) {
    const added = [...files].filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i.test(f.name)).map((f) => {
      const track = {
        id: 'local:' + f.name + ':' + f.size,
        title: f.name.replace(/\.[^.]+$/, ''),
        artist: 'Local file',
        art: '',
        duration: 0,
        source: 'local',
        src: URL.createObjectURL(f),
      };
      const probe = new Audio();
      probe.preload = 'metadata';
      probe.src = track.src;
      probe.onloadedmetadata = () => { track.duration = probe.duration; if (state.view === 'local') render(); };
      return track;
    }).filter((t) => !state.localTracks.some((x) => x.id === t.id));
    state.localTracks.push(...added);
    toast(`Added ${plural(added.length, 'file')}`);
    setView('local');
  }

  // ---------- full-screen player (phones) ----------
  const fullplayer = $('#fullplayer');
  function openFull() {
    if (!isPhone() || !current()) return;
    body.classList.add('np-open');
    fullplayer.setAttribute('aria-hidden', 'false');
    placeYouTube();
  }
  function closeFull() {
    body.classList.remove('np-open');
    fullplayer.setAttribute('aria-hidden', 'true');
    fullplayer.style.transform = '';
    placeYouTube();
  }
  $('.player').addEventListener('click', (e) => {
    if (isPhone() && !e.target.closest('button, input')) openFull();
  });
  $('#fp-close').addEventListener('click', closeFull);
  // Swipe the full player down to close it.
  let dragY = null;
  fullplayer.addEventListener('touchstart', (e) => { if (!e.target.closest('input, .fp-controls')) dragY = e.touches[0].clientY; }, { passive: true });
  fullplayer.addEventListener('touchmove', (e) => {
    if (dragY == null) return;
    const dy = Math.max(0, e.touches[0].clientY - dragY);
    fullplayer.style.transition = 'none';
    fullplayer.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  fullplayer.addEventListener('touchend', (e) => {
    if (dragY == null) return;
    const dy = e.changedTouches[0].clientY - dragY;
    dragY = null;
    fullplayer.style.transition = '';
    if (dy > 120) closeFull(); else fullplayer.style.transform = '';
  });
  window.addEventListener('resize', () => { if (!isPhone()) closeFull(); else placeYouTube(); });

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#add-menu') && !e.target.closest('[data-action="add"]')) closeMenu();

    // Buttons in the full-screen player press the matching main-player button.
    const proxy = e.target.closest('[data-proxy]');
    if (proxy) { $('#' + proxy.dataset.proxy).click(); return; }

    const nav = e.target.closest('[data-view]');
    if (nav) { setView(nav.dataset.view); renderPlaylistLinks(); return; }

    const open = e.target.closest('[data-open]');
    if (open) {
      if (open.dataset.title) state.archiveTitle = open.dataset.title;
      if (open.dataset.source) { state.searchSource = open.dataset.source; store.set('searchSource', state.searchSource); }
      setView(open.dataset.open);
      renderPlaylistLinks();
      return;
    }

    const link = e.target.closest('a[target=_blank]');
    if (link && window.Capacitor?.isNativePlatform?.()) { e.preventDefault(); location.href = link.href; return; }

    const radioTag = e.target.closest('[data-radio-tag]');
    if (radioTag) { state.radioTag = radioTag.dataset.radioTag; state.radioQuery = ''; render(); return; }

    const searchSource = e.target.closest('[data-search-source]');
    if (searchSource) {
      state.searchSource = searchSource.dataset.searchSource;
      store.set('searchSource', state.searchSource);
      $$('[data-search-source]').forEach((b) => b.classList.toggle('active', b === searchSource));
      runSearch($('#search-input')?.value || '');
      return;
    }

    const genre = e.target.closest('[data-genre]');
    if (genre) { state.genre = genre.dataset.genre; render(); return; }

    const qi = e.target.closest('[data-qi]');
    if (qi) { state.index = +qi.dataset.qi; loadAndPlay(); return; }

    const action = e.target.closest('[data-action]');
    const row = e.target.closest('.track, .card[data-index]');
    const track = row ? state.visibleTracks[row.dataset.index] : null;

    if (action) {
      const a = action.dataset.action;
      if (a === 'like') return toggleLike(track);
      if (a === 'add') return showAddMenu(track, action);
      if (a === 'play-all') return playList(state.visibleTracks, 0);
      if (a === 'add-files') return $('#file-input').click();
      if (a === 'new-playlist') return $('#new-playlist').click();
      if (a === 'yt-open') { e.preventDefault(); return openYouTubeLink($('#yt-link').value); }
      if (a === 'yt-search') return runYouTubeSearch($('#yt-search').value);
      if (a === 'yt-key-edit') {
        e.preventDefault();
        if (!$('#yt-key')) $('.hint').insertAdjacentHTML('afterend', youTubeSetup());
        return;
      }
      if (a === 'yt-key-save') {
        const key = $('#yt-key').value.trim();
        if (!key && YouTube.hasBuiltInKey) { YouTube.setApiKey(''); toast('Using the built-in key'); return render(); }
        if (!key) return toast('Paste your API key first');
        const old = YouTube.ownKey();
        YouTube.setApiKey(key);
        // Check the key with a cheap request (1 unit) before relying on it.
        return YouTube.details(['dQw4w9WgXcQ']).then(() => { toast('YouTube search is on'); render(); }).catch((err) => {
          if (err.code !== 'QUOTA' && err.code !== 'NETWORK' && err.code !== 'API') YouTube.setApiKey(old);
          const setup = $('#yt-key')?.closest('.setup');
          if (setup) setup.outerHTML = youTubeSetup(err.message);
        });
      }
      if (a === 'jamendo-save') {
        const id = $('#jamendo-id').value.trim();
        if (!id) return toast('Paste your Jamendo Client ID first');
        Sources.setJamendoClientId(id);
        toast('Jamendo saved');
        return runSearch($('#search-input')?.value || '');
      }
      if (a === 'remove' || a === 'rename-playlist' || a === 'delete-playlist') {
        const p = state.playlists.find((x) => 'playlist:' + x.id === state.view);
        if (!p) return;
        if (a === 'remove') {
          p.tracks.splice(+row.dataset.index, 1);
        } else if (a === 'rename-playlist') {
          const name = prompt('Rename playlist', p.name);
          if (!name || !name.trim()) return;
          p.name = name.trim();
        } else {
          if (!confirm(`Delete “${p.name}”?`)) return;
          state.playlists = state.playlists.filter((x) => x !== p);
          save();
          renderPlaylistLinks();
          return setView('library');
        }
        save();
        renderPlaylistLinks();
        return render();
      }
    }

    if (row && track) playList(state.visibleTracks, +row.dataset.index);
  });

  main.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'yt-search') return runYouTubeSearch(e.target.value);
    if (e.key === 'Enter' && e.target.id === 'yt-link') return openYouTubeLink(e.target.value);
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card')) { e.preventDefault(); e.target.click(); }
  });

  main.addEventListener('input', (e) => {
    if (e.target.id === 'radio-input') {
      clearTimeout(searchTimer);
      const q = e.target.value.trim();
      searchTimer = setTimeout(() => {
        state.radioQuery = q;
        render().then(() => { const el = $('#radio-input'); if (el) { el.focus(); el.setSelectionRange(q.length, q.length); } });
      }, 450);
      return;
    }
    if (e.target.id !== 'search-input') return;
    clearTimeout(searchTimer);
    const q = e.target.value;
    searchTimer = setTimeout(() => runSearch(q), 350);
  });

  $('#new-playlist').addEventListener('click', () => {
    const p = createPlaylist();
    if (p) { setView('playlist:' + p.id); renderPlaylistLinks(); }
  });
  $('#file-input').addEventListener('change', (e) => { addLocalFiles(e.target.files); e.target.value = ''; });

  $('#play').addEventListener('click', togglePlay);
  $('#next').addEventListener('click', () => next());
  $('#prev').addEventListener('click', prev);
  $('#np-like').addEventListener('click', () => toggleLike(current()));

  $('#shuffle').addEventListener('click', () => {
    state.shuffle = !state.shuffle;
    if (state.shuffle && state.queue.length) shuffleQueueKeepingCurrent();
    syncModeButtons();
    save();
    renderQueue();
    toast(state.shuffle ? 'Shuffle on' : 'Shuffle off');
  });
  $('#repeat').addEventListener('click', () => {
    state.repeat = { off: 'all', all: 'one', one: 'off' }[state.repeat];
    syncModeButtons();
    save();
    toast({ off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' }[state.repeat]);
  });
  function syncModeButtons() {
    $$('.js-shuffle').forEach((b) => b.classList.toggle('on', state.shuffle));
    $$('.js-repeat').forEach((b) => {
      b.classList.toggle('on', state.repeat !== 'off');
      setIcon(b, state.repeat === 'one' ? 'repeat-one' : 'repeat');
    });
  }

  $('#queue-btn').addEventListener('click', () => {
    $('#queue-panel').classList.toggle('hidden');
    $('#queue-btn').classList.toggle('on');
    renderQueue();
  });
  $('#close-queue').addEventListener('click', () => {
    $('#queue-panel').classList.add('hidden');
    $('#queue-btn').classList.remove('on');
  });

  // seek & volume
  let seeking = false;
  const curDuration = () => (yt.active ? YouTube.player?.getDuration?.() || 0 : audio.duration || 0);
  $$('.js-seek').forEach((seek) => {
    seek.addEventListener('input', () => {
      seeking = true;
      paint(seek);
      $$('.js-cur').forEach((el) => { el.textContent = fmt((seek.value / 1000) * curDuration()); });
    });
    seek.addEventListener('change', () => {
      const d = curDuration();
      if (yt.active) YouTube.player?.seekTo((seek.value / 1000) * d, true);
      else if (isFinite(d)) audio.currentTime = (seek.value / 1000) * d;
      seeking = false;
    });
  });

  const volume = $('#volume');
  audio.volume = store.get('volume', 0.8);
  volume.value = audio.volume * 100;
  paint(volume);
  volume.addEventListener('input', () => {
    audio.volume = volume.value / 100;
    audio.muted = false;
    paint(volume);
    store.set('volume', audio.volume);
    YouTube.player?.setVolume?.(Number(volume.value));
    YouTube.player?.unMute?.();
  });
  $('#mute').addEventListener('click', () => {
    audio.muted = !audio.muted;
    if (audio.muted) YouTube.player?.mute?.(); else YouTube.player?.unMute?.();
  });
  audio.addEventListener('volumechange', () => {
    const off = audio.muted || audio.volume === 0;
    setIcon($('#mute'), off ? 'volume-mute' : 'volume');
    $('#mute').title = off ? 'Unmute' : 'Mute';
  });

  audio.addEventListener('timeupdate', () => { if (!yt.active) showProgress(audio.currentTime, audio.duration); });
  audio.addEventListener('loadedmetadata', () => { if (!yt.active) showProgress(audio.currentTime, audio.duration); });
  audio.addEventListener('play', () => setPlayButton(true));
  audio.addEventListener('pause', () => { if (!yt.active) setPlayButton(false); });
  audio.addEventListener('ended', () => next(true));
  let errorStreak = 0;
  audio.addEventListener('playing', () => { errorStreak = 0; });
  audio.addEventListener('error', () => {
    if (!audio.getAttribute('src')) return;
    if (++errorStreak >= Math.min(5, state.queue.length)) { toast("Couldn't play these tracks"); return; }
    toast(current()?.live ? 'Station is off the air, trying the next one…' : 'Track unavailable, skipping…');
    setTimeout(() => next(true), 800);
  });

  // Cover art and station logos are often missing: fall back to the placeholder instead of a broken image.
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG') return;
    if (img.id === 'np-art' || img.id === 'fp-art') img.removeAttribute('src');
    else if (img.closest('.t-art, .q-thumb')) img.replaceWith(document.createRange().createContextualFragment(icon('note')));
    else if (img.closest('.mosaic')) img.style.visibility = 'hidden';
    else if (img.closest('.card-art, .cover, .mini-art, .q-art')) {
      const live = img.closest('.card-art')?.classList.contains('contain');
      const label = img.closest('.card')?.querySelector('.card-title')?.textContent || '';
      img.replaceWith(document.createRange().createContextualFragment(`<div class="ph" style="background:${tint(label, 26)}">${icon(live ? 'radio' : 'note')}</div>`));
    }
  }, true);

  // keyboard shortcuts (ignored while typing)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeMenu(); closeFull(); return; }
    if (e.target.matches('input[type=search], input[type=text], input[type=url], textarea')) return;
    if (e.code === 'Space' && !e.target.matches('button, .card')) { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight' && e.shiftKey) next();
    else if (e.key === 'ArrowLeft' && e.shiftKey) prev();
  });

  // lock-screen / headphone controls
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', () => (yt.active ? YouTube.player?.playVideo() : audio.play()));
    navigator.mediaSession.setActionHandler('pause', () => (yt.active ? YouTube.player?.pauseVideo() : audio.pause()));
    navigator.mediaSession.setActionHandler('nexttrack', () => next());
    navigator.mediaSession.setActionHandler('previoustrack', prev);
  }

  // Android back button (only inside the app): close overlays, go back to Home, then send the app
  // to the background instead of closing it so the music keeps playing.
  const nativeApp = window.Capacitor?.Plugins?.App;
  if (nativeApp) {
    nativeApp.addListener('backButton', () => {
      if ($('#add-menu')) closeMenu();
      else if (!$('#queue-panel').classList.contains('hidden')) $('#close-queue').click();
      else if (body.classList.contains('np-open')) closeFull();
      else if (state.view.startsWith('archive:')) setView('search');
      else if (yt.active && state.view === 'home') stopYouTube(); // YouTube can't keep playing hidden
      else if (state.view !== 'home') { setView('home'); renderPlaylistLinks(); }
      else nativeApp.minimizeApp();
    });
  }

  // ---------- start ----------
  syncModeButtons();
  renderPlaylistLinks();
  $$('.js-seek').forEach(paint);
  setView('home');
})();
