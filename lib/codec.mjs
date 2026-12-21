import {parseJob} from './analysis.mjs';
import {referenceProfile} from './profiles.mjs';

const ALLOWED_GRADES = new Set(['Junior', 'Middle', 'Senior', 'Специалист']);
const ALLOWED_SKILL_CATEGORIES = new Set([
  'ИИ-инструменты',
  'Профессиональные',
  'Гибкие навыки',
]);

export class ApiError extends Error {
  constructor(message, code, status = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

function resolveScenarioTag(percent) {
  if (percent >= 65) return 'Высокий риск замены';
  if (percent >= 35) return 'Частичная автоматизация';
  return 'ИИ как ассистент';
}

function toPositiveInt(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.round(num);
}

function roundToThousand(num) {
  return Math.max(1000, Math.round(num / 1000) * 1000);
}

function sanitizeString(value, maxLength = 300) {
  if (typeof value !== 'string') return '';
  const cleaned = value.trim().replace(/\s+/g, ' ');
  return cleaned.length > maxLength
    ? `${cleaned.slice(0, maxLength - 1).trim()}…`
    : cleaned;
}

function parseRows(text) {
  const result = { valid:true, ai:[], human:[], skills:[] };
  if (/^INVALID[.!]?$/i.test(text)) return {valid:false};
  for (const line of text.replace(/[｜│]/g,'|').split(/\r?\n/)) {
    const cells = line.trim().replace(/^[\s|*\d.\-)]+/,'').replace(/\|$/,'').split('|')
      .map(s=>s.trim().replace(/^\*\*|\*\*$/g,'').trim());
    const [tag,...values] = cells;
    switch (tag.toUpperCase().replace(/[:\s\d]+$/,'')) {
      case 'P': case 'Р': case 'П':
        if (result.title) return null;
        [result.title, result.industry, ...result.salary]=values;
        break;
      case 'A': case 'А': case 'AI': case 'ИИ': result.ai.push(values); break;
      case 'H': case 'Н': case 'HUMAN': case 'Ч': result.human.push(values); break;
      case 'S': result.skills.push(values); break;
      case 'F': result.forecast=values.join(' '); break;
    }
  }
  return result.title ? result : null;
}

function parseModelOutput(rawContent) {
  if (typeof rawContent !== 'string' || !rawContent.trim()) {
    throw new ApiError('Сервер вернул пустой ответ.', 'PARSE');
  }

  let cleaned = rawContent
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const rows = parseRows(cleaned);
  if (rows) return rows;
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');

  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new ApiError('Сервис ИИ не передал данные по задачам.', 'PARSE');
  }

  cleaned = cleaned.slice(firstBrace, lastBrace + 1);

  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Root JSON is not an object');
    }
    return parsed;
  } catch {
    throw new ApiError('Не удалось разобрать JSON из ответа модели.', 'PARSE');
  }
}

function validateAndNormalizeData(raw) {
  if (typeof raw.is_valid_job !== 'boolean') {
    throw new ApiError('Ответ модели не соответствует схеме данных.', 'SCHEMA');
  }

  if (!raw.is_valid_job) {
    return {
      is_valid_job: false,
      error_message:
        sanitizeString(raw.error_message, 160) ||
        'Введённый запрос не похож на название профессии. Уточните должность.',
      profession: { normalized_title: null, industry: null, grade: null },
      salary: { currency: null, format: null, min: 0, median: 0, max: 0 },
      replacement_risk_percent: 0,
      scenario_tag: null,
      forecast_2026_2035: null,
      ai_tasks: [],
      human_tasks: [],
      cost_comparison: {
        employee_monthly_cost_rub: 0,
        ai_stack_monthly_cost_rub: 0,
        ai_tools_examples: [],
      },
      recommended_skills: [],
    };
  }

  const title = sanitizeString(raw.profession?.normalized_title, 60);
  const industry = sanitizeString(raw.profession?.industry, 60);
  const rawGrade = sanitizeString(raw.profession?.grade, 20);
  const grade = ALLOWED_GRADES.has(rawGrade) ? rawGrade : 'Специалист';

  if (!title) {
    throw new ApiError('Модель не вернула название профессии.', 'SCHEMA');
  }

  const salaryNums = [
    toPositiveInt(raw.salary?.min),
    toPositiveInt(raw.salary?.median),
    toPositiveInt(raw.salary?.max),
  ].sort((a, b) => a - b);

  const [minSalary, medianSalary, maxSalary] = salaryNums;
  const hasSalary = minSalary > 0 && minSalary < medianSalary && medianSalary < maxSalary;

  const rawRisk = Number(raw.replacement_risk_percent);
  if (!Number.isFinite(rawRisk)) {
    throw new ApiError('Модель не вернула процент риска замены.', 'SCHEMA');
  }
  const replacementRisk = Math.min(95, Math.max(5, Math.round(rawRisk)));
  const scenarioTag = resolveScenarioTag(replacementRisk);

  const forecast = sanitizeString(raw.forecast_2026_2035, 420);
  if (!forecast) {
    throw new ApiError('Отсутствует прогноз трансформации.', 'SCHEMA');
  }

  const aiTasks = Array.isArray(raw.ai_tasks)
    ? raw.ai_tasks
        .map((item) => ({
          task: sanitizeString(item?.task, 110),
          ai_tool_type: sanitizeString(item?.ai_tool_type, 75),
        }))
        .filter((item) => item.task && item.ai_tool_type)
        .slice(0, 5)
    : [];

  const humanTasks = Array.isArray(raw.human_tasks)
    ? raw.human_tasks
        .map((item) => ({
          task: sanitizeString(item?.task, 110),
          reason: sanitizeString(item?.reason, 140),
        }))
        .filter((item) => item.task && item.reason)
        .slice(0, 5)
    : [];

  if (aiTasks.length < 3 || humanTasks.length < 3) {
    throw new ApiError('Неполная декомпозиция задач.', 'SCHEMA');
  }

  const aiToolsExamples = Array.isArray(raw.cost_comparison?.ai_tools_examples)
    ? raw.cost_comparison.ai_tools_examples
        .map((tool) => sanitizeString(tool, 80))
        .filter(Boolean)
        .slice(0, 4)
    : [];

  const recommendedSkills = Array.isArray(raw.recommended_skills)
    ? raw.recommended_skills
        .map((skill) => {
          const category = sanitizeString(skill?.category, 30);
          return {
            name: sanitizeString(skill?.name, 70),
            category: ALLOWED_SKILL_CATEGORIES.has(category)
              ? category
              : 'Профессиональные',
            advice: sanitizeString(skill?.advice, 175),
          };
        })
        .filter((skill) => skill.name && skill.advice)
        .slice(0, 5)
    : [];

  if (aiToolsExamples.length < 1) {
    throw new ApiError('Отсутствуют типы инструментов.', 'SCHEMA');
  }

  return {
    is_valid_job: true,
    error_message: null,
    profession: {
      normalized_title: title,
      industry: industry || 'Межотраслевая специализация',
      grade,
    },
    salary: hasSalary ? {
      currency: 'RUB', format: 'на руки (net), в месяц',
      min: minSalary, median: medianSalary, max: maxSalary,
    } : {min:null, median:null, max:null, format:'Нет оценки. Зарплату можно указать в калькуляторе.'},
    replacement_risk_percent: replacementRisk,
    scenario_tag: scenarioTag,
    forecast_2026_2035: forecast,
    ai_tasks: aiTasks,
    human_tasks: humanTasks,
    cost_comparison: {
      employee_monthly_cost_rub: raw.cost_comparison?.employee_monthly_cost_rub ?? null,
      ai_stack_monthly_cost_rub: raw.cost_comparison?.ai_stack_monthly_cost_rub ?? null,
      ai_tools_examples: aiToolsExamples,
    },
    recommended_skills: recommendedSkills,
  };
}

function capitalizeTitle(text) {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

// Some models emit formatted numbers (e.g. "12,5 %" or "90 000 ₽").
function numeric(value, unit) {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  const text = value.trim().replace(unit,'').trim().replace(',','.');
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : NaN;
}

function readSalary(raw) {
  const values = Array.isArray(raw) ? raw : [raw?.min, raw?.median, raw?.max];
  const [min, median, max] = values.map(v => numeric(
    typeof v === 'string' ? v.replace(/(\d)\s+(?=\d{3}(?:\D|$))/g,'$1') : v, /(?:₽|руб\.?|RUB)$/iu
  ));
  if (values.length !== 3 || ![min,median,max].every(Number.isSafeInteger) ||
      !(min >= 1000 && min < median && median < max && max <= 10000000)) return null;
  return {min,median,max};
}

// Normalize relative durations in hundredths of a percentage point.
// Assign rounding remainders deterministically so the visible shares add up to 100%.
function taskWeights(tasks) {
  const total = tasks.reduce((sum,t) => sum + t[2], 0);
  const exact = tasks.map(t => 10000 * t[2] / total);
  const units = exact.map(Math.floor);
  const order = exact.map((x,i) => ({i, fraction:x - units[i]}))
    .sort((a,b) => b.fraction - a.fraction);
  const left = 10000 - units.reduce((a,b) => a+b,0);
  for (const {i} of order.slice(0,left)) units[i]++;
  return tasks.map((t,i) => [units[i]/100, t[3]]);
}

// Match a specialization across inflection, a single missed letter or transposition.
function titleMatches(word, title) {
  if (title.key.includes(word.slice(0, Math.min(word.length - 1, 5)))) return true;
  return title.parts.some(other => {
    if (Math.abs(other.length - word.length) > 1) return false;
    let i = 0;
    while (i < word.length && word[i] === other[i]) i++;
    if (word.length !== other.length) {
      return word.length > other.length ? word.slice(i+1) === other.slice(i)
        : word.slice(i) === other.slice(i+1);
    }
    return word.slice(i+1) === other.slice(i+1) ||
      (word[i] === other[i+1] && word[i+1] === other[i] && word.slice(i+2) === other.slice(i+2));
  });
}

function decodeProfile(raw, job, previousProfiles = []) {
  const fail = () => { throw new ApiError('Получен неполный или неподходящий профиль.', 'SCHEMA'); };
  if (raw.valid === false) return validateAndNormalizeData({is_valid_job:false,
    error_message:'Не удалось подтвердить профессию. Укажите точное название и специализацию.'});
  const label = v => typeof v === 'string' && v.trim().length > 1;
  if (raw.valid!==true || !label(raw.title) || !label(raw.industry)
      || ![raw.ai,raw.human].every(a=>Array.isArray(a) && a.length>=3 && a.length<=5)) fail();

  const title = parseJob(raw.title);
  if (!title || (job.candidate && title.key===job.key)) fail();
  // Full aliases distinguish known roles even across languages (bartender vs бариста).
  const requested = referenceProfile(job);
  const returned = referenceProfile(title);
  if (requested && returned && requested !== returned) fail();
  // Preserve specializations. A related occupation may have very different tasks.
  const specialty = job.parts.find(w=>/^(стоматолог|терапевт|хирург|кардиолог|педиатр|психолог|ветеринар)$/.test(w));
  if (specialty && !title.key.includes(specialty)) fail();
  if (!job.parts.includes('хирург') && specialty && title.key.includes('хирург')) fail();
  const significant = job.parts.filter(w=>w.length>=4 && !/^(?:врач|инженер|специалист|менеджер|мастер|сотрудник|работник)$/.test(w));
  if (!(requested && requested === returned) && significant.length && significant.every(w=>/^[а-я]+$/u.test(w)) && /^[а-я ]+$/u.test(title.key)
      && !significant.some(w=>titleMatches(w,title))) fail();

  const tasks = [...raw.ai,...raw.human].map(row => {
    if (!Array.isArray(row) || !label(row[0]) || !label(row[1])) fail();
    const weight = numeric(row[2],/%$/);
    const part = numeric(row[3],/%$/);
    if (!(weight>0 && weight<=100 && part>=0 && part<=100)) fail();
    return [sanitizeString(row[0],110),row[1],weight,part];
  });
  const fingerprint = rows => rows.map(t=>t.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,'')).sort();
  const taskNames = fingerprint(tasks.map(t=>t[0]));
  if (new Set(taskNames).size!==tasks.length) fail();
  for (const previous of previousProfiles) {
    if (!previous.weights || parseJob(previous.profession.normalized_title)?.key===title.key) continue;
    const previousNames = fingerprint([...previous.ai_tasks,...previous.human_tasks].map(t=>t.task));
    if (taskNames.length===previousNames.length && taskNames.every((name,i)=>name===previousNames[i])) fail();
  }
  const weights=taskWeights(tasks);
  const exposure=weights.reduce((sum,[share,part])=>sum+share*part,0)/100;
  const tools=[...new Set(tasks.slice(0,raw.ai.length).map(t=>sanitizeString(t[1],75)))];
  const skills=(Array.isArray(raw.skills) ? raw.skills : [])
    .filter(s=>Array.isArray(s) && label(s[0]) && label(s[2]))
    .map(([name,category,advice])=>({name,category,advice}));
  if (!skills.length) {
    // When advice is omitted, build practice suggestions from the concrete task pairs.
    for (const [task,tool] of tasks.slice(0,2)) {
      skills.push({name:tool, category:'ИИ-инструменты',
        advice:'Сравните результат с ручной проверкой на задаче «' + task + '».'});
    }
    for (const [task,reason] of tasks.slice(raw.ai.length,raw.ai.length+2)) {
      skills.push({name:task, category:'Профессиональные',advice:reason});
    }
  }
  const result=validateAndNormalizeData({
    is_valid_job:true,
    profession:{normalized_title:capitalizeTitle(raw.title),industry:raw.industry,grade:job.grade||raw.grade},
    salary:readSalary(raw.salary), replacement_risk_percent:exposure,
    forecast_2026_2035:label(raw.forecast) ? raw.forecast :
      'До 2035 года ИИ может ускорить задачу «' + tasks[0][0] +
      '». Задача «' + tasks[raw.ai.length][0] + '» по-прежнему потребует участия человека.',
    ai_tasks:tasks.slice(0,raw.ai.length).map(([task,ai_tool_type])=>({task,ai_tool_type})),
    human_tasks:tasks.slice(raw.ai.length).map(([task,reason])=>({task,reason})),
    recommended_skills:skills, cost_comparison:{ai_tools_examples:tools}
  });
  result.weights=weights;
  if (job.candidate === title.key) result.correctedTitle = result.profession.normalized_title;
  return result;
}

export { resolveScenarioTag, roundToThousand, capitalizeTitle, validateAndNormalizeData, parseModelOutput, decodeProfile };
