// Fixed-purpose Vercel function. Only a job title comes from the browser.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return res.status(415).end();
  const {parseJob,modelBody} = await import('../lib/analysis.mjs');
  const job = parseJob(req.body?.query);
  if (!job) return res.status(400).json({error:'invalid_job'});
  try {
    const {occupationHint} = await import('../lib/occupation.mjs');
    const hint = await occupationHint(job);
    if (hint) res.setHeader('X-Occupation-Id',hint.id);
    const response = await fetch('https://vireonix.ai/v1/chat/completions', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(modelBody(job.source,'auto',req.body.retry===true,hint,req.body.format==='json')),
      signal:AbortSignal.timeout(42000)
    });
    if (!response.ok) return res.status(response.status === 429 ? 429 : 502).end();
    const content = (await response.json())?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) return res.status(502).end();
    if (!content.includes('|') && !content.includes('{') && content.length<900) {
      if (/(?:rate[ _-]?limit|quota|hourly (?:input|output|token) limit|too many requests|usage limit|лимит запросов|квот[аы])/i.test(content))
        return res.status(429).end();
      if (/(?:busy|capacity|overloaded|unavailable|try again|high demand|временно недоступ|перегруж)/i.test(content))
        return res.status(503).end();
    }
    return res.status(200).json({choices:[{message:{content}}],reference:hint?.id});
  } catch (e) {
    return res.status(e.name === 'TimeoutError' ? 504 : 502).end();
  }
};
