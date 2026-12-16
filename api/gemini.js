// Runs on Vercel (server side). The Gemini key comes from the Vercel Environment Variable GEMINI_API_KEY,
// so it is never in the code, never on GitHub and never seen by visitors.
// Saves credits: one shared answer is reused for 60 minutes, cheapest models first, max 2 tries, thinking off.
const BASE = 'https://generativelanguage.googleapis.com/v1beta/';
const SHARE_MS = 60 * 60 * 1000;

let shared = { t: 0, v: null };          // last good answer, shared by all visitors on this server
let modelCache = { t: 0, list: [] };     // models this key can use (refreshed daily)
const bad = {};                          // models out of quota / retired, skipped for 1 hour

function score(n) {
  const v = /gemini-(\d+(?:\.\d+)?)/.exec(n);
  const ver = v ? parseFloat(v[1]) : 0;
  const tier = /flash-lite/.test(n) ? 3 : /flash/.test(n) ? 2 : 0;
  return tier * 100 + ver * 10 - (/(preview|exp)/.test(n) ? 8 : 0);
}

async function withTimeout(url, opts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, Object.assign({ signal: ctrl.signal }, opts)); }
  finally { clearTimeout(timer); }
}

async function listModels(key) {
  if (modelCache.list.length && Date.now() - modelCache.t < 24 * 3600 * 1000) return modelCache.list;
  try {
    const r = await withTimeout(BASE + 'models?pageSize=200&key=' + encodeURIComponent(key), {}, 8000);
    if (!r.ok) return [];
    const j = await r.json();
    const list = (j.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => String(m.name).replace(/^models\//, ''))
      .filter(n => /^gemini-/.test(n) && !/(image|tts|live|audio|embedding|robotics|computer|native|vision|learnlm|pro|thinking)/i.test(n))
      .sort((a, b) => score(b) - score(a));
    if (list.length) modelCache = { t: Date.now(), list };
    return list;
  } catch (e) { return []; }
}

module.exports = async function (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }

  // Only allow calls coming from this website itself
  const origin = req.headers.origin || '';
  if (origin && req.headers.host && new URL(origin).host !== req.headers.host) { res.status(403).json({ error: 'Not allowed' }); return; }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const prompt = body && typeof body.prompt === 'string' ? body.prompt : '';
  if (!prompt || prompt.length > 12000) { res.status(400).json({ error: 'Bad request' }); return; }

  if (shared.v && Date.now() - shared.t < SHARE_MS) { res.status(200).json(shared.v); return; }

  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(500).json({ error: 'GEMINI_API_KEY is not set in Vercel Environment Variables (then redeploy).' }); return; }
  const now = Date.now();
  Object.keys(bad).forEach(k => { if (now - bad[k] > 3600 * 1000) delete bad[k]; });

  const found = await listModels(key);
  const models = found.concat(['gemini-2.5-flash-lite', 'gemini-2.5-flash'])
    .filter((m, i, a) => a.indexOf(m) === i && !bad[m]).slice(0, 2);
  if (!models.length) { res.status(429).json({ error: 'The AI is out of free quota for now. It usually resets within a day.' }); return; }

  const tried = [];
  for (const model of models) {
    const gen = { temperature: 0.3, maxOutputTokens: 2500, responseMimeType: 'application/json' };
    if (/gemini-2\.5-flash/.test(model)) gen.thinkingConfig = { thinkingBudget: 0 };
    try {
      const r = await withTimeout(BASE + 'models/' + model + ':generateContent?key=' + encodeURIComponent(key), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: gen })
      }, 20000);
      if (!r.ok) {
        const b = await r.text();
        const m = /"message":\s*"([^"]+)"/.exec(b);
        const msg = (m ? m[1] : b).slice(0, 110);
        tried.push(model + ' (HTTP ' + r.status + ': ' + msg + ')');
        if (r.status === 401 || r.status === 403 || /API key/i.test(msg)) { res.status(502).json({ error: 'AI key rejected: ' + msg }); return; }
        if (r.status === 429 || r.status === 404) bad[model] = Date.now();
        continue;
      }
      const j = await r.json();
      const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
      const text = (parts || []).map(p => p.text || '').join('');
      if (!text) { tried.push(model + ' (empty answer)'); continue; }
      const out = { model, text };
      shared = { t: Date.now(), v: out };
      res.status(200).json(out);
      return;
    } catch (e) {
      tried.push(model + ' (' + (e && e.name === 'AbortError' ? 'no answer in 20 s' : 'network error') + ')');
    }
  }
  res.status(502).json({ error: 'No working AI model. Tried: ' + tried.join('; ') });
};
