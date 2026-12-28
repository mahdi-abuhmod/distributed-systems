(function () {
  window.KafkaDeck = window.KafkaDeck || {};
  const slides = window.KafkaDeck.SLIDES;
  let currentIndex = 0;

  // Global animation speed multiplier (0.25x = extra slow, 0.5x = slow, 1x = normal, 1.5x = brisk)
  const SPEEDS = [0.25, 0.5, 1, 1.5];
  window.KafkaDeck.animSpeed = 1;

  // Color theme state (Bright Studio default, Sunny Pop bright alternate, Graphite Dark optional)
  const THEMES = [
    { id: 'bright',   label: '☀️ Bright' },
    { id: 'sunny',    label: '🌈 Sunny Pop' },
    { id: 'graphite', label: '🌙 Dark' }
  ];
  let currentThemeIdx = 0;

  const stage = document.getElementById('slideStage');
  const progressBar = document.getElementById('progressBar');
  const sectionBadge = document.getElementById('sectionBadge');
  const slideCounter = document.getElementById('slideCounter');
  const btnTheme = document.getElementById('btnTheme');
  const btnPrev = document.getElementById('btnPrev');
  const btnNext = document.getElementById('btnNext');
  const btnResetSim = document.getElementById('btnResetSim');
  const btnNotes = document.getElementById('btnNotes');
  const btnOverview = document.getElementById('btnOverview');
  const btnFullscreen = document.getElementById('btnFullscreen');
  const notesDrawer = document.getElementById('notesDrawer');
  const notesContent = document.getElementById('notesContent');
  const overviewModal = document.getElementById('overviewModal');
  const overviewGrid = document.getElementById('overviewGrid');
  const speedButtons = Array.from(document.querySelectorAll('.speed-btn'));

  function applyTheme(idx, rerender = false) {
    currentThemeIdx = ((idx % THEMES.length) + THEMES.length) % THEMES.length;
    const theme = THEMES[currentThemeIdx];
    document.documentElement.setAttribute('data-theme', theme.id);
    window.KafkaDeck.theme = theme.id;
    if (btnTheme) btnTheme.textContent = theme.label;
    try { localStorage.setItem('kafka_deck_theme_v4', theme.id); } catch (_) {}
    if (rerender) renderSlide(currentIndex);
  }

  function cycleTheme() {
    applyTheme(currentThemeIdx + 1, true);
  }

  if (btnTheme) {
    btnTheme.addEventListener('click', cycleTheme);
  }

  // Restore saved theme if present
  try {
    const saved = localStorage.getItem('kafka_deck_theme_v4');
    const found = THEMES.findIndex(t => t.id === saved);
    if (found >= 0) currentThemeIdx = found;
  } catch (_) {}
  applyTheme(currentThemeIdx, false);

  function setSpeed(val) {
    window.KafkaDeck.animSpeed = val;
    speedButtons.forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.speed) === val);
    });
  }

  speedButtons.forEach(btn => {
    btn.addEventListener('click', () => setSpeed(Number(btn.dataset.speed)));
  });

  function cycleSpeed() {
    const idx = SPEEDS.indexOf(window.KafkaDeck.animSpeed);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    setSpeed(next);
  }

  function renderSlide(idx) {
    currentIndex = Math.max(0, Math.min(slides.length - 1, idx));
    const slide = slides[currentIndex];

    window.KafkaDeck.clearSimulations();
    stage.innerHTML = slide.render();

    // Update HUD
    const pct = ((currentIndex + 1) / slides.length) * 100;
    progressBar.style.width = `${pct}%`;
    sectionBadge.textContent = slide.section;
    slideCounter.textContent = `${currentIndex + 1} / ${slides.length}`;
    btnPrev.disabled = currentIndex === 0;
    btnNext.disabled = currentIndex === slides.length - 1;
    notesContent.innerHTML = slide.notes;

    // Update hash for bookmarking/refresh
    if (window.location.hash !== `#${currentIndex + 1}`) {
      history.replaceState(null, '', `#${currentIndex + 1}`);
    }

    // Boot interactive simulation for current slide
    window.KafkaDeck.initSimulation(slide.id);
    renderOverviewGrid();
  }

  function renderOverviewGrid() {
    overviewGrid.innerHTML = slides.map((s, i) => `
      <button class="overview-card ${i === currentIndex ? 'current' : ''}" data-idx="${i}">
        <div style="font-family:var(--font-mono); font-size:0.7rem; color:var(--cyan); margin-bottom:4px;">
          ${String(i + 1).padStart(2, '0')} · ${s.section}
        </div>
        <div style="font-weight:700; font-size:0.88rem; color:var(--text); margin-bottom:4px;">${s.title}</div>
        <div style="font-size:0.74rem; color:var(--text-muted); line-height:1.35;">${s.summary}</div>
      </button>
    `).join('');

    overviewGrid.querySelectorAll('.overview-card').forEach(btn => {
      btn.addEventListener('click', () => {
        renderSlide(Number(btn.dataset.idx));
        overviewModal.classList.add('hidden');
      });
    });
  }

  function toggleNotes() {
    notesDrawer.classList.toggle('hidden');
    btnNotes.classList.toggle('active', !notesDrawer.classList.contains('hidden'));
  }

  function toggleOverview() {
    overviewModal.classList.toggle('hidden');
    btnOverview.classList.toggle('active', !overviewModal.classList.contains('hidden'));
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  btnPrev.addEventListener('click', () => renderSlide(currentIndex - 1));
  btnNext.addEventListener('click', () => renderSlide(currentIndex + 1));
  btnResetSim.addEventListener('click', () => renderSlide(currentIndex));
  btnNotes.addEventListener('click', toggleNotes);
  btnOverview.addEventListener('click', toggleOverview);
  btnFullscreen.addEventListener('click', toggleFullscreen);
  document.getElementById('btnCloseNotes').addEventListener('click', toggleNotes);
  document.getElementById('btnCloseOverview').addEventListener('click', toggleOverview);
  overviewModal.addEventListener('click', (e) => {
    if (e.target === overviewModal) toggleOverview();
  });

  // Keyboard shortcuts (ignored when typing inside inputs)
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
      e.preventDefault();
      renderSlide(currentIndex + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      renderSlide(currentIndex - 1);
    } else if (e.key.toLowerCase() === 't') {
      cycleTheme();
    } else if (e.key.toLowerCase() === 's') {
      cycleSpeed();
    } else if (e.key.toLowerCase() === 'o') {
      toggleOverview();
    } else if (e.key.toLowerCase() === 'n') {
      toggleNotes();
    } else if (e.key.toLowerCase() === 'f') {
      toggleFullscreen();
    } else if (e.key.toLowerCase() === 'r') {
      renderSlide(currentIndex);
    } else if (e.key === 'Escape') {
      overviewModal.classList.add('hidden');
      notesDrawer.classList.add('hidden');
      btnOverview.classList.remove('active');
      btnNotes.classList.remove('active');
    } else if (/^[1-9]$/.test(e.key)) {
      renderSlide(Number(e.key) - 1);
    }
  });

  window.KafkaDeck.goTo = renderSlide;
  window.KafkaDeck.setSpeed = setSpeed;
  window.KafkaDeck.cycleTheme = cycleTheme;

  // Initial slide from URL hash if present
  const hashNum = parseInt(window.location.hash.replace('#', ''), 10);
  renderSlide(!isNaN(hashNum) && hashNum >= 1 && hashNum <= slides.length ? hashNum - 1 : 0);
})();
