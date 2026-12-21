import {referenceProfile} from './lib/profiles.mjs';
import {parseJob,modelBody,SYSTEM_PROMPT} from './lib/analysis.mjs';
export { SYSTEM_PROMPT };

export const API_PROVIDERS = {
  // 1. Бесплатный OpenAI-совместимый API без регистрации, аккаунта и ключа
  vireonix: {
    label: 'Vireonix AI (без ключа)',
    endpoint: 'https://vireonix.ai/v1/chat/completions',
    model: 'auto',
    requiresKey: false,
    supportsJsonMode: false,
  },

  // 2. Российский шлюз без VPN (если появится свой ключ ProxyAPI)
  proxyapi: {
    label: 'ProxyAPI (РФ, без VPN)',
    endpoint: 'https://api.proxyapi.ru/openai/v1/chat/completions',
    model: 'gpt-4o-mini',
    requiresKey: true,
    supportsJsonMode: true,
  },

  // 3. Бесплатный тир Groq (https://console.groq.com/keys)
  groq: {
    label: 'Groq Free',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'openai/gpt-oss-120b',
    requiresKey: true,
    supportsJsonMode: true,
  },

  // 4. Бесплатный тир NVIDIA NIM (https://build.nvidia.com)
  nvidia: {
    label: 'NVIDIA NIM (DeepSeek)',
    endpoint: 'https://integrate.api.nvidia.com/v1/chat/completions',
    model: 'deepseek-ai/deepseek-v4.1-flash',
    requiresKey: true,
    supportsJsonMode: false,
  },

  // 5. Прямой официальный DeepSeek API
  deepseek: {
    label: 'DeepSeek API',
    endpoint: 'https://api.deepseek.com/v1/chat/completions',
    model: 'deepseek-chat',
    requiresKey: true,
    supportsJsonMode: true,
  },

  // 6. Локальная нейросеть через Ollama (если установлена на ПК)
  ollama: {
    label: 'Локальная LLM (Ollama)',
    endpoint: 'http://127.0.0.1:11434/v1/chat/completions',
    model: 'qwen2.5:7b',
    requiresKey: false,
    supportsJsonMode: true,
  },
};

export const API_CONFIG = {
  provider: 'vireonix',
  apiKey: '',
  useLocalServerProxy: true, // Использовать POST /api/proxy из server.js (обходит CORS)
  autoOfflineFallback: true, // Автоматически переходить в офлайн-режим при блокировке сети
  forceOffline: false, // Поставьте true для мгновенной работы без сетевых попыток
  temperature: 0.2,
  maxTokens: 3200,
  timeoutMs: 46500,
};

const ALLOWED_GRADES = new Set(['Junior', 'Middle', 'Senior', 'Специалист']);
const ALLOWED_SKILL_CATEGORIES = new Set([
  'ИИ-инструменты',
  'Профессиональные',
  'Гибкие навыки',
]);

const analysisCache = new Map();
const sessionKey = 'ai-job:valid-profiles:v1';

// Keep only successful online results, scoped to this tab and the full query.
// A reload or a trip to the calculator should not lose a usable answer.
function sessionResults() {
  try {
    const rows = JSON.parse(sessionStorage.getItem(sessionKey));
    return Array.isArray(rows) ? rows.filter(row => row?.expires > Date.now()).slice(0,10) : [];
  } catch { return []; }
}

function restoreProfile(query) {
  const saved = sessionResults().find(row=>row.query===query)?.data;
  if (!saved?.is_valid_job) return;
  try {
    const data = validateAndNormalizeData(saved);
    const count = data.ai_tasks.length + data.human_tasks.length;
    if (!Array.isArray(saved.weights) || saved.weights.length!==count ||
        !saved.weights.every(pair=>Array.isArray(pair) && pair.length===2 &&
          pair.every(x=>Number.isFinite(x) && x>=0 && x<=100))) return;
    data.weights = saved.weights;
    if (/^Q\d+$/.test(saved.reference)) data.reference = saved.reference;
    if (saved.correctedTitle) data.correctedTitle = data.profession.normalized_title;
    data._meta = {mode:'cache', providerLabel:'Предыдущий расчёт', fallbackReason:null};
    return data;
  } catch { return; }
}

function rememberProfile(query, data) {
  if (analysisCache.size>=100) analysisCache.delete(analysisCache.keys().next().value);
  analysisCache.set(query, structuredClone(data));
  try {
    const rows = sessionResults().filter(row=>row.query!==query);
    rows.unshift({query,data,expires:Date.now()+3600000});
    sessionStorage.setItem(sessionKey,JSON.stringify(rows.slice(0,10)));
  } catch { /* Storage is optional. The in-memory result remains available. */ }
}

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

/* ==========================================================================
   АВТОНОМНЫЙ ОФЛАЙН-ДВИЖОК (срабатывает автоматически при блокировке сети)
   ========================================================================== */

const CURATED_PROFESSIONS = [
  {
    data: {
      profession: { normalized_title: 'Бухгалтер', industry: 'Финансы, учёт и аудит', grade: 'Специалист' },
      salary: { min: 65000, median: 95000, max: 155000 },
      replacement_risk_percent: 68,
      forecast_2026_2035:
        'К 2030 году рутинный ввод первичной документации, сверки и типовые расчёты практически полностью перейдут к ИИ-модулям и ЭДО. Спрос сместится от рядовых операционистов к финансовым контролёрам и налоговым консультантам. Специалисты, освоившие аудит автоматизированных учётов, сохранят высокий доход.',
      ai_tasks: [
        { task: 'Распознавание и занесение первичных документов (УПД, акты, накладные) в учётную систему', ai_tool_type: 'OCR-системы с ИИ-классификацией реквизитов' },
        { task: 'Автоматическая сверка расчётов с контрагентами и поиск расхождений в реестрах', ai_tool_type: 'RPA-скрипты и алгоритмы поиска аномалий' },
        { task: 'Подготовка черновиков типовых налоговых деклараций и расчёт страховых взносов', ai_tool_type: 'Интеллектуальные модули учётных систем (1С/ERP)' },
        { task: 'Классификация банковских выписок и разноска платежей по статьям затрат', ai_tool_type: 'ML-классификаторы финансовых транзакций' },
        { task: 'Мониторинг изменений Налогового кодекса и подбор профильных разъяснений', ai_tool_type: 'LLM-ассистенты с базой правовых актов (RAG)' },
      ],
      human_tasks: [
        { task: 'Подписание финансовой и налоговой отчётности с принятием юридической ответственности', reason: 'Законодательство требует персональной материальной и административной ответственности должностного лица.' },
        { task: 'Защита позиции компании при проверках и спорах с налоговыми органами', reason: 'Требуется правовая аргументация в нестандартных ситуациях и живые переговоры с инспекторами.' },
        { task: 'Построение законной налоговой модели под структуру бизнеса и сделки', reason: 'Необходима оценка деловых рисков и учёт скрытых нюансов договоров.' },
        { task: 'Консультирование руководства по кассовым разрывам и крупным инвестициям', reason: 'Нужен контекст стратегии собственника, деловая интуиция и доверительная коммуникация.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 160000,
        ai_stack_monthly_cost_rub: 52000,
        ai_tools_examples: [
          'ИИ-модули распознавания первички для 1С и ЭДО',
          'Корпоративный LLM-ассистент с базой НК РФ и ПБУ',
          'RPA-платформы для автосверки банковских выписок',
          'BI-сервисы с ИИ-контролем финансовых аномалий',
        ],
      },
      recommended_skills: [
        { name: 'Аудит и настройка ИИ-модулей в 1С и ERP', category: 'ИИ-инструменты', advice: 'Научитесь проверять правила авторазноски и отлавливать системные ошибки ИИ — это переведёт вас в роль контролёра.' },
        { name: 'Налоговое планирование и оценка рисков', category: 'Профессиональные', advice: 'Углубитесь в сложные режимы налогообложения и судебную практику — решения на стыке права и бизнеса не автоматизируются.' },
        { name: 'Управленческий учёт и финмоделирование', category: 'Профессиональные', advice: 'Освойте расчёт юнит-экономики и прогнозирование денежных потоков, чтобы напрямую влиять на прибыль компании.' },
        { name: 'Промпт-анализ договоров на финансовые риски', category: 'ИИ-инструменты', advice: 'Используйте LLM для первичной проверки контрактов, сокращая рутинную вычитку в несколько раз.' },
        { name: 'Бизнес-коммуникация с собственниками', category: 'Гибкие навыки', advice: 'Умение переводить цифры баланса в ясные управленческие решения делает специалиста незаменимым.' },
      ],
    },
  },
  {
    supportsGradeScaling: true,
    data: {
      profession: { normalized_title: 'Frontend-разработчик', industry: 'Информационные технологии', grade: 'Middle' },
      salary: { min: 130000, median: 195000, max: 310000 },
      replacement_risk_percent: 54,
      forecast_2026_2035:
        'Кодогенераторы забирают типовую вёрстку, создание CRUD-компонентов и написание базовых тестов, резко повышая порог входа для новичков. В 2026–2035 годах востребованными останутся инженеры, проектирующие сложную клиентскую архитектуру, производительность и интеграцию с бэкендом.',
      ai_tasks: [
        { task: 'Генерация адаптивной HTML/CSS-вёрстки и типовых UI-компонентов по макетам', ai_tool_type: 'ИИ-кодогенераторы и плагины Design-to-Code' },
        { task: 'Написание шаблонного кода форм, валидации и интеграции с REST/GraphQL API', ai_tool_type: 'ИИ-ассистенты в IDE (Copilot, Cursor, Windsurf)' },
        { task: 'Автоматическая генерация unit-тестов, Storybook-документации и рефакторинг', ai_tool_type: 'Агентные инструменты тестирования и линтинга' },
        { task: 'Поиск очевидных багов, утечек типов TypeScript и объяснение чужого кода', ai_tool_type: 'LLM-анализаторы репозиториев и Code Review боты' },
      ],
      human_tasks: [
        { task: 'Проектирование масштабируемой архитектуры фронтенда и стейт-менеджмента', reason: 'Требуется понимание бизнес-домена и долгосрочных последствий технических компромиссов.' },
        { task: 'Отладка плавающих багов производительности, рендеринга и кроссбраузерности', reason: 'Сложные проблемы на стыке сети, браузерного движка и сторонних библиотек требуют инженерной интуиции.' },
        { task: 'Согласование UX-сценариев и продуктовых ограничений с дизайнерами и бэкендом', reason: 'Нужна живая коммуникация, выявление невысказанных требований и защита интересов пользователя.' },
        { task: 'Ответственность за безопасность клиентских данных и стабильность релизов в продакшне', reason: 'Финальную проверку архитектурных рисков и инцидентов несёт инженер команды.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 328000,
        ai_stack_monthly_cost_rub: 88000,
        ai_tools_examples: [
          'ИИ-IDE и кодогенераторы (Cursor, GitHub Copilot)',
          'Агентные инструменты автотестирования (Playwright + LLM)',
          'Системы автоматического ИИ-ревью Pull Request',
          'Инструменты конвертации макетов Figma в компоненты',
        ],
      },
      recommended_skills: [
        { name: 'Агентная разработка и валидация ИИ-кода', category: 'ИИ-инструменты', advice: 'Учитесь декомпозировать задачи для ИИ-агентов и быстро находить скрытые архитектурные дефекты в сгенерированном коде.' },
        { name: 'Системная архитектура и оптимизация Web Vitals', category: 'Профессиональные', advice: 'Глубокое понимание работы браузера, рендеринга и кэширования отличает сильного инженера от генератора шаблонного кода.' },
        { name: 'Смежные навыки Backend и API-дизайна', category: 'Профессиональные', advice: 'Понимание контрактов API, безопасности и БД позволяет закрывать продуктовую фичу целиком.' },
        { name: 'Продуктовое мышление и работа с требованиями', category: 'Гибкие навыки', advice: 'Способность предложить бизнесу более простое и эффективное решение ценится выше скорости набора кода.' },
      ],
    },
  },
  {
    supportsGradeScaling: true,
    data: {
      profession: { normalized_title: 'Backend-разработчик', industry: 'Информационные технологии', grade: 'Middle' },
      salary: { min: 150000, median: 230000, max: 360000 },
      replacement_risk_percent: 44,
      forecast_2026_2035:
        'ИИ ускоряет написание типовых сервисов, SQL-запросов и автотестов в 2–3 раза, сокращая потребность в массовом найме стажёров. Роль инженера смещается к проектированию высоконагруженных систем, отказоустойчивости, безопасности и оркестрации ИИ-агентов.',
      ai_tasks: [
        { task: 'Генерация CRUD-эндпоинтов, DTO, миграций БД и OpenAPI-документации', ai_tool_type: 'ИИ-ассистенты в IDE и кодовые агенты' },
        { task: 'Написание модульных и интеграционных тестов с генерацией мок-данных', ai_tool_type: 'LLM-инструменты автотестирования' },
        { task: 'Первичный анализ логов, стектрейсов и оптимизация шаблонных SQL-запросов', ai_tool_type: 'AIOps-платформы и ИИ-профайлеры' },
        { task: 'Рефакторинг легаси-модулей и перевод кода между версиями фреймворков', ai_tool_type: 'Автономные рефакторинг-агенты' },
      ],
      human_tasks: [
        { task: 'Проектирование распределённой архитектуры под пиковые нагрузки и сбои', reason: 'Требуется системный взгляд на компромиссы между консистентностью, задержками и бюджетом инфраструктуры.' },
        { task: 'Обеспечение информационной безопасности и защита от нестандартных уязвимостей', reason: 'Ошибки доступа и логики бизнеса критичны и требуют экспертного аудита человека.' },
        { task: 'Разбор критических инцидентов в продакшне и принятие решений при деградации сервисов', reason: 'В условиях неполных данных и цейтнота нужна инженерная ответственность.' },
        { task: 'Перевод сложных бизнес-процессов в устойчивую модель данных и контракты', reason: 'Необходимо взаимодействие со стейкхолдерами и понимание реальных ограничений бизнеса.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 386000,
        ai_stack_monthly_cost_rub: 105000,
        ai_tools_examples: [
          'Корпоративные ИИ-IDE (Cursor, JetBrains AI, Copilot)',
          'Системы статического ИИ-анализа безопасности (SAST + LLM)',
          'AIOps-мониторинг логов и инцидентов',
          'Локальные и облачные кодовые модели для автотестов',
        ],
      },
      recommended_skills: [
        { name: 'System Design и распределённые системы', category: 'Профессиональные', advice: 'Умение проектировать отказоустойчивые сервисы и очереди сообщений остаётся ключевым барьером против автоматизации.' },
        { name: 'Интеграция LLM и RAG в продакшн-бэкенд', category: 'ИИ-инструменты', advice: 'Умение встраивать нейросети в бизнес-логику с контролем задержек и стоимости токенов резко повышает вашу рыночную цену.' },
        { name: 'Безопасность приложений (AppSec) и аудит кода', category: 'Профессиональные', advice: 'Чем больше кода пишет ИИ, тем выше спрос на инженеров, умеющих находить логические уязвимости.' },
        { name: 'Техническое лидерство и декомпозиция задач', category: 'Гибкие навыки', advice: 'Навык формулировать точные спецификации для команды и ИИ-агентов переводит вас на уровень архитектора.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Менеджер маркетплейсов', industry: 'Электронная коммерция (E-commerce)', grade: 'Специалист' },
      salary: { min: 65000, median: 105000, max: 180000 },
      replacement_risk_percent: 66,
      forecast_2026_2035:
        'Создание SEO-описаний, инфографики, ответы на отзывы и базовое управление ставками рекламы активно автоматизируются алгоритмами площадок и ИИ-сервисами. На рынке останутся сильные категорийные менеджеры, отвечающие за юнит-экономику, цепочки поставок и бренд-стратегию.',
      ai_tasks: [
        { task: 'Генерация SEO-описаний карточек товаров и подбор ключевых запросов', ai_tool_type: 'LLM-генераторы контента и SEO-парсеры' },
        { task: 'Автоматические ответы на типовые отзывы и вопросы покупателей', ai_tool_type: 'ИИ-автоответчики, встроенные в кабинеты площадок' },
        { task: 'Динамическая корректировка рекламных ставок и цен по алгоритму конкурентов', ai_tool_type: 'ИИ-биддеры и репрайсеры маркетплейсов' },
        { task: 'Создание базовой товарной инфографики и фоновых изображений для карточек', ai_tool_type: 'Генеративные графические нейросети' },
        { task: 'Прогнозирование остатков и расчёт плановых отгрузок по региональным складам', ai_tool_type: 'Предиктивные сервисы аналитики e-commerce' },
      ],
      human_tasks: [
        { task: 'Переговоры с поставщиками и фабриками о закупках, отсрочках и качестве брака', reason: 'Коммерческие условия, доверие и контроль физического качества товара требуют личного участия.' },
        { task: 'Управление юнит-экономикой при резких изменениях комиссий и логистики площадок', reason: 'Нужны стратегические решения о выводе SKU, ценовой войне или смене канала продаж.' },
        { task: 'Разрешение спорных блокировок карточек и претензий с поддержкой маркетплейсов', reason: 'Нестандартные юридические и операционные конфликты не решаются шаблонными ботами.' },
        { task: 'Формирование уникального торгового предложения и товарной матрицы бренда', reason: 'Требуется понимание трендов потребления и позиционирования на рынке.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 176000,
        ai_stack_monthly_cost_rub: 58000,
        ai_tools_examples: [
          'ИИ-биддеры и сервисы автоуправления рекламой',
          'Платформы предиктивной аналитики продаж и остатков',
          'Генераторы товарных фото и карточек с инфографикой',
          'LLM-боты для обработки отзывов и вопросов клиентов',
        ],
      },
      recommended_skills: [
        { name: 'Глубокая юнит-экономика и P&L-учёт', category: 'Профессиональные', advice: 'Учитесь считать чистую маржу по каждому артикулу с учётом возвратов, хранения и налогов — бизнесу нужна прибыль, а не оборот.' },
        { name: 'Настройка связок ИИ-аналитики и автобиддеров', category: 'ИИ-инструменты', advice: 'Автоматизируйте рутину по 200+ карточкам, чтобы вести крупные магазины с высокой комиссией за результат.' },
        { name: 'Закупки, ВЭД и управление цепочками поставок', category: 'Профессиональные', advice: 'Знание логистики и работы с производствами превращает менеджера карточек в операционного директора направления.' },
        { name: 'Переговоры и антикризисное управление', category: 'Гибкие навыки', advice: 'Умение выбивать лучшие условия у поставщиков и защищать интересы бренда даёт прямой финансовый эффект.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Сварщик', industry: 'Промышленность и строительство', grade: 'Специалист' },
      salary: { min: 95000, median: 145000, max: 240000 },
      replacement_risk_percent: 18,
      forecast_2026_2035:
        'На серийных заводах часть однотипных швов берут на себя роботизированные комплексы, но в строительстве, ремонте, монтаже трубопроводов и нестандартных узлах человек остаётся незаменимым. Квалифицированные сварщики сохранят высокий спрос и рост зарплат на горизонте до 2035 года.',
      ai_tasks: [
        { task: 'Автоматический анализ рентген- и ультразвуковых снимков швов на микротрещины', ai_tool_type: 'Системы компьютерного зрения для дефектоскопии' },
        { task: 'Подбор оптимальных режимов тока, подачи проволоки и газа под марку сплава', ai_tool_type: 'Интеллектуальные контроллеры сварочных аппаратов' },
        { task: 'Серийная сварка однотипных деталей на конвейерных линиях заводов', ai_tool_type: 'Промышленные сварочные роботы с машинным зрением' },
        { task: 'Учёт расхода электродов, защитного газа и составление нарядов-допусков', ai_tool_type: 'Производственные ERP и голосовые ассистенты' },
      ],
      human_tasks: [
        { task: 'Выполнение ответственных швов в стеснённых, высотных и полевых условиях', reason: 'Требуется точная мелкая моторика, координация тела и адаптация к непредсказуемой геометрии объекта.' },
        { task: 'Ремонтная сварка изношенных конструкций, труб и разнородных металлов', reason: 'Каждое повреждение уникально и требует оценки состояния металла на месте.' },
        { task: 'Оперативный контроль безопасности, пожарных рисков и качества провара в реальном времени', reason: 'От решения специалиста зависит прочность конструкции и жизнь людей.' },
        { task: 'Чтение сложных сборочных чертежей и подгонка узлов перед прихваткой', reason: 'Необходима пространственная ориентация и совместная работа со слесарями-монтажниками.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 245000,
        ai_stack_monthly_cost_rub: 195000,
        ai_tools_examples: [
          'Системы компьютерного зрения для контроля качества швов',
          'Интеллектуальные сварочные источники с автонастройкой дуги',
          'Коботы (коллаборативные роботы) для серийных операций',
          'Цифровые тренажёры и AR-маски контроля угла горелки',
        ],
      },
      recommended_skills: [
        { name: 'Аттестация НАКС и сложные виды сварки (TIG/аргон)', category: 'Профессиональные', advice: 'Допуски к магистральным трубопроводам и опасным объектам дают максимальную вилку оплаты и защиту от конкуренции.' },
        { name: 'Программирование и обслуживание сварочных коботов', category: 'ИИ-инструменты', advice: 'Специалист, умеющий настраивать роботизированный пост и контролировать его работу, становится ведущим мастером участка.' },
        { name: 'Чтение сложных КМД-чертежей и неразрушающий контроль', category: 'Профессиональные', advice: 'Понимание дефектоскопии и допусков позволяет перейти в бригадиры или инженеры по качеству сварки.' },
        { name: 'Наставничество и координация монтажной бригады', category: 'Гибкие навыки', advice: 'Опытные наставники на производстве востребованы для обучения новых кадров и контроля сроков.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Врач-хирург', industry: 'Медицина и здравоохранение', grade: 'Специалист' },
      salary: { min: 95000, median: 155000, max: 300000 },
      replacement_risk_percent: 12,
      forecast_2026_2035:
        'ИИ не заменит хирурга, но станет обязательным вторым мнением при анализе КТ/МРТ, предоперационном 3D-планировании и заполнении электронных медкарт. К 2035 году вырастет ценность врачей, уверенно работающих с роботизированными ассистентами и системами поддержки клинических решений.',
      ai_tasks: [
        { task: 'Первичная расшифровка КТ, МРТ и рентген-снимков с разметкой патологий', ai_tool_type: 'Медицинские системы компьютерного зрения' },
        { task: 'Голосовое заполнение протоколов операций, выписок и историй болезни', ai_tool_type: 'Речевые ИИ-транскрибаторы (ASR + мед-LLM)' },
        { task: 'Построение 3D-модели органа и расчёт траектории вмешательства до операции', ai_tool_type: 'ИИ-платформы хирургического 3D-планирования' },
        { task: 'Проверка лекарственных взаимодействий и подбор клинических рекомендаций', ai_tool_type: 'Системы поддержки врачебных решений (СППВР)' },
      ],
      human_tasks: [
        { task: 'Проведение хирургических вмешательств и реакция на внезапные осложнения', reason: 'Требуется ювелирная моторика, тактильная чувствительность и мгновенные клинические решения.' },
        { task: 'Принятие юридической и этической ответственности за диагноз и тактику лечения', reason: 'Медицинское право и врачебная этика закрепляют ответственность строго за живым врачом.' },
        { task: 'Эмпатичное общение с пациентом и его родственниками о рисках и восстановлении', reason: 'Доверие, психологическая поддержка и информированное согласие требуют человеческого участия.' },
        { task: 'Руководство операционной бригадой в критических ситуациях', reason: 'Необходима слаженная командная координация с анестезиологом и медсёстрами.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 262000,
        ai_stack_monthly_cost_rub: 190000,
        ai_tools_examples: [
          'ИИ-сервисы анализа лучевой диагностики (КТ/МРТ)',
          'Системы поддержки принятия врачебных решений (СППВР)',
          'Голосовые ИИ-ассистенты для заполнения МИС',
          'Навигационные модули для роботизированной хирургии',
        ],
      },
      recommended_skills: [
        { name: 'Работа с ИИ-системами лучевой диагностики и 3D-планирования', category: 'ИИ-инструменты', advice: 'Использование цифровых ассистентов снижает риск диагностической ошибки и сокращает время подготовки к сложным операциям.' },
        { name: 'Малоинвазивная и робот-ассистированная хирургия', category: 'Профессиональные', advice: 'Владение высокотехнологичным оборудованием открывает доступ к ведущим клиникам и максимальному доходу.' },
        { name: 'Доказательная медицина и клинический анализ данных', category: 'Профессиональные', advice: 'Умение критически проверять рекомендации ИИ по международным протоколам защищает пациента и врача.' },
        { name: 'Коммуникация с пациентами и управление командой', category: 'Гибкие навыки', advice: 'Высокий уровень доверия пациентов формирует личный бренд врача в частной и государственной медицине.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Юрист', industry: 'Право и консалтинг', grade: 'Специалист' },
      salary: { min: 75000, median: 120000, max: 230000 },
      replacement_risk_percent: 58,
      forecast_2026_2035:
        'Составление типовых договоров, претензий и поиск судебной практики уже ускоряются нейросетями в разы, сокращая спрос на младших юристов-документалистов. Основная ценность перейдёт к судебным представителям, специалистам по сложным сделкам и правовому комплаенсу ИИ.',
      ai_tasks: [
        { task: 'Проверка типовых договоров на несоответствия шаблону и скрытые штрафы', ai_tool_type: 'LegalTech LLM-анализаторы контрактов' },
        { task: 'Быстрый подбор релевантной судебной практики и норм законов по фабуле дела', ai_tool_type: 'ИИ-поисковики по правовым базам (RAG)' },
        { task: 'Генерация черновиков типовых исков, претензий, доверенностей и протоколов', ai_tool_type: 'Конструкторы документов с генеративным ИИ' },
        { task: 'Саммаризация многотомных материалов дел и выделение ключевых противоречий', ai_tool_type: 'LLM с длинным контекстом и OCR-модулем' },
      ],
      human_tasks: [
        { task: 'Представительство и аргументация позиции доверителя в судебных заседаниях', reason: 'Требуется живая реакция на доводы оппонента, оценка настроя суда и процессуальная тактика.' },
        { task: 'Ведение сложных досудебных и коммерческих переговоров при конфликте интересов', reason: 'Необходима эмпатия, дипломатия и умение находить нетривиальные компромиссы.' },
        { task: 'Оценка правовых рисков в серых зонах законодательства с принятием ответственности', reason: 'ИИ не может нести профессиональную ответственность и давать юридические гарантии.' },
        { task: 'Структурирование нестандартных корпоративных сделок (M&A, инвестиции)', reason: 'Требуется учёт реальных бизнес-целей сторон и скрытых регуляторных факторов.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 202000,
        ai_stack_monthly_cost_rub: 74000,
        ai_tools_examples: [
          'LegalTech-платформы ИИ-проверки договоров',
          'LLM-ассистенты с доступом к правовым базам РФ',
          'Системы автоматического мониторинга судебных дел',
          'Конструкторы юридических документов с автозаполнением',
        ],
      },
      recommended_skills: [
        { name: 'Верификация выводов ИИ и работа с LegalTech', category: 'ИИ-инструменты', advice: 'Умение быстро перепроверять ссылки на нормы права и отсекать галлюцинации LLM ускоряет работу в 3–4 раза.' },
        { name: 'Судебная стратегия и арбитражная практика', category: 'Профессиональные', advice: 'Практический опыт ведения сложных споров в судах остаётся наименее уязвимым к автоматизации.' },
        { name: 'Правовое регулирование ИИ, данных и IP', category: 'Профессиональные', advice: 'Новые споры вокруг интеллектуальной собственности и персональных данных создают быстрорастущую нишу.' },
        { name: 'Переговоры и медиация конфликтов', category: 'Гибкие навыки', advice: 'Способность урегулировать спор до суда экономит бизнесу миллионы и напрямую влияет на ваш гонорар.' },
      ],
    },
  },
  {
    supportsGradeScaling: true,
    data: {
      profession: { normalized_title: 'Графический и UI/UX-дизайнер', industry: 'Дизайн и креативные индустрии', grade: 'Middle' },
      salary: { min: 85000, median: 135000, max: 230000 },
      replacement_risk_percent: 56,
      forecast_2026_2035:
        'Генеративные модели забирают создание баннеров, ресайзов, стоковых иллюстраций и черновых вайрфреймов. Растёт спрос на арт-директоров, дизайн-системщиков и продуктовых дизайнеров, способных связывать визуальный язык с бизнес-метриками и поведением пользователей.',
      ai_tasks: [
        { task: 'Генерация концептов, иллюстраций, иконок и фотореалистичных фонов', ai_tool_type: 'Диффузионные графические нейросети' },
        { task: 'Автоматический ресайз рекламных креативов под десятки форматов площадок', ai_tool_type: 'ИИ-инструменты пакетной адаптации макетов' },
        { task: 'Ретушь изображений, удаление фона, апскейл и цветокоррекция', ai_tool_type: 'Встроенные ИИ-фильтры графических редакторов' },
        { task: 'Генерация первичных прототипов экранов и текстов интерфейса (UX-копирайтинг)', ai_tool_type: 'ИИ-плагины для Figma и LLM-генераторы UI' },
      ],
      human_tasks: [
        { task: 'Проведение глубинных интервью с пользователями и UX-исследований', reason: 'Понимание реальных болей, эмоций и контекста использования продукта требует человеческой эмпатии.' },
        { task: 'Разработка целостной бренд-идентичности и арт-дирекшн кампаний', reason: 'Нужен художественный вкус, культурный контекст и долгосрочное видение бренда.' },
        { task: 'Защита дизайн-решений перед заказчиками и согласование с разработкой', reason: 'Требуется аргументация, фасилитация и баланс между эстетикой и техническими сроками.' },
        { task: 'Проектирование сложных дизайн-систем для многоплатформенных продуктов', reason: 'Необходима системная логика и контроль визуальной согласованности во всех сценариях.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 227000,
        ai_stack_monthly_cost_rub: 76000,
        ai_tools_examples: [
          'Генеративные нейросети для изображений и видео',
          'ИИ-плагины для прототипирования и автолейаута в Figma',
          'Сервисы автоматического ресайза и A/B-креативов',
          'Инструменты ИИ-анализа тепловых карт и UX-сессий',
        ],
      },
      recommended_skills: [
        { name: 'Арт-дирекшн и управление генеративными пайплайнами', category: 'ИИ-инструменты', advice: 'Научитесь добиваться единого фирменного стиля в нейросетях, сочетая генерацию с ручной доработкой.' },
        { name: 'Продуктовая аналитика и UX-исследования', category: 'Профессиональные', advice: 'Дизайнер, влияющий на конверсию и удержание пользователей, переходит из исполнителей в партнёры бизнеса.' },
        { name: 'Построение масштабируемых дизайн-систем', category: 'Профессиональные', advice: 'Системный подход к компонентам и токенам востребован в крупных IT- и финтех-компаниях.' },
        { name: 'Презентация и аргументация концепций', category: 'Гибкие навыки', advice: 'Умение объяснить ценность решения языком бизнеса защищает от бесконечных субъективных правок.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Интернет-маркетолог', industry: 'Маркетинг и реклама', grade: 'Специалист' },
      salary: { min: 75000, median: 120000, max: 210000 },
      replacement_risk_percent: 62,
      forecast_2026_2035:
        'Создание рекламных объявлений, контент-планов, первичный анализ кампаний и базовая настройка таргетинга переходят к ИИ-ассистентам. Рынок консолидируется вокруг маркетологов-стратегов, отвечающих за сквозную аналитику, позиционирование и окупаемость бюджета (ROMI).',
      ai_tasks: [
        { task: 'Генерация десятков вариантов рекламных текстов, заголовков и креативов для A/B-тестов', ai_tool_type: 'Мультимодальные LLM и генераторы креативов' },
        { task: 'Автоматическая оптимизация ставок и перераспределение бюджета между каналами', ai_tool_type: 'Алгоритмы рекламных платформ и ИИ-оптимизаторы' },
        { task: 'Сбор сводных отчётов по трафику, лидам и поиск просадок в воронке', ai_tool_type: 'ИИ-аналитики поверх систем сквозной аналитики' },
        { task: 'Сегментация клиентской базы и персонализация триггерных рассылок', ai_tool_type: 'CDP-платформы с предиктивным ML' },
      ],
      human_tasks: [
        { task: 'Разработка маркетинговой стратегии и уникального позиционирования бренда', reason: 'Требуется понимание психологии аудитории, конкурентной среды и культурного контекста.' },
        { task: 'Запуск нестандартных коллабораций, PR-кампаний и работы с лидерами мнений', reason: 'Построение отношений и креативные идеи на стыке трендов требуют человеческого чутья.' },
        { task: 'Анализ причин отказа клиентов через живые интервью и синхронизация с отделом продаж', reason: 'Цифры не всегда показывают скрытые возражения покупателей без живого диалога.' },
        { task: 'Управление маркетинговым бюджетом и ответственность за финансовый результат (ROMI)', reason: 'Стратегическое распределение инвестиций и рисков остаётся за руководителем.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 202000,
        ai_stack_monthly_cost_rub: 68000,
        ai_tools_examples: [
          'LLM-платформы для генерации и тестирования офферов',
          'ИИ-сервисы сквозной аналитики и атрибуции трафика',
          'Генераторы рекламных баннеров и коротких видео',
          'Системы ИИ-персонализации CRM-маркетинга',
        ],
      },
      recommended_skills: [
        { name: 'Сквозная аналитика, когортный анализ и ROMI', category: 'Профессиональные', advice: 'Привязывайте каждый канал к реальным деньгам в кассе — это отличает стратега от настройщика рекламы.' },
        { name: 'Автоматизация маркетинговых воронок с помощью ИИ', category: 'ИИ-инструменты', advice: 'Освойте связки CRM + LLM для быстрой проверки гипотез и масштабирования контента без раздувания штата.' },
        { name: 'Продуктовый маркетинг и CustDev-исследования', category: 'Профессиональные', advice: 'Глубокое знание потребностей клиента позволяет создавать продукты, которые продают себя сами.' },
        { name: 'Кросс-функциональное взаимодействие с продажами', category: 'Гибкие навыки', advice: 'Умение объединять маркетинг и отдел продаж вокруг общей цели повышает статус специалиста в компании.' },
      ],
    },
  },
  {
    supportsGradeScaling: true,
    data: {
      profession: { normalized_title: 'Аналитик данных', industry: 'Аналитика и Data Science', grade: 'Middle' },
      salary: { min: 115000, median: 175000, max: 280000 },
      replacement_risk_percent: 48,
      forecast_2026_2035:
        'Написание типовых SQL-запросов, очистка таблиц и сборка стандартных дашбордов активно автоматизируются BI-копилотами. Востребованность смещается к специалистам, формулирующим правильные бизнес-гипотезы, проектирующим метрики и проверяющим причинно-следственные связи.',
      ai_tasks: [
        { task: 'Генерация и оптимизация типовых SQL-запросов и Python-скриптов обработки данных', ai_tool_type: 'LLM-ассистенты для анализа данных (Text-to-SQL)' },
        { task: 'Автоматическая очистка датасетов, поиск пропусков и аномалий в метриках', ai_tool_type: 'ИИ-модули Data Quality и AutoML' },
        { task: 'Сборка базовых графиков, сводных таблиц и текстовых резюме по отчётам', ai_tool_type: 'Встроенные ИИ-копилоты BI-систем' },
        { task: 'Прогнозирование временных рядов и базовая сегментация пользователей', ai_tool_type: 'AutoML-фреймворки и статистические сервисы' },
      ],
      human_tasks: [
        { task: 'Постановка корректной бизнес-задачи и выбор ключевых метрик (North Star)', reason: 'Неправильно выбранная метрика ведёт к ошибочным выводам даже при идеальных расчётах.' },
        { task: 'Дизайн сложных A/B-экспериментов и проверка причинно-следственных связей', reason: 'ИИ часто путает корреляцию с причинностью и не видит скрытых внешних факторов.' },
        { task: 'Валидация достоверности источников данных и выявление логических искажений', reason: 'Требуется знание реальных бизнес-процессов и того, как данные попадают в базу.' },
        { task: 'Презентация выводов руководству и защита рекомендаций по изменению продукта', reason: 'Чтобы аналитика принесла деньги, нужно убедить команду внедрить изменения.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 294000,
        ai_stack_monthly_cost_rub: 84000,
        ai_tools_examples: [
          'BI-платформы с ИИ-генерацией дашбордов и Text-to-SQL',
          'LLM-ассистенты для Python/Pandas и статистики',
          'Платформы AutoML и предиктивного моделирования',
          'Системы автоматического мониторинга качества данных',
        ],
      },
      recommended_skills: [
        { name: 'Причинный вывод (Causal Inference) и дизайн A/B-тестов', category: 'Профессиональные', advice: 'Умение доказывать реальный эффект изменений защищает бизнес от ложных решений.' },
        { name: 'Пайплайны ИИ-аналитики и оркестрация LLM-агентов', category: 'ИИ-инструменты', advice: 'Создавайте автоматические аналитические конвейеры, чтобы тратить время на стратегию, а не на выгрузки.' },
        { name: 'Доменная экспертиза и финансовое моделирование', category: 'Профессиональные', advice: 'Понимание экономики конкретной отрасли делает ваши инсайты в разы ценнее сухой статистики.' },
        { name: 'Сторителлинг на основе данных', category: 'Гибкие навыки', advice: 'Способность за 5 минут объяснить топ-менеджменту суть сложного исследования напрямую ускоряет карьеру.' },
      ],
    },
  },
  {
    supportsGradeScaling: true,
    data: {
      profession: { normalized_title: 'QA-инженер (Тестировщик ПО)', industry: 'Информационные технологии', grade: 'Middle' },
      salary: { min: 90000, median: 145000, max: 230000 },
      replacement_risk_percent: 65,
      forecast_2026_2035:
        'Ручное прохождение чек-листов и регрессионное тестирование быстро вытесняются автономными ИИ-агентами, которые сами кликают интерфейс и пишут автотесты. Устойчивый спрос сохранится на QA-архитекторов, инженеров нагрузочного тестирования и специалистов по качеству ИИ-систем.',
      ai_tasks: [
        { task: 'Генерация тест-кейсов и чек-листов на основе пользовательских историй и ТЗ', ai_tool_type: 'LLM-инструменты тест-дизайна' },
        { task: 'Написание и самовосстановление UI/API автотестов при изменении вёрстки', ai_tool_type: 'ИИ-фреймворки автотестирования (Playwright + AI)' },
        { task: 'Генерация синтетических тестовых данных и граничных входных значений', ai_tool_type: 'Генераторы тестовых датасетов на базе ИИ' },
        { task: 'Первичная сортировка баг-репортов, поиск дублей и анализ логов падений', ai_tool_type: 'ИИ-триаж в баг-трекерах' },
      ],
      human_tasks: [
        { task: 'Исследовательское тестирование нестандартных пользовательских сценариев', reason: 'Человек замечает неочевидные логические и UX-дефекты, которых нет в спецификации.' },
        { task: 'Построение стратегии обеспечения качества (QA) и оценка рисков релиза', reason: 'Решение о готовности продукта к выходу в продакшн требует понимания бизнес-рисков.' },
        { task: 'Тестирование безопасности, устойчивости к злоупотреблениям и качества ИИ-ответов', reason: 'Оценка этичности, галлюцинаций и бизнес-корректности требует экспертного суждения.' },
        { task: 'Взаимодействие с разработчиками и менеджерами для профилактики багов на этапе ТЗ', reason: 'Устранение противоречий в требованиях происходит через живой диалог команды.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 244000,
        ai_stack_monthly_cost_rub: 72000,
        ai_tools_examples: [
          'ИИ-агенты для сквозного UI-тестирования браузера',
          'Инструменты автогенерации автотестов и тест-планов',
          'Платформы визуального регрессионного контроля (Visual AI)',
          'Системы нагрузочного тестирования с ИИ-анализом узких мест',
        ],
      },
      recommended_skills: [
        { name: 'Автоматизация тестирования и работа с ИИ-агентами', category: 'ИИ-инструменты', advice: 'Переходите от ручного кликанья к проектированию самоподдерживающихся тестовых фреймворков.' },
        { name: 'Тестирование производительности и безопасности', category: 'Профессиональные', advice: 'Навыки нагрузочного тестирования и базового AppSec резко повышают вашу незаменимость.' },
        { name: 'Оценка качества (Evals) нейросетей и LLM-продуктов', category: 'ИИ-инструменты', advice: 'Растущее направление AI QA востребовано в каждой компании, внедряющей нейросети.' },
        { name: 'Анализ требований и фасилитация качества в команде', category: 'Гибкие навыки', advice: 'Умение находить ошибки ещё до написания кода экономит компании больше всего ресурсов.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Преподаватель / Учитель', industry: 'Образование и педагогика', grade: 'Специалист' },
      salary: { min: 50000, median: 80000, max: 145000 },
      replacement_risk_percent: 22,
      forecast_2026_2035:
        'ИИ берёт на себя проверку типовых тестов, составление поурочных планов и генерацию тренировочных вариантов, разгружая педагога от бумажной рутины. Живой преподаватель остаётся незаменим как наставник, мотиватор и организатор командного обучения.',
      ai_tasks: [
        { task: 'Автоматическая проверка тестовых заданий и первичный разбор типовых ошибок', ai_tool_type: 'Образовательные LMS с ИИ-проверкой' },
        { task: 'Подготовка поурочных планов, презентаций, карточек и дифференцированных задач', ai_tool_type: 'LLM-ассистенты для педагогов' },
        { task: 'Персональные адаптивные тренажёры для отработки пройденного материала дома', ai_tool_type: 'ИИ-тьюторы и адаптивные учебные платформы' },
        { task: 'Ведение журналов успеваемости, отчётов и сводок по динамике класса', ai_tool_type: 'Автоматизированные школьные ИС' },
      ],
      human_tasks: [
        { task: 'Эмоциональная поддержка, мотивация и индивидуальный подход к ученикам', reason: 'Учебный прогресс напрямую зависит от живого контакта, доверия и вовлечённости наставника.' },
        { task: 'Управление дисциплиной, групповой динамикой и разрешение конфликтов в классе', reason: 'Требуется педагогический такт, наблюдение за поведением и живое присутствие.' },
        { task: 'Воспитание критического мышления и навыка проверять информацию от ИИ', reason: 'Формирование ценностей и культуры мышления невозможно передать алгоритму.' },
        { task: 'Работа с родителями и адаптация программы под особенности конкретной группы', reason: 'Необходима эмпатия и учёт социальной и психологической ситуации каждого ребёнка.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 135000,
        ai_stack_monthly_cost_rub: 65000,
        ai_tools_examples: [
          'ИИ-ассистенты для подготовки уроков и методических материалов',
          'Платформы адаптивного обучения и автопроверки тестов',
          'Системы распознавания и анализа письменных работ',
          'Интерактивные ИИ-тренажёры для языковой и научной практики',
        ],
      },
      recommended_skills: [
        { name: 'Внедрение ИИ-инструментов в учебный процесс', category: 'ИИ-инструменты', advice: 'Используйте нейросети для подготовки интерактивных кейсов, освобождая время для живой работы с учениками.' },
        { name: 'Педагогический дизайн и проектное обучение', category: 'Профессиональные', advice: 'Практико-ориентированные форматы и менторство проектов ценятся в школах, вузах и EdTech.' },
        { name: 'Развитие критического мышления у аудитории', category: 'Профессиональные', advice: 'Учите проверять факты и защищать решения устно — это ключевая компетенция эпохи ИИ.' },
        { name: 'Эмоциональный интеллект и фасилитация дискуссий', category: 'Гибкие навыки', advice: 'Умение удерживать внимание группы и вдохновлять остаётся главным преимуществом сильного педагога.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Менеджер по продажам', industry: 'Продажи и B2B/B2C-коммерция', grade: 'Специалист' },
      salary: { min: 75000, median: 125000, max: 240000 },
      replacement_risk_percent: 46,
      forecast_2026_2035:
        'Холодные обзвоны по скрипту, первичную квалификацию лидов и переписку в чатах забирают голосовые и текстовые ИИ-агенты. Высокий доход сохранят менеджеры сложных B2B-сделок, где решающую роль играют личное доверие, глубокая диагностика клиента и нестандартные переговоры.',
      ai_tasks: [
        { task: 'Первичная квалификация входящих заявок и ответы на частые вопросы 24/7', ai_tool_type: 'Текстовые и голосовые ИИ-агенты в CRM' },
        { task: 'Расшифровка звонков, заполнение карточек CRM и контроль соблюдения скриптов', ai_tool_type: 'Речевая аналитика и ИИ-ассистенты CRM' },
        { task: 'Подготовка персонализированных коммерческих предложений и фоллоу-ап писем', ai_tool_type: 'LLM-генераторы КП на основе данных клиента' },
        { task: 'Скоринг лидов и прогнозирование вероятности закрытия сделки', ai_tool_type: 'Предиктивные ML-модули в CRM' },
      ],
      human_tasks: [
        { task: 'Ведение сложных B2B-переговоров с лицами, принимающими решения (ЛПР)', reason: 'Крупные контракты строятся на личном доверии, репутации и умении считывать скрытые мотивы.' },
        { task: 'Глубокое выявление бизнес-болей клиента и подбор комплексного решения', reason: 'Клиент часто сам не осознаёт корень проблемы до экспертного диалога.' },
        { task: 'Работа со сложными возражениями и согласование нестандартных условий сделки', reason: 'Требуется гибкость, коммерческая интуиция и баланс маржинальности компании.' },
        { task: 'Долгосрочное развитие ключевых клиентов (Account Management)', reason: 'Удержание и расширение контрактов держится на партнёрских отношениях.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 210000,
        ai_stack_monthly_cost_rub: 75000,
        ai_tools_examples: [
          'Голосовые и чат-агенты ИИ для первичной квалификации лидов',
          'Системы ИИ-речевой аналитики звонков и автозаполнения CRM',
          'LLM-помощники для быстрой подготовки КП и презентаций',
          'ML-скоринг клиентской базы и прогнозирования оттока',
        ],
      },
      recommended_skills: [
        { name: 'Консультационные и экспертные B2B-продажи', category: 'Профессиональные', advice: 'Переходите из транзакционных продаж по скрипту в сложные сделки с высоким чеком.' },
        { name: 'Работа с ИИ-инструментами в CRM и речевой аналитике', category: 'ИИ-инструменты', advice: 'Делегируйте заполнение карточек и подготовку черновиков ИИ, чтобы тратить 80% времени на живые переговоры.' },
        { name: 'Понимание экономики и отрасли клиента', category: 'Профессиональные', advice: 'Умение рассчитать окупаемость продукта для заказчика закрывает сделки быстрее любых скриптов.' },
        { name: 'Переговоры, эмпатия и построение доверия', category: 'Гибкие навыки', advice: 'Люди продолжают покупать крупные и рискованные решения у людей, которым доверяют.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Копирайтер / Контент-специалист', industry: 'Медиа, контент и коммуникации', grade: 'Специалист' },
      salary: { min: 55000, median: 90000, max: 165000 },
      replacement_risk_percent: 76,
      forecast_2026_2035:
        'Генерация шаблонных SEO-статей, описаний товаров, рерайт новостей и типовых переводов уже почти полностью автоматизированы LLM. Востребованными останутся шеф-редакторы, контент-стратеги и авторы экспертных материалов с живой фактурой, интервью и сильным tone of voice.',
      ai_tasks: [
        { task: 'Написание черновиков статей, карточек товаров, постов и e-mail рассылок', ai_tool_type: 'Большие языковые модели (LLM)' },
        { task: 'Рерайт новостей, адаптация текстов под разные площадки и SEO-оптимизация', ai_tool_type: 'ИИ-редакторы и SEO-генераторы контента' },
        { task: 'Первичный перевод, корректура орфографии и приведение к базовому стилю', ai_tool_type: 'Нейросетевые переводчики и грамматические ИИ-чекеры' },
        { task: 'Расшифровка интервью и составление тезисных планов публикаций', ai_tool_type: 'ASR-транскрибаторы и LLM-саммаризаторы' },
      ],
      human_tasks: [
        { task: 'Проведение живых интервью с экспертами и добыча уникальной фактуры', reason: 'ИИ компилирует уже известное, но не может получить новый инсайт из личной беседы.' },
        { task: 'Фактчекинг, юридическая и репутационная ответственность за публикации', reason: 'Нейросети склонны к правдоподобным неточностям, за которые отвечает редакция.' },
        { task: 'Разработка контент-стратегии и уникального голоса бренда (Tone of Voice)', reason: 'Требуется чувство культурного контекста, иронии и понимания аудитории.' },
        { task: 'Редактура сложных экспертных, аналитических и бренд-материалов', reason: 'Удержание смысла, логики и эмоционального ритма требует вкуса сильного редактора.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 152000,
        ai_stack_monthly_cost_rub: 42000,
        ai_tools_examples: [
          'Мультимодальные LLM с корпоративным гайдлайном стиля',
          'ИИ-сервисы транскрибации интервью и видео',
          'Платформы SEO-анализа и генерации контент-планов',
          'Автоматические системы проверки фактов и уникальности',
        ],
      },
      recommended_skills: [
        { name: 'AI-редактура и промпт-инжиниринг под Tone of Voice', category: 'ИИ-инструменты', advice: 'Научитесь управлять нейросетями как командой младших авторов, контролируя качество и скорость выпуска.' },
        { name: 'Контент-стратегия и контент-маркетинг', category: 'Профессиональные', advice: 'Связывайте публикации с лидами и бизнес-задачами — стратегам платят значительно больше, чем исполнителям.' },
        { name: 'Интервьюирование и глубокий фактчекинг', category: 'Профессиональные', advice: 'Работа с живыми источниками и первоисточниками создаёт ценность, недоступную генераторам.' },
        { name: 'Управление редакцией и подрядчиками', category: 'Гибкие навыки', advice: 'Переход на роль выпускающего или шеф-редактора закрепляет устойчивую позицию на рынке.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Водитель', industry: 'Транспорт и логистика', grade: 'Специалист' },
      salary: { min: 80000, median: 130000, max: 220000 },
      replacement_risk_percent: 32,
      forecast_2026_2035:
        'На отдельных магистралях расширяются пилоты беспилотных грузоперевозок, а навигация и распределение заказов полностью управляются алгоритмами. Однако в сложных погодных условиях РФ, городской логистике и доставке «до двери» водители останутся востребованы ещё минимум десятилетие.',
      ai_tasks: [
        { task: 'Построение оптимальных маршрутов с учётом пробок, погоды и расхода топлива', ai_tool_type: 'ИИ-системы маршрутизации и телематики (TMS)' },
        { task: 'Помощь в удержании полосы, адаптивный круиз-контроль и экстренное торможение', ai_tool_type: 'Бортовые системы ADAS и компьютерное зрение' },
        { task: 'Контроль усталости водителя и прогнозирование износа узлов автомобиля', ai_tool_type: 'ИИ-телематика и предиктивная диагностика автопарка' },
        { task: 'Автоматическое распределение заказов и оформление электронных путевых листов', ai_tool_type: 'Логистические диспетчерские алгоритмы' },
      ],
      human_tasks: [
        { task: 'Безопасное управление в сложных погодных условиях, гололёде и на нестандартных дорогах', reason: 'Автопилоты нестабильны при снегопаде, отсутствии разметки и непредсказуемом поведении участников движения.' },
        { task: 'Контроль погрузки, крепления груза и проверка сохранности при передаче клиенту', reason: 'Физическая проверка пломб, габаритов и материальная ответственность требуют присутствия человека.' },
        { task: 'Принятие решений при внештатных поломках, ДТП и изменении условий на маршруте', reason: 'Нужна быстрая оценка обстановки на месте и взаимодействие с экстренными службами.' },
        { task: 'Живое взаимодействие с грузополучателями, складами и пассажирами', reason: 'Сервисная коммуникация и урегулирование накладок на точках выгрузки не автоматизируются.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 218000,
        ai_stack_monthly_cost_rub: 165000,
        ai_tools_examples: [
          'Системы ADAS и мониторинга дорожной обстановки',
          'ИИ-платформы динамической маршрутизации автопарка (TMS)',
          'Предиктивная телематика для контроля ТО и расхода топлива',
          'Электронные транспортные накладные с автопроверкой',
        ],
      },
      recommended_skills: [
        { name: 'Работа с цифровыми TMS, телематикой и ЭТрН', category: 'ИИ-инструменты', advice: 'Уверенное владение бортовыми и логистическими системами ускоряет рейсы и повышает рейтинг в крупных компаниях.' },
        { name: 'Допуски на спецтехнику, опасные грузы (ДОПОГ) и категории CE', category: 'Профессиональные', advice: 'Специализированные категории имеют наименьший риск автоматизации и максимальные ставки.' },
        { name: 'Оперативное обслуживание и диагностика систем ADAS/авто', category: 'Профессиональные', advice: 'Понимание современной электроники транспорта снижает простои и повышает вашу ценность для автопарка.' },
        { name: 'Стрессоустойчивость и клиентский сервис', category: 'Гибкие навыки', advice: 'Пунктуальность и аккуратная коммуникация открывают доступ к корпоративным и премиальным контрактам.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Повар', industry: 'Ресторанный бизнес (HoReCa)', grade: 'Специалист' },
      salary: { min: 65000, median: 95000, max: 180000 },
      replacement_risk_percent: 24,
      forecast_2026_2035:
        'В сетевом фастфуде автоматизируются учёт продуктов, контроль температуры и отдельные линии заготовок, но живая кухня требует ловкости рук, вкусовой оценки и работы в высоком темпе. Спрос на квалифицированных поваров и шефов останется стабильно высоким.',
      ai_tasks: [
        { task: 'Прогнозирование спроса на блюда и автоматический расчёт закупок продуктов', ai_tool_type: 'ИИ-модули ресторанного учёта (iiko/r_keeper + ML)' },
        { task: 'Расчёт техкарт, калорийности, себестоимости и контроль списаний', ai_tool_type: 'Автоматизированные калькуляторы фудкоста' },
        { task: 'Контроль соблюдения стандартов выкладки и санитарных норм по камерам', ai_tool_type: 'Системы компьютерного зрения на кухне' },
        { task: 'Генерация черновых идей сезонного меню и описаний для доставки', ai_tool_type: 'LLM-ассистенты для HoReCa' },
      ],
      human_tasks: [
        { task: 'Приготовление блюд, оценка вкуса, текстуры и баланса специй в реальном времени', reason: 'Органолептическая оценка и работа с натуральным сырьём переменного качества доступны только человеку.' },
        { task: 'Эстетичная подача и работа с авторскими или сложными техниками кухни', reason: 'Требуется мелкая моторика, чувство стиля и мгновенная адаптация в часы пиковой загрузки.' },
        { task: 'Оперативное управление сменой на кухне и координация выдачи заказов', reason: 'Слаженность цехов в запаре держится на лидерстве и живой коммуникации.' },
        { task: 'Персональная ответственность за пищевую безопасность и качество каждой порции', reason: 'Финальный контроль свежести продуктов и санитарии лежит на сотруднике кухни.' },
      ],
      cost_comparison: {
        employee_monthly_cost_rub: 160000,
        ai_stack_monthly_cost_rub: 125000,
        ai_tools_examples: [
          'ИИ-системы прогнозирования закупок и контроля фудкоста',
          'Умное кухонное оборудование с программируемыми профилями',
          'Камеры компьютерного зрения для контроля качества выдачи',
          'Цифровые ассистенты для анализа маржинальности меню',
        ],
      },
      recommended_skills: [
        { name: 'Управление себестоимостью (фудкостом) и цифровым учётом', category: 'ИИ-инструменты', advice: 'Повар, умеющий работать с аналитикой списаний и закупками, быстрее всех вырастает в су-шефа и бренд-шефа.' },
        { name: 'Разработка авторского меню и сложных техник', category: 'Профессиональные', advice: 'Гастрономическая экспертиза и работа со вкусом не поддаются шаблонной автоматизации.' },
        { name: 'Стандарты ХАССП и организация процессов кухни', category: 'Профессиональные', advice: 'Умение выстраивать бесперебойную работу цеха востребовано в любой ресторанной группе.' },
        { name: 'Управление командой и стрессоустойчивость', category: 'Гибкие навыки', advice: 'Способность держать темп в пиковые часы и обучать новичков делает вас опорой заведения.' },
      ],
    },
  },
  {
    data: {
      profession: { normalized_title: 'Курьер', industry: 'Логистика и доставка', grade: 'Специалист' },
      salary: { min: 40000, median: 70000, max: 115000 },
      replacement_risk_percent: 18,
      forecast_2026_2035: 'Сервисы доставки смогут чаще объединять заказы по пути и уточнять время прибытия. Доставка до двери, проверка посылки и решение проблем на месте останутся за курьером.',
      ai_tasks: [
        { task: 'Выбрать порядок адресов с учётом времени выдачи', ai_tool_type: 'Планировщик маршрутов' },
        { task: 'Уточнить время прибытия по текущей загруженности дорог', ai_tool_type: 'Модели прогноза времени в пути' },
        { task: 'Сверить маркировку посылок со списком заказов', ai_tool_type: 'Распознавание этикеток' },
        { task: 'Предупредить получателя о задержке', ai_tool_type: 'Автоматические уведомления' },
      ],
      human_tasks: [
        { task: 'Осмотреть упаковку при получении заказа', reason: 'Повреждение может быть незаметно на фотографии.' },
        { task: 'Доставить заказ до двери', reason: 'Закрытые дворы, лестницы и домофоны требуют действий на месте.' },
        { task: 'Передать посылку нужному получателю', reason: 'Курьер отвечает за сохранность отправления до вручения.' },
        { task: 'Согласовать возврат при отказе от заказа', reason: 'Нужно выяснить причину и связаться с поддержкой.' },
      ],
      cost_comparison: {
        ai_tools_examples: ['Планировщик маршрутов', 'Прогноз времени прибытия', 'Распознавание этикеток'],
      },
      recommended_skills: [
        { name: 'Проверка маршрута', category: 'ИИ-инструменты', advice: 'Сверяйте подсказки навигатора с расположением входов и проходных.' },
        { name: 'Планирование доставок', category: 'Профессиональные', advice: 'Закладывайте время на ожидание выдачи и подъём на этаж.' },
        { name: 'Работа с отправлениями', category: 'Профессиональные', advice: 'Сверяйте номер заказа и состояние упаковки при каждой передаче.' },
        { name: 'Общение с получателем', category: 'Гибкие навыки', advice: 'При задержке заранее сообщайте новое время прибытия.' },
      ],
    },
  },
];

const DOMAIN_FALLBACKS = [
  {
    industry: 'Информационные технологии и цифровые продукты',
    salary: { min: 115000, median: 180000, max: 300000 },
    risk: 42,
    aiStackRatio: 0.30,
    aiTools: [
      'Корпоративные ИИ-ассистенты для кода и документации',
      'Системы AIOps и автоматического мониторинга инцидентов',
      'LLM-инструменты анализа требований и отчётности',
      'Агентные платформы автоматизации рутинных сценариев',
    ],
    aiTasks: [
      { task: 'Автоматизация типовой документации, спецификаций и шаблонных конфигураций', ai_tool_type: 'LLM-ассистенты и генераторы документации' },
      { task: 'Первичный анализ логов, инцидентов и поиск повторяющихся сбоев', ai_tool_type: 'AIOps-платформы и ИИ-анализаторы логов' },
      { task: 'Генерация вспомогательных скриптов, запросов и тестовых сценариев', ai_tool_type: 'Кодовые ИИ-помощники в IDE' },
      { task: 'Сводная аналитика задач, сроков и статусов по проектам', ai_tool_type: 'ИИ-копилоты в таск-трекерах' },
    ],
    humanTasks: [
      { task: 'Принятие сложных архитектурных и технологических решений с учётом рисков', reason: 'Требуется целостное понимание бизнес-целей, бюджета и ограничений инфраструктуры.' },
      { task: 'Урегулирование критических сбоев и нетиповых проблем в работе систем', reason: 'Нестандартные инциденты требуют инженерного суждения и персональной ответственности.' },
      { task: 'Согласование приоритетов, сроков и требований между бизнесом и командой', reason: 'Живые переговоры и управление ожиданиями стейкхолдеров остаются за человеком.' },
      { task: 'Контроль безопасности, доступа и качества итогового результата', reason: 'Финальная валидация критичных решений не может быть передана алгоритму без надзора.' },
    ],
  },
  {
    industry: 'Финансы, экономика и закупки',
    salary: { min: 75000, median: 120000, max: 210000 },
    risk: 61,
    aiStackRatio: 0.32,
    aiTools: [
      'ИИ-модули финансового прогнозирования и сверки данных',
      'OCR-системы обработки договоров, счетов и тендерной документации',
      'LLM-ассистенты с базой нормативных и правовых актов',
      'BI-платформы с автоматическим поиском финансовых аномалий',
    ],
    aiTasks: [
      { task: 'Сбор, сверка и консолидация типовых таблиц, реестров и отчётных форм', ai_tool_type: 'RPA-роботы и ИИ-модули ERP' },
      { task: 'Первичная проверка договоров, счетов и тендерных заявок по чек-листу', ai_tool_type: 'OCR + LLM-анализаторы документов' },
      { task: 'Построение базовых прогнозов, скоринга и выявление отклонений в бюджете', ai_tool_type: 'ML-модели финансового скоринга и BI' },
      { task: 'Подготовка черновиков аналитических записок и регулярных сводок', ai_tool_type: 'Корпоративные LLM-ассистенты' },
    ],
    humanTasks: [
      { task: 'Принятие решений по крупным финансовым рискам и подписание документов', reason: 'Требуется персональная юридическая и материальная ответственность специалиста.' },
      { task: 'Переговоры с контрагентами, банками и контролирующими органами', reason: 'Выгодные условия и разрешение спорных ситуаций достигаются в живом диалоге.' },
      { task: 'Оценка нестандартных сделок и корректировка стратегии при рыночных шоках', reason: 'Исторические модели ИИ плохо предсказывают резкие внешние изменения.' },
      { task: 'Управленческое консультирование руководства по приоритетам бизнеса', reason: 'Нужно глубокое понимание контекста компании и доверие собственников.' },
    ],
  },
  {
    industry: 'Инженерия, производство и строительство',
    salary: { min: 85000, median: 135000, max: 225000 },
    risk: 26,
    aiStackRatio: 0.65,
    aiTools: [
      'САПР/BIM-системы с ИИ-проверкой коллизий и расчётов',
      'Системы компьютерного зрения для контроля дефектов и безопасности',
      'Предиктивная диагностика оборудования по датчикам (IIoT + ML)',
      'Голосовые ИИ-ассистенты для заполнения актов и журналов работ',
    ],
    aiTasks: [
      { task: 'Первичная проверка чертежей, спецификаций и поиск коллизий в моделях', ai_tool_type: 'CAD/BIM-модули с элементами ИИ' },
      { task: 'Расчёт типовых норм расхода материалов, смет и графиков обслуживания', ai_tool_type: 'Инженерные калькуляторы и предиктивные системы' },
      { task: 'Мониторинг состояния узлов и раннее выявление износа оборудования', ai_tool_type: 'IIoT-аналитика и компьютерное зрение' },
      { task: 'Подготовка черновиков технических актов, журналов и заявок на запчасти', ai_tool_type: 'LLM-ассистенты технической документации' },
    ],
    humanTasks: [
      { task: 'Выполнение физически сложных монтажных, ремонтных и пусконаладочных работ', reason: 'Работа в реальной среде требует точной моторики, адаптации и пространственного мышления.' },
      { task: 'Диагностика нестандартных неисправностей на объекте в условиях ограничений', reason: 'Реальные дефекты часто сочетают множество факторов, невидимых для датчиков.' },
      { task: 'Подписание актов приёмки и ответственность за техническую безопасность объекта', reason: 'Нормативы безопасности закрепляют персональную ответственность за специалистом.' },
      { task: 'Координация бригад, подрядчиков и оперативное решение накладок на площадке', reason: 'Требуется живое руководство и быстрая реакция на изменения обстановки.' },
    ],
  },
  {
    industry: 'Здоровье, забота и персональный сервис',
    salary: { min: 65000, median: 100000, max: 185000 },
    risk: 19,
    aiStackRatio: 0.55,
    aiTools: [
      'ИИ-ассистенты для ведения записей клиентов и расписания',
      'Системы поддержки принятия решений и справочные базы',
      'Инструменты персонального трекинга прогресса и напоминаний',
      'Генераторы контента для привлечения и информирования клиентов',
    ],
    aiTasks: [
      { task: 'Автоматическая запись клиентов, напоминания и первичные ответы в мессенджерах', ai_tool_type: 'CRM-боты и ИИ-администраторы' },
      { task: 'Ведение карточек, конспектов встреч и систематизация истории обращений', ai_tool_type: 'Голосовые транскрибаторы и LLM-ассистенты' },
      { task: 'Подбор справочных материалов, программ и упражнений по заданным параметрам', ai_tool_type: 'Специализированные ИИ-справочники' },
      { task: 'Анализ регулярных показателей прогресса и подготовка промежуточных отчётов', ai_tool_type: 'Платформы трекинга и аналитики' },
    ],
    humanTasks: [
      { task: 'Живой телесный или психологический контакт и подстройка под состояние человека', reason: 'Эмпатия, тактильная точность и эмоциональная безопасность невоспроизводимы алгоритмами.' },
      { task: 'Оценка невербальных сигналов, скрытого дискомфорта и индивидуальных противопоказаний', reason: 'Требуется живое наблюдение, профессиональная интуиция и этическая ответственность.' },
      { task: 'Выстраивание долгосрочного личного доверия и мотивации клиента', reason: 'Клиенты выбирают конкретного специалиста за личный контакт и поддержку.' },
      { task: 'Принятие решений в нестандартных или деликатных ситуациях', reason: 'Ответственность за благополучие и здоровье человека несёт исключительно специалист.' },
    ],
  },
  {
    industry: 'Управление, операционная деятельность и персонал',
    salary: { min: 70000, median: 115000, max: 210000 },
    risk: 52,
    aiStackRatio: 0.35,
    aiTools: [
      'ИИ-ассистенты для сортировки обращений, писем и документов',
      'Системы транскрибации совещаний и автопостановки задач',
      'Предиктивные сервисы планирования графиков и ресурсов',
      'Корпоративные LLM для подготовки регламентов и отчётов',
    ],
    aiTasks: [
      { task: 'Первичная обработка входящих заявок, писем и сортировка типовых обращений', ai_tool_type: 'ИИ-маршрутизаторы и чат-ассистенты' },
      { task: 'Расшифровка созвонов, фиксация договорённостей и контроль дедлайнов', ai_tool_type: 'ИИ-секретари для встреч и таск-трекеров' },
      { task: 'Подготовка черновиков регламентов, отчётов, графиков и деловых писем', ai_tool_type: 'Корпоративные LLM-ассистенты' },
      { task: 'Базовый скрининг документов, таблиц и поиск отклонений по KPI', ai_tool_type: 'BI-аналитика и RPA-скрипты' },
    ],
    humanTasks: [
      { task: 'Урегулирование конфликтов, сложные переговоры и работа с мотивацией людей', reason: 'Требуется эмоциональный интеллект, дипломатия и понимание неформальной динамики команды.' },
      { task: 'Принятие управленческих решений в условиях неопределённости и кризиса', reason: 'Бизнес-ответственность и расстановка приоритетов требуют человеческого суждения.' },
      { task: 'Оценка культурного соответствия, потенциала людей и построение команды', reason: 'Алгоритмы опираются на формальные признаки и упускают человеческий потенциал.' },
      { task: 'Выстраивание партнёрских отношений с ключевыми клиентами и руководством', reason: 'Доверие и репутация формируются через личное взаимодействие.' },
    ],
  },
];

function capitalizeTitle(text) {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function applyGradeScaling(baseObj, detectedGrade, supportsGradeScaling) {
  const result = structuredClone(baseObj);
  if (!detectedGrade) {
    return result;
  }

  result.profession.grade = detectedGrade;

  if (!supportsGradeScaling) {
    if (detectedGrade === 'Senior') {
      result.salary.min = roundToThousand(result.salary.min * 1.25);
      result.salary.median = roundToThousand(result.salary.median * 1.3);
      result.salary.max = roundToThousand(result.salary.max * 1.35);
      result.replacement_risk_percent = Math.max(5, result.replacement_risk_percent - 8);
    } else if (detectedGrade === 'Junior') {
      result.salary.min = roundToThousand(result.salary.min * 0.72);
      result.salary.median = roundToThousand(result.salary.median * 0.72);
      result.salary.max = roundToThousand(result.salary.max * 0.75);
      result.replacement_risk_percent = Math.min(95, result.replacement_risk_percent + 10);
    }
  } else {
    // Базовые IT-профили откалиброваны под Middle
    if (detectedGrade === 'Junior') {
      result.salary.min = roundToThousand(result.salary.min * 0.55);
      result.salary.median = roundToThousand(result.salary.median * 0.52);
      result.salary.max = roundToThousand(result.salary.max * 0.48);
      result.replacement_risk_percent = Math.min(95, result.replacement_risk_percent + 18);
      result.profession.normalized_title = `Junior ${result.profession.normalized_title}`;
    } else if (detectedGrade === 'Senior') {
      result.salary.min = roundToThousand(result.salary.min * 1.6);
      result.salary.median = roundToThousand(result.salary.median * 1.65);
      result.salary.max = roundToThousand(result.salary.max * 1.6);
      result.replacement_risk_percent = Math.max(5, result.replacement_risk_percent - 16);
      result.profession.normalized_title = `Senior ${result.profession.normalized_title}`;
    } else if (detectedGrade === 'Middle') {
      result.profession.normalized_title = `Middle ${result.profession.normalized_title}`;
    }
  }

  result.scenario_tag = resolveScenarioTag(result.replacement_risk_percent);
  result.cost_comparison.employee_monthly_cost_rub = roundToThousand(
    result.salary.median * 1.68
  );
  return result;
}

/**
 * Полностью автономный анализ профессии (офлайн-режим).
 */
// Match complete job titles. A generic synonym must never select a narrower specialty.
const roles = [
  'бухгалтер|главбух|главный бухгалтер|бухгалтер 1с|1с бухгалтер|бухгалтер по зарплате|accountant',
  'frontend|front end|фронтенд|фронт энд|верстальщик|react разработчик|веб верстальщик',
  'backend|back end|бэкенд|бекенд|бэкенд программист|серверный разработчик',
  'менеджер маркетплейсов|менеджер маркетплейса|менеджер по маркетплейсам|менеджер ozon|менеджер wildberries',
  'сварщик|электросварщик|электрогазосварщик|газосварщик|welder',
  'хирург|врач хирург|surgeon',
  'юрист|адвокат|юрисконсульт|правовед|lawyer',
  'графический дизайнер|дизайнер|веб дизайнер|ux дизайнер|ui дизайнер|ui ux дизайнер|ux ui дизайнер|ui ux|ux ui',
  'маркетолог|интернет маркетолог|digital маркетолог|маркетолог в интернете',
  'аналитик данных|data analyst|аналитик|bi аналитик',
  'тестировщик|qa|тестировщик по|qa engineer|qa инженер|инженер по тестированию',
  'учитель|преподаватель|педагог|репетитор|teacher',
  'менеджер по продажам|менеджер продаж|sales manager|специалист по продажам',
  'копирайтер|копирайтер редактор|контент специалист|copywriter',
  'водитель|дальнобойщик|водитель автомобиля|водитель такси|таксист|шофер',
  'повар|шеф повар|cook',
  'курьер|пеший курьер|велокурьер|курьер на велосипеде|автокурьер|водитель курьер|курьер доставки|курьер по доставке|курьер по доставке еды|курьер доставки еды|доставщик|доставщик еды|courier|delivery courier'
].map(list=>list.split('|'));
const sectors = [
 /^(?:(?:python|java|go|c\+\+|c#|javascript|php|fullstack|ios|android|web|веб|мобильный|1с|фулстек|игровой|unity) )?(?:программист|разработчик|developer|инженер программист)(?: (?:по|игр|приложений|1с|python|java|c\+\+|c#|javascript|go|php))?$|^(?:инженер (?:по|в области) (?:ии|кибербезопасности|информационной безопасности|машинному обучению)|специалист по (?:кибербезопасности|информационной безопасности)|сетевой инженер|сисадмин|системный администратор|devops(?: инженер| engineer)?|data scientist|дата сайентист|системный аналитик|бизнес аналитик|ml инженер|тимлид|продакт менеджер|product manager|it специалист|программист разработчик|инженер данных)$/u,
 /^(?:финансист|экономист|аудитор|банкир|кассир|трейдер|брокер|страховой агент|оценщик|кредитный специалист|финансовый аналитик|специалист по закупкам|налоговый инспектор)$/u,
 /^(?:инженер(?: (?:строитель|конструктор|проектировщик|технолог|механик|электрик|энергетик|по охране труда))?|строитель|архитектор|проектировщик|технолог|механик|электрик|слесарь|токарь|фрезеровщик|монтажник|сантехник|прораб|геодезист|агроном|автомеханик|машинист|мастер участка)$/u,
 /^(?:(?:врач )?(?:стоматолог(?: хирург| ортопед| терапевт)?|терапевт|педиатр|кардиолог|невролог|офтальмолог|психиатр|дерматолог|онколог|ортопед|гинеколог|хирург стоматолог|анестезиолог|ортодонт|рентгенолог|реаниматолог)|врач|доктор|фельдшер|медик|медсестра|медицинская сестра|психолог|логопед|фармацевт|ветеринар|ветеринарный врач|тренер|фитнес тренер|массажист|косметолог|парикмахер|визажист|няня|социальный работник|барбер|dentist)$/u,
 /^(?:hr|рекрутер|менеджер(?: по персоналу| проекта| проектов| по работе с клиентами)?|кадровик|логист|диспетчер|администратор|секретарь|офис менеджер|оператор колл центра|директор|руководитель отдела|hr менеджер|специалист поддержки|проектный менеджер|project manager)$/u
];

function roleIndex(job) {
  const role=job.key.replace(/^(frontend|backend|фронтенд|бэкенд|бекенд|front end|back end) (разработчик|developer|программист)$/u,'$1');
  return roles.findIndex(aliases=>aliases.includes(role));
}

function hasProfile(job) {
  return !!referenceProfile(job) || roleIndex(job)!==-1;
}

function fromReference(job, profile) {
  const {pay, title, industry, ai, human, forecast, skills} = profile;
  const salary = pay.advertised.map(value=>Math.round(value*(100-pay.assumedTax)/100));
  const result = decodeProfile({valid:true, title, industry, ai, human, forecast, skills, salary},
    {...parseJob(title), grade:job.grade});
  result.basis = 'profile';
  result.salary.format = 'на руки за месяц · оценка';
  result.salary.source = {...pay, advertised:[...pay.advertised]};
  if (job.source.toLowerCase()===title.toLowerCase()) result.correctedTitle=title;
  return result;
}

function analyzeOffline(query, allowSector = false) {
  const job=parseJob(query);
  const matchedProfile=referenceProfile(job);
  if (matchedProfile) return fromReference(job,matchedProfile);
  const detectedGrade=job.grade;
  const index=roleIndex(job);
  if (index!==-1) {
    const entry=CURATED_PROFESSIONS[index];
    const scaled=applyGradeScaling({is_valid_job:true,error_message:null,...entry.data},detectedGrade,entry.supportsGradeScaling);
    // Keep an explicit qualifier even for a generic reference profile.
    if (detectedGrade && !entry.supportsGradeScaling) scaled.profession.grade=detectedGrade;
    return {...validateAndNormalizeData(scaled),basis:'profile'};
  }
  const matchedDomain=DOMAIN_FALLBACKS[sectors.findIndex(re=>re.test(job.key))];
  if (!matchedDomain || !allowSector) {
    const err = new ApiError('Для этой профессии нет отдельного готового профиля.', 'NO_PROFILE');
    err.sector = matchedDomain?.industry;
    throw err;
  }
  const cleanTitle=capitalizeTitle(job.key.replace(/^врач /,'врач-')).replace(/^Hr$/, 'HR');
  let { min, median, max } = matchedDomain.salary;
  let risk = matchedDomain.risk;
  const grade = detectedGrade || 'Специалист';

  if (detectedGrade === 'Junior') {
    min = roundToThousand(min * 0.68);
    median = roundToThousand(median * 0.68);
    max = roundToThousand(max * 0.72);
    risk = Math.min(95, risk + 12);
  } else if (detectedGrade === 'Senior') {
    min = roundToThousand(min * 1.35);
    median = roundToThousand(median * 1.4);
    max = roundToThousand(max * 1.45);
    risk = Math.max(5, risk - 12);
  }

  const empCost = roundToThousand(median * 1.68);
  const aiCost = roundToThousand(empCost * matchedDomain.aiStackRatio);
  const scenarioTag = resolveScenarioTag(risk);

  const forecast =
    risk >= 65
      ? `Для профессии «${cleanTitle}» на горизонте 2026–2035 гг. прогнозируется быстрая автоматизация рутинных операций и документооборота. Конкуренция среди рядовых исполнителей вырастет, а спрос сместится к специалистам контроля качества и настройки ИИ-процессов.`
      : risk >= 35
        ? `В 2026–2035 гг. профессия «${cleanTitle}» трансформируется по модели дополнения: ИИ возьмёт на себя черновую подготовку и рутину, повышая выработку специалиста. Устойчивый доход сохранят профессионалы, сочетающие профильную экспертизу с уверенным владением ИИ-инструментами.`
        : `Профессия «${cleanTitle}» сохраняет высокую устойчивость к полной замене в 2026–2035 гг. благодаря сложности реальной среды и персональной ответственности. ИИ будет выступать вспомогательным ассистентом для диагностики, планирования и сокращения бумажной рутины.`;

  return {...validateAndNormalizeData({
    is_valid_job: true,
    error_message: null,
    profession: {
      normalized_title: cleanTitle,
      industry: matchedDomain.industry,
      grade,
    },
    salary: {
      currency: 'RUB',
      format: 'на руки (net), в месяц',
      min,
      median,
      max,
    },
    replacement_risk_percent: risk,
    scenario_tag: scenarioTag,
    forecast_2026_2035: forecast,
    ai_tasks: matchedDomain.aiTasks,
    human_tasks: matchedDomain.humanTasks,
    cost_comparison: {
      employee_monthly_cost_rub: empCost,
      ai_stack_monthly_cost_rub: aiCost,
      ai_tools_examples: matchedDomain.aiTools,
    },
    recommended_skills: [
      {
        name: 'Применение профильных ИИ-инструментов и валидация вывода',
        category: 'ИИ-инструменты',
        advice: 'Автоматизируйте сбор данных и черновики, чтобы фокусироваться на сложных задачах и проверке качества.',
      },
      {
        name: 'Глубокая отраслевая экспертиза и работа с исключениями',
        category: 'Профессиональные',
        advice: 'Разбирайтесь в нетиповых кейсах вашей сферы — именно на них алгоритмы ошибаются чаще всего.',
      },
      {
        name: 'Системный анализ процессов и оценка рисков',
        category: 'Профессиональные',
        advice: 'Понимание экономики и взаимосвязей в работе компании переводит вас из исполнителя в ключевого эксперта.',
      },
      {
        name: 'Переговоры, эмпатия и командная координация',
        category: 'Гибкие навыки',
        advice: 'Умение договариваться с людьми и брать ответственность за результат остаётся главным защитным фактором.',
      },
    ],
  }),basis:'sector'};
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

function decodeProfile(raw, job) {
  const fail = () => { throw new ApiError('Получен неполный или неподходящий профиль.', 'SCHEMA'); };
  if (raw.valid === false) return validateAndNormalizeData({is_valid_job:false,
    error_message:'Не удалось подтвердить профессию. Укажите точное название и специализацию.'});
  const label = v => typeof v === 'string' && v.trim().length > 1;
  if (raw.valid!==true || !label(raw.title) || !label(raw.industry)
      || ![raw.ai,raw.human].every(a=>Array.isArray(a) && a.length>=3 && a.length<=5)) fail();

  const title = parseJob(raw.title);
  if (!title || (job.candidate && title.key===job.key)) fail();
  // Preserve specializations. A related occupation may have very different tasks.
  const specialty = job.parts.find(w=>/^(стоматолог|терапевт|хирург|кардиолог|педиатр|психолог|ветеринар)$/.test(w));
  if (specialty && !title.key.includes(specialty)) fail();
  if (!job.parts.includes('хирург') && specialty && title.key.includes('хирург')) fail();
  const significant = job.parts.filter(w=>w.length>=4 && !/^(?:врач|инженер|специалист|менеджер|мастер|сотрудник|работник)$/.test(w));
  if (significant.length && significant.every(w=>/^[а-я]+$/u.test(w)) && /^[а-я ]+$/u.test(title.key)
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
  for (const previous of analysisCache.values()) {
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

/* ==========================================================================
   СЕТЕВОЙ ЗАПРОС К LLM (через прокси server.js или напрямую)
   ========================================================================== */

async function requestOnlineLLM(query, providerCfg, externalSignal, retry, timeoutMs) {
  if (providerCfg.requiresKey && !API_CONFIG.apiKey) {
    throw new ApiError(
      `Для провайдера «${providerCfg.label}» не указан API-ключ.`,
      'AUTH'
    );
  }

  const controller = new AbortController();
  let timedOut = false;
  let reference;

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new ApiError('Запрос отменён.', 'ABORTED');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const llmBody = modelBody(query,providerCfg.model,retry > 0,null,retry === 2);
  llmBody.temperature=API_CONFIG.temperature;
  llmBody.max_tokens=API_CONFIG.maxTokens;
  if (providerCfg.supportsJsonMode) {
    llmBody.response_format = { type: 'json_object' };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (API_CONFIG.apiKey) {
    headers.Authorization = `Bearer ${API_CONFIG.apiKey}`;
  }

  // Пробуем через встроенный прокси server.js (обходит CORS); при 404 (если запущен Python) — прямой fetch
  const canUseProxy =
    API_CONFIG.useLocalServerProxy &&
    typeof window !== 'undefined' &&
    /^https?:$/i.test(window.location.protocol);

  try {
    let response = null;

    const deployed = canUseProxy && providerCfg===API_PROVIDERS.vireonix &&
      !['localhost','127.0.0.1','[::1]'].includes(window.location.hostname);
    if (deployed) {
      response = await fetch('/api/analyze', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({query,retry:retry>0,format:retry===2?'json':'rows'}), signal:controller.signal
      });
      if ([404,405,501].includes(response.status)) response=null;
    } else if (canUseProxy) {
      const proxyRes = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: providerCfg.endpoint,
          headers,
          body: llmBody,
        }),
        signal: controller.signal,
      });

      // Если сервер поддерживает /api/proxy (не 404/405/501) — используем его ответ
      if (![404, 405, 501].includes(proxyRes.status)) {
        response = proxyRes;
      }
    }

    if (!response) {
      response = await fetch(providerCfg.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(llmBody),
        signal: controller.signal,
      });
    }

    const id = response.headers.get('X-Occupation-Id');
    if (/^Q\d+$/.test(id)) reference = id;
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new ApiError('Ошибка авторизации API.', 'AUTH', response.status);
      }
      if (response.status === 429) {
        throw new ApiError('Превышен лимит запросов к ИИ.', 'RATE_LIMIT', response.status);
      }
      throw new ApiError(`Сервис ИИ вернул ошибку ${response.status}.`, 'SERVER', response.status);
    }

    const payload = await response.json();
    const rawText = payload?.choices?.[0]?.message?.content || '';
    const parsed = parseModelOutput(rawText);
    const result = decodeProfile(parsed,parseJob(query));
    if (/^Q\d+$/.test(payload.reference)) result.reference = payload.reference;
    return result;
  } catch (error) {
    if (error instanceof ApiError) {
      if (reference) error.reference = reference;
      throw error;
    }

    if (error.name === 'AbortError') {
      if (timedOut) {
        throw new ApiError('Превышено время ожидания ответа от ИИ.', 'TIMEOUT');
      }
      throw new ApiError('Запрос отменён.', 'ABORTED');
    }

    throw new ApiError('Внешний API недоступен (сетевые ограничения).', 'NETWORK');
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

// Limit the whole operation, including retries. A transient parsing error or a
// 502 is not evidence that the submitted title is invalid.
async function analyzeOnline(job, provider, signal, onRetry) {
  const haveProfile = hasProfile(job) && API_CONFIG.autoOfflineFallback;
  const deadline = Date.now() + (haveProfile ? 16000 : 62000);
  let unconfirmed, reference;
  for (let attempt=0; attempt<3; attempt++) {
    if (signal?.aborted) throw new ApiError('Запрос отменён.', 'ABORTED');
    try {
      const result = await requestOnlineLLM(job.source, provider, signal, attempt,
        Math.min(API_CONFIG.timeoutMs, Math.max(1,deadline-Date.now())));
      if (result.is_valid_job || haveProfile) return result;
      if (result.reference) reference = result.reference;
      if (unconfirmed || deadline-Date.now()<12000 || attempt===2) {
        if (reference) throw new ApiError('Нет данных по задачам подтверждённой профессии.', 'SCHEMA');
        return result;
      }
      unconfirmed = result;
    } catch (e) {
      reference = e.reference || reference;
      if (reference) e.reference = reference;
      const transient = ['SCHEMA','PARSE','TIMEOUT'].includes(e.code) || [502,503,504].includes(e.status);
      if (!transient || signal?.aborted || deadline-Date.now()<12000 || attempt===2 ||
          haveProfile) throw e;
      // Space retries and stop immediately when the user edits the search.
      if (e.status || e.code==='PARSE') await new Promise(resolve=>{
        const finish = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort',finish);
          resolve();
        };
        const timer = setTimeout(finish, 2000 * 2**attempt);
        signal?.addEventListener('abort', finish, {once:true});
      });
    }
    if (!signal?.aborted) onRetry?.();
  }
}

/**
 * Основная функция анализа профессии с автоматическим переходом в офлайн-режим.
 */
export async function analyzeProfession(rawQuery, options = {}) {
  const { signal: externalSignal, bypassCache = false, sectorOnly = false } = options;

  const job=parseJob(rawQuery);
  if (!job) throw new ApiError('Введите название профессии, например «Сварщик» или «Junior Frontend». Уберите вопросы и посторонние слова.', 'VALIDATION');
  const query=job.source.toLowerCase();
  if (externalSignal?.aborted) throw new ApiError('Запрос отменён.', 'ABORTED');
  const cached = analysisCache.get(query) || restoreProfile(query);
  if (!sectorOnly && !bypassCache && cached) return structuredClone(cached);

  function offline(reason, allowSector=false) {
    const result = analyzeOffline(query, allowSector);
    result._meta = {
      mode:'offline', fallbackReason:reason,
      providerLabel: result.basis==='sector' ? 'Общий пример по отрасли'
        : result.salary.source ? 'Профиль профессии' : 'Автономно · профиль профессии',
    };
    return result;
  }

  if (API_CONFIG.forceOffline || sectorOnly) return offline(null,sectorOnly);
  // A sourced profile can be shown without waiting for the remote service.
  // Refresh always asks the model and can fall back to this same result.
  if (!bypassCache && API_CONFIG.autoOfflineFallback && referenceProfile(job))
    return offline(null);
  const provider = API_PROVIDERS[API_CONFIG.provider] || API_PROVIDERS.vireonix;
  try {
    const result = await analyzeOnline(job, provider, externalSignal, options.onRetry);
    if (!result.is_valid_job && cached && API_CONFIG.autoOfflineFallback)
      throw new ApiError('Модель не подтвердила предыдущий результат.', 'SCHEMA');
    if (!result.is_valid_job && hasProfile(job) && API_CONFIG.autoOfflineFallback)
      return offline('Модель не подтвердила название. Найден точный профиль.');
    result._meta = {mode:'online',providerLabel:'ИИ: ' + provider.label,fallbackReason:null};
    if (result.is_valid_job) {
      rememberProfile(query,result);
    }
    return result;
  } catch (error) {
    if (externalSignal?.aborted || error.code==='ABORTED') throw new ApiError('Запрос отменён.', 'ABORTED');
    if (!API_CONFIG.autoOfflineFallback) throw error;
    console.warn('[api.js] Онлайн-анализ недоступен:', error.message);
    if (cached) {
      const result = structuredClone(cached);
      result._meta = {mode:'cache', providerLabel:'Предыдущий расчёт',fallbackReason:error.message};
      return result;
    }
    try {
      return offline(error.message);
    } catch (failure) {
      if (failure.code!=='NO_PROFILE') throw failure;
      failure.reference = error.reference;
      failure.matched = job.candidate || job.source;
      const cause = error.code==='RATE_LIMIT' ? 'Сервис ИИ временно ограничил число запросов.'
        : error.code==='TIMEOUT' || error.status===504 ? 'Сервис ИИ не успел ответить.'
        : error.status===503 ? 'Сервис ИИ временно занят.'
        : ['PARSE','SCHEMA'].includes(error.code) ? 'Не удалось получить полный анализ этой специальности.'
        : 'Не удалось связаться с сервисом ИИ.';
      failure.message = cause + ' Повторите запрос чуть позже.' +
        (failure.sector ? ' Для сравнения можно открыть общий пример по отрасли «' + failure.sector + '».' : '');
      throw failure;
    }
  }
}

export function clearAnalysisCache() {
  analysisCache.clear();
  try { sessionStorage.removeItem(sessionKey); } catch {}
}
