// Visitor statistics, without cookies or anything that identifies a visitor.
// Sends small events to /api/event (functions/api/event.js): which page was read, how far
// down a chapter the reader got, how long the page was in view, which links and map controls
// were used, and the answer to "Was this chapter useful?". Nothing is sent from browsers that
// ask not to be tracked (Do Not Track or Global Privacy Control), except a Useful? answer
// the reader chooses to send. Only the live site sends anything; copies and previews do not.
(() => {
  const live = location.hostname === 'imamabdulaziz.com';
  const quiet = navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  const lang = document.documentElement.lang === 'ar' ? 'ar' : 'en';
  const page = location.pathname.slice(0, 200);

  const post = (ev, asked) => {
    if (!live || (quiet && !asked)) return Promise.resolve(null);
    const body = JSON.stringify({ p: page, l: lang, ...ev });
    if (!asked && navigator.sendBeacon && navigator.sendBeacon('/api/event', new Blob([body], { type: 'text/plain' }))) return Promise.resolve(null);
    return fetch('/api/event', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } })
      .then(r => (r.status === 200 ? r.json() : null)).catch(() => null);
  };
  const send = (e, more) => post({ e, ...more }, false);

  // ---------- the page itself, or a missing address ----------
  if (document.querySelector('.not-found')) {
    send('notfound');
  } else {
    let source = '';
    try {
      const ref = document.referrer && new URL(document.referrer);
      if (ref && ref.hostname !== location.hostname) source = ref.hostname.replace(/^www\./, '');
    } catch { /* no referrer */ }
    send('view', source ? { s: source } : {});
  }

  // ---------- how far down a chapter the reader got ----------
  const prose = document.querySelector('.layout-chapter .prose');
  if (prose) {
    const marks = [25, 50, 75, 100];
    let ticking = false;
    const measure = () => {
      ticking = false;
      const r = prose.getBoundingClientRect();
      const seen = r.height > 0 ? (innerHeight - r.top) / r.height * 100 : 0;
      while (marks.length && seen >= (marks[0] === 100 ? 98 : marks[0])) send('depth', { v: marks.shift() });
      if (!marks.length) removeEventListener('scroll', onScroll);
    };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(measure); } };
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('load', measure);
  }

  // ---------- time the page was in view (sent each time the reader leaves it) ----------
  let shownAt = document.visibilityState === 'visible' ? Date.now() : 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && shownAt) {
      const s = Math.min(1800, Math.round((Date.now() - shownAt) / 1000));
      shownAt = 0;
      if (s >= 1) send('time', { v: s });
    } else if (document.visibilityState === 'visible') {
      shownAt = Date.now();
    }
  });

  // ---------- links: where they lead and which part of the page they were in ----------
  const AREAS = [['.pager', 'pager'], ['.toc', 'toc'], ['.nav-panel', 'menu'], ['.lang-switch', 'language'], ['.site-header', 'header'],
    ['.chapter-grid', 'home'], ['.unify-section', 'map'], ['.site-footer', 'footer'], ['.choices', 'landing']];
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    let url;
    try { url = new URL(a.href); } catch { return; }
    const area = (AREAS.find(([sel]) => a.closest(sel)) || [0, 'text'])[1];
    const to = url.hostname === location.hostname ? url.pathname : url.hostname.replace(/^www\./, '');
    if (url.hostname === location.hostname && url.pathname === location.pathname) return; // a link within the page
    send('link', { d: to.slice(0, 200), x: area });
  }, true);

  // ---------- the 3D maps: each control counted once per page ----------
  const used = new Set();
  const mapUse = action => { if (!used.has(action)) { used.add(action); send('map', { d: action }); } };
  for (const fig of document.querySelectorAll('.chapter-map')) {
    fig.addEventListener('pointerdown', e => { if (e.target.tagName === 'CANVAS') mapUse('turn'); });
    fig.addEventListener('wheel', e => { if (e.target.tagName === 'CANVAS') mapUse('zoom'); }, { passive: true });
    fig.addEventListener('click', e => {
      if (e.target.closest('.map-reset')) mapUse('reset');
      else if (e.target.closest('.map-replay')) mapUse('replay');
    });
    fig.addEventListener('input', e => { if (e.target.type === 'range') mapUse('year'); });
  }

  // ---------- added to a phone's home screen ----------
  addEventListener('appinstalled', () => send('install'));

  // ---------- "Was this chapter useful?" ----------
  const box = document.querySelector('.useful');
  if (box) {
    const answers = box.querySelector('.useful-answers');
    const more = box.querySelector('.useful-more');
    const status = box.querySelector('.useful-status');
    let token = null;
    box.hidden = false;
    answers.addEventListener('click', e => {
      const b = e.target.closest('button[data-useful]');
      if (!b) return;
      answers.hidden = true;
      status.textContent = status.dataset.thanks;
      more.hidden = false;
      post({ e: 'useful', v: b.dataset.useful === 'yes' ? 1 : 0 }, true).then(r => { token = r && r.t; });
    });
    more.addEventListener('submit', e => {
      e.preventDefault();
      const note = more.querySelector('textarea').value.trim();
      if (!note) return;
      more.hidden = true;
      status.textContent = status.dataset.sent;
      const go = () => post({ e: 'note', t: token, n: note.slice(0, 300) }, true);
      // the answer's reply may still be on its way: wait for its token a little
      if (token) go(); else setTimeout(() => { if (token) go(); }, 1500);
    });
  }
})();
