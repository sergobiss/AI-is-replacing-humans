// Fixed-purpose Vercel function. Only a job title comes from the browser.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return res.status(415).end();
  const {parseJob,modelBody} = await import('../lib/analysis.mjs');
  const job = parseJob(req.body?.query);
  if (!job) return res.status(400).json({error:'invalid_job'});
  try {
    const response = await fetch('https://vireonix.ai/v1/chat/completions', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(modelBody(job.source,'auto',req.body.retry===true)),
      signal:AbortSignal.timeout(42000)
    });
    if (!response.ok) return res.status(response.status === 429 ? 429 : 502).end();
    const content = (await response.json())?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) return res.status(502).end();
    return res.status(200).json({choices:[{message:{content}}]});
  } catch (e) {
    return res.status(e.name === 'TimeoutError' ? 504 : 502).end();
  }
};
