// ==UserScript==
// @name         Gemini Pin Navigator
// @namespace    https://github.com/IlkerGuness/gemini-pin-navigator
// @version      6.1.3
// @description  📍 Floating sticky PIN button (bottom-right). Full per-conversation pin system with color picker, labels, sidebar minimap, and smooth teleport.
// @author       ZOGOLDER & Claude & Gemini
// @match        https://gemini.google.com/*
// @updateURL    https://github.com/IlkerGuness/gemini-pin-navigator/raw/refs/heads/main/gemini-pin-navigator.user.js
// @downloadURL  https://github.com/IlkerGuness/gemini-pin-navigator/raw/refs/heads/main/gemini-pin-navigator.user.js
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @run-at       document-idle
// ==/UserScript==

'use strict';

/* ══════════════════════════════════════════════════════════════════════
   GEMINI PIN NAVIGATOR  v6.1 — FLOATING BUTTON EDITION
   ══════════════════════════════════════════════════════════════════════

   CHANGE FROM v6:
   ───────────────────────────────────────────────────────────────────
   The PIN button is now a FIXED floating element anchored to the
   bottom-right corner of the viewport (position: fixed). It is no
   longer injected next to the Gemini logo span, so it is completely
   immune to any Gemini HTML structure changes.

   The MutationObserver still watches for the button being removed from
   the DOM (e.g. if something clears document.body) and re-injects it,
   but anchor-selector failures are gone entirely.

   ══════════════════════════════════════════════════════════════════════ */

/* ── CONFIG ─────────────────────────────────────────────────────────── */
const CFG = Object.freeze({
  COLORS   : [
    '#D00000',
    '#FFBA08',
    '#CBFF8C',
    '#8FE388',
    '#1B998B',
    '#3185FC',
    '#5D2E8C',
    '#46237A',
    '#FF7B9C',
    '#FF9B85',
    '#FF6700',
    '#02020A',
    '#705D56',
    '#F4F1DE',
  ],
  MAX_NOTE : 40,
  FLASH_MS : 2000,
  INIT_MS  : 400,    // ms after DOMContentLoaded before first mount attempt (shorter — no anchor needed)
  RETRY_MS : 400,    // debounce for MutationObserver re-injection
  NAV_MS   : 1000,   // ms after SPA nav before reloading pins
  POLL_MS  : 700,    // URL polling interval

  // Z-index ladder — all our UI sits above Gemini + all three Stylus plugins
  Z_BTN    : 2147483630,
  Z_PICKER : 2147483640,
  Z_MODAL  : 2147483647,
  Z_SIDEBAR: 2147483635,

  // GM storage keys
  SK_PINS  : c => `gpn6::pins::${c}`,
});

/* ── LOGGER ─────────────────────────────────────────────────────────── */
const L = {
  log  : (...a) => console.log ('[gpn6]', ...a),
  warn : (...a) => console.warn('[gpn6]', ...a),
};

/* ── STATE ──────────────────────────────────────────────────────────── */
const S = {
  cid      : null,
  pins     : [],
  poll     : null,
  observer : null,
  debounce : null,
  syncing  : false,
};

/* ── STORAGE ────────────────────────────────────────────────────────── */
const DB = {
  savePins : (c, p) => GM_setValue(CFG.SK_PINS(c), JSON.stringify(p)),
  loadPins : c      => { try { return JSON.parse(GM_getValue(CFG.SK_PINS(c), '[]')); } catch { return []; } },
};

/* ── UTILITIES ──────────────────────────────────────────────────────── */
const $  = (sel, r = document) => r.querySelector(sel);
const $$ = (sel, r = document) => Array.from(r.querySelectorAll(sel));
const convId = () => { const m = location.pathname.match(/\/(?:app|chat)\/([a-zA-Z0-9_-]+)/); return m ? m[1] : '__home__'; };
const uid    = () => `gpn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

/* ══════════════════════════════════════════════════════════════════════
   INJECT THE PIN BUTTON  (idempotent — safe to call multiple times)
   Now purely fixed-position — no anchor element needed.
   ══════════════════════════════════════════════════════════════════════ */
function mountBtn() {
  if ($('#gpn6-btn')) return;

  const btn = document.createElement('button');
  btn.id          = 'gpn6-btn';
  btn.type        = 'button';
  btn.title       = 'Pin last Gemini response (Gemini Pin Navigator)';
  btn.textContent = '📍 PIN';

  btn.addEventListener('mousedown', e => {
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);

  btn.addEventListener('click', e => {
    e.stopImmediatePropagation();
    e.preventDefault();
    pinLastResponse();
  }, true);

  // Append directly to body — no anchor needed
  document.body.appendChild(btn);

  updateBtnLabel();
  L.log('Floating PIN button injected.');
}

/* ── Update button label to show pin count ── */
function updateBtnLabel() {
  const btn = $('#gpn6-btn');
  if (!btn) return;
  while (btn.firstChild) btn.removeChild(btn.firstChild);

  btn.appendChild(document.createTextNode('📍 PIN'));

  const n = S.pins.length;
  if (n > 0) {
    const badge = document.createElement('span');
    badge.className   = 'gpn6-badge';
    badge.textContent = String(n);
    btn.appendChild(badge);
  }
}

/* ══════════════════════════════════════════════════════════════════════
   MUTATION OBSERVER
   ══════════════════════════════════════════════════════════════════════ */
function startObserver() {
  if (S.observer) S.observer.disconnect();

  S.observer = new MutationObserver(() => {
    clearTimeout(S.debounce);
    S.debounce = setTimeout(() => {
      if (!$('#gpn6-btn')) {
        L.log('Button missing — re-injecting.');
        mountBtn();
      }
    }, CFG.RETRY_MS);
  });

  S.observer.observe(document.body, { childList: true, subtree: true });
  L.log('MutationObserver active.');
}

/* ══════════════════════════════════════════════════════════════════════
   GLOBAL STYLES
   ══════════════════════════════════════════════════════════════════════ */
function injectStyles() {
  if ($('#gpn6-styles')) return;
  const s = document.createElement('style');
  s.id = 'gpn6-styles';
  s.textContent = `

  /* ╔═════════════════════════════════════════════╗
     ║  PIN BUTTON  — fixed floating, bottom-right ║
     ╚═════════════════════════════════════════════╝ */
  #gpn6-btn {
    position       : fixed !important;
    bottom         : 24px !important;
    right          : 130px !important;   /* leaves room for the sidebar */
    z-index        : ${CFG.Z_BTN} !important;
    display        : inline-flex !important;
    align-items    : center !important;
    justify-content: center !important;
    gap            : 6px !important;
    height         : 44px !important;
    padding        : 0 18px !important;
    border-radius  : 22px !important;
    border         : 1px solid rgba(139,128,249,.55) !important;
    background     : rgba(14,12,22,.92) !important;
    color          : #c8c4ff !important;
    font           : 700 13px/1 'Google Sans', system-ui, sans-serif !important;
    letter-spacing : .04em !important;
    white-space    : nowrap !important;
    cursor         : pointer !important;
    user-select    : none !important;
    pointer-events : all !important;
    backdrop-filter: blur(14px) saturate(140%) !important;
    -webkit-backdrop-filter: blur(14px) saturate(140%) !important;
    box-shadow     : 0 4px 24px rgba(0,0,0,.55),
                     0 0 0 1px rgba(139,128,249,.22) inset !important;
    transition     : background .17s, box-shadow .17s, transform .13s !important;
    outline        : none !important;
    -webkit-tap-highlight-color: transparent !important;
    flex-shrink    : 0 !important;
  }
  #gpn6-btn:hover {
    background  : rgba(139,128,249,.28) !important;
    box-shadow  : 0 0 0 2px rgba(139,128,249,.75),
                  0 6px 28px rgba(0,0,0,.60) !important;
    transform   : translateY(-2px) !important;
  }
  #gpn6-btn:active {
    transform: scale(.95) !important;
  }

  /* Pin count badge */
  #gpn6-btn .gpn6-badge {
    display        : inline-flex !important;
    align-items    : center !important;
    justify-content: center !important;
    min-width      : 18px !important;
    height         : 18px !important;
    padding        : 0 4px !important;
    background     : rgba(139,128,249,.42) !important;
    border-radius  : 9px !important;
    font-size      : 10px !important;
    font-weight    : 700 !important;
    color          : #e0dcff !important;
    line-height    : 1 !important;
  }

  /* ╔═════════════════════════════════════════════╗
     ║  RIGHT SIDEBAR MINIMAP                      ║
     ╚═════════════════════════════════════════════╝ */
  #gpn6-sidebar {
    position      : fixed !important;
    top           : 50% !important;
    right         : 0 !important;
    transform     : translateY(-50%) !important;
    z-index       : ${CFG.Z_SIDEBAR} !important;
    width         : 130px !important;
    min-width     : 130px !important;
    max-width     : 130px !important;
    visibility    : visible !important;
    display       : flex !important;
    flex-direction: column !important;
    align-items   : stretch !important;
    gap           : 5px !important;
    padding       : 10px 5px !important;
    background    : rgba(13,13,20,.92) !important;
    backdrop-filter: blur(14px) !important;
    -webkit-backdrop-filter: blur(14px) !important;
    border-radius : 12px 0 0 12px !important;
    border        : 1px solid rgba(255,255,255,.08) !important;
    border-right  : none !important;
    box-shadow    : -4px 0 28px rgba(0,0,0,.55) !important;
    max-height    : 72vh !important;
    overflow-y    : auto !important;
    overflow-x    : hidden !important;
    scrollbar-width: none !important;
    pointer-events: all !important;
    opacity       : 1 !important;
    transition    : opacity .25s, transform .25s !important;
  }
  #gpn6-sidebar.gpn6-empty {
    opacity       : 0 !important;
    pointer-events: none !important;
    transform     : translateY(-50%) translateX(100%) !important;
  }
  #gpn6-sidebar::-webkit-scrollbar { display: none !important; }

  #gpn6-sb-hdr {
    font           : 700 7.5px/.9 'Google Sans', system-ui, sans-serif !important;
    letter-spacing : .12em !important;
    text-transform : uppercase !important;
    color          : rgba(255,255,255,.30) !important;
    text-align     : center !important;
    padding-bottom : 5px !important;
    border-bottom  : 1px solid rgba(255,255,255,.07) !important;
    margin-bottom  : 2px !important;
    user-select    : none !important;
  }

  /* ── Sidebar pin tiles ── */
  .gpn6-tile {
    position      : relative !important;
    display       : flex !important;
    flex-direction: column !important;
    align-items   : center !important;
    justify-content: center !important;
    width: calc(100% - 4px) !important;
    box-sizing: border-box !important;
    min-height    : 40px !important;
    border-radius : 7px !important;
    font          : 700 10px/1.2 'Google Sans', system-ui, sans-serif !important;
    color         : inherit !important;
    text-align    : center !important;
    word-break    : normal !important;
    white-space   : normal !important;
    overflow-wrap : break-word !important;
    padding       : 6px 5px !important;
    cursor        : pointer !important;
    pointer-events: all !important;
    user-select   : none !important;
    box-shadow    : inset 0 1px 0 rgba(255,255,255,.18) !important;
    letter-spacing: .04em !important;
    transition    : transform .13s, filter .13s, box-shadow .16s !important;
  }
  .gpn6-tile:hover {
    transform  : scale(1.06) translateX(-3px) !important;
    filter     : brightness(1.18) !important;
    box-shadow : -3px 0 14px rgba(0,0,0,.5),
                 inset 0 1px 0 rgba(255,255,255,.22) !important;
  }
  .gpn6-del {
    display       : none !important;
    position      : absolute !important;
    top           : -5px !important;
    right         : -4px !important;
    width         : 15px !important;
    height        : 15px !important;
    background    : #111 !important;
    border-radius : 50% !important;
    border        : 1px solid rgba(255,255,255,.22) !important;
    font-size     : 9px !important;
    align-items   : center !important;
    justify-content: center !important;
    color         : #ccc !important;
    cursor        : pointer !important;
    pointer-events: all !important;
    z-index       : 2 !important;
    transition    : background .12s !important;
  }

  .gpn6-tile:hover .gpn6-del { display: flex !important; }
  .gpn6-del:hover { background: #e53935 !important; color: #fff !important; }

  /* ── Sync button ── */
  #gpn6-sync-btn {
    display        : flex !important;
    align-items    : center !important;
    justify-content: center !important;
    gap            : 4px !important;
    width          : 100% !important;
    padding        : 6px 4px !important;
    border-radius  : 7px !important;
    border         : 1px solid rgba(255,200,0,.35) !important;
    background     : rgba(255,200,0,.10) !important;
    color          : #ffe57a !important;
    font           : 700 8px/.9 'Google Sans', system-ui, sans-serif !important;
    letter-spacing : .08em !important;
    text-transform : uppercase !important;
    cursor         : pointer !important;
    pointer-events : all !important;
    user-select    : none !important;
    transition     : background .15s, border-color .15s, opacity .2s !important;
    flex-shrink    : 0 !important;
  }
  #gpn6-sync-btn:hover:not([disabled]) {
    background  : rgba(255,200,0,.22) !important;
    border-color: rgba(255,200,0,.70) !important;
  }
  #gpn6-sync-btn[disabled] {
    opacity : .45 !important;
    cursor  : not-allowed !important;
  }
  #gpn6-sync-btn.gpn6-syncing {
    animation: gpn6-syncPulse 1s ease-in-out infinite !important;
  }
  @keyframes gpn6-syncPulse {
    0%,100% { border-color: rgba(255,200,0,.35); }
    50%     { border-color: rgba(255,200,0,.90); }
  }
  #gpn6-sync-btn.gpn6-sync-done {
    border-color: rgba(76,175,80,.70) !important;
    background  : rgba(76,175,80,.15) !important;
    color       : #a5d6a7 !important;
    animation   : none !important;
  }

  /* ── Home / bottom button ── */
  #gpn6-home-btn {
    display        : flex !important;
    align-items    : center !important;
    justify-content: center !important;
    width          : 100% !important;
    padding        : 6px 4px !important;
    margin-top     : 4px !important;
    border-radius  : 7px !important;
    border         : 1px solid rgba(139,128,249,.35) !important;
    background     : rgba(139,128,249,.10) !important;
    color          : #c8c4ff !important;
    font           : 700 8px/.9 'Google Sans', system-ui, sans-serif !important;
    letter-spacing : .08em !important;
    text-transform : uppercase !important;
    cursor         : pointer !important;
    pointer-events : all !important;
    user-select    : none !important;
    flex-shrink    : 0 !important;
    transition     : background .15s, border-color .15s !important;
  }
  #gpn6-home-btn:hover {
    background  : rgba(139,128,249,.22) !important;
    border-color: rgba(139,128,249,.70) !important;
  }

  /* ╔═════════════════════════════════════════════╗
     ║  COLOR PICKER                               ║
     ╚═════════════════════════════════════════════╝ */
  #gpn6-picker {
    position        : fixed !important;
    display         : grid !important;
    grid-template-columns: repeat(7, 28px) !important;
    gap             : 8px !important;
    padding         : 14px 16px !important;
    background      : rgba(10,9,20,.98) !important;
    border-radius   : 16px !important;
    border          : 1px solid rgba(139,128,249,.28) !important;
    box-shadow      : 0 8px 40px rgba(0,0,0,.75),
                      0 0 0 1px rgba(255,255,255,.04) inset !important;
    z-index         : ${CFG.Z_PICKER} !important;
    pointer-events  : all !important;
    animation       : gpn6-popin .16s cubic-bezier(.34,1.56,.64,1) !important;
  }
  #gpn6-picker-label {
    grid-column    : 1 / -1 !important;
    font           : 600 9px/.9 'Google Sans', system-ui, sans-serif !important;
    letter-spacing : .14em !important;
    text-transform : uppercase !important;
    color          : rgba(255,255,255,.28) !important;
    margin-bottom  : 2px !important;
    user-select    : none !important;
  }
  .gpn6-swatch {
    width         : 28px !important;
    height        : 28px !important;
    border-radius : 50% !important;
    cursor        : pointer !important;
    border        : 2.5px solid transparent !important;
    pointer-events: all !important;
    flex-shrink   : 0 !important;
    transition    : transform .15s cubic-bezier(.34,1.56,.64,1), border-color .13s, box-shadow .13s !important;
    box-shadow    : 0 2px 6px rgba(0,0,0,.4) !important;
  }
  .gpn6-swatch:hover {
    transform   : scale(1.35) !important;
    border-color: rgba(255,255,255,.90) !important;
    box-shadow  : 0 0 12px color-mix(in srgb, currentColor 80%, transparent),
                  0 3px 10px rgba(0,0,0,.5) !important;
  }

  /* ╔═════════════════════════════════════════════╗
     ║  NOTE / LABEL MODAL                         ║
     ╚═════════════════════════════════════════════╝ */
  #gpn6-overlay {
    position       : fixed !important;
    inset          : 0 !important;
    z-index        : ${CFG.Z_MODAL} !important;
    display        : flex !important;
    align-items    : center !important;
    justify-content: center !important;
    background     : rgba(0,0,0,.65) !important;
    backdrop-filter: blur(10px) saturate(120%) !important;
    -webkit-backdrop-filter: blur(10px) saturate(120%) !important;
    pointer-events : all !important;
    animation      : gpn6-fadein .2s ease !important;
    font-family    : 'Google Sans', system-ui, sans-serif !important;
  }
  #gpn6-modal {
    position      : relative !important;
    background    : linear-gradient(155deg, #16152a 0%, #0f0e1e 60%, #12101f 100%) !important;
    border-radius : 20px !important;
    padding       : 0 !important;
    width         : 360px !important;
    box-shadow    : 0 24px 80px rgba(0,0,0,.80),
                    0 0 0 1px rgba(255,255,255,.07) inset !important;
    display       : flex !important;
    flex-direction: column !important;
    overflow      : hidden !important;
    pointer-events: all !important;
    animation     : gpn6-modalin .22s cubic-bezier(.34,1.56,.64,1) !important;
  }

  #gpn6-modal-body {
    padding        : 24px 26px 22px !important;
    display        : flex !important;
    flex-direction : column !important;
    gap            : 18px !important;
  }

  /* Header row: icon + title */
  #gpn6-modal-header {
    display    : flex !important;
    align-items: center !important;
    gap        : 10px !important;
  }
  #gpn6-modal-icon {
    width          : 36px !important;
    height         : 36px !important;
    border-radius  : 10px !important;
    background     : var(--gpn6-accent-dim, rgba(139,128,249,.18)) !important;
    display        : flex !important;
    align-items    : center !important;
    justify-content: center !important;
    font-size      : 18px !important;
    flex-shrink    : 0 !important;
  }
  #gpn6-modal-titles {
    display       : flex !important;
    flex-direction: column !important;
    gap           : 2px !important;
  }
  #gpn6-modal-title {
    font  : 700 15px/1.2 'Google Sans', system-ui, sans-serif !important;
    color : #e8eaff !important;
    margin: 0 !important;
  }
  #gpn6-modal-sub {
    font-size  : 11px !important;
    color      : rgba(255,255,255,.32) !important;
    margin     : 0 !important;
    line-height: 1.4 !important;
  }

  /* Input wrapper with floating char counter */
  #gpn6-modal-input-wrap {
    position: relative !important;
  }
  #gpn6-modal-input {
    background    : rgba(255,255,255,.055) !important;
    border-radius : 11px !important;
    border        : 1.5px solid rgba(255,255,255,.10) !important;
    color         : #fff !important;
    padding       : 12px 46px 12px 14px !important;
    font          : 14px/1.4 'Google Sans', system-ui, sans-serif !important;
    outline       : none !important;
    width         : 100% !important;
    box-sizing    : border-box !important;
    pointer-events: all !important;
    transition    : border-color .18s, background .18s, box-shadow .18s !important;
    letter-spacing: .01em !important;
  }
  #gpn6-modal-input::placeholder {
    color: rgba(255,255,255,.22) !important;
  }
  #gpn6-modal-input:focus {
    border-color: var(--gpn6-accent, rgba(139,128,249,.80)) !important;
    background  : rgba(255,255,255,.08) !important;
    box-shadow  : 0 0 0 3px var(--gpn6-accent-glow, rgba(139,128,249,.15)) !important;
  }
  #gpn6-modal-counter {
    position   : absolute !important;
    right      : 12px !important;
    top        : 50% !important;
    transform  : translateY(-50%) !important;
    font       : 600 10px/1 'Google Sans', system-ui, sans-serif !important;
    color      : rgba(255,255,255,.25) !important;
    pointer-events: none !important;
    transition : color .15s !important;
    user-select: none !important;
  }
  #gpn6-modal-counter.gpn6-counter-warn {
    color: #FFEB3B !important;
  }
  #gpn6-modal-counter.gpn6-counter-full {
    color: #FF5252 !important;
  }

  /* Button row */
  #gpn6-modal-row {
    display        : flex !important;
    gap            : 9px !important;
    justify-content: stretch !important;
  }
  .gpn6-mbtn {
    flex           : 1 !important;
    padding        : 10px 18px !important;
    border-radius  : 10px !important;
    border         : none !important;
    font           : 600 13px/1 'Google Sans', system-ui, sans-serif !important;
    cursor         : pointer !important;
    pointer-events : all !important;
    transition     : filter .13s, transform .12s, box-shadow .13s !important;
    letter-spacing : .02em !important;
  }
  .gpn6-mbtn:hover {
    filter   : brightness(1.12) !important;
    transform: translateY(-1px) !important;
  }
  .gpn6-mbtn:active { transform: scale(.97) !important; }
  .gpn6-mbtn.cancel {
    background: rgba(255,255,255,.07) !important;
    color     : rgba(255,255,255,.50) !important;
    border    : 1px solid rgba(255,255,255,.09) !important;
  }
  .gpn6-mbtn.cancel:hover {
    background: rgba(255,255,255,.11) !important;
    color     : rgba(255,255,255,.70) !important;
  }
  .gpn6-mbtn.ok {
    color     : #fff !important;
    box-shadow: 0 4px 16px rgba(0,0,0,.35) !important;
  }

  @keyframes gpn6-modalin {
    from { opacity:0; transform: scale(.90) translateY(12px); }
    to   { opacity:1; transform: scale(1)   translateY(0); }
  }

  /* ╔═════════════════════════════════════════════╗
     ║  FLASH ON TELEPORT                          ║
     ╚═════════════════════════════════════════════╝ */
  @keyframes gpn6-flash {
    0%   { outline: 3px solid var(--gpn6-c) !important; outline-offset: 2px; }
    50%  { outline: 3px solid var(--gpn6-c) !important; outline-offset: 9px; }
    100% { outline: 3px solid transparent  !important; outline-offset: 2px; }
  }
  .gpn6-flashing { animation: gpn6-flash .44s ease-in-out 5 !important; }

  /* ── Shared keyframes ── */
  @keyframes gpn6-popin {
    from { opacity:0; transform:scale(.88) translateY(-4px); }
    to   { opacity:1; transform:scale(1)   translateY(0); }
  }
  @keyframes gpn6-fadein {
    from { opacity:0; } to { opacity:1; }
  }
  `;
  document.head.appendChild(s);
  L.log('Styles injected.');
}

/* ══════════════════════════════════════════════════════════════════════
   FIND THE RESPONSE CURRENTLY IN THE VIEWPORT
   ══════════════════════════════════════════════════════════════════════ */
function findViewportResponse() {
  const strats = [
    () => $$('[data-test-id="response-container"],[data-test-id="model-response"]'),
    () => $$('model-response, ms-chat-turn'),
    () => $$('[role="presentation"]').filter(el =>
            el.querySelector('.model-response-text,.response-content,[class*="response"]')),
    () => $$('[class*="response-container"],[class*="model-turn"],[class*="chat-turn"]'),
  ];

  let candidates = [];
  for (const fn of strats) {
    const list = fn();
    if (list.length) { candidates = list; break; }
  }

  if (!candidates.length) {
    L.warn('No response elements found.');
    return null;
  }

  const vpBottom = window.innerHeight;
  let best      = null;
  let bestScore = -1;

  candidates.forEach(el => {
    const r      = el.getBoundingClientRect();
    const visTop = Math.max(r.top,    0);
    const visBtm = Math.min(r.bottom, vpBottom);
    const score  = Math.max(0, visBtm - visTop);

    if (score > bestScore) {
      bestScore = score;
      best      = el;
    }
  });

  if (bestScore <= 0) {
    L.warn('No response in viewport — falling back to last element.');
    return candidates[candidates.length - 1];
  }

  L.log('Viewport target: ' + Math.round(bestScore) + 'px visible.');
  return best;
}

/* ══════════════════════════════════════════════════════════════════════
   SIDEBAR
   ══════════════════════════════════════════════════════════════════════ */
function ensureSidebar() {
  if ($('#gpn6-sidebar')) return;
  const sb = document.createElement('div');
  sb.id = 'gpn6-sidebar';
  sb.classList.add('gpn6-empty');
  document.body.appendChild(sb);
}

function getContrastTextColor(hex) {
  hex = hex.replace('#', '');

  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);

  const brightness = (r * 299 + g * 587 + b * 114) / 1000;

  return brightness > 155 ? '#000000' : '#FFFFFF';
}

function renderSidebar() {
  const sb = $('#gpn6-sidebar');
  if (!sb) return;
  while (sb.firstChild) sb.removeChild(sb.firstChild);

  if (!S.pins.length) { sb.classList.add('gpn6-empty'); return; }
  sb.classList.remove('gpn6-empty');

  const syncBtn = document.createElement('button');
  syncBtn.id        = 'gpn6-sync-btn';
  syncBtn.type      = 'button';
  syncBtn.title     = 'Scroll to top, force-load all messages, re-link lost pins';
  syncBtn.textContent = '⟳ SYNC PINS';
  syncBtn.addEventListener('click', e => {
    e.stopImmediatePropagation();
    e.preventDefault();
    syncPins(syncBtn);
  }, true);
  sb.appendChild(syncBtn);

  const hdr = document.createElement('div');
  hdr.id = 'gpn6-sb-hdr';
  hdr.textContent = '📍 PINS';
  sb.appendChild(hdr);

  const sorted = S.pins.slice().sort((a, b) => {
    const elA = document.querySelector('[data-gpn6-id="' + a.id + '"]');
    const elB = document.querySelector('[data-gpn6-id="' + b.id + '"]');
    if (elA && elB) {
      return elA.compareDocumentPosition(elB) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    }
    return a.scrollY - b.scrollY;
  });

  sorted.forEach(pin => {
    const tile = document.createElement('div');
    tile.className = 'gpn6-tile';
    tile.style.background = pin.color;

    const txtColor = getContrastTextColor(pin.color);

    // CHANGE THIS LINE: Use setProperty to force !important
    tile.style.setProperty('color', txtColor, 'important');

    tile.title = `Jump → ${pin.note}`;

    const live = !!document.querySelector('[data-gpn6-id="' + pin.id + '"]');
    if (!live) tile.style.opacity = '0.45';

    const lbl = document.createElement('span');
    lbl.textContent = pin.note;
    tile.appendChild(lbl);

    const del = document.createElement('span');
    del.className = 'gpn6-del';
    del.textContent = '×';
    del.title = 'Remove pin';
    del.addEventListener('mousedown', e => {
      e.stopPropagation(); e.preventDefault();
      removePin(pin.id);
    });
    tile.appendChild(del);

    tile.addEventListener('mousedown', e => {
      if (e.target !== del) { e.stopPropagation(); teleport(pin); }
    });
    sb.appendChild(tile);
  });

  const homeBtn = document.createElement('button');
  homeBtn.id          = 'gpn6-home-btn';
  homeBtn.type        = 'button';
  homeBtn.title       = 'Jump to the bottom of the conversation';
  homeBtn.textContent = '▼ BOTTOM';
  homeBtn.addEventListener('click', e => {
    e.stopImmediatePropagation();
    e.preventDefault();
    const c = findScrollContainer();
    c.scrollTop = c.scrollHeight;
  }, true);
  sb.appendChild(homeBtn);
}

/* ══════════════════════════════════════════════════════════════════════
   FIND GEMINI'S SCROLLABLE CHAT CONTAINER
   ══════════════════════════════════════════════════════════════════════ */
function findScrollContainer() {
  const seedStrats = [
    () => document.querySelector('[data-test-id="response-container"],[data-test-id="model-response"]'),
    () => document.querySelector('model-response, ms-chat-turn'),
    () => document.querySelector('[class*="response-container"],[class*="model-turn"]'),
  ];

  let seed = null;
  for (const fn of seedStrats) { seed = fn(); if (seed) break; }

  if (seed) {
    let el = seed.parentElement;
    while (el && el !== document.body) {
      const style = window.getComputedStyle(el);
      const oy = style.overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) {
        L.log('Scroll container found:', el.tagName, el.className.slice(0, 60));
        return el;
      }
      el = el.parentElement;
    }
  }

  const fallbacks = [
    'main',
    '[class*="chat-container"]',
    '[class*="conversation-container"]',
    '[class*="scroll-container"]',
    '[class*="content-container"]',
  ];
  for (const sel of fallbacks) {
    const el = document.querySelector(sel);
    if (el && el.scrollHeight > el.clientHeight) {
      L.log('Scroll container via fallback selector:', sel);
      return el;
    }
  }

  L.warn('No scroll container found — falling back to documentElement');
  return document.documentElement;
}

/* ══════════════════════════════════════════════════════════════════════
   SYNC PINS  v2 — snippet-first matching
   ══════════════════════════════════════════════════════════════════════

   ROOT CAUSE OF THE OLD BUG
   ─────────────────────────
   The old sync used scrollY as the primary match signal. Two problems:
     1. After a refresh Gemini reflows the layout, so element positions
        shift — sometimes by thousands of pixels in long chats.
     2. The position math was wrong: `cTop + el.getBoundingClientRect().top`
        mixes a container-relative scrollTop with a viewport-relative rect.
        This only works when the scroll container IS documentElement.
   Result: closest-by-distance often picked the completely wrong element.

   NEW MATCHING STRATEGY  (three-tier cascade)
   ────────────────────────────────────────────
   Tier 1 — TEXT SNIPPET (primary, most reliable)
     Each pin stores the first 80 chars of the response's textContent.
     Score = what fraction of the pin snippet appears verbatim inside
     the candidate's text. Score ≥ 0.80 → confident match, accept.

   Tier 2 — PARTIAL TEXT + ORDER GUARD
     Score ≥ 0.40 AND candidate's DOM index is within ±3 of the pin's
     saved index in S.pins (a rough conversational-order proxy).

   Tier 3 — POSITION FALLBACK (last resort, old pins without snippets)
     Closest by el.offsetTop (container-relative, drift-free), only
     accepted if within POSITION_TOL px.
   ══════════════════════════════════════════════════════════════════════ */
async function syncPins(btnEl) {
  if (S.syncing) return;
  S.syncing = true;

  const STEP_PX      = 500;
  const TICK_MS      = 100;
  const POSITION_TOL = 800;
  const SNIPPET_MIN  = 0.80;
  const SNIPPET_PART = 0.40;
  const ORDER_SLACK  = 3;

  function setLabel(txt) { if (btnEl) btnEl.textContent = txt; }
  if (btnEl) { btnEl.disabled = true; btnEl.classList.add('gpn6-syncing'); }
  setLabel('⟳ FINDING…');

  const container = findScrollContainer();
  L.log('Sync using container:', container.tagName, '| scrollHeight:', container.scrollHeight);

  const orphans = new Set(
    S.pins
      .filter(p => !document.querySelector('[data-gpn6-id="' + p.id + '"]'))
      .map(p => p.id)
  );

  L.log('Orphaned pins to rescue:', orphans.size, '/', S.pins.length);

  if (orphans.size === 0) {
    finishSync(0, btnEl);
    return;
  }

  let relinked = 0;
  setLabel('⟳ CLIMBING…');

  const RESP_SELS = [
    '[data-test-id="response-container"],[data-test-id="model-response"]',
    'model-response,ms-chat-turn',
    '[class*="response-container"],[class*="model-turn"],[class*="chat-turn"]',
  ];
  function getAllCandidates() {
    for (const sel of RESP_SELS) {
      const list = $$(sel);
      if (list.length) return list;
    }
    return [];
  }

  /* ── Text normaliser ── */
  function normalise(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 300);
  }

  /* ── Snippet overlap score [0..1] ── */
  function snippetScore(pinSnippet, candidateText) {
    if (!pinSnippet || pinSnippet.length < 8) return 0;
    const needle   = pinSnippet.toLowerCase();
    const haystack = candidateText;
    if (haystack.includes(needle)) return 1;
    // Find longest run of needle that appears anywhere in haystack
    let matched = 0;
    for (let i = 0; i <= haystack.length - 1; i++) {
      let j = 0;
      while (j < needle.length && i + j < haystack.length && haystack[i + j] === needle[j]) j++;
      if (j > matched) { matched = j; }
      if (matched === needle.length) break;
    }
    return matched / needle.length;
  }

  /* ── Three-tier matcher ── */
  const claimedEls = new Set();

  function findBestMatch(pin, allCandidates) {
    const pinSnippet = (pin.snippet || '').toLowerCase();
    const pinIdx     = S.pins.indexOf(pin);

    let tier1Best = null, tier1Score = 0;
    let tier2Best = null, tier2Score = 0;
    let tier3Best = null, tier3Dist  = Infinity;

    allCandidates.forEach((el, candidateIdx) => {
      if (el.hasAttribute('data-gpn6-id')) return;
      if (claimedEls.has(el))             return;

      const text  = normalise(el);
      const score = snippetScore(pinSnippet, text);

      if (score >= SNIPPET_MIN) {
        if (score > tier1Score) { tier1Score = score; tier1Best = el; }
        return;
      }
      if (score >= SNIPPET_PART) {
        const orderOk = Math.abs(candidateIdx - pinIdx) <= ORDER_SLACK;
        if (orderOk && score > tier2Score) { tier2Score = score; tier2Best = el; }
        return;
      }
      // Tier 3: use offsetTop — container-relative, immune to viewport drift
      const dist = Math.abs(el.offsetTop - pin.scrollY);
      if (dist < tier3Dist) { tier3Dist = dist; tier3Best = el; }
    });

    if (tier1Best) { L.log(`[T1] "${pin.note}" score=${tier1Score.toFixed(2)}`); return tier1Best; }
    if (tier2Best) { L.log(`[T2] "${pin.note}" score=${tier2Score.toFixed(2)}`); return tier2Best; }
    if (tier3Best && tier3Dist <= POSITION_TOL) {
      L.warn(`[T3] "${pin.note}" dist=${Math.round(tier3Dist)}px`);
      return tier3Best;
    }
    return null;
  }

  function tryScanStep() {
    const candidates = getAllCandidates();
    S.pins.forEach(pin => {
      if (!orphans.has(pin.id)) return;
      const match = findBestMatch(pin, candidates);
      if (!match) return;

      match.setAttribute('data-gpn6-id', pin.id);
      claimedEls.add(match);
      orphans.delete(pin.id);
      relinked++;
      // Update scrollY to offsetTop — drift-free, correct for teleport
      pin.scrollY = match.offsetTop;
      L.log(`Stamped "${pin.note}" offsetTop=${match.offsetTop}`);
    });
  }

  const SAFETY_MS  = 25000;
  const DWELL_TICK = 300;
  const startTime  = Date.now();
  let atTopPhase   = false;

  await new Promise(resolve => {
    function tick() {
      if (Date.now() - startTime > SAFETY_MS) {
        if (orphans.size > 0) L.warn('Sync timeout. orphans left=' + orphans.size);
        resolve();
        return;
      }
      if (orphans.size === 0) { resolve(); return; }

      if (container.scrollTop > 0) {
        atTopPhase = false;
        container.scrollTop = Math.max(0, container.scrollTop - STEP_PX);
        setTimeout(() => {
          tryScanStep();
          setLabel('⟳ ' + relinked + '/' + S.pins.length);
          setTimeout(tick, TICK_MS);
        }, 80);
      } else {
        if (!atTopPhase) {
          atTopPhase = true;
          L.log('At top — dwelling. orphans=' + orphans.size);
        }
        tryScanStep();
        setLabel('⟳ ' + relinked + '/' + S.pins.length + ' …');
        setTimeout(tick, DWELL_TICK);
      }
    }
    tick();
  });

  if (relinked > 0) DB.savePins(S.cid, S.pins);

  setLabel('⟳ RETURNING…');
  container.scrollTop = container.scrollHeight;
  await pause(300);

  finishSync(relinked, btnEl);
}

function finishSync(relinked, btnEl) {
  renderSidebar();

  const doneBtn = $('#gpn6-sync-btn');
  if (doneBtn) {
    doneBtn.classList.remove('gpn6-syncing');
    doneBtn.classList.add('gpn6-sync-done');
    doneBtn.textContent = '✓ ' + relinked + '/' + S.pins.length + ' SYNCED';
    setTimeout(() => {
      doneBtn.classList.remove('gpn6-sync-done');
      doneBtn.textContent = '⟳ SYNC PINS';
      doneBtn.disabled    = false;
    }, 2500);
  }

  S.syncing = false;
  L.log('Sync complete. Re-linked: ' + relinked + '/' + S.pins.length);
}

function pause(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ══════════════════════════════════════════════════════════════════════
   TELEPORT + FLASH
   ══════════════════════════════════════════════════════════════════════ */
function teleport(pin) {
  const el = document.querySelector(`[data-gpn6-id="${pin.id}"]`);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    flash(el, pin.color);
    L.log('Teleport →', pin.id);
  } else {
    L.warn('Element gone — scrollY fallback:', pin.scrollY);
    window.scrollTo({ top: pin.scrollY, behavior: 'smooth' });
  }
}

function flash(el, color) {
  el.style.setProperty('--gpn6-c', color);
  el.classList.remove('gpn6-flashing');
  void el.offsetWidth;
  el.classList.add('gpn6-flashing');
  setTimeout(() => el.classList.remove('gpn6-flashing'), CFG.FLASH_MS + 400);
}

/* ══════════════════════════════════════════════════════════════════════
   COLOR PICKER
   ══════════════════════════════════════════════════════════════════════ */
function showPicker(anchorEl, cb) {
  closePicker();
  const p = document.createElement('div');
  p.id = 'gpn6-picker';

  // Small label above the swatches
  const lbl = document.createElement('div');
  lbl.id          = 'gpn6-picker-label';
  lbl.textContent = 'Choose a color';
  p.appendChild(lbl);

  CFG.COLORS.forEach(c => {
    const sw = document.createElement('div');
    sw.className = 'gpn6-swatch';
    sw.style.background = c;
    sw.style.color = c;
    sw.title = c;
    sw.addEventListener('mousedown', e => {
      e.stopPropagation(); e.preventDefault();
      closePicker();
      cb(c);
    });
    p.appendChild(sw);
  });

  // Position the picker ABOVE the floating button
  const r  = anchorEl.getBoundingClientRect();
  // With 14 swatches in a 7-col grid the picker is ~260px wide
  const pickerW = 268;
  const px = Math.max(8, Math.min(r.left + r.width / 2 - pickerW / 2, window.innerWidth - pickerW - 8));
  const py = r.top - 110;  // above the button
  p.style.cssText = `top:${py}px; left:${px}px;`;
  document.body.appendChild(p);

  setTimeout(() =>
    document.addEventListener('mousedown', outsidePickerClick, { capture: true, once: true })
  , 60);
}

function outsidePickerClick(e) {
  const p = $('#gpn6-picker');
  if (p && !p.contains(e.target)) closePicker();
  else if (p) document.addEventListener('mousedown', outsidePickerClick, { capture: true, once: true });
}
function closePicker() {
  $('#gpn6-picker')?.remove();
  document.removeEventListener('mousedown', outsidePickerClick, { capture: true });
}

/* ══════════════════════════════════════════════════════════════════════
   NOTE / LABEL MODAL
   ══════════════════════════════════════════════════════════════════════ */
function showNoteModal(color, cb) {
  closeModal();

  // Derive a dimmed tint and glow from the chosen color for CSS vars
  const ov = document.createElement('div');
  ov.id = 'gpn6-overlay';

  const modal = document.createElement('div');
  modal.id = 'gpn6-modal';
  // Pass color as CSS variables for input focus ring etc.
  modal.style.setProperty('--gpn6-accent',      color);
  modal.style.setProperty('--gpn6-accent-dim',  color.replace(/^#/, 'rgba(') + '29)' /* ~16% */);
  modal.style.border = `2px solid ${color}`;

  // ── Body wrapper ──────────────────────────────────────────────────
  const body = document.createElement('div');
  body.id = 'gpn6-modal-body';

  // ── Header: icon + titles ─────────────────────────────────────────
  const header = document.createElement('div');
  header.id = 'gpn6-modal-header';

  const icon = document.createElement('div');
  icon.id = 'gpn6-modal-icon';
  icon.style.background = `${color}2a`;  // color at ~16% opacity
  icon.textContent = '📍';

  const titles = document.createElement('div');
  titles.id = 'gpn6-modal-titles';

  const title = document.createElement('div');
  title.id          = 'gpn6-modal-title';
  title.textContent = 'Label this pin';

  const sub = document.createElement('div');
  sub.id          = 'gpn6-modal-sub';
  sub.textContent = `Up to ${CFG.MAX_NOTE} characters`;

  titles.appendChild(title);
  titles.appendChild(sub);
  header.appendChild(icon);
  header.appendChild(titles);

  // ── Input + live char counter ─────────────────────────────────────
  const wrap = document.createElement('div');
  wrap.id = 'gpn6-modal-input-wrap';

  const inp = document.createElement('input');
  inp.id           = 'gpn6-modal-input';
  inp.type         = 'text';
  inp.maxLength    = CFG.MAX_NOTE;
  inp.placeholder  = 'e.g. "Key insight" or "TODO"';
  inp.autocomplete = 'off';
  inp.spellcheck   = false;

  // Apply accent color to focus ring via inline var (already set on modal)
  inp.style.setProperty('--gpn6-accent', color);

  const counter = document.createElement('div');
  counter.id          = 'gpn6-modal-counter';
  counter.textContent = `0/${CFG.MAX_NOTE}`;

  inp.addEventListener('input', () => {
    const len = inp.value.length;
    counter.textContent = `${len}/${CFG.MAX_NOTE}`;
    counter.className = len >= CFG.MAX_NOTE
      ? 'gpn6-counter-full'
      : len >= CFG.MAX_NOTE * 0.75
        ? 'gpn6-counter-warn'
        : '';
  }, false);

  wrap.appendChild(inp);
  wrap.appendChild(counter);

  // ── Buttons ───────────────────────────────────────────────────────
  const row = document.createElement('div');
  row.id = 'gpn6-modal-row';

  const can = document.createElement('button');
  can.id          = 'gpn6-cancel';
  can.type        = 'button';
  can.className   = 'gpn6-mbtn cancel';
  can.textContent = 'Cancel';

  const ok = document.createElement('button');
  ok.id              = 'gpn6-ok';
  ok.type            = 'button';
  ok.className       = 'gpn6-mbtn ok';
  ok.textContent     = 'Pin it ✓';
  ok.style.background = color;

  row.appendChild(can);
  row.appendChild(ok);

  // ── Assemble ──────────────────────────────────────────────────────
  body.appendChild(header);
  body.appendChild(wrap);
  body.appendChild(row);
  modal.appendChild(body);
  ov.appendChild(modal);
  document.body.appendChild(ov);

  // ── Commit logic ──────────────────────────────────────────────────
  const commit = () => {
    const v = inp.value.trim();
    if (!v) {
      inp.style.borderColor = '#FF5252';
      inp.style.boxShadow   = '0 0 0 3px rgba(255,82,82,.20)';
      inp.focus();
      return;
    }
    closeModal();
    cb(v);
  };

  ok .addEventListener('mousedown', e => { e.stopPropagation(); e.preventDefault(); commit(); });
  can.addEventListener('mousedown', e => { e.stopPropagation(); e.preventDefault(); closeModal(); });
  ov .addEventListener('mousedown', e => { if (e.target === ov) closeModal(); });

  ['keydown', 'keyup', 'keypress'].forEach(ev =>
    inp.addEventListener(ev, e => {
      e.stopImmediatePropagation();
      if (ev === 'keydown') {
        if (e.key === 'Enter')  { e.preventDefault(); commit(); }
        if (e.key === 'Escape') closeModal();
      }
    }, true)
  );

  setTimeout(() => inp.focus(), 80);
}
function closeModal() {
  $('#gpn6-overlay')?.remove();
}

/* ══════════════════════════════════════════════════════════════════════
   PIN LIFECYCLE
   ══════════════════════════════════════════════════════════════════════ */
function pinLastResponse() {
  const target = findViewportResponse();
  if (!target) {
    L.warn('No Gemini response found to pin.');
    return;
  }
  const anchorBtn = $('#gpn6-btn') || document.body;
  showPicker(anchorBtn, color =>
    showNoteModal(color, note =>
      commitPin(target, color, note)
    )
  );
}

function commitPin(el, color, note) {
  const id = uid();
  el.setAttribute('data-gpn6-id', id);

  const rawText   = (el.textContent || '').replace(/\s+/g, ' ').trim();
  const snippet   = rawText.slice(0, 80);

  const pin = {
    id,
    color,
    note,
    snippet,
    // offsetTop is container-relative and drift-free across refreshes.
    // teleport() uses scrollIntoView when the element is live, so this
    // value is only needed as a fallback and for sync matching.
    scrollY: el.offsetTop,
  };

  S.pins.push(pin);
  DB.savePins(S.cid, S.pins);
  renderSidebar();
  updateBtnLabel();
  flash(el, color);
  L.log('Pin committed:', pin);
}

function removePin(id) {
  document.querySelector(`[data-gpn6-id="${id}"]`)?.removeAttribute('data-gpn6-id');
  S.pins = S.pins.filter(p => p.id !== id);
  DB.savePins(S.cid, S.pins);
  renderSidebar();
  updateBtnLabel();
  L.log('Pin removed:', id);
}

/* ══════════════════════════════════════════════════════════════════════
   LOAD PINS FROM STORAGE
   ══════════════════════════════════════════════════════════════════════ */
function loadPins() {
  S.pins = DB.loadPins(S.cid);
  L.log(`Loaded ${S.pins.length} pin(s) for "${S.cid}"`);
  renderSidebar();
  updateBtnLabel();
}

/* ══════════════════════════════════════════════════════════════════════
   SPA NAVIGATION DETECTION
   ══════════════════════════════════════════════════════════════════════ */
function onNav() {
  const newCid = convId();
  if (newCid === S.cid) return;
  L.log(`Nav: ${S.cid} → ${newCid}`);
  S.cid  = newCid;
  S.pins = [];
  renderSidebar();
  updateBtnLabel();
  setTimeout(loadPins, CFG.NAV_MS);
}

function watchSPA() {
  const _push    = history.pushState.bind(history);
  const _replace = history.replaceState.bind(history);
  history.pushState    = (...a) => { _push(...a);    onNav(); };
  history.replaceState = (...a) => { _replace(...a); onNav(); };
  window.addEventListener('popstate', onNav);

  let last = location.href;
  S.poll = setInterval(() => {
    if (location.href !== last) { last = location.href; onNav(); }
  }, CFG.POLL_MS);

  L.log('SPA watchers installed.');
}

/* ══════════════════════════════════════════════════════════════════════
   INIT
   ══════════════════════════════════════════════════════════════════════ */
function init() {
  L.log('══ Gemini Pin Navigator v6.1 — Floating Button Edition ══');
  L.log('Button is fixed-position (bottom-right) — no HTML anchor needed.');

  injectStyles();
  ensureSidebar();

  S.cid = convId();
  L.log('Conversation:', S.cid);

  watchSPA();
  startObserver();

  // Shorter delay now — no need to wait for any specific element to render
  setTimeout(() => {
    mountBtn();
    loadPins();
  }, CFG.INIT_MS);
}

/* ── Singleton guard ── */
if (window.__gpnv6) {
  L.warn('Already running — skipping duplicate init.');
} else {
  window.__gpnv6 = true;
  document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', init)
    : init();
}