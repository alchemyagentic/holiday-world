/* ============================================================================
   "Need Help?" — Consistent Contextual Plain-English Help Drawer
   Covers all 13 common family questions with warm, jargon-free answers,
   one-tap navigation links, and a "Replay Show Me Around" button.
   Zero AI calls, zero external services ($0.00).
   ============================================================================ */
(function () {
  const cfg = {
    slug: 'holiday-village',
    screen: 'welcome', // 'welcome' | 'studio' | 'play' | 'map' | 'cards' | 'feud' | 'stage' | 'book'
    onAction: null,
  };

  let isOpen = false;

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  function getAllItems(slug) {
    const base = `/v/${encodeURIComponent(slug || 'holiday-village')}`;
    return [
      {
        id: 'find-myself',
        screens: ['welcome', 'play', 'studio', 'stage'],
        q: '👋 How do I find myself?',
        a: 'Tap “Find Myself” to see the gallery of miniatures already in the village. Tap your picture and choose “That’s me!” to make it yours.',
        cta: '👋 Open Find Myself',
        action: { type: 'find', href: `${base}/join?tab=play&find=1` },
      },
      {
        id: 'claim-char',
        screens: ['welcome', 'play', 'studio'],
        q: '🎭 My host already added me. How do I claim my character?',
        a: 'You don’t need to make a new one! Open “Find Myself”, tap “That’s me!” under your miniature, and confirm. You can start playing right away while your host approves full ownership.',
        cta: '🎭 Claim My Character',
        action: { type: 'find', href: `${base}/join?tab=play&find=1` },
      },
      {
        id: 'add-dog',
        screens: ['studio', 'welcome', 'play'],
        q: '🐾 How do I add my dog or pet?',
        a: 'Go to Character Creation, tap “🐾 Pet” in Step 1, enter their name, and upload one clear photo. You can keep their natural coat or pick a fun holiday look!',
        cta: '🐾 Add a Pet',
        action: { type: 'studio-pet', href: `${base}/join?tab=studio&pet=1` },
      },
      {
        id: 'change-clothes',
        screens: ['play', 'studio', 'stage'],
        q: '🧥 How do I change my clothes?',
        a: 'In the Play tab (or by tapping your character in the village), open your Wardrobe to swap between your saved outfits or try a brand-new holiday outfit.',
        cta: '🎮 Open Play & Wardrobe',
        action: { type: 'play', href: `${base}/join?tab=play` },
      },
      {
        id: 'find-everyone',
        screens: ['welcome', 'map', 'play', 'stage', 'feud'],
        q: '👨‍👩‍👧‍👦 How do I find everyone?',
        a: 'Tap “Take Me to Everyone” anytime! It shows where everyone is gathered right now (or if a Holiday Feud or Sketch & Guess game is playing) and brings you right to them in one tap.',
        cta: '👨‍👩‍👧‍👦 Take Me to Everyone',
        action: { type: 'everyone' },
      },
      {
        id: 'invite-someone',
        screens: ['map', 'stage', 'play', 'feud'],
        q: '📣 How do I invite someone to join me?',
        a: 'Tap “Invite” from any place on the Map or in the village menu, choose who’s online (or Everyone Online), pick a friendly note like “Let’s take a picture!”, and tap Send.',
        cta: '📣 Open Invite',
        action: { type: 'invite' },
      },
      {
        id: 'take-picture',
        screens: ['cards', 'welcome', 'play', 'stage'],
        q: '📸 How do I take a group picture?',
        a: 'Open “Cards”, pick who you want in the picture and which snowy spot (like Gingerbread Lane or the Alpine Chalet), then tap Create Holiday Card.',
        cta: '📸 Make a Holiday Card',
        action: { type: 'cards', href: `${base}/join?tab=cards` },
      },
      {
        id: 'make-movie',
        screens: ['cards', 'play', 'book'],
        q: '🎬 How do I make a holiday movie or greeting?',
        a: 'From the Cards tab you can animate any group card into a short holiday movie, or record your own voice greeting in Play so your miniature says it!',
        cta: '🎬 Open Cards & Movies',
        action: { type: 'cards', href: `${base}/join?tab=cards` },
      },
      {
        id: 'find-pictures',
        screens: ['book', 'cards', 'welcome', 'stage'],
        q: '📖 How do I find and save our pictures?',
        a: 'Tap “📖 Book” at the top of any screen to open the Picture Book. Every framed card, movie, soundtrack, and guestbook note lives there and can be downloaded.',
        cta: '📖 Open Picture Book',
        action: { type: 'book', href: `${base}/book` },
      },
      {
        id: 'family-tree',
        screens: ['tree', 'welcome', 'stage', 'map', 'play', 'studio'],
        q: '🎄 How do I hang an ornament or record a holiday voice message?',
        a: 'Open the Community Christmas Tree, tap “Make My Christmas Ornament”, pick one of 21 handcrafted festive or loving-memory styles, optionally attach a photo and record a 15–30 second message in your own voice, and hang it on the tree!',
        cta: '🎄 Visit Community Tree',
        action: { type: 'tree', href: `${base}/tree` },
      },
      {
        id: 'back-village',
        screens: ['feud', 'book', 'studio', 'map', 'cards', 'stage'],
        q: '🎄 How do I get back to the village?',
        a: 'Look at the top bar on every phone screen (or bottom-left on Holiday Feud): “🎄 Village” takes you straight back to the snowy village, and “🏠 Home” returns to the welcome hub.',
        cta: '🎄 Go to Live Village',
        action: { type: 'village', href: `${base}?view=village` },
      },
      {
        id: 'put-on-tv',
        screens: ['welcome', 'stage'],
        q: '📺 How do I put this on my TV?',
        a: 'Open your village link on a laptop or TV browser and tap “Open Big Screen Mode”. Everyone else in the room (or joining remotely!) stays on their own phones as controllers.',
        cta: '📺 Open Big Screen Mode',
        action: { type: 'tv', href: `${base}/tv` },
      },
      {
        id: 'across-countries',
        screens: ['welcome', 'map', 'feud', 'stage'],
        q: '🌍 Can I play from another house or city?',
        a: 'Yes! Snowballs, dances, Holiday Feud, Sketch & Guess, and live village visits sync in real time over WebSockets across every phone and TV.',
        cta: '🌎 Open Live Map',
        action: { type: 'map', href: `${base}/join?tab=world` },
      },
      {
        id: 'just-watch',
        screens: ['welcome', 'stage', 'feud', 'book'],
        q: '👀 Can I just watch without making a character?',
        a: 'Of course! You can explore the village, listen to the instrumental holiday soundtrack, browse the Picture Book, and watch Holiday Feud or Sketch & Guess without creating anything first.',
        cta: '🏘️ Visit the Village',
        action: { type: 'village', href: `${base}?view=village` },
      },
    ];
  }

  function closeHelp() {
    isOpen = false;
    const el = document.getElementById('fux-help-modal');
    if (el) el.classList.add('is-hidden');
  }

  function runAction(action) {
    closeHelp();
    if (!action) return;
    if (action.type === 'everyone' && window.FamilySocial) {
      window.FamilySocial.openTakeMeToEveryone();
      return;
    }
    if (action.type === 'invite' && window.FamilySocial) {
      window.FamilySocial.openInviteModal();
      return;
    }
    if (typeof cfg.onAction === 'function') {
      const handled = cfg.onAction(action);
      if (handled) return;
    }
    if (action.href) {
      location.href = action.href;
    }
  }

  function openHelp(screenOverride) {
    const activeScreen = screenOverride || cfg.screen || 'welcome';
    let modal = document.getElementById('fux-help-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'fux-help-modal';
      modal.className = 'fux-backdrop is-hidden';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Need Help');
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeHelp();
      });
      document.body.appendChild(modal);
    }

    const all = getAllItems(cfg.slug);
    const featured = all.filter((item) => item.screens.includes(activeScreen)).slice(0, 5);
    const featuredIds = new Set(featured.map((x) => x.id));
    const rest = all.filter((item) => !featuredIds.has(item.id));

    const renderGroup = (items, openFirst) =>
      items
        .map(
          (item, i) => `
        <details class="fux-help-item"${openFirst && i === 0 ? ' open' : ''}>
          <summary>${esc(item.q)}</summary>
          <div class="fux-help-answer">
            <p>${esc(item.a)}</p>
            ${
              item.cta
                ? `<button type="button" class="fux-btn fux-btn-pine" data-help-id="${esc(item.id)}" style="min-height:44px;font-size:15px">${esc(item.cta)} →</button>`
                : ''
            }
          </div>
        </details>
      `
        )
        .join('');

    modal.innerHTML = `
      <div class="fux-dialog">
        <div class="fux-dialog-head">
          <div>
            <h2 class="fux-dialog-title">❓ Need Help?</h2>
            <p class="fux-dialog-sub">Plain-English answers &amp; one-tap shortcuts — you can’t break anything here!</p>
          </div>
          <button type="button" class="fux-close-btn" id="fux-help-close">✕ Close</button>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <button type="button" id="fux-help-tour-btn" class="fux-btn fux-btn-gold" style="flex:1 1 180px">
            🎄 Show Me Around (Quick Tour)
          </button>
          <button type="button" id="fux-help-everyone-btn" class="fux-btn fux-btn-pine" style="flex:1 1 180px">
            👨‍👩‍👧‍👦 Take Me to Everyone
          </button>
        </div>

        <div class="fux-help-group-title">Helpful for this screen</div>
        <div class="fux-help-list">${renderGroup(featured, true)}</div>

        <div class="fux-help-group-title">More questions</div>
        <div class="fux-help-list">${renderGroup(rest, false)}</div>
      </div>
    `;

    modal.classList.remove('is-hidden');
    isOpen = true;
    try {
      history.pushState({ fuxHelp: true, ts: Date.now() }, '', location.href);
    } catch (_) {}

    modal.querySelector('#fux-help-close')?.addEventListener('click', closeHelp);
    modal.querySelector('#fux-help-tour-btn')?.addEventListener('click', () => {
      closeHelp();
      if (window.FamilyTour) window.FamilyTour.start(0);
    });
    modal.querySelector('#fux-help-everyone-btn')?.addEventListener('click', () => {
      closeHelp();
      if (window.FamilySocial) window.FamilySocial.openTakeMeToEveryone();
    });

    const itemById = new Map(all.map((x) => [x.id, x]));
    modal.querySelectorAll('[data-help-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = itemById.get(btn.dataset.helpId);
        if (found) runAction(found.action);
      });
    });

    setTimeout(() => modal.querySelector('#fux-help-close')?.focus?.(), 40);
  }

  window.addEventListener('keydown', (e) => {
    if (isOpen && e.key === 'Escape') closeHelp();
  });

  window.addEventListener('popstate', () => {
    if (isOpen) closeHelp();
  });

  window.FamilyHelp = {
    init(options = {}) {
      Object.assign(cfg, options || {});
    },
    setScreen(screenName) {
      cfg.screen = screenName || cfg.screen;
    },
    open: openHelp,
    close: closeHelp,
  };
})();
