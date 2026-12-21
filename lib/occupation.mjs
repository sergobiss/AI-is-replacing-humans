// Look up only a normalized Russian occupation term, without the full input,
// company names, grade, numbers or parenthetical comments.
const terms = new Map();
const agent = 'AI-Professions/1.0 (https://github.com/sergobiss/AI-is-replacing-humans)';
const norm = text => String(text ?? '').toLowerCase().replace(/ё/g,'е').replace(/[-‐‑–—]/g,' ').trim();

export async function occupationHint(job) {
  const name = job.candidate || job.key;
  if (!/^[а-я]{3,30}(?: [а-я]{3,30})?$/u.test(name) ||
      !/(?:лог|ист|ик|тель|арь|ер|ор|ант|ент|щик|чик|ник|вед|ный|истка|мейстер|граф|навт|ург|мен|ар|ец|ье)$/u.test(name)) return null;
  const cached = terms.get(name);
  if (cached?.expires>Date.now()) return cached.hint;
  try {
    const params = new URLSearchParams({action:'wbsearchentities',language:'ru',uselang:'en',
      type:'item',format:'json',limit:'5',search:name});
    const response = await fetch('https://www.wikidata.org/w/api.php?'+params, {
      headers:{'User-Agent':agent}, signal:AbortSignal.timeout(1800)
    });
    if (!response.ok) return null;
    const {search} = await response.json();
    const found = search.find(item =>
      norm(item.match?.text)===name && /^Q\d+$/.test(item.id) &&
      /^[a-z][a-z .'-]{2,55}$/i.test(item.label) &&
      /\b(?:profession|occupation|person|someone|one who|worker|expert|specialist|professional|practitioner|engineer|scientist|artisan|researcher|artist|technician|job|skilled trade)\b/i.test(item.description) &&
      !/\b(?:fictional|character|surname|disambiguation|film|series|novel|album)\b/i.test(item.description));
    const hint = found ? {id:found.id, label:found.label, description:found.description.slice(0,170)} : null;
    if (terms.size>=300) terms.delete(terms.keys().next().value);
    terms.set(name,{hint, expires:Date.now()+3600000});
    return hint;
  } catch {
    // The dictionary is an optional disambiguation aid, not a condition for analysis.
    return null;
  }
}
