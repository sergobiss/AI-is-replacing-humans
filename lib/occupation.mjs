// Restrict lookups to short Cyrillic terms. Use the complete name (including
// a hyphen if present), never a substring match for a narrower specialty.
const terms = new Map();
const agent = 'AI-Professions/1.0 (https://github.com/sergobiss/AI-is-replacing-humans)';
const norm = text => String(text ?? '').toLowerCase().replace(/ё/g,'е').replace(/[-‐‑–—]/g,' ').trim();

export async function occupationHint(job) {
  const name = job.candidate || job.key;
  const term = !job.candidate && /^[а-яё]+-[а-яё]+$/iu.test(job.source)
    ? job.source.toLowerCase() : name;
  if (!/^[а-я]{3,30}(?: [а-я]{3,30})?$/u.test(name) ||
      !/(?:лог|ист|ик|тель|арь|ер|ор|ант|ент|щик|чик|ник|вед|ный|ский|ская|истка|мейстер|граф|навт|ург|мен|ар|ец|ье|пед|иатр|евт|врач|ья|антка|ница|щица|ологиня|ничий|ат)$/u.test(name)) return null;
  const cached = terms.get(term);
  if (cached?.expires>Date.now()) return cached.hint;
  try {
    const params = new URLSearchParams({action:'wbsearchentities',language:'ru',uselang:'en',
      type:'item',format:'json',limit:'5',search:term});
    const response = await fetch('https://www.wikidata.org/w/api.php?'+params, {
      headers:{'User-Agent':agent}, signal:AbortSignal.timeout(1800)
    });
    if (!response.ok) return null;
    const {search} = await response.json();
    const found = search.find(item =>
      norm(item.match?.text)===name && /^Q\d+$/.test(item.id) &&
      /^[a-z][a-z .'-]{2,55}$/i.test(item.label) &&
      /\b(?:profession|occupation|person|someone|one who|worker|expert|specialist|professional|practitioner|engineer|scientist|artisan|researcher|artist|technician|job|skilled trade|therapist|clinician|physician|educator|officer|medical specialty)\b/i.test(item.description) &&
      !/\b(?:fictional|character|surname|disambiguation|film|series|novel|album)\b/i.test(item.description));
    const hint = found ? {id:found.id, label:found.label, description:found.description.slice(0,170)} : null;
    if (terms.size>=300) terms.delete(terms.keys().next().value);
    terms.set(term,{hint, expires:Date.now()+3600000});
    return hint;
  } catch {
    // The dictionary is an optional disambiguation aid, not a condition for analysis.
    return null;
  }
}
