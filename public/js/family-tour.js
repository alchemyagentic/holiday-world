/* ============================================================================
   "Show Me Around" — Optional 5-Step Interactive Guided Tour
   Highlights actual live interface controls, adapts to returning vs new
   visitors, restores screen/draft on exit, remembers completion locally,
   and NEVER triggers paid AI calls or mutates shared family state ($0.00).
   ============================================================================ */
(function () {
  const DONE_KEY = 'holiday_world_tour_completed_v1';

  const cfg = {
    screen: 'welcome', // 'welcome' | 'join' | 'stage' | 'book'
    hasCharacter: () => false,
    getCharName: () => '',
    onPrepareStep: null,
    onExitRestore: null,
    onTakeMeToEveryone: null,
  };

  let active = false;
  let stepIdx = 0;
  let highlightedEl = null;
  let overlayEl = null;

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  function clearHighlight() {
    if (highlightedEl) {
      highlightedEl.classList.remove('fux-tour-highlight');
      highlightedEl = null;
    }
  }

  function getSteps() {
    const hasChar = Boolean(cfg.hasCharacter?.());
    const name = cfg.getCharName?.() || '';

    const selectorsByScreen = {
      welcome: [
        '#fam-card-showcase, #fam-hub-title',
        '#p5-find, #p5-create',
        '#p5-everyone, #p5-play',
        '#p5-play, #fam-growing-section',
        '#p5-book, #fam-card-showcase',
      ],
      join: [
        '.join-top-nav',
        '#btn-identity-current, #studio-stepper, .pocket-tab[data-tab="studio"]',
        '.pocket-tab[data-tab="world"], #btn-map-take-everyone',
        '.pocket-tab[data-tab="play"]',
        '.pocket-tab[data-tab="cards"], #join-top-book',
      ],
      stage: [
        '#district-nav, #stage-viewport',
        '#btn-open-studio, #link-family-hub',
        '#btn-world-map, #btn-invite-family',
        '#btn-snowball-fight, #btn-opry-jam',
        '#btn-family-album, #btn-take-portrait',
      ],
      book: [
        '.ks-top-bar',
        '#ks-top-play',
        '#ks-top-village',
        '#ks-top-village',
        '#storybook-trigger, .ks-hero',
      ],
    };

    const sels = selectorsByScreen[cfg.screen] || selectorsByScreen.welcome;

    return [
      {
        title: '🎄 Welcome to our Christmas World',
        body: '“Even though we’re scattered all over the place, we can still spend a little Christmas together.” Let’s take a quick 30-second look around — you can skip or leave anytime.',
        selector: sels[0],
      },
      {
        title: hasChar ? `👋 Welcome back, ${name || 'you'}!` : '👋 Find or make yourself',
        body: hasChar
          ? 'Your miniature character is already ready to play! You can switch characters, add a family member or pet, or change outfits anytime without losing anything.'
          : 'Tap “Find Myself” first to see who is already in the village — or tap “Make My Character” and upload one favorite photo.',
        selector: sels[1],
      },
      {
        title: '👨‍👩‍👧‍👦 Find everyone',
        body: 'Tap “Take Me to Everyone” or open the Live Map to see where friends and family are gathered right now — and tap “Invite” to bring everyone together!',
        selector: sels[2],
      },
      {
        title: '❄️ Have some fun',
        body: 'Wave hello, throw snowballs across devices, start a dance at the Opry, visit cozy rooms, or play a live round of Holiday Feud or Sketch & Guess together.',
        selector: sels[3],
      },
      {
        title: '🎄 Hang an ornament & make a memory',
        body: 'Hang a handmade ornament on the Community Christmas Tree with a voice message, snap a framed group holiday card, and browse every keepsake inside the Picture Book. That’s it — come join us!',
        selector: sels[4],
        isFinal: true,
      },
    ];
  }

  function findTarget(selectorList) {
    if (!selectorList) return null;
    for (const sel of selectorList.split(',')) {
      const el = document.querySelector(sel.trim());
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function ensureOverlay() {
    if (!overlayEl) {
      overlayEl = document.createElement('div');
      overlayEl.id = 'fux-tour-overlay';
      overlayEl.className = 'fux-tour-overlay is-hidden';
      overlayEl.setAttribute('role', 'dialog');
      overlayEl.setAttribute('aria-modal', 'true');
      overlayEl.setAttribute('aria-label', 'Show Me Around Guided Tour');
      document.body.appendChild(overlayEl);
    }
    return overlayEl;
  }

  function renderStep() {
    if (!active) return;
    const steps = getSteps();
    const step = steps[stepIdx];
    if (!step) return exitTour(true);

    clearHighlight();
    if (typeof cfg.onPrepareStep === 'function') {
      try {
        cfg.onPrepareStep(stepIdx, step);
      } catch (_) {}
    }

    const target = findTarget(step.selector);
    if (target) {
      highlightedEl = target;
      highlightedEl.classList.add('fux-tour-highlight');
      try {
        target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      } catch (_) {}
    }

    const ov = ensureOverlay();
    const dotsHtml = steps
      .map((_, i) => `<span class="fux-tour-dot${i === stepIdx ? ' is-active' : i < stepIdx ? ' is-done' : ''}"></span>`)
      .join('');

    const actionsHtml = step.isFinal
      ? `
        <button type="button" id="fux-tour-everyone" class="fux-btn fux-btn-pine">👨‍👩‍👧‍👦 Take Me to Everyone</button>
        <button type="button" id="fux-tour-finish" class="fux-btn fux-btn-gold">🎄 Explore on My Own</button>
        <button type="button" id="fux-tour-back" class="fux-btn fux-btn-cream" style="flex:0 0 auto">← Back</button>
      `
      : `
        ${stepIdx > 0 ? '<button type="button" id="fux-tour-back" class="fux-btn fux-btn-cream">← Back</button>' : ''}
        <button type="button" id="fux-tour-next" class="fux-btn fux-btn-primary">Next →</button>
      `;

    ov.innerHTML = `
      <div class="fux-tour-card">
        <div class="fux-tour-top">
          <div class="fux-tour-progress">
            <span>Step ${stepIdx + 1} of ${steps.length}</span>
            <span class="fux-tour-dots" aria-hidden="true">${dotsHtml}</span>
          </div>
          <button type="button" id="fux-tour-skip" class="fux-close-btn">✕ Skip</button>
        </div>
        <h2 class="fux-tour-title">${esc(step.title)}</h2>
        <p class="fux-tour-body">${esc(step.body)}</p>
        <div class="fux-tour-actions">${actionsHtml}</div>
      </div>
    `;
    ov.classList.remove('is-hidden');

    ov.querySelector('#fux-tour-skip')?.addEventListener('click', () => exitTour(false));
    ov.querySelector('#fux-tour-back')?.addEventListener('click', () => {
      if (stepIdx > 0) {
        stepIdx -= 1;
        renderStep();
      }
    });
    ov.querySelector('#fux-tour-next')?.addEventListener('click', () => {
      if (stepIdx < steps.length - 1) {
        stepIdx += 1;
        renderStep();
      }
    });
    ov.querySelector('#fux-tour-finish')?.addEventListener('click', () => exitTour(true));
    ov.querySelector('#fux-tour-everyone')?.addEventListener('click', () => {
      exitTour(true);
      if (typeof cfg.onTakeMeToEveryone === 'function') cfg.onTakeMeToEveryone();
      else if (window.FamilySocial) window.FamilySocial.openTakeMeToEveryone();
    });

    const primaryBtn = ov.querySelector('#fux-tour-next, #fux-tour-everyone');
    if (primaryBtn) setTimeout(() => primaryBtn.focus?.(), 40);
  }

  function exitTour(completed) {
    if (!active) return;
    active = false;
    clearHighlight();
    if (overlayEl) overlayEl.classList.add('is-hidden');
    if (completed) {
      try {
        localStorage.setItem(DONE_KEY, '1');
      } catch (_) {}
    }
    if (typeof cfg.onExitRestore === 'function') {
      try {
        cfg.onExitRestore(Boolean(completed));
      } catch (_) {}
    }
  }

  window.addEventListener('keydown', (e) => {
    if (active && e.key === 'Escape') exitTour(false);
  });

  window.addEventListener('popstate', () => {
    if (active) exitTour(false);
  });

  window.FamilyTour = {
    init(options = {}) {
      Object.assign(cfg, options || {});
    },
    start(startStep = 0) {
      active = true;
      stepIdx = Math.max(0, Number(startStep) || 0);
      try {
        history.pushState({ fuxTour: true, ts: Date.now() }, '', location.href);
      } catch (_) {}
      renderStep();
    },
    exit: () => exitTour(false),
    isActive: () => active,
    hasCompleted() {
      try {
        return localStorage.getItem(DONE_KEY) === '1';
      } catch (_) {
        return false;
      }
    },
  };
})();
