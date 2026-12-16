// Runs on Vercel (server side). Cached for 30 minutes and shared by all visitors,
// which saves NewsData credits.
module.exports = async function (req, res) {
  try {
    const key = process.env.NEWSDATA_API_KEY;
    if (!key) { res.status(500).json({ status: 'error', results: { message: 'NEWSDATA_API_KEY is not set in Vercel Environment Variables' } }); return; }
    const q = 'gold OR silver OR "federal reserve" OR inflation OR "interest rate" OR "US dollar"';
    const url = 'https://newsdata.io/api/1/latest?apikey=' + encodeURIComponent(key) + '&language=en&q=' + encodeURIComponent(q);
    const r = await fetch(url);
    const j = await r.json();
    if (j.status === 'success') res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
    res.status(r.ok ? 200 : 502).json(j);
  } catch (e) {
    res.status(502).json({ status: 'error', results: { message: 'newsdata fetch failed' } });
  }
};
