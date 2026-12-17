/* Phonon Test Bench — front-end logic (vanilla JS, no dependencies) */
(() => {
  'use strict';

  const STORAGE_KEY = 'phonon-bench-v1';
  const MAX_TEXT = 3000;
  const DEFAULT_SEED = '4242424242424242';
  const DEFAULT_TEMPERATURE = 0.3;
  const DEFAULTS = {
    duration_delta: 0,
    temperature: DEFAULT_TEMPERATURE,
    seed: DEFAULT_SEED,
    cfg_coef: '',
    threads: '',
    rewrites: 'default',
  };

  const LANG_INFO = {
    en: { name: 'English', chip: 'EN', model: 'phonon-40m-en' },
    hi: { name: 'Hindi', chip: 'HI', model: 'phonon-40m-hi' },
  };

  const SAMPLES = {
    en: [
      { label: 'Hello', text: 'Hello from Phonon. This is a quick test of the English voice.' },
      { label: 'Numbers & money', text: 'Your order total is $1,234.56, placed on 18 December 2026 at 4:30 PM. Delivery is expected in 3 to 5 working days.' },
      { label: 'Dates & symbols', text: 'The meeting is on 21/12/2026 at 09:15. Please bring 2 litres of water, a 20% deposit, and call +91 98765 43210 if anything changes.' },
      { label: 'Dramatic', text: 'Wait — you built a voice that runs entirely on this laptop? No cloud, no GPU, and it still sounds like this?' },
      { label: 'Long read', text: 'Small models have a particular charm. They load in a moment, run on ordinary hardware, and keep every word on your own machine. This paragraph is long enough to show how Phonon handles several sentences in a row, pausing where the commas fall and lifting at the question mark — does the pacing hold up?' },
    ],
    hi: [
      { label: 'नमस्ते', text: 'फोनन की ओर से नमस्ते। यह हिंदी आवाज़ का एक छोटा परीक्षण है।' },
      { label: 'संख्याएँ और पैसे', text: 'आपके ऑर्डर की कुल राशि ₹1,234.56 है और डिलीवरी 18 दिसंबर 2026 को शाम 4:30 बजे तक मिल जाएगी।' },
      { label: 'तारीख़ और समय', text: 'बैठक 21/12/2026 को सुबह 09:15 बजे है। कृपया 20% एडवांस जमा करें और किसी भी बदलाव के लिए +91 98765 43210 पर कॉल करें।' },
      { label: 'सवाल', text: 'क्या आप मेरी मदद कर सकते हैं? मुझे नई दिल्ली जाने का सबसे सस्ता और तेज़ रास्ता बताइए।' },
      { label: 'लंबा पाठ', text: 'छोटे मॉडल की अपनी एक सुंदरता होती है। ये पल भर में लोड हो जाते हैं, आम कंप्यूटर पर चलते हैं और हर शब्द आपकी अपनी मशीन पर ही रखते हैं। यह अनुच्छेद कई वाक्यों का है, ताकि आप देख सकें कि फोनन लगातार वाक्यों को कैसे संभालता है — क्या गति और ठहराव ठीक लगते हैं?' },
    ],
  };

  const ICONS = {
    play: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
    download: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"/></svg>',
    reuse: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4.8h6V7M6.5 7l.8 12.2h9.4L17.5 7M10 11v5M14 11v5"/></svg>',
  };

  const state = {
    lang: 'en',
    text: '',
    voiceByLang: { en: '', hi: '' },
    params: { ...DEFAULTS },
    voices: { en: [], hi: [] },
    voicesLoaded: false,
    voiceSearch: '',
    history: [],
    current: null,
    generating: false,
    genTimer: null,
    genStart: 0,
  };

  const audio = new Audio();
  audio.preload = 'auto';

  const els = {};
  let toastTimer = null;
  let waveRaf = null;

  const $ = (id) => document.getElementById(id);

  function cacheEls() {
    [
      'statusPill', 'statusText', 'sampleRow', 'textInput', 'charCount', 'scriptHint',
      'scriptHintText', 'scriptSwitchBtn', 'clearTextBtn', 'fileInput', 'voiceCount',
      'voicesRefreshBtn', 'voiceSearchWrap', 'voiceSearch', 'voiceList', 'voiceNote',
      'paceRange', 'paceOut', 'paceCode', 'tempRange', 'tempOut', 'tempCode', 'seedInput',
      'diceBtn', 'cfgInput', 'threadsInput', 'rewritesSelect', 'advancedBox', 'resetSettingsBtn',
      'generateBtn', 'generateLabel', 'cancelBtn', 'genError', 'resultFile', 'revealBtn',
      'downloadBtn', 'deck', 'deckBadge', 'deckState', 'waveWrap', 'waveCanvas', 'deckLoading',
      'deckLoadingText', 'playBtn', 'timecode', 'seekRange', 'statDur', 'statGen', 'statRtf',
      'statChunk', 'statRss', 'logBox', 'cmdText', 'copyCmdBtn', 'logText', 'historyCount',
      'historyList', 'historyEmpty', 'revealFolderBtn', 'toast',
    ].forEach((id) => { els[id] = $(id); });
    els.genIcon = document.querySelector('.gen-icon');
    els.genSpinner = document.querySelector('.gen-spinner');
    els.modelTabs = Array.from(document.querySelectorAll('.model-tab'));
  }

  // --------------------------------------------------------------------- //
  // Small helpers
  // --------------------------------------------------------------------- //

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
  }

  function fmtSeconds(sec) {
    return Number.isFinite(sec) ? `${Number(sec).toFixed(2)} s` : '—';
  }

  function signed(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n === 0) return '0';
    return (n > 0 ? '+' : '') + String(Number(n.toFixed(2)));
  }

  function toast(message, ms = 2600) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
  }

  function showError(message, log) {
    els.genError.textContent = message;
    els.genError.hidden = false;
    if (log) {
      els.cmdText.textContent = '—';
      els.logText.textContent = log;
      els.logBox.open = true;
    }
  }

  function hideError() {
    els.genError.hidden = true;
    els.genError.textContent = '';
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        lang: state.lang,
        text: state.text,
        voiceByLang: state.voiceByLang,
        params: state.params,
      }));
    } catch (_) { /* storage unavailable — ignore */ }
  }

  function loadState() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (_) { saved = null; }
    if (!saved || typeof saved !== 'object') return;
    if (saved.lang === 'en' || saved.lang === 'hi') state.lang = saved.lang;
    if (typeof saved.text === 'string') state.text = saved.text.slice(0, MAX_TEXT);
    if (saved.voiceByLang && typeof saved.voiceByLang === 'object') {
      for (const lang of ['en', 'hi']) {
        if (typeof saved.voiceByLang[lang] === 'string') state.voiceByLang[lang] = saved.voiceByLang[lang];
      }
    }
    if (saved.params && typeof saved.params === 'object') {
      const p = saved.params;
      if (Number.isFinite(Number(p.duration_delta))) state.params.duration_delta = Number(p.duration_delta);
      if (Number.isFinite(Number(p.temperature))) state.params.temperature = Number(p.temperature);
      if (typeof p.seed === 'string' || typeof p.seed === 'number') state.params.seed = String(p.seed);
      if (p.cfg_coef != null) state.params.cfg_coef = String(p.cfg_coef);
      if (p.threads != null) state.params.threads = String(p.threads);
      if (['default', 'all', 'none'].includes(p.rewrites)) state.params.rewrites = p.rewrites;
    }
    state.params.duration_delta = Number((Math.round(clamp(state.params.duration_delta, -0.5, 0.5) / 0.05) * 0.05).toFixed(2));
    state.params.temperature = Number((Math.round(clamp(state.params.temperature, 0, 1) / 0.05) * 0.05).toFixed(2));
  }

  // --------------------------------------------------------------------- //
  // Text panel
  // --------------------------------------------------------------------- //

  function setText(text) {
    state.text = String(text || '').slice(0, MAX_TEXT);
    els.textInput.value = state.text;
    updateCharCount();
    updateScriptHint();
    saveState();
  }

  function updateCharCount() {
    els.charCount.textContent = state.text.length.toLocaleString('en-US');
  }

  function updateScriptHint() {
    const text = state.text;
    const devanagari = (text.match(/[\u0900-\u097F]/g) || []).length;
    const latin = (text.match(/[A-Za-z]/g) || []).length;
    const total = devanagari + latin;
    let show = false;
    let message = '';
    let buttonLabel = '';
    if (total >= 4) {
      const devRatio = devanagari / total;
      if (state.lang === 'en' && devRatio > 0.25) {
        show = true;
        message = 'This text looks like Hindi. The English model will mispronounce Devanagari — switch to the Hindi model for it.';
        buttonLabel = 'Switch to हिन्दी';
      } else if (state.lang === 'hi' && latin > 8 && devRatio < 0.15) {
        show = true;
        message = 'This text has no Devanagari. The Hindi model reads Latin letters with Hindi pronunciation.';
        buttonLabel = 'Switch to English';
      }
    }
    els.scriptHint.hidden = !show;
    if (show) {
      els.scriptHintText.textContent = message;
      els.scriptSwitchBtn.textContent = buttonLabel;
      els.scriptSwitchBtn.onclick = () => switchLang(state.lang === 'en' ? 'hi' : 'en');
    } else {
      els.scriptSwitchBtn.onclick = null;
    }
  }

  function renderSamples() {
    els.sampleRow.textContent = '';
    for (const sample of SAMPLES[state.lang]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.textContent = sample.label;
      btn.title = sample.text;
      btn.addEventListener('click', () => {
        setText(sample.text);
        els.textInput.focus();
      });
      els.sampleRow.appendChild(btn);
    }
  }

  function setupTextEvents() {
    els.textInput.addEventListener('input', () => {
      state.text = els.textInput.value.slice(0, MAX_TEXT);
      if (els.textInput.value.length > MAX_TEXT) els.textInput.value = state.text;
      updateCharCount();
      updateScriptHint();
      saveState();
    });

    els.clearTextBtn.addEventListener('click', () => {
      setText('');
      els.textInput.focus();
    });

    els.fileInput.addEventListener('change', async () => {
      const file = els.fileInput.files && els.fileInput.files[0];
      els.fileInput.value = '';
      if (!file) return;
      try {
        const raw = await file.text();
        const clipped = raw.slice(0, MAX_TEXT);
        setText(clipped);
        toast(raw.length > MAX_TEXT
          ? `Imported the first ${MAX_TEXT.toLocaleString()} characters of ${file.name}`
          : `Imported ${file.name}`);
        els.textInput.focus();
      } catch (_) {
        toast(`Could not read ${file.name}`);
      }
    });

    // Drag-and-drop a text file onto the textarea.
    els.textInput.addEventListener('dragover', (event) => {
      if (event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files')) {
        event.preventDefault();
        els.textInput.classList.add('is-dragover');
      }
    });
    els.textInput.addEventListener('dragleave', () => els.textInput.classList.remove('is-dragover'));
    els.textInput.addEventListener('drop', async (event) => {
      els.textInput.classList.remove('is-dragover');
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (!file) return;
      event.preventDefault();
      try {
        const raw = await file.text();
        setText(raw.slice(0, MAX_TEXT));
        toast(raw.length > MAX_TEXT
          ? `Imported the first ${MAX_TEXT.toLocaleString()} characters of ${file.name}`
          : `Imported ${file.name}`);
      } catch (_) {
        toast(`Could not read ${file.name}`);
      }
    });
  }

  // --------------------------------------------------------------------- //
  // Language / model switch
  // --------------------------------------------------------------------- //

  function switchLang(lang, opts = {}) {
    if (!SAMPLES[lang]) return;
    state.lang = lang;
    state.voiceSearch = '';
    els.voiceSearch.value = '';
    document.body.dataset.lang = lang;
    for (const tab of els.modelTabs) {
      const active = tab.dataset.lang === lang;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
    }
    renderSamples();
    renderVoices();
    updateScriptHint();
    updateDeckHeader();
    saveState();
    if (!opts.initial) toast(`Switched to ${LANG_INFO[lang].name} · ${LANG_INFO[lang].model}`);
  }

  function setupModelTabs() {
    els.modelTabs.forEach((tab) => {
      tab.addEventListener('click', () => switchLang(tab.dataset.lang));
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const next = state.lang === 'en' ? 'hi' : 'en';
        switchLang(next);
        const nextTab = els.modelTabs.find((t) => t.dataset.lang === next);
        if (nextTab) nextTab.focus();
      });
    });
  }

  // --------------------------------------------------------------------- //
  // Voices
  // --------------------------------------------------------------------- //

  async function loadVoices(refresh = false) {
    try {
      const res = await fetch('/api/voices' + (refresh ? '?refresh=1' : ''));
      const data = await res.json();
      state.voices = {
        en: (data.voices && data.voices.en) || [],
        hi: (data.voices && data.voices.hi) || [],
      };
      state.voicesLoaded = true;
      for (const lang of ['en', 'hi']) {
        const selected = state.voiceByLang[lang];
        if (selected && !state.voices[lang].some((v) => v.name.toLowerCase() === selected.toLowerCase())) {
          state.voiceByLang[lang] = '';
        }
      }
      renderVoices();
      saveState();
      if (!data.ok && data.error) toast(data.error, 4200);
    } catch (_) {
      state.voicesLoaded = true;
      renderVoices();
      toast('Could not reach the local server for voices.', 4200);
    }
  }

  function makeVoiceOption({ name, desc, value, builtin }) {
    const selected = (state.voiceByLang[state.lang] || '').toLowerCase() === value.toLowerCase();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'voice-opt' + (selected ? ' is-selected' : '');
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    btn.dataset.voice = value;

    const head = document.createElement('span');
    head.className = 'v-head';
    const nameEl = document.createElement('span');
    nameEl.className = 'v-name';
    nameEl.textContent = name;
    head.appendChild(nameEl);
    if (builtin) {
      const tag = document.createElement('span');
      tag.className = 'v-builtin';
      tag.textContent = 'built-in';
      head.appendChild(tag);
    }
    const tick = document.createElement('span');
    tick.className = 'v-tick';
    tick.setAttribute('aria-hidden', 'true');
    tick.textContent = '✓';
    head.appendChild(tick);

    const descEl = document.createElement('span');
    descEl.className = 'v-desc';
    descEl.textContent = desc;

    btn.append(head, descEl);
    btn.addEventListener('click', () => {
      state.voiceByLang[state.lang] = value;
      renderVoices();
      saveState();
      const label = value ? `Voice: ${name}` : 'Voice: default';
      toast(label, 1600);
    });
    return btn;
  }

  function renderVoices() {
    const lang = state.lang;
    const all = state.voices[lang] || [];
    const selected = state.voiceByLang[lang] || '';
    const query = state.voiceSearch.trim().toLowerCase();
    els.voiceList.textContent = '';

    if (!state.voicesLoaded) {
      const p = document.createElement('p');
      p.className = 'list-placeholder';
      p.textContent = 'Loading voices…';
      els.voiceList.appendChild(p);
    } else {
      els.voiceList.appendChild(makeVoiceOption({
        name: 'Default',
        desc: 'The built-in voice shipped with this model (default-voice.safetensors).',
        value: '',
        builtin: true,
      }));
      const filtered = all.filter((v) => !query
        || v.name.toLowerCase().includes(query)
        || v.description.toLowerCase().includes(query));
      for (const voice of filtered) {
        els.voiceList.appendChild(makeVoiceOption({
          name: voice.name,
          desc: voice.description || 'Catalog voice',
          value: voice.name,
          builtin: false,
        }));
      }
      if (query && filtered.length === 0) {
        const p = document.createElement('p');
        p.className = 'list-placeholder';
        p.textContent = `No voices match “${state.voiceSearch.trim()}”.`;
        els.voiceList.appendChild(p);
      }
    }

    els.voiceSearchWrap.hidden = all.length <= 8;
    els.voiceCount.textContent = all.length ? `${all.length}` : '';

    els.voiceNote.textContent = '';
    const chosen = all.find((v) => v.name.toLowerCase() === selected.toLowerCase());
    const strong = document.createElement('b');
    const body = document.createElement('span');
    if (chosen) {
      strong.textContent = chosen.name;
      body.textContent = ` — ${chosen.description}`;
      const meta = document.createElement('span');
      meta.className = 'note-meta';
      meta.textContent = `Catalog voice · only downloaded when first used (~256 KB)`;
      els.voiceNote.append(strong, body, meta);
    } else {
      strong.textContent = 'Default voice';
      body.textContent = ' — the checkpoint’s own voice, already in your local cache. Pick a catalog voice to audition another character; only the one you use gets downloaded.';
      els.voiceNote.append(strong, body);
    }
  }

  function setupVoiceEvents() {
    els.voiceSearch.addEventListener('input', () => {
      state.voiceSearch = els.voiceSearch.value;
      renderVoices();
    });
    els.voicesRefreshBtn.addEventListener('click', async () => {
      const btn = els.voicesRefreshBtn;
      if (btn.disabled) return;
      btn.disabled = true;
      const old = btn.textContent;
      btn.textContent = 'Refreshing…';
      await loadVoices(true);
      btn.textContent = old;
      btn.disabled = false;
      toast('Voice catalog refreshed', 1800);
    });
  }

  // --------------------------------------------------------------------- //
  // Settings
  // --------------------------------------------------------------------- //

  function setRangeFill(input, value, min, max) {
    const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
    input.style.setProperty('--fill', `${clamp(pct, 0, 100)}%`);
  }

  function setRangeBipolar(input, value, min, max) {
    const pct = max > min ? clamp(((value - min) / (max - min)) * 100, 0, 100) : 50;
    input.style.setProperty('--fill-a', `${Math.min(50, pct)}%`);
    input.style.setProperty('--fill-b', `${Math.max(50, pct)}%`);
  }

  function syncSettingsUI() {
    const p = state.params;

    const delta = Number(p.duration_delta) || 0;
    els.paceRange.value = String(delta);
    els.paceOut.textContent = delta === 0 ? 'natural' : `${delta < 0 ? 'faster' : 'slower'} ${signed(delta)}`;
    els.paceCode.textContent = `duration_delta=${signed(delta)}`;
    setRangeBipolar(els.paceRange, delta, -0.5, 0.5);

    const temp = Number(p.temperature);
    const tempVal = Number.isFinite(temp) ? temp : DEFAULT_TEMPERATURE;
    els.tempRange.value = String(tempVal);
    els.tempOut.textContent = Math.abs(tempVal - DEFAULT_TEMPERATURE) < 1e-9
      ? `${tempVal.toFixed(2)} · default`
      : tempVal.toFixed(2);
    els.tempCode.textContent = `temperature=${tempVal.toFixed(2)}`;
    setRangeFill(els.tempRange, tempVal, 0, 1);

    if (document.activeElement !== els.seedInput) els.seedInput.value = p.seed;
    if (document.activeElement !== els.cfgInput) els.cfgInput.value = p.cfg_coef;
    if (document.activeElement !== els.threadsInput) els.threadsInput.value = p.threads;
    els.rewritesSelect.value = p.rewrites || 'default';
  }

  function randomSeed() {
    const buf = new Uint32Array(2);
    crypto.getRandomValues(buf);
    const n = (BigInt(buf[0]) << 16n) + BigInt(buf[1] % 65536);
    return String(100000000000000n + (n % 800000000000000n));
  }

  function setupSettingsEvents() {
    els.paceRange.addEventListener('input', () => {
      state.params.duration_delta = Number((Math.round(parseFloat(els.paceRange.value) / 0.05) * 0.05).toFixed(2));
      syncSettingsUI();
      saveState();
    });

    els.tempRange.addEventListener('input', () => {
      state.params.temperature = Number((Math.round(parseFloat(els.tempRange.value) / 0.05) * 0.05).toFixed(2));
      syncSettingsUI();
      saveState();
    });

    els.seedInput.addEventListener('input', () => {
      const cleaned = els.seedInput.value.replace(/\D+/g, '').slice(0, 20);
      if (cleaned !== els.seedInput.value) els.seedInput.value = cleaned;
      state.params.seed = cleaned;
      saveState();
    });
    els.seedInput.addEventListener('blur', () => {
      if (!els.seedInput.value.trim()) {
        state.params.seed = DEFAULT_SEED;
        els.seedInput.value = DEFAULT_SEED;
        saveState();
      }
    });

    els.diceBtn.addEventListener('click', () => {
      const seed = randomSeed();
      state.params.seed = seed;
      els.seedInput.value = seed;
      saveState();
      toast('New seed rolled', 1400);
    });

    els.cfgInput.addEventListener('input', () => {
      state.params.cfg_coef = els.cfgInput.value.trim();
      saveState();
    });

    els.threadsInput.addEventListener('input', () => {
      state.params.threads = els.threadsInput.value.trim();
      saveState();
    });

    els.rewritesSelect.addEventListener('change', () => {
      state.params.rewrites = els.rewritesSelect.value;
      saveState();
    });

    els.resetSettingsBtn.addEventListener('click', () => {
      state.params = { ...DEFAULTS };
      syncSettingsUI();
      saveState();
      hideError();
      toast('Settings reset to defaults', 1800);
    });
  }

  // --------------------------------------------------------------------- //
  // Deck: waveform, playback, metadata
  // --------------------------------------------------------------------- //

  function currentDuration() {
    if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    const fallback = state.current && state.current.stats ? Number(state.current.stats.duration_s) : 0;
    return Number.isFinite(fallback) ? fallback : 0;
  }

  function scheduleWaveDraw() {
    if (waveRaf) return;
    waveRaf = requestAnimationFrame(() => {
      waveRaf = null;
      drawWave();
    });
  }

  function drawWave() {
    const canvas = els.waveCanvas;
    const wrap = els.waveWrap;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const mid = h / 2;
    const peaks = state.current && Array.isArray(state.current.peaks) ? state.current.peaks : null;
    if (!peaks || !peaks.length) {
      ctx.strokeStyle = 'rgba(126, 145, 135, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(0, mid);
      ctx.lineTo(w, mid);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }

    const playedColor = getComputedStyle(document.body).getPropertyValue('--lcd-wave').trim() || '#8fb0ff';
    const baseColor = 'rgba(233, 242, 234, 0.22)';
    const dur = currentDuration();
    const progress = dur > 0 ? clamp((audio.currentTime || 0) / dur, 0, 1) : 0;

    const bars = Math.max(12, Math.floor(w / 4));
    const pitch = w / bars;
    const barW = Math.max(1.4, pitch * 0.52);
    const maxBar = mid - 5;

    for (let i = 0; i < bars; i++) {
      const a = Math.floor((i * peaks.length) / bars);
      const b = Math.max(a + 1, Math.floor(((i + 1) * peaks.length) / bars));
      let v = 0;
      for (let j = a; j < b && j < peaks.length; j += 1) {
        if (peaks[j] > v) v = peaks[j];
      }
      const amp = Math.max(1.4, v * maxBar);
      const x = i * pitch + (pitch - barW) / 2;
      ctx.fillStyle = (i + 0.5) / bars <= progress ? playedColor : baseColor;
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(x, mid - amp, barW, amp * 2, barW / 2);
        ctx.fill();
      } else {
        ctx.fillRect(x, mid - amp, barW, amp * 2);
      }
    }

    if (progress > 0 && progress < 1) {
      const px = progress * w;
      ctx.fillStyle = playedColor;
      ctx.fillRect(Math.max(0, px - 0.75), 4, 1.5, h - 8);
    }
  }

  function updatePlaybackUI() {
    const dur = currentDuration();
    const cur = Math.min(audio.currentTime || 0, dur || 0);
    els.timecode.innerHTML = `${fmtTime(cur)} <i>/</i> ${fmtTime(dur)}`;
    if (document.activeElement !== els.seekRange) {
      const frac = dur > 0 ? cur / dur : 0;
      els.seekRange.value = String(frac);
      els.seekRange.style.setProperty('--fill', `${clamp(frac * 100, 0, 100)}%`);
    }
  }

  function updatePlayButton() {
    const playing = !audio.paused && !audio.ended;
    els.playBtn.classList.toggle('is-playing', playing);
    els.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }

  function updateDeckHeader() {
    if (state.current) {
      const item = state.current;
      els.deck.dataset.lang = item.lang;
      els.deckBadge.textContent = `${LANG_INFO[item.lang] ? LANG_INFO[item.lang].chip : item.lang.toUpperCase()} · ${item.voice || 'default'}`;
      if (state.generating) return;
      els.deck.dataset.state = 'ready';
      els.deckState.textContent = 'Ready · 24 kHz mono';
    } else {
      delete els.deck.dataset.lang;
      els.deckBadge.textContent = `${LANG_INFO[state.lang].chip} · default`;
      if (!state.generating) {
        els.deck.dataset.state = 'empty';
        els.deckState.textContent = 'Waiting for text';
      }
    }
  }

  function renderDeck(item, { autoplay = false } = {}) {
    state.current = item;
    const stats = item.stats || {};

    els.deck.dataset.state = 'ready';
    els.deckLoading.hidden = true;
    updateDeckHeader();

    els.resultFile.textContent = item.file;
    els.resultFile.title = `Saved in outputs/${item.file}`;
    els.downloadBtn.href = `/audio/${encodeURIComponent(item.file)}?download=1`;
    els.downloadBtn.setAttribute('download', item.file);
    els.downloadBtn.hidden = false;
    els.revealBtn.disabled = false;

    els.statDur.textContent = stats.duration_s != null ? fmtSeconds(stats.duration_s) : '—';
    els.statGen.textContent = stats.gen_s != null ? fmtSeconds(stats.gen_s) : '—';
    els.statRtf.textContent = stats.rtf != null ? Number(stats.rtf).toFixed(3) : '—';
    els.statChunk.textContent = stats.first_chunk_ms != null ? `${stats.first_chunk_ms} ms` : '—';
    els.statRss.textContent = stats.peak_rss_mb != null ? `${Math.round(stats.peak_rss_mb)} MB` : '—';

    els.cmdText.textContent = item.command || '—';
    els.logText.textContent = item.log || '—';

    audio.pause();
    audio.src = `/audio/${encodeURIComponent(item.file)}`;
    audio.load();
    els.playBtn.disabled = false;
    els.seekRange.disabled = false;
    els.seekRange.value = '0';
    els.seekRange.style.setProperty('--fill', '0%');
    els.timecode.innerHTML = `0:00.0 <i>/</i> ${fmtTime(stats.duration_s || 0)}`;
    updatePlayButton();
    drawWave();

    if (autoplay) {
      const attempt = audio.play();
      if (attempt && typeof attempt.catch === 'function') attempt.catch(() => {});
    }
  }

  function resetDeck() {
    state.current = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    els.deck.dataset.state = 'empty';
    els.deckLoading.hidden = true;
    els.resultFile.textContent = 'No take yet';
    els.resultFile.removeAttribute('title');
    els.downloadBtn.hidden = true;
    els.downloadBtn.removeAttribute('href');
    els.revealBtn.disabled = true;
    els.playBtn.disabled = true;
    els.playBtn.classList.remove('is-playing');
    els.seekRange.disabled = true;
    els.seekRange.value = '0';
    els.seekRange.style.setProperty('--fill', '0%');
    els.timecode.innerHTML = '0:00.0 <i>/</i> 0:00.0';
    for (const key of ['statDur', 'statGen', 'statRtf', 'statChunk', 'statRss']) els[key].textContent = '—';
    els.cmdText.textContent = '—';
    els.logText.textContent = '—';
    updateDeckHeader();
    drawWave();
  }

  function setupAudio() {
    audio.addEventListener('loadedmetadata', () => { updatePlaybackUI(); scheduleWaveDraw(); });
    audio.addEventListener('durationchange', () => { updatePlaybackUI(); scheduleWaveDraw(); });
    audio.addEventListener('timeupdate', () => { updatePlaybackUI(); scheduleWaveDraw(); });
    audio.addEventListener('play', updatePlayButton);
    audio.addEventListener('pause', updatePlayButton);
    audio.addEventListener('ended', () => { updatePlayButton(); updatePlaybackUI(); scheduleWaveDraw(); });

    els.playBtn.addEventListener('click', () => {
      if (!state.current) return;
      if (audio.paused) {
        const attempt = audio.play();
        if (attempt && typeof attempt.catch === 'function') {
          attempt.catch(() => toast('Playback was blocked — click play again.'));
        }
      } else {
        audio.pause();
      }
    });

    els.seekRange.addEventListener('input', () => {
      const dur = currentDuration();
      const frac = clamp(parseFloat(els.seekRange.value) || 0, 0, 1);
      if (dur > 0) audio.currentTime = frac * dur;
      els.seekRange.style.setProperty('--fill', `${frac * 100}%`);
      updatePlaybackUI();
      drawWave();
    });

    els.revealBtn.addEventListener('click', () => reveal({ file: state.current && state.current.file }));
    els.revealFolderBtn.addEventListener('click', () => reveal({}));

    els.copyCmdBtn.addEventListener('click', async () => {
      const command = els.cmdText.textContent;
      if (!command || command === '—') return;
      try {
        await navigator.clipboard.writeText(command);
        toast('Command copied', 1500);
      } catch (_) {
        toast('Could not copy to the clipboard', 2200);
      }
    });

    new ResizeObserver(() => drawWave()).observe(els.waveWrap);
  }

  async function reveal(payload) {
    try {
      const res = await fetch('/api/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok) toast(data.message || 'Opened in Finder', 1600);
      else toast(data.error || 'Could not open Finder', 3000);
    } catch (_) {
      toast('Could not reach the local server', 2600);
    }
  }

  // --------------------------------------------------------------------- //
  // Generation
  // --------------------------------------------------------------------- //

  function buildPayload() {
    const p = state.params;
    const payload = {
      lang: state.lang,
      text: state.text.trim(),
      voice: state.voiceByLang[state.lang] || '',
      duration_delta: Number(p.duration_delta) || 0,
      temperature: Number(p.temperature),
      seed: String(p.seed == null ? '' : p.seed).trim(),
      rewrites: p.rewrites || 'default',
    };
    if (p.cfg_coef !== '' && p.cfg_coef != null) payload.cfg_coef = Number(p.cfg_coef);
    if (p.threads !== '' && p.threads != null) payload.threads = Number(p.threads);
    return payload;
  }

  function validatePayload(payload) {
    if (!payload.text) return 'Add some text to synthesize first.';
    if (payload.text.length > MAX_TEXT) return `Text is too long (limit ${MAX_TEXT.toLocaleString()} characters).`;
    if (!/^\d+$/.test(String(payload.seed))) return 'Seed needs to be a whole, non-negative number (digits only).';
    if (String(payload.seed).length > 20 || BigInt(payload.seed) >= 2n ** 64n) return 'Seed must be smaller than 2^64 (up to 20 digits).';

    const cfgRaw = state.params.cfg_coef;
    if (cfgRaw !== '') {
      const cfg = Number(cfgRaw);
      if (!Number.isFinite(cfg)) return 'CFG coefficient needs to be a number, or leave it blank for the default.';
      if (cfg < 0 || cfg > 5) return 'CFG coefficient should be between 0 and 5.';
    }

    const threadsRaw = state.params.threads;
    if (threadsRaw !== '') {
      if (!/^\d+$/.test(String(threadsRaw)) || Number(threadsRaw) < 1 || Number(threadsRaw) > 32) {
        return 'CPU threads needs to be a whole number between 1 and 32, or leave it blank.';
      }
    }
    return null;
  }

  function setGenerating(on) {
    state.generating = on;
    els.generateBtn.disabled = on;
    els.cancelBtn.hidden = !on;
    els.cancelBtn.disabled = false;
    els.genSpinner.hidden = !on;
    if (els.genIcon) els.genIcon.style.display = on ? 'none' : '';
    els.generateLabel.textContent = on ? 'Generating… 0.0s' : 'Generate audio';

    if (on) {
      state.genStart = performance.now();
      els.deckLoading.hidden = false;
      els.deckLoadingText.textContent = 'Synthesizing… 0.0s';
      els.deck.dataset.state = 'loading';
      els.deckState.textContent = 'Synthesizing…';
      clearInterval(state.genTimer);
      state.genTimer = setInterval(() => {
        const secs = (performance.now() - state.genStart) / 1000;
        els.generateLabel.textContent = `Generating… ${secs.toFixed(1)}s`;
        els.deckLoadingText.textContent = `Synthesizing… ${secs.toFixed(1)}s`;
      }, 100);
    } else {
      clearInterval(state.genTimer);
      state.genTimer = null;
      els.deckLoading.hidden = true;
      updateDeckHeader();
      if (state.current && els.deck.dataset.state !== 'ready') els.deck.dataset.state = 'ready';
    }
  }

  async function cancelGeneration() {
    if (!state.generating) return;
    els.cancelBtn.disabled = true;
    try {
      await fetch('/api/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    } catch (_) {
      els.cancelBtn.disabled = false;
    }
  }

  async function generate() {
    if (state.generating) return;
    hideError();
    const payload = buildPayload();
    const problem = validatePayload(payload);
    if (problem) {
      showError(problem);
      toast(problem, 3000);
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let data = null;
      try { data = await res.json(); } catch (_) { data = null; }
      if (!data) throw new Error(`server returned HTTP ${res.status}`);
      if (!data.ok) {
        if (data.cancelled) {
          toast('Generation cancelled', 2000);
          return;
        }
        showError(data.error || 'Generation failed.', data.log || null);
        toast('Generation failed — see the error above', 3000);
        return;
      }
      const item = data.item;
      state.current = item;
      prependHistory(item);
      renderDeck(item, { autoplay: true });
      toast(`Take ready — ${fmtSeconds(item.stats.duration_s)} of audio in ${fmtSeconds(item.stats.gen_s)}`, 2400);
    } catch (err) {
      showError(`Could not reach the local server (${err.message}). Is server.py still running?`);
    } finally {
      setGenerating(false);
    }
  }

  function setupGenerateEvents() {
    els.generateBtn.addEventListener('click', generate);
    els.cancelBtn.addEventListener('click', cancelGeneration);
    document.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        generate();
      } else if (event.key === 'Escape' && state.generating) {
        cancelGeneration();
      }
    });
  }

  // --------------------------------------------------------------------- //
  // History
  // --------------------------------------------------------------------- //

  function settingsSummary(item) {
    const s = item.settings || {};
    const st = item.stats || {};
    const parts = [];
    const delta = Number(s.duration_delta || 0);
    parts.push(`Δ ${signed(delta)}`);
    parts.push(`temp ${Number(s.temperature != null ? s.temperature : DEFAULT_TEMPERATURE).toFixed(2)}`);
    const seed = String(s.seed != null ? s.seed : '');
    parts.push(`seed ${seed.length > 11 ? `${seed.slice(0, 6)}…${seed.slice(-3)}` : seed}`);
    if (s.cfg_coef != null) parts.push(`cfg ${s.cfg_coef}`);
    if (s.threads != null) parts.push(`${s.threads} thr`);
    if (s.rewrites && s.rewrites !== 'default') parts.push(`rewrites ${s.rewrites}`);
    if (st.duration_s != null) parts.push(`${Number(st.duration_s).toFixed(2)} s`);
    if (st.rtf != null) parts.push(`RTF ${Number(st.rtf).toFixed(3)}`);
    return parts.join(' · ');
  }

  function previewText(text, max = 110) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  }

  function drawSpark(canvas, peaks, lang) {
    const ctx = canvas.getContext('2d');
    const W = 88;
    const H = 30;
    const dpr = 2;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!Array.isArray(peaks) || !peaks.length) return;
    const color = lang === 'hi' ? 'rgba(140, 92, 0, 0.72)' : 'rgba(26, 55, 173, 0.72)';
    const bars = 30;
    const pitch = W / bars;
    const bw = 1.6;
    for (let i = 0; i < bars; i += 1) {
      const a = Math.floor((i * peaks.length) / bars);
      const b = Math.max(a + 1, Math.floor(((i + 1) * peaks.length) / bars));
      let v = 0;
      for (let j = a; j < b && j < peaks.length; j += 1) {
        if (peaks[j] > v) v = peaks[j];
      }
      const amp = Math.max(1.2, v * (H / 2 - 2));
      const x = i * pitch + (pitch - bw) / 2;
      ctx.fillStyle = color;
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(x, H / 2 - amp, bw, amp * 2, 1);
        ctx.fill();
      } else {
        ctx.fillRect(x, H / 2 - amp, bw, amp * 2);
      }
    }
  }

  function buildTakeRow(item) {
    const row = document.createElement('article');
    row.className = 'take' + (state.current && state.current.file === item.file ? ' is-current' : '');
    row.dataset.file = item.file;
    row.dataset.lang = item.lang || 'en';

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'take-play';
    play.title = 'Play in the deck';
    play.setAttribute('aria-label', `Play take: ${item.voice}`);
    play.innerHTML = ICONS.play;
    play.addEventListener('click', () => loadTake(item));

    const main = document.createElement('div');
    main.className = 'take-main';
    const line = document.createElement('div');
    line.className = 'take-line';
    const chip = document.createElement('span');
    chip.className = `lang-chip ${item.lang}`;
    chip.textContent = LANG_INFO[item.lang] ? LANG_INFO[item.lang].chip : String(item.lang || '').toUpperCase();
    const voice = document.createElement('span');
    voice.className = 'take-voice';
    voice.textContent = !item.voice || item.voice === 'default' ? 'Default voice' : item.voice;
    const when = document.createElement('span');
    when.className = 'take-when';
    when.textContent = item.created_label || '';
    line.append(chip, voice, when);

    const text = document.createElement('p');
    text.className = 'take-text';
    text.textContent = previewText(item.text);
    text.title = item.text || '';
    const meta = document.createElement('p');
    meta.className = 'take-meta';
    meta.textContent = settingsSummary(item);
    meta.title = settingsSummary(item);
    main.append(line, text, meta);

    const spark = document.createElement('canvas');
    spark.className = 'take-spark';
    spark.setAttribute('aria-hidden', 'true');
    drawSpark(spark, item.peaks, item.lang);

    const actions = document.createElement('div');
    actions.className = 'take-actions';

    const download = document.createElement('a');
    download.className = 'icon-btn';
    download.href = `/audio/${encodeURIComponent(item.file)}?download=1`;
    download.setAttribute('download', item.file);
    download.title = 'Download WAV';
    download.setAttribute('aria-label', `Download ${item.file}`);
    download.innerHTML = ICONS.download;

    const reuse = document.createElement('button');
    reuse.type = 'button';
    reuse.className = 'icon-btn';
    reuse.title = 'Load text, voice and settings into the bench';
    reuse.setAttribute('aria-label', 'Reuse settings from this take');
    reuse.innerHTML = ICONS.reuse;
    reuse.addEventListener('click', () => reuseTake(item));

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'icon-btn danger';
    del.title = 'Delete take and WAV';
    del.setAttribute('aria-label', 'Delete this take');
    del.innerHTML = ICONS.trash;
    del.addEventListener('click', () => deleteTake(item));

    actions.append(download, reuse, del);
    row.append(play, main, spark, actions);
    return row;
  }

  function renderHistory() {
    els.historyCount.textContent = String(state.history.length);
    els.historyEmpty.hidden = state.history.length > 0;
    els.historyList.hidden = state.history.length === 0;
    els.historyList.textContent = '';
    for (const item of state.history) {
      els.historyList.appendChild(buildTakeRow(item));
    }
  }

  function prependHistory(item) {
    state.history = [item, ...state.history.filter((entry) => entry.file !== item.file)].slice(0, 40);
    renderHistory();
  }

  function loadTake(item) {
    hideError();
    state.current = item;
    renderDeck(item, { autoplay: true });
    renderHistory();
    const panel = document.querySelector('.result-panel');
    if (panel && typeof panel.scrollIntoView === 'function') {
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function reuseTake(item) {
    hideError();
    const settings = item.settings || {};
    if (item.lang === 'en' || item.lang === 'hi') switchLang(item.lang);
    const voiceName = !item.voice || item.voice === 'default' ? '' : item.voice;
    const available = state.voices[state.lang] || [];
    state.voiceByLang[state.lang] = !voiceName || available.some((v) => v.name.toLowerCase() === voiceName.toLowerCase())
      ? voiceName
      : '';
    state.params = {
      duration_delta: Number(Number(settings.duration_delta || 0).toFixed(2)),
      temperature: Number(Number(settings.temperature != null ? settings.temperature : DEFAULT_TEMPERATURE).toFixed(2)),
      seed: String(settings.seed != null ? settings.seed : DEFAULT_SEED),
      cfg_coef: settings.cfg_coef != null ? String(settings.cfg_coef) : '',
      threads: settings.threads != null ? String(settings.threads) : '',
      rewrites: ['default', 'all', 'none'].includes(settings.rewrites) ? settings.rewrites : 'default',
    };
    setText(item.text || '');
    renderVoices();
    syncSettingsUI();
    saveState();
    toast('Loaded text, voice and settings from that take', 2200);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteTake(item) {
    if (state.generating) {
      toast('Wait for the current generation to finish first', 2200);
      return;
    }
    const ok = window.confirm(`Delete this take and its WAV file?\n\n${item.file}`);
    if (!ok) return;
    try {
      const res = await fetch('/api/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: item.file }),
      });
      const data = await res.json();
      if (!data.ok) {
        toast(data.error || 'Could not delete the take', 3000);
        return;
      }
      state.history = state.history.filter((entry) => entry.file !== item.file);
      const wasCurrent = state.current && state.current.file === item.file;
      if (wasCurrent) {
        const next = state.history[0] || null;
        if (next) renderDeck(next, { autoplay: false });
        else resetDeck();
      }
      renderHistory();
      toast('Take deleted', 1800);
    } catch (_) {
      toast('Could not reach the local server', 2600);
    }
  }

  async function loadHistory() {
    try {
      const res = await fetch('/api/history');
      const data = await res.json();
      if (!data.ok || !Array.isArray(data.items)) return;
      state.history = data.items;
      if (!state.current && state.history.length) {
        state.current = state.history[0];
        renderDeck(state.history[0], { autoplay: false });
      }
      renderHistory();
    } catch (_) { /* server unreachable — leave empty state */ }
  }

  // --------------------------------------------------------------------- //
  // Status
  // --------------------------------------------------------------------- //

  async function loadStatus() {
    try {
      const res = await fetch('/api/status');
      const data = await res.json();
      const pill = els.statusPill;
      pill.classList.remove('is-checking', 'is-ok', 'is-bad');
      if (!data.ptts) {
        pill.classList.add('is-bad');
        els.statusText.textContent = 'ptts not found';
        pill.title = 'Install it with: brew install gradium-ai/tap/ptts';
        return;
      }
      const ver = String(data.version || 'ptts').replace(/^ptts\s+/i, '');
      const enCached = !!(data.models && data.models.en && data.models.en.cached);
      const hiCached = !!(data.models && data.models.hi && data.models.hi.cached);
      pill.classList.add('is-ok');
      if (enCached && hiCached) {
        els.statusText.textContent = `Ready · ptts ${ver}`;
        pill.title = 'ptts is ready and both models (English + Hindi) are cached locally.';
      } else {
        els.statusText.textContent = `ptts ${ver} · models on first use`;
        pill.title = `English: ${enCached ? 'cached' : 'will download'} · Hindi: ${hiCached ? 'cached' : 'will download'}`;
      }
    } catch (_) {
      els.statusPill.classList.remove('is-checking', 'is-ok');
      els.statusPill.classList.add('is-bad');
      els.statusText.textContent = 'Server unreachable';
    }
  }

  // --------------------------------------------------------------------- //
  // Boot
  // --------------------------------------------------------------------- //

  function init() {
    cacheEls();
    loadState();
    setupModelTabs();
    setupTextEvents();
    setupVoiceEvents();
    setupSettingsEvents();
    setupAudio();
    setupGenerateEvents();

    els.textInput.value = state.text;
    updateCharCount();
    switchLang(state.lang, { initial: true });
    syncSettingsUI();
    drawWave();

    loadStatus();
    loadVoices(false);
    loadHistory();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
