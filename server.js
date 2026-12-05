// Powder Finder local server — no dependencies, needs Node 18+.
//   node server.js        then open http://localhost:8787
// It serves index.html and adds two routes the browser can't do on its own:
//   /api/snow     measured snow depth from the nearest USDA SNOTEL station to each resort
//   /api/chatter  recent Reddit posts about a resort, with a mood score
//
// Optional environment variables:
//   REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET  – a free "script" app from reddit.com/prefs/apps.
//                                             Reddit often blocks anonymous requests; this fixes that.
//   ANTHROPIC_API_KEY                         – adds a two-sentence Claude summary of the posts.
//   PORT                                      – default 8787.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8787;
const UA = 'powder-finder/0.1 (personal ski forecast app)';
const SUBS = 'skiing+snowboarding+Backcountry+icecoast+tahoe'; // add resort or regional subreddits here
const CACHE_MIN = 20;
const cache = new Map();

// Words skiers use. Tune these as you read real posts.
const POS = ['powder', 'pow', 'deep', 'fresh', 'blower', 'face shot', 'faceshot', 'dumping', 'dumped', 'storm day', 'soft', 'freshies', 'untracked', 'refill', 'cold smoke', 'epic', 'best day', 'bluebird', 'great conditions', 'firing'];
const NEG = ['ice', 'icy', 'boilerplate', 'crust', 'slush', 'rain', 'wind hold', 'windhold', 'closed', 'thin', 'rocks', 'bare', 'hardpack', 'firm', 'sticky', 'mank', 'scraped', 'frozen granular', 'coral reef', 'death cookies', 'washed out', 'no snow', 'lift line', 'crowded'];

function mood(text) {
  const t = ' ' + text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ') + ' ';
  const hit = w => (t.includes(' ' + w + ' ') ? 1 : 0);
  const p = POS.reduce((s, w) => s + hit(w), 0);
  const n = NEG.reduce((s, w) => s + hit(w), 0);
  return p + n ? (p - n) / (p + n) : 0;
}

function alias(name) {
  return name.replace(/^(Mt\.?|Mount)\s+/i, '').replace(/\s+(Mountain|Resort|Ski Area|Village|Pass)$/i, '');
}

let token = null;
async function redditToken() {
  const id = process.env.REDDIT_CLIENT_ID, secret = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (token && token.exp > Date.now()) return token.value;
  const r = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'), 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw new Error('Reddit login failed (' + r.status + ')');
  const j = await r.json();
  token = { value: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  return token.value;
}

async function searchReddit(name) {
  const q = new URLSearchParams({ q: `"${alias(name)}"`, restrict_sr: '1', sort: 'new', t: 'week', limit: '25' });
  const tok = await redditToken();
  const url = tok ? `https://oauth.reddit.com/r/${SUBS}/search?${q}` : `https://www.reddit.com/r/${SUBS}/search.json?${q}`;
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('Reddit returned ' + r.status + (tok ? '' : ' — set REDDIT_CLIENT_ID/SECRET'));
  const j = await r.json();
  return (j.data?.children || []).map(c => c.data);
}

async function summarize(name, posts) {
  if (!process.env.ANTHROPIC_API_KEY || !posts.length) return null;
  const text = posts.slice(0, 15).map(p => `- ${p.title}\n${(p.selftext || '').slice(0, 400)}`).join('\n');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-haiku-5-5',
      max_tokens: 200,
      messages: [{ role: 'user', content: `These are Reddit posts from the past week that mention ${name}. In two plain sentences, say what skiers report about current snow and conditions there. If the posts aren't about conditions, say so.\n\n${text}` }],
    }),
  });
  if (!r.ok) return null;
  const j = await r.json();
  return j.content?.[0]?.text || null;
}

function ago(sec) {
  const h = (Date.now() / 1000 - sec) / 3600;
  return h < 1 ? 'just now' : h < 24 ? Math.round(h) + 'h ago' : Math.round(h / 24) + 'd ago';
}

async function chatter(name) {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.t < CACHE_MIN * 60e3) return hit.data;
  const raw = await searchReddit(name);
  const posts = raw.map(p => {
    const m = mood(p.title + ' ' + (p.selftext || ''));
    const ageH = (Date.now() / 1000 - p.created_utc) / 3600;
    return { title: p.title, url: 'https://www.reddit.com' + p.permalink, sub: p.subreddit, age: ago(p.created_utc), mood: m, w: Math.max(0.2, 1 - ageH / 168), selftext: p.selftext };
  });
  const scored = posts.filter(p => p.mood !== 0);
  const wsum = scored.reduce((s, p) => s + p.w, 0);
  const sentiment = wsum ? scored.reduce((s, p) => s + p.mood * p.w, 0) / wsum : 0;
  const summary = await summarize(name, posts).catch(() => null);
  const data = { count: posts.length, sentiment, summary, posts: posts.slice(0, 10).map(({ selftext, w, ...p }) => p) };
  cache.set(name, { t: Date.now(), data });
  return data;
}

// ---------- Measured snow: USDA SNOTEL stations (free, no key) ----------
const AWDB = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
let stations = null, stationsAt = 0;
const snowCache = new Map(); // station triplet -> { t, data }

async function getStations() {
  if (stations && Date.now() - stationsAt < 24 * 3600e3) return stations;
  const r = await fetch(`${AWDB}/stations?stationTriplets=*:*:SNTL&activeOnly=true`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error('SNOTEL station list returned ' + r.status);
  const list = await r.json();
  stations = (Array.isArray(list) ? list : list.stations || []).filter(s => s.latitude != null && s.longitude != null);
  stationsAt = Date.now();
  return stations;
}

function miles(a, b, c, d) {
  const r = x => x * Math.PI / 180, dl = r(c - a), dn = r(d - b);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dn / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

// Nearest station within 25 miles, preferring ones near the resort's mid-mountain elevation.
function nearest(list, lat, lon, elevFt) {
  let best = null;
  for (const s of list) {
    const mi = miles(lat, lon, s.latitude, s.longitude);
    if (mi > 25) continue;
    const score = mi + Math.abs((s.elevation || elevFt) - elevFt) / 1000 * 4;
    if (!best || score < best.score) best = { s, mi, score };
  }
  return best;
}

const localDate = d => d.toLocaleDateString('en-CA'); // YYYY-MM-DD

async function stationData(triplets) {
  const out = {}, need = [];
  for (const t of triplets) {
    const c = snowCache.get(t);
    if (c && Date.now() - c.t < 60 * 60e3) out[t] = c.data; else need.push(t);
  }
  if (need.length) {
    const end = new Date(), begin = new Date(); begin.setDate(begin.getDate() - 7);
    const q = new URLSearchParams({ stationTriplets: need.join(','), elements: 'SNWD,WTEQ', duration: 'DAILY', beginDate: localDate(begin), endDate: localDate(end) });
    const r = await fetch(`${AWDB}/data?${q}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('SNOTEL data returned ' + r.status);
    const arr = await r.json();
    for (const st of arr) {
      const byDate = {};
      for (const el of st.data || []) {
        const code = el.stationElement?.elementCode;
        for (const v of el.values || []) {
          const day = String(v.date).slice(0, 10);
          byDate[day] = byDate[day] || { date: day, depth: null, swe: null };
          if (code === 'SNWD') byDate[day].depth = v.value;
          if (code === 'WTEQ') byDate[day].swe = v.value;
        }
      }
      const series = Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
      const d = series.map(s => s.depth).filter(v => v != null);
      const gain = n => { let g = 0; for (let i = Math.max(1, d.length - n); i < d.length; i++) g += Math.max(0, d[i] - d[i - 1]); return d.length > 1 ? g : null; };
      const data = { series, depth: d.length ? d[d.length - 1] : null, new24: gain(1), new72: gain(3) };
      out[st.stationTriplet] = data;
      snowCache.set(st.stationTriplet, { t: Date.now(), data });
    }
  }
  return out;
}

// r = "lat,lon,elevFt;lat,lon,elevFt;..."  ->  one result (or null) per resort, same order
async function snow(rParam) {
  const pts = rParam.split(';').slice(0, 60).map(p => p.split(',').map(Number));
  const list = await getStations();
  const picks = pts.map(([lat, lon, el]) => (Number.isFinite(lat) && Number.isFinite(lon) ? nearest(list, lat, lon, el || 6000) : null));
  const data = await stationData([...new Set(picks.filter(Boolean).map(p => p.s.stationTriplet))]);
  return picks.map(p => {
    if (!p || !data[p.s.stationTriplet]) return null;
    return { station: { name: p.s.name, triplet: p.s.stationTriplet, mi: Math.round(p.mi * 10) / 10, elev: Math.round(p.s.elevation || 0) }, ...data[p.s.stationTriplet] };
  });
}

// ---------- Simple per-visitor limit, so a public link can't burn through Reddit or Claude quotas ----------
const hits = new Map(); // ip -> { n, start }
function limited(req, max = 60, windowMin = 10) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now(), h = hits.get(ip);
  if (!h || now - h.start > windowMin * 60e3) { hits.set(ip, { n: 1, start: now }); return false; }
  h.n++;
  if (hits.size > 5000) hits.clear();
  return h.n > max;
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/healthz') { res.end('ok'); return; }
  if (u.pathname.startsWith('/api/') && limited(req)) {
    res.statusCode = 429; res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'Too many requests. Try again in a few minutes.' }));
  }
  if (u.pathname === '/api/snow') {
    res.setHeader('Content-Type', 'application/json');
    try { res.end(JSON.stringify(await snow(u.searchParams.get('r') || ''))); }
    catch (e) { res.end(JSON.stringify({ error: e.message })); }
    return;
  }
  if (u.pathname === '/api/chatter') {
    const name = (u.searchParams.get('name') || '').slice(0, 80);
    res.setHeader('Content-Type', 'application/json');
    if (!name) return res.end(JSON.stringify({ error: 'missing name' }));
    try { res.end(JSON.stringify(await chatter(name))); }
    catch (e) { res.end(JSON.stringify({ error: e.message })); }
    return;
  }
  if (u.pathname === '/' || u.pathname === '/index.html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
  }
  res.statusCode = 404; res.end('Not found');
}).listen(PORT, '0.0.0.0', () => {
  console.log(`Powder Finder running on port ${PORT} (open http://localhost:${PORT} locally)`);
  getStations().catch(e => console.log('SNOTEL station list will retry on first use:', e.message)); // warm up after a cold start
});
