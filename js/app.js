/* ============================================
   SwiftRead — RSVP Speed Reader Engine
   ============================================ */

(function () {
  'use strict';

  // --- DOM References ---
  const $ = (sel) => document.querySelector(sel);

  const wordDisplay = $('#wordDisplay');
  const wordText = $('#wordText');
  const progressBar = $('#progressBar');
  const btnPlay = $('#btnPlay');
  const btnRewind = $('#btnRewind');
  const btnForward = $('#btnForward');
  const btnReset = $('#btnReset');
  const btnPaste = $('#btnPaste');
  const btnSample = $('#btnSample');
  const btnClear = $('#btnClear');
  const textInput = $('#textInput');
  const wpmSlider = $('#wpmSlider');
  const fontSizeSlider = $('#fontSizeSlider');
  const chunkSizeSlider = $('#chunkSizeSlider');
  const orpToggle = $('#orpToggle');
  const pauseLongToggle = $('#pauseLongToggle');
  const darkModeToggle = $('#darkModeToggle');
  const readerCard = $('.reader-card');

  // Display values
  const currentWpmEl = $('#currentWpm');
  const wordCountEl = $('#wordCount');
  const timeRemainingEl = $('#timeRemaining');
  const progressPercentEl = $('#progressPercent');
  const wpmValueEl = $('#wpmValue');
  const fontSizeValueEl = $('#fontSizeValue');
  const chunkSizeValueEl = $('#chunkSizeValue');
  const charCountEl = $('#charCount');
  const wordCountDetailEl = $('#wordCountDetail');

  // --- State ---
  const state = {
    words: [],
    currentIndex: 0,
    isPlaying: false,
    wpm: 300,
    fontSize: 42,
    chunkSize: 1,
    orpEnabled: true,
    pauseLongEnabled: true,
    darkMode: true,
    timerId: null,
    pausedForLongWord: false,
  };

  // --- Constants ---
  const STORAGE_KEY = 'swiftread-settings';
  const LONG_WORD_THRESHOLD = 8;   // characters — words this long get extra time
  const LONG_WORD_MULTIPLIER = 1.6; // extra time multiplier for long words
  const SHORT_WORD_MIN_MS = 80;     // minimum ms for very short words

  // --- Load saved settings ---
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved) {
        state.wpm = saved.wpm ?? 300;
        state.fontSize = saved.fontSize ?? 42;
        state.chunkSize = saved.chunkSize ?? 1;
        state.orpEnabled = saved.orpEnabled ?? true;
        state.pauseLongEnabled = saved.pauseLongEnabled ?? true;
        state.darkMode = saved.darkMode ?? true;
      }
    } catch (_) { /* ignore */ }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        wpm: state.wpm,
        fontSize: state.fontSize,
        chunkSize: state.chunkSize,
        orpEnabled: state.orpEnabled,
        pauseLongEnabled: state.pauseLongEnabled,
        darkMode: state.darkMode,
      }));
    } catch (_) { /* ignore */ }
  }

  // --- Sync UI from state ---
  function syncUI() {
    wpmSlider.value = state.wpm;
    fontSizeSlider.value = state.fontSize;
    chunkSizeSlider.value = state.chunkSize;
    orpToggle.checked = state.orpEnabled;
    pauseLongToggle.checked = state.pauseLongEnabled;
    darkModeToggle.checked = state.darkMode;

    currentWpmEl.textContent = state.wpm;
    wpmValueEl.textContent = state.wpm;
    fontSizeValueEl.textContent = state.fontSize;
    chunkSizeValueEl.textContent = state.chunkSize;

    wordText.style.fontSize = state.fontSize + 'px';

    applyTheme();
    updateStats();
    updatePlayButton();
  }

  function applyTheme() {
    document.documentElement.setAttribute(
      'data-theme',
      state.darkMode ? 'dark' : 'light'
    );
  }

  // --- Text parsing ---
  function parseText(text) {
    // Normalize whitespace, split into words, filter empties
    return text
      .trim()
      .replace(/[\s\n\r]+/g, ' ')
      .split(' ')
      .filter(w => w.length > 0);
  }

  function refreshWords() {
    state.words = parseText(textInput.value);
    state.currentIndex = 0;
    stop();
    displayCurrentWord();
    updateStats();
  }

  // --- ORP (Optimal Recognition Point) highlighting ---
  // The ORP is typically just left of center — around 30-40% into the word.
  // We highlight that character to help the eye fixate.
  function getOrpIndex(word) {
    const len = word.length;
    if (len <= 1) return 0;
    if (len <= 3) return 0;
    if (len <= 6) return 1;
    // ~35% in for longer words
    return Math.floor(len * 0.35);
  }

  function renderWord(word) {
    if (!state.orpEnabled || word.length <= 1) {
      return escapeHtml(word);
    }
    const idx = getOrpIndex(word);
    const before = escapeHtml(word.slice(0, idx));
    const orp = escapeHtml(word.charAt(idx));
    const after = escapeHtml(word.slice(idx + 1));
    return `${before}<span class="orp-char">${orp}</span>${after}`;
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // --- Display ---
  function displayCurrentWord() {
    const chunk = getCurrentChunk();
    if (chunk.length === 0) {
      wordText.innerHTML = '&#8203;'; // zero-width space to maintain height
      wordDisplay.classList.add('is-idle');
      wordDisplay.classList.remove('is-active');
      return;
    }

    wordDisplay.classList.remove('is-idle');
    const html = chunk.map(w => renderWord(w)).join(' ');
    wordText.innerHTML = html;

    // Re-trigger animation
    wordDisplay.classList.remove('is-active');
    void wordText.offsetWidth; // force reflow
    wordDisplay.classList.add('is-active');
  }

  function getCurrentChunk() {
    if (state.currentIndex >= state.words.length) return [];
    const end = Math.min(state.currentIndex + state.chunkSize, state.words.length);
    return state.words.slice(state.currentIndex, end);
  }

  // --- Timing ---
  function getWordDelay(word) {
    // Base delay from WPM
    const baseMs = 60000 / state.wpm;

    if (!state.pauseLongEnabled) return baseMs;

    let multiplier = 1.0;

    // Adjust for word length — longer words get a bit more time
    const len = word.length;
    if (len >= LONG_WORD_THRESHOLD) {
      multiplier = LONG_WORD_MULTIPLIER;
    } else if (len <= 2) {
      multiplier = 0.7;
    }

    // Punctuation pauses — add extra time for natural breaks
    const lastChar = word.charAt(word.length - 1);
    if (lastChar === '.' || lastChar === '?' || lastChar === '!') {
      multiplier = Math.max(multiplier, 2.2); // Sentence-ending punctuation
    } else if (lastChar === ',' || lastChar === ';' || lastChar === ':') {
      multiplier = Math.max(multiplier, 1.6); // Clause breaks
    } else if (lastChar === '—' || lastChar === '–') {
      multiplier = Math.max(multiplier, 1.5); // Em/en dash
    }

    return Math.max(baseMs * multiplier, SHORT_WORD_MIN_MS);
  }

  function getCurrentDelay() {
    if (state.currentIndex >= state.words.length) return 60000 / state.wpm;
    // Sum delays for all words in the chunk, so multi-word chunks get appropriate time
    const chunkEnd = Math.min(state.currentIndex + state.chunkSize, state.words.length);
    let totalDelay = 0;
    for (let i = state.currentIndex; i < chunkEnd; i++) {
      totalDelay += getWordDelay(state.words[i]);
    }
    // Apply a slight compression factor for chunks — you read faster with context
    const compression = state.chunkSize > 1 ? 0.85 : 1.0;
    return totalDelay * compression;
  }

  // --- Playback ---
  function play() {
    if (state.words.length === 0) {
      refreshWords();
      if (state.words.length === 0) return;
    }

    // If at the end, restart
    if (state.currentIndex >= state.words.length) {
      state.currentIndex = 0;
    }

    state.isPlaying = true;
    state.pausedForLongWord = false;
    updatePlayButton();
    readerCard.classList.add('is-playing');
    scheduleNext();
  }

  function scheduleNext() {
    if (state.timerId) clearTimeout(state.timerId);

    if (!state.isPlaying) return;
    if (state.currentIndex >= state.words.length) {
      stop();
      return;
    }

    displayCurrentWord();
    updateStats();

    const delay = getCurrentDelay();

    state.timerId = setTimeout(() => {
      state.currentIndex += state.chunkSize;
      if (state.currentIndex >= state.words.length) {
        stop();
        updateStats();
        return;
      }
      scheduleNext();
    }, delay);
  }

  function pause() {
    state.isPlaying = false;
    state.pausedForLongWord = false;
    if (state.timerId) {
      clearTimeout(state.timerId);
      state.timerId = null;
    }
    updatePlayButton();
    readerCard.classList.remove('is-playing');
  }

  function stop() {
    pause();
    state.currentIndex = 0;
    state.pausedForLongWord = false;
    displayCurrentWord();
    updateStats();
  }

  function togglePlay() {
    if (state.isPlaying) {
      pause();
    } else {
      play();
    }
  }

  function updatePlayButton() {
    if (state.isPlaying) {
      btnPlay.classList.add('is-playing');
      btnPlay.setAttribute('aria-label', 'Pause');
    } else {
      btnPlay.classList.remove('is-playing');
      btnPlay.setAttribute('aria-label', 'Play');
    }
  }

  // --- Navigation ---
  function skipForward(n) {
    n = n || state.chunkSize;
    const wasPlaying = state.isPlaying;
    if (wasPlaying) pause();
    state.currentIndex = Math.min(
      state.currentIndex + n,
      state.words.length
    );
    displayCurrentWord();
    updateStats();
    if (wasPlaying) play();
  }

  function skipBackward(n) {
    n = n || state.chunkSize;
    const wasPlaying = state.isPlaying;
    if (wasPlaying) pause();
    state.currentIndex = Math.max(state.currentIndex - n, 0);
    displayCurrentWord();
    updateStats();
    if (wasPlaying) play();
  }

  function reset() {
    stop();
    state.currentIndex = 0;
    displayCurrentWord();
    updateStats();
  }

  // --- Stats ---
  function updateStats() {
    const total = state.words.length;
    const remaining = total - state.currentIndex;

    wordCountEl.textContent = total;
    progressPercentEl.textContent = total > 0
      ? Math.round((state.currentIndex / total) * 100) + '%'
      : '0%';

    // Time remaining
    if (remaining > 0) {
      const avgMsPerWord = 60000 / state.wpm;
      const remainingMs = remaining * avgMsPerWord;
      const mins = Math.floor(remainingMs / 60000);
      const secs = Math.floor((remainingMs % 60000) / 1000);
      timeRemainingEl.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
    } else if (total === 0) {
      timeRemainingEl.textContent = '0:00';
    } else {
      timeRemainingEl.textContent = '0:00';
    }

    // Progress bar
    progressBar.style.width = total > 0
      ? (state.currentIndex / total) * 100 + '%'
      : '0%';

    // Text input stats
    const text = textInput.value;
    charCountEl.textContent = `${text.length} character${text.length !== 1 ? 's' : ''}`;
    wordCountDetailEl.textContent = `${total} word${total !== 1 ? 's' : ''}`;
  }

  // --- Text input handling ---
  function handleTextChange() {
    refreshWords();
  }

  // Debounce for text input
  let textChangeTimeout;
  function onTextInput() {
    clearTimeout(textChangeTimeout);
    textChangeTimeout = setTimeout(handleTextChange, 300);
  }

  // --- Sample text ---
  const SAMPLE_TEXT = `The art of reading quickly is not about skimming or sacrificing comprehension. It is about training your brain to process words more efficiently by eliminating the bottleneck of subvocalization — that inner voice that pronounces each word as you read. When you read conventionally, your eyes fixate on each word for a fraction of a second while your inner voice speaks it. This creates a natural speed limit of around two hundred to three hundred words per minute. However, your brain can process visual information much faster than you can subvocalize. Speed reading techniques like Rapid Serial Visual Presentation show you one word at a time at a fixed point on the screen, eliminating the eye movements that slow down traditional reading. With practice, most people can comfortably read at four hundred to six hundred words per minute while maintaining full comprehension. The key is to start at a comfortable pace and gradually increase speed over multiple sessions. Your brain adapts remarkably well to this new way of consuming text, and before long, you will find yourself reading faster than you ever thought possible.`;

  function loadSampleText() {
    textInput.value = SAMPLE_TEXT.trim();
    handleTextChange();
  }

  function clearText() {
    textInput.value = '';
    handleTextChange();
    stop();
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        textInput.value = text;
        handleTextChange();
      }
    } catch (_) {
      // Clipboard access denied — that's fine
    }
  }

  // --- Event Listeners ---
  btnPlay.addEventListener('click', togglePlay);
  btnRewind.addEventListener('click', () => skipBackward(10));
  btnForward.addEventListener('click', () => skipForward(10));
  btnReset.addEventListener('click', reset);
  btnPaste.addEventListener('click', pasteFromClipboard);
  btnSample.addEventListener('click', loadSampleText);
  btnClear.addEventListener('click', clearText);

  textInput.addEventListener('input', onTextInput);

  // Settings
  wpmSlider.addEventListener('input', () => {
    state.wpm = parseInt(wpmSlider.value);
    currentWpmEl.textContent = state.wpm;
    wpmValueEl.textContent = state.wpm;
    saveSettings();
    updateStats();
    // If playing, reschedule with new speed
    if (state.isPlaying) {
      if (state.timerId) clearTimeout(state.timerId);
      scheduleNext();
    }
  });

  fontSizeSlider.addEventListener('input', () => {
    state.fontSize = parseInt(fontSizeSlider.value);
    fontSizeValueEl.textContent = state.fontSize;
    wordText.style.fontSize = state.fontSize + 'px';
    saveSettings();
  });

  chunkSizeSlider.addEventListener('input', () => {
    state.chunkSize = parseInt(chunkSizeSlider.value);
    chunkSizeValueEl.textContent = state.chunkSize;
    saveSettings();
    if (!state.isPlaying) displayCurrentWord();
  });

  orpToggle.addEventListener('change', () => {
    state.orpEnabled = orpToggle.checked;
    saveSettings();
    if (!state.isPlaying) displayCurrentWord();
  });

  pauseLongToggle.addEventListener('change', () => {
    state.pauseLongEnabled = pauseLongToggle.checked;
    saveSettings();
  });

  darkModeToggle.addEventListener('change', () => {
    state.darkMode = darkModeToggle.checked;
    applyTheme();
    saveSettings();
  });

  // --- Keyboard shortcuts ---
  document.addEventListener('keydown', (e) => {
    // Don't intercept when typing in the textarea
    if (e.target === textInput) {
      // Allow Escape to blur the textarea
      if (e.key === 'Escape') {
        textInput.blur();
      }
      return;
    }

    switch (e.key) {
      case ' ':
        e.preventDefault();
        togglePlay();
        break;
      case 'ArrowRight':
        e.preventDefault();
        skipForward(1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        skipBackward(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        state.wpm = Math.min(state.wpm + 10, 1200);
        wpmSlider.value = state.wpm;
        currentWpmEl.textContent = state.wpm;
        wpmValueEl.textContent = state.wpm;
        saveSettings();
        updateStats();
        break;
      case 'ArrowDown':
        e.preventDefault();
        state.wpm = Math.max(state.wpm - 10, 50);
        wpmSlider.value = state.wpm;
        currentWpmEl.textContent = state.wpm;
        wpmValueEl.textContent = state.wpm;
        saveSettings();
        updateStats();
        break;
      case 'r':
      case 'R':
        e.preventDefault();
        reset();
        break;
    }
  });

  // --- Click on word display to toggle play/pause ---
  wordDisplay.addEventListener('click', togglePlay);

  // --- Initialize ---
  function init() {
    loadSettings();
    syncUI();
    handleTextChange();
    wordDisplay.classList.add('is-idle');
  }

  init();
})();
