// Subtle Super-Admin Browser Bar & Ctrl+Shift+A Unlock Shortcut
// Renders ZERO DOM for normal guests & hosts — only visible when signed in via private HttpOnly admin cookie.
(function () {
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && String(e.key || '').toLowerCase() === 'a') {
      e.preventDefault();
      const next = encodeURIComponent(location.pathname + location.search);
      location.href = `/admin?next=${next}`;
    }
  });

  async function initAdminBar() {
    try {
      const res = await fetch('/api/admin/session', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.isRealAdmin) return;

      const existing = document.getElementById('hw-super-admin-bar');
      if (existing) existing.remove();

      const styleId = 'hw-super-admin-bar-style';
      if (!document.getElementById(styleId)) {
        const st = document.createElement('style');
        st.id = styleId;
        st.textContent = `
          #hw-super-admin-bar {
            position: fixed;
            left: 12px;
            bottom: 12px;
            z-index: 9999;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 4px 8px;
            max-width: min(268px, calc(100vw - 24px));
            border-radius: 999px;
            background: rgba(15, 23, 34, 0.9);
            backdrop-filter: blur(10px);
            border: 1.5px solid rgba(230, 179, 74, 0.72);
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
            color: #fae1a3;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            font-size: 11px;
            font-weight: 800;
            white-space: nowrap;
          }
          body.stage-page #hw-super-admin-bar {
            z-index: 58;
          }
          #hw-super-admin-bar.is-guest-preview {
            border-color: rgba(139, 227, 180, 0.8);
            color: #c8f7dc;
          }
          #hw-super-admin-bar button,
          #hw-super-admin-bar a {
            appearance: none;
            border: 1px solid rgba(255, 247, 232, 0.25);
            background: rgba(255, 247, 232, 0.1);
            color: #fff7e8;
            border-radius: 999px;
            padding: 3px 7px;
            font-size: 10.5px;
            font-weight: 700;
            text-decoration: none;
            cursor: pointer;
            font-family: inherit;
            white-space: nowrap;
          }
          #hw-super-admin-bar button:hover,
          #hw-super-admin-bar a:hover {
            background: rgba(230, 179, 74, 0.32);
          }
          body.presentation-mode #hw-super-admin-bar,
          body.stage-page.is-embed #hw-super-admin-bar {
            display: none !important;
          }
          body.join-page.has-hw-admin-bar {
            padding-top: 34px;
          }
          body.join-page #hw-super-admin-bar {
            left: auto;
            right: 8px;
            top: 6px;
            bottom: auto;
            padding: 3px 7px;
            font-size: 10.5px;
            gap: 5px;
          }
          body.join-page #hw-super-admin-bar button,
          body.join-page #hw-super-admin-bar a {
            padding: 2px 6px;
            font-size: 10px;
          }
          /* On narrow desktop / tablet / phones on the Village Stage, float Admin cleanly ABOVE the 6-item dock on the left — zero collision with dock, title, QR, or Santa FAB! */
          @media (max-width: 1120px) {
            body.stage-page #hw-super-admin-bar {
              left: 8px;
              right: auto;
              top: auto;
              bottom: calc(76px + env(safe-area-inset-bottom, 0px));
              max-width: calc(100vw - 72px);
              padding: 3px 7px;
              font-size: 10px;
              gap: 4px;
            }
            body.stage-page #hw-super-admin-bar button,
            body.stage-page #hw-super-admin-bar a {
              padding: 2px 6px;
              font-size: 10px;
            }
          }
          @media (max-width: 768px) {
            body:not(.stage-page) #hw-super-admin-bar {
              left: auto;
              right: 8px;
              top: 6px;
              bottom: auto;
              padding: 3px 7px;
              font-size: 10.5px;
              gap: 5px;
            }
            body:not(.stage-page) #hw-super-admin-bar button,
            body:not(.stage-page) #hw-super-admin-bar a {
              padding: 2px 6px;
              font-size: 10px;
            }
          }
        `;
        document.head.appendChild(st);
      }

      document.body.classList.add('has-hw-admin-bar');
      const bar = document.createElement('div');
      bar.id = 'hw-super-admin-bar';
      if (data.adminGuestPreview) bar.classList.add('is-guest-preview');

      if (data.adminGuestPreview) {
        bar.innerHTML = `
          <span>👁️ Guest Preview</span>
          <button type="button" id="hw-admin-exit-preview">👑 Back to Admin</button>
        `;
        document.body.appendChild(bar);
        document.getElementById('hw-admin-exit-preview').addEventListener('click', async () => {
          await fetch('/api/admin/preview', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ guestPreview: false }),
          });
          location.reload();
        });
      } else {
        bar.innerHTML = `
          <span>👑 Admin</span>
          <button type="button" id="hw-admin-guest-view" title="Preview what regular guests see">👁️ Guest View</button>
          <a href="/admin" title="Open Super-Admin Console">Console</a>
          <button type="button" id="hw-admin-signout" title="Sign out of Super-Admin">🔒</button>
        `;
        document.body.appendChild(bar);
        document.getElementById('hw-admin-guest-view').addEventListener('click', async () => {
          await fetch('/api/admin/preview', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ guestPreview: true }),
          });
          location.reload();
        });
        document.getElementById('hw-admin-signout').addEventListener('click', async () => {
          await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' });
          location.reload();
        });
      }
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdminBar);
  } else {
    initAdminBar();
  }
})();
