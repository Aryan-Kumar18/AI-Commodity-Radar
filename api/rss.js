// Runs on Vercel (server side). Fetches Google News RSS for the site, so the browser never has to.
// Cached for 30 minutes on Vercel's network, shared by all visitors.
module.exports = async function (req, res) {
  try {
    const q = String((req.query && req.query.q) || '').slice(0, 200);
    if (!q) { res.status(400).send('missing q'); return; }
    const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=en-IN&gl=IN&ceid=IN:en';
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) { res.status(502).send('google news ' + r.status); return; }
    const text = await r.text();
    res.setHeader('Content-Type', 'text/xml; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
    res.status(200).send(text);
  } catch (e) {
    res.status(502).send('rss error');
  }
};
