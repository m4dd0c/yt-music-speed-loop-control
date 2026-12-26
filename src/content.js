// YouTube Music plays through an ordinary <video> in the page, so this runs as a normal
// isolated content script and only touches the DOM.
(() => {
  'use strict';

  const MIN_SPEED = 0.25;
  const MAX_SPEED = 3;
  const PRESETS = [0.5, 0.75, 1, 1.5, 2];
  const RAMP_STEPS = [0.05, 0.1, 0.25]; // speed added per loop in progressive mode
  const RAMP_TARGETS = [1, 1.25, 1.5, 2, 3];
  const STEP = 0.05;
  const MIN_LOOP = 0.5; // seconds
  const PITCH_KEY = 'ytpc-preserve-pitch';

  const state = {
    speed: 1, // 1 means "leave the site's own rate alone" (podcasts have their own control)
    preservePitch: localStorage.getItem(PITCH_KEY) !== 'false',
    a: null, // { time: seconds, label: position text }
    b: null,
    track: '',
    ad: false,
    startAtA: false, // loop was set before any audio had played
    progressive: false,
    step: 0.05,
    target: 1,
  };

  // ---------------------------------------------------------------- media

  const $ = (selector) => document.querySelector(selector);
  const $bar = (selector) => $(`ytmusic-player-bar ${selector}`);

  // Only the player's own video: other <video> elements on the page are previews.
  const media = () => $('#movie_player video');
  // Ads play in the same <video>.
  const isAd = () => !!$('#movie_player.ad-showing, #movie_player.ad-interrupting');
  const isStarted = (el) => !!el && el.played.length > 0;

  const siteRate = new WeakMap(); // the rate to hand back when the speed returns to 1×

  function applyRate() {
    const el = media();
    if (!el) return;
    if (el.preservesPitch !== state.preservePitch) el.preservesPitch = state.preservePitch;
    if (state.speed !== 1 && !isAd()) {
      if (!siteRate.has(el)) siteRate.set(el, el.playbackRate);
      if (el.playbackRate !== state.speed) el.playbackRate = state.speed;
    } else if (siteRate.has(el)) {
      el.playbackRate = isAd() ? 1 : siteRate.get(el);
      siteRate.delete(el);
    }
  }

  // ---------------------------------------------------------------- state changes

  function setSpeed(value) {
    const snapped = Math.round(value / STEP) * STEP;
    state.speed = Number(Math.min(MAX_SPEED, Math.max(MIN_SPEED, snapped)).toFixed(2));
    applyRate();
    render();
  }

  function setPreservePitch(on) {
    state.preservePitch = on;
    localStorage.setItem(PITCH_KEY, String(on));
    applyRate();
    render();
  }

  function seconds(text) {
    const parts = (text || '').trim().split(':').map(Number);
    return text?.trim() && !parts.some(Number.isNaN)
      ? parts.reduce((total, n) => total * 60 + n, 0)
      : NaN;
  }

  function formatTime(total) {
    const s = Math.max(0, Math.floor(total));
    const minutes = Math.floor(s / 60) % 60;
    const tail = `${String(s % 60).padStart(2, '0')}`;
    return s < 3600 ? `${minutes}:${tail}` : `${Math.floor(s / 3600)}:${String(minutes).padStart(2, '0')}:${tail}`;
  }

  // The player bar shows both as one text: "0:12 / 3:45".
  const shownTimes = () => ($bar('.time-info')?.textContent || '').split('/').map(seconds);

  function duration() {
    const length = media()?.duration;
    return Number.isFinite(length) && length > 0 ? length : shownTimes()[1] ?? NaN;
  }

  // Before the first play the video may not be positioned yet, so use the shown time.
  function mark() {
    if (isAd()) return null;
    const el = media();
    const time = isStarted(el) ? el.currentTime : shownTimes()[0];
    return Number.isFinite(time) ? { time, label: formatTime(time) } : null;
  }

  // Latest usable B: reaching the very end would skip to the next song.
  function latestB() {
    const total = duration();
    return Number.isFinite(total) ? total - 1 : Infinity;
  }

  function setA() {
    const point = mark();
    if (!point) return;
    state.a = point;
    if (state.b && state.b.time - state.a.time < MIN_LOOP) {
      state.b = null;
    }
    render();
  }

  function setB() {
    const point = state.a && mark();
    if (!point) return;
    if (latestB() < point.time) {
      point.time = latestB();
      point.label = formatTime(point.time);
    }
    if (point.time - state.a.time < MIN_LOOP) return;
    state.b = point;
    if (isStarted(media())) seek(state.a.time);
    else state.startAtA = true;
    render();
  }

  function clearLoop() {
    state.a = state.b = null;
    state.startAtA = false;
    render();
  }

  function seek(time) {
    const el = media();
    if (el) el.currentTime = time;
  }

  // Progressive mode: each repeat is a step faster, up to the target.
  function speedUp() {
    if (!state.progressive || state.speed >= state.target) return;
    setSpeed(Math.min(state.target, state.speed + state.step));
  }

  // A new song starts at normal speed with no loop. Songs are told apart by title and
  // artist, so switching between the Song and Video versions is not a change.
  function checkTrack() {
    const title = $bar('.title')?.textContent.trim();
    const artist = $bar('.byline')?.textContent.split('•')[0].trim();
    if (!title || !artist) return;
    const key = `${title}\n${artist}`;
    if (key === state.track) return;
    const changed = state.track !== '';
    state.track = key;
    if (changed) {
      clearLoop();
      setSpeed(1);
    }
  }

  // ---------------------------------------------------------------- UI

  // The site enforces Trusted Types, so elements are built node by node, not from HTML.
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    el.append(...children);
    return el;
  }

  function s(tag, attrs, ...children) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    el.append(...children);
    return el;
  }

  const icon = (attrs, ...shapes) =>
    s('svg', { viewBox: '0 0 16 16', width: 22, height: 22, 'aria-hidden': 'true', ...attrs }, ...shapes);
  const line = (...shapes) =>
    icon({ fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, ...shapes);
  const letter = (char) =>
    icon({ fill: 'currentColor' }, s('text', { x: 8, y: 12.5, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700 }, char));

  const settingsIcon = () => line(
    s('path', { d: 'M2 11.5a6 6 0 1 1 12 0' }),
    s('path', { d: 'M8 11.5 11 7.5' }),
    s('circle', { cx: 8, cy: 11.5, r: 1 }),
  );
  const clearIcon = () => line(s('path', { d: 'm4 4 8 8m0-8-8 8' }));

  function button(id, graphic, onClick) {
    const el = h('button', { type: 'button', id, class: 'ytpc-button' }, graphic);
    el.addEventListener('click', onClick);
    return el;
  }

  const group = (...children) => h('div', { class: 'ytpc-group' }, ...children);

  const chips = (name, values, text) =>
    h('div', { class: 'ytpc-presets', role: 'group', 'aria-label': name },
      ...values.map((v) => h('button', { type: 'button', class: 'ytpc-chip', [`data-${name}`]: v }, text(v))));

  const caption = (text, attrs = {}) => h('div', { class: 'ytpc-caption', ...attrs }, text);
  const toggle = (id) => h('input', { id, class: 'ytpc-switch', type: 'checkbox', role: 'switch' });
  const stepButton = (step, label, text) =>
    h('button', { type: 'button', class: 'ytpc-step', 'data-step': step, 'aria-label': label }, text);

  const TIP = 'For practising with an A-B loop: every time the section repeats, it plays a little faster, until it reaches your target speed. Start slow and build up to full speed. It only works while an A-B loop is active: set A and B first, then switch it on. Clearing the loop turns it off.';

  const menuContents = () => [
    h('div', { class: 'ytpc-row' }, h('span', {}, 'Playback speed'), h('output', { id: 'ytpc-speed-value' })),
    h('div', { class: 'ytpc-row' },
      stepButton(-1, 'Decrease speed', '−'),
      h('input', { id: 'ytpc-speed', type: 'range', min: MIN_SPEED, max: MAX_SPEED, step: STEP, 'aria-label': 'Playback speed' }),
      stepButton(1, 'Increase speed', '+')),
    chips('speed', PRESETS, (v) => `${v}×`),
    h('label', { class: 'ytpc-row' }, h('span', {}, 'Preserve pitch'), toggle('ytpc-pitch')),
    h('div', { class: 'ytpc-row ytpc-section' },
      h('span', { class: 'ytpc-title' },
        h('label', { for: 'ytpc-progressive' }, 'Progressive Mode'),
        h('button', { type: 'button', id: 'ytpc-info', 'aria-label': 'About Progressive Mode', 'aria-describedby': 'ytpc-tip', 'aria-expanded': 'false' }, 'i')),
      toggle('ytpc-progressive'),
      h('div', { id: 'ytpc-tip', role: 'tooltip' }, TIP)),
    caption('Set A and B to use this.', { id: 'ytpc-hint' }),
    h('div', { id: 'ytpc-ramp' },
      caption('Faster each loop by'),
      chips('step', RAMP_STEPS, (v) => `+${v}×`),
      caption('Until'),
      chips('target', RAMP_TARGETS, (v) => `${v}×`),
      caption('', { id: 'ytpc-status', 'aria-live': 'polite' })),
  ];

  const ui = {};

  function build() {
    ui.clear = button('ytpc-clear', clearIcon(), clearLoop);
    ui.a = button('ytpc-a', letter('A'), setA);
    ui.b = button('ytpc-b', letter('B'), setB);
    ui.settings = button('ytpc-settings', settingsIcon(), () => toggleMenu());
    ui.left = group(ui.a);
    ui.right = group(ui.b, ui.clear);
    // Clicks on the player bar open the player page, and keys are site shortcuts.
    for (const el of [ui.left, ui.right, ui.settings]) keepEvents(el);

    ui.menu = document.createElement('div');
    ui.menu.id = 'ytpc-menu';
    ui.menu.hidden = true;
    ui.menu.setAttribute('role', 'dialog');
    ui.menu.setAttribute('aria-label', 'Playback settings');
    ui.menu.append(...menuContents());

    ui.value = ui.menu.querySelector('#ytpc-speed-value');
    ui.slider = ui.menu.querySelector('#ytpc-speed');
    ui.pitch = ui.menu.querySelector('#ytpc-pitch');
    ui.chips = ui.menu.querySelectorAll('.ytpc-chip');
    ui.progressive = ui.menu.querySelector('#ytpc-progressive');
    ui.info = ui.menu.querySelector('#ytpc-info');
    ui.ramp = ui.menu.querySelector('#ytpc-ramp');
    ui.status = ui.menu.querySelector('#ytpc-status');
    ui.hint = ui.menu.querySelector('#ytpc-hint');
    ui.slider.addEventListener('input', () => setSpeed(Number(ui.slider.value)));
    ui.pitch.addEventListener('change', () => setPreservePitch(ui.pitch.checked));
    for (const chip of ui.chips) {
      chip.addEventListener('click', () => {
        const [[name, value]] = Object.entries(chip.dataset);
        if (name === 'speed') return setSpeed(Number(value));
        state[name] = Number(value);
        render();
      });
    }
    ui.progressive.addEventListener('change', () => {
      state.progressive = ui.progressive.checked;
      render();
    });
    // Hover and focus show the tip through CSS; a click pins it for touch screens.
    ui.info.addEventListener('click', () => {
      const open = ui.info.getAttribute('aria-expanded') !== 'true';
      ui.info.setAttribute('aria-expanded', String(open));
    });
    for (const step of ui.menu.querySelectorAll('.ytpc-step')) {
      step.addEventListener('click', () => setSpeed(state.speed + Number(step.dataset.step) * STEP));
    }

    keepEvents(ui.menu);
    document.addEventListener('pointerdown', (event) => {
      if (!ui.menu.contains(event.target) && !ui.settings.contains(event.target)) toggleMenu(false);
    }, true);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') toggleMenu(false);
    }, true);
    window.addEventListener('resize', () => {
      toggleMenu(false);
      render();
    });
    // Media events do not bubble, but they can be captured.
    document.addEventListener('ratechange', applyRate, true);
    document.addEventListener('durationchange', () => render(), true);
    buildTimeline();
    render();
  }

  function keepEvents(el) {
    el.addEventListener('click', (event) => event.stopPropagation());
    el.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') event.stopPropagation();
    });
  }

  // A and B flags plus the looped section, drawn over the progress bar.
  function buildTimeline() {
    const part = (className) => {
      const el = document.createElement('div');
      el.className = className;
      return el;
    };
    ui.range = part('ytpc-range');
    ui.flagA = part('ytpc-flag ytpc-flag-a');
    ui.flagB = part('ytpc-flag ytpc-flag-b');
    ui.timeline = part('ytpc-timeline');
    ui.timeline.setAttribute('aria-hidden', 'true');
    ui.timeline.append(ui.range, ui.flagA, ui.flagB);
  }

  function renderTimeline() {
    const total = duration();
    const width = ui.timeline.clientWidth;
    let taken = 0; // right edge of the A flag, in pixels
    // The bar spans the whole window, so a flag near either end is nudged back inside
    // while its stem stays on the exact point.
    const place = (el, point, name) => {
      el.hidden = !point || state.ad || !(total > 0);
      if (el.hidden) return null;
      const at = Math.min(1, point.time / total);
      el.textContent = `${name} ${point.label}`;
      const x = at * width;
      const own = el.offsetWidth;
      let left = name === 'A' ? x - own : Math.max(x, taken);
      left = Math.max(0, Math.min(left, width - own));
      if (name === 'A') taken = left + own;
      el.style.left = `${left}px`;
      el.style.setProperty('--ytpc-stem', `${Math.min(own - 2, Math.max(0, x - left - (name === 'A' ? 2 : 0)))}px`);
      return at;
    };
    const a = place(ui.flagA, state.a, 'A');
    const b = place(ui.flagB, state.b, 'B');
    ui.range.hidden = a === null || b === null;
    if (!ui.range.hidden) {
      ui.range.style.left = `${a * 100}%`;
      ui.range.style.width = `${Math.max(0, b - a) * 100}%`;
    }
    ui.timeline.classList.toggle('ytpc-looping', !!state.b);
  }

  function toggleMenu(open = ui.menu.hidden) {
    ui.menu.hidden = !open;
    if (!open) ui.info.setAttribute('aria-expanded', 'false');
    if (open) {
      const rect = ui.settings.getBoundingClientRect();
      ui.menu.style.bottom = `${window.innerHeight - rect.top + 12}px`;
      ui.menu.style.right = `${Math.max(8, window.innerWidth - rect.right - 100)}px`;
    }
    render();
  }

  // The site redraws its player bar, so this re-attaches whatever got dropped.
  function mount() {
    const buttons = $bar('.left-controls-buttons');
    const next = $bar('.next-button');
    const right = $bar('.right-controls-buttons');
    if (buttons && !ui.left.isConnected) buttons.prepend(ui.left);
    if (next && !ui.right.isConnected) next.after(ui.right);
    // Lyrics is a tab on YouTube Music, so settings sits with repeat and shuffle.
    if (right && !ui.settings.isConnected) right.insertBefore(ui.settings, right.querySelector('.repeat'));
    if (!ui.menu.isConnected) document.body.append(ui.menu);
    const slider = $bar('#progress-bar #sliderContainer');
    if (slider && ui.timeline.parentElement !== slider) {
      slider.append(ui.timeline);
      renderTimeline();
    }
  }

  function describe(el, label, { on = false, disabled = false } = {}) {
    el.title = label;
    el.setAttribute('aria-label', label);
    el.classList.toggle('ytpc-on', on);
    el.disabled = disabled;
  }

  function render() {
    if (!ui.menu) return;
    const { a, b, speed } = state;
    if (!b) state.progressive = false; // it only exists on top of an A-B loop
    describe(ui.a, a ? `Loop start: ${a.label} (click to move)` : 'Set loop start (A)', { on: !!a, disabled: state.ad });
    describe(ui.b, b ? `Loop end: ${b.label} (click to move)` : 'Set loop end (B)', { on: !!b, disabled: !a || state.ad });
    describe(ui.clear, 'Clear A and B', { disabled: !a });
    describe(ui.settings, 'Playback settings', { on: speed !== 1 || !ui.menu.hidden });
    ui.settings.setAttribute('aria-expanded', String(!ui.menu.hidden));
    ui.value.textContent = `${speed.toFixed(2)}×`;
    ui.slider.value = String(speed);
    ui.pitch.checked = state.preservePitch;
    for (const chip of ui.chips) {
      const [[name, value]] = Object.entries(chip.dataset);
      chip.setAttribute('aria-pressed', String(Number(value) === state[name]));
    }
    ui.progressive.checked = state.progressive;
    ui.progressive.disabled = !b;
    ui.ramp.hidden = !state.progressive;
    ui.hint.hidden = !!b;
    ui.status.textContent =
      speed >= state.target ? 'At the target. Lower the speed or raise the target.'
      : `Speeding up to ${state.target}× as it loops.`;
    renderTimeline();
  }

  // ---------------------------------------------------------------- clock

  // timeupdate only fires ~4 times a second, too coarse for a tight loop.
  function tick() {
    if (!ui.menu) build();
    mount();
    const ad = isAd();
    if (ad !== state.ad) {
      state.ad = ad;
      render();
    }
    applyRate(); // loading a new source resets the rate
    if (ad) return; // the loop waits, and an ad is not a new song
    checkTrack();
    const el = media();
    if (!state.b || !isStarted(el) || el.seeking) return;
    // The Song and Video versions can differ in length.
    const end = Math.min(state.b.time, latestB());
    if (end - state.a.time < MIN_LOOP) return clearLoop();
    if (state.startAtA) {
      if (el.paused) return;
      state.startAtA = false;
      seek(state.a.time);
    } else if (el.currentTime >= end) {
      // Only count a repeat that was played through, not a manual seek past B.
      if (el.currentTime - end < 1.5) speedUp();
      seek(state.a.time);
    }
  }

  setInterval(tick, 30);
})();
