module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Analysis-Managed','1');
  if (req.method!=='POST') return res.status(405).end();
  if (!/^application\/json\b/i.test(req.headers['content-type']||'')) return res.status(415).end();
  const {parseJob}=await import('../lib/analysis.mjs');
  const job=parseJob(req.body?.query);
  if (!job) return res.status(400).json({error:'invalid_job'});
  try {
    const {analyze}=await import('../lib/service.mjs');
    const {content,provider,reference,cached=false}=await analyze(job,req.body.refresh===true);
    if (reference) res.setHeader('X-Occupation-Id',reference);
    return res.status(200).json({choices:[{message:{content}}],provider,reference,cached});
  } catch(e) {
    if (e.reference) res.setHeader('X-Occupation-Id',e.reference);
    return res.status([429,503,504].includes(e.status)?e.status:502).end();
  }
};
