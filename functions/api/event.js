// /api/event: one visitor event from assets/stats.js.
//
// Events are stored in Workers Analytics Engine (the Pages binding STATS). Answers to
// "Was this chapter useful?" and their optional notes are also kept in the D1 database
// bound as FEEDBACK, so they are never lost. Without a binding, that part is skipped.
//
// Nothing that identifies a visitor is stored: no IP address, no cookie, no full browser
// name. Only the page, its language, the kind of device and the country Cloudflare reports.
//
// Each Analytics Engine row (read by the Stats page):
//   index1  event name
//   blob1 event · blob2 page · blob3 language · blob4 device · blob5 country
//   blob6 source (the site a visitor came from, view events only) · blob7 detail · blob8 area
//   double1 value (depth %, seconds, 1 = useful / 0 = not useful)

const BOTS = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|preview|monitor|curl|wget|python|java\/|go-http/i;
const MAP_ACTIONS = new Set(['turn', 'zoom', 'reset', 'replay', 'year']);
const AREAS = new Set(['pager', 'toc', 'menu', 'header', 'language', 'home', 'footer', 'landing', 'text', 'map']);
const DEPTHS = new Set([25, 50, 75, 100]);
const TOKEN = /^[0-9a-f-]{36}$/;
const NOTE_MAX = 300;

const reply = (status, body) => new Response(body ? JSON.stringify(body) : null,
  { status, headers: { 'Cache-Control': 'no-store', ...(body ? { 'Content-Type': 'application/json' } : {}) } });

const text = (v, max) => (typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v)) ? v : null;

function device(ua) {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return 'tablet';
  if (/Mobi|iPhone|Android/i.test(ua)) return 'phone';
  return 'computer';
}

// Checks one event and returns what to store, or null if anything is off.
function check(ev) {
  if (!ev || typeof ev !== 'object') return null;
  const page = text(ev.p, 200);
  if (!page || !page.startsWith('/') || /\s/.test(page)) return null;
  const lang = ev.l === 'ar' ? 'ar' : ev.l === 'en' ? 'en' : null;
  if (!lang) return null;
  const out = { e: ev.e, page, lang, source: '', detail: '', area: '', value: 0 };
  switch (ev.e) {
    case 'view':
      if (ev.s !== undefined && ev.s !== '') {
        if (!(typeof ev.s === 'string' && /^[a-z0-9.-]{1,100}$/i.test(ev.s))) return null;
        out.source = ev.s.toLowerCase();
      }
      return out;
    case 'notfound':
    case 'install':
      return out;
    case 'depth':
      if (!DEPTHS.has(ev.v)) return null;
      out.value = ev.v;
      return out;
    case 'time':
      if (!Number.isInteger(ev.v) || ev.v < 1 || ev.v > 1800) return null;
      out.value = ev.v;
      return out;
    case 'link':
      out.detail = text(ev.d, 200);
      if (!out.detail || !AREAS.has(ev.x)) return null;
      out.area = ev.x;
      return out;
    case 'map':
      if (!MAP_ACTIONS.has(ev.d)) return null;
      out.detail = ev.d;
      return out;
    case 'useful':
      if (ev.v !== 0 && ev.v !== 1) return null;
      out.value = ev.v;
      return out;
    case 'note': {
      const note = typeof ev.n === 'string' ? ev.n.trim() : '';
      if (!note || note.length > NOTE_MAX || !(typeof ev.t === 'string' && TOKEN.test(ev.t))) return null;
      out.note = note;
      out.token = ev.t;
      return out;
    }
    default:
      return null;
  }
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return reply(403);
  if (BOTS.test(request.headers.get('User-Agent') || '')) return reply(204);

  let ev;
  try {
    const body = await request.text();
    if (body.length > 2000) return reply(413);
    ev = check(JSON.parse(body));
  } catch {
    return reply(400);
  }
  if (!ev) return reply(400);

  const country = (request.cf && request.cf.country) || '';
  env.STATS?.writeDataPoint({
    indexes: [ev.e],
    blobs: [ev.e, ev.page, ev.lang, device(request.headers.get('User-Agent') || ''), country, ev.source, ev.detail, ev.area],
    doubles: [ev.value],
  });

  // Useful? answers go to D1 too. The answer gets a one-time token, so that the optional
  // note sent a moment later can be added to the same row. The token is cleared once used.
  if (ev.e === 'useful' && env.FEEDBACK) {
    const token = crypto.randomUUID();
    try {
      await env.FEEDBACK.prepare('INSERT INTO feedback (page, lang, useful, token) VALUES (?1, ?2, ?3, ?4)')
        .bind(ev.page, ev.lang, ev.value, token).run();
      return reply(200, { t: token });
    } catch (err) {
      console.log('feedback not saved:', err && err.message || err);
      return reply(204);
    }
  }
  if (ev.e === 'note' && env.FEEDBACK) {
    try {
      await env.FEEDBACK.prepare("UPDATE feedback SET note = ?1, token = NULL WHERE token = ?2 AND created > datetime('now', '-1 day')")
        .bind(ev.note, ev.token).run();
    } catch (err) {
      console.log('note not saved:', err && err.message || err);
    }
  }
  return reply(204);
}
