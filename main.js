/**
 * main.js — Контроллер главной страницы ИИ-анализатора профессий (2026–2035)
 * Связывает форму поиска, api.js, рендеринг 5 модулей, переход к калькулятору и автозапуск по ?job=...
 */

import { analyzeProfession, ApiError } from './api.js';

const LOADING_MESSAGES = [
  'Проверяем и нормализуем название профессии…',
  'Запрашиваем аналитику ИИ по рынку РФ (2026)…',
  'Определяем, в каких задачах поможет ИИ…',
  'Подбираем ИИ-инструменты для профессии…',
  'Проверяем задачи и оценки времени…',
  'Ответ модели занимает больше времени, чем обычно…',
];

const RISK_LEVEL_MAP = {
  'Высокий риск замены': 'risk-high',
  'Частичная автоматизация': 'risk-medium',
  'ИИ как ассистент': 'risk-low',
};

const SKILL_CATEGORY_CLASS = {
  'ИИ-инструменты': 'badge-ai',
  Профессиональные: 'badge-pro',
  'Гибкие навыки': 'badge-soft',
};

const CURRENCY_FORMATTER = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  maximumFractionDigits: 0,
});

const state = {
  activeController: null,
  loadingTimerId: null,
  lastQuery: '',
  currentData: null,
  skillFilter: 'Все',
};

const dom = {
  searchForm: document.getElementById('search-form'),
  searchInput: document.getElementById('job-input'),
  submitBtn: document.getElementById('search-submit'),
  refreshBtn: document.getElementById('refresh-btn'),
  refreshMessage: document.getElementById('refresh-message'),
  salarySource: document.getElementById('salary-source'),
  exampleChipsContainer: document.getElementById('example-chips'),

  loadingSection: document.getElementById('loading-state'),
  loadingText: document.getElementById('loading-status-text'),
  errorSection: document.getElementById('error-state'),
  errorTitle: document.getElementById('error-title'),
  errorText: document.getElementById('error-message'),
  retryBtn: document.getElementById('retry-btn'),
  sectorBtn: document.getElementById('sector-btn'),
  resultsSection: document.getElementById('results-container'),

  jobTitle: document.getElementById('job-title'),
  jobIndustry: document.getElementById('job-industry'),
  jobGrade: document.getElementById('job-grade'),
  sourceBadge: document.getElementById('analysis-source-badge'),
  salaryMin: document.getElementById('salary-min'),
  salaryMedian: document.getElementById('salary-median'),
  salaryMax: document.getElementById('salary-max'),
  salaryFormat: document.getElementById('salary-format'),
  riskBadge: document.getElementById('risk-scenario-tag'),
  riskPercent: document.getElementById('risk-percent'),
  riskBarFill: document.getElementById('risk-bar-fill'),
  forecastText: document.getElementById('forecast-text'),

  aiTasksList: document.getElementById('ai-tasks-list'),
  humanTasksList: document.getElementById('human-tasks-list'),

  aiToolsList: document.getElementById('ai-tools-list'),

  skillsFilterContainer: document.getElementById('skills-filter'),
  skillsGrid: document.getElementById('skills-grid'),
};

function formatRub(amount) {
  return CURRENCY_FORMATTER.format(Math.round(amount));
}

function createEl(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function stopLoadingMessages() {
  if (state.loadingTimerId) {
    clearInterval(state.loadingTimerId);
    state.loadingTimerId = null;
  }
}

function setUIState(mode, errorPayload = null) {
  stopLoadingMessages();

  const isRefreshing = mode === 'refreshing';
  const isLoading = mode === 'loading';
  const isError = mode === 'error';
  const isResults = mode === 'results';

  dom.loadingSection.hidden = !isLoading;
  dom.errorSection.hidden = !isError;
  dom.resultsSection.hidden = !(isResults || isRefreshing);

  const busy = isLoading || isRefreshing;
  dom.submitBtn.disabled = busy;
  dom.refreshBtn.disabled = busy;
  dom.searchForm.setAttribute('aria-busy', String(busy));
  dom.resultsSection.setAttribute('aria-busy', String(isRefreshing));
  if (isRefreshing) {
    dom.refreshMessage.hidden = false;
    dom.refreshMessage.textContent = 'Запрашиваем оценку ИИ. Пока можно пользоваться текущим расчётом.';
  }

  if (isLoading) {
    let step = 0;
    dom.loadingText.textContent = LOADING_MESSAGES[0];
    state.loadingTimerId = setInterval(() => {
      step = Math.min(step + 1, LOADING_MESSAGES.length - 1);
      dom.loadingText.textContent = LOADING_MESSAGES[step];
    }, 1800);
  }

  if (isError && errorPayload) {
    dom.errorTitle.textContent = errorPayload.title;
    dom.errorText.textContent = errorPayload.message;
    if (errorPayload.reference) {
      const link = createEl('a', 'task-meta', 'Wikidata ↗');
      link.href = 'https://www.wikidata.org/wiki/' + errorPayload.reference;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      dom.errorText.append(' ',link);
    }
    dom.sectorBtn.hidden = !errorPayload.sector;
    dom.errorSection.dataset.errorType = errorPayload.type;
    if (dom.retryBtn) {
      dom.retryBtn.hidden = !errorPayload.canRetry;
    }
  }
}

function renderOverviewAndMetrics(data) {
  const {
    profession,
    salary,
    replacement_risk_percent: risk,
    scenario_tag: tag,
    _meta: meta,
  } = data;

  dom.jobTitle.textContent = data.basis === 'sector' ? profession.industry : profession.normalized_title;
  dom.jobIndustry.textContent = profession.industry;
  dom.jobGrade.textContent = profession.grade;

  if (dom.sourceBadge && meta?.providerLabel) {
    dom.sourceBadge.hidden = false;
    dom.sourceBadge.textContent = meta.providerLabel;
    dom.sourceBadge.className = `source-badge ${
      meta.mode === 'online' ? 'source-badge--online' : 'source-badge--offline'
    }`;
    dom.sourceBadge.title = meta.fallbackReason ||
      (meta.mode === 'library' ? 'Сохранённая оценка ИИ для популярной профессии'
        : meta.mode === 'online' ? 'Ответ модели'
        : meta.mode === 'cache' ? (data.shared ? 'Общий расчёт за последние 6 часов' : 'Последний успешный расчёт в этой вкладке') : 'Учебный пример из базы сайта');
  }

  dom.refreshBtn.textContent = data.basis==='profile' ? 'Уточнить с ИИ' : 'Обновить расчёт';
  dom.refreshBtn.title = 'Запросить новую оценку у ИИ';
  dom.refreshMessage.hidden = !meta?.fallbackReason;
  dom.refreshMessage.textContent = !meta?.fallbackReason ? '' :
    meta.mode === 'library' ? 'ИИ не вернул новую оценку. Показан расчёт из общей базы.'
      : meta.mode === 'cache' ? 'Обновить оценку не удалось. Показан предыдущий расчёт для этой профессии.'
      : 'ИИ не вернул новую оценку. Показан готовый профиль профессии.';

  dom.salaryMin.closest('.salary-tiers').hidden = !salary.median;
  dom.salaryMin.previousElementSibling.textContent = salary.source ? '25-й процентиль' : 'Минимум';
  dom.salaryMax.previousElementSibling.textContent = salary.source ? '75-й процентиль' : 'Максимум';
  dom.salarySource.hidden = !salary.source;
  dom.salarySource.open = false;
  const sourceNote = dom.salarySource.querySelector('p');
  sourceNote.replaceChildren();
  if (salary.source) {
    const {advertised, source, date, url, assumedTax} = salary.source;
    const link = createEl('a', '', source);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    sourceNote.append('По вакансиям ',link,' на ' + date + ' медиана — ' + formatRub(advertised[1]) +
      '. Половина предложений — от ' + formatRub(advertised[0]) + ' до ' + formatRub(advertised[2]) +
      '. Для расчёта на руки мы предположили, что суммы указаны до уплаты налога, и вычли ' + assumedTax +
      '%. Фактический доход зависит от региона, опыта и условий работы.');
  }
  dom.salaryMin.textContent = salary.min ? formatRub(salary.min) : '';
  dom.salaryMedian.textContent = salary.median ? formatRub(salary.median) : '';
  dom.salaryMax.textContent = salary.max ? formatRub(salary.max) : '';
  document.getElementById('calculator-note').textContent =
    'В калькуляторе можно сравнить расходы на сотрудников и внедрение ИИ. ' +
    (salary.median && data.basis !== 'sector' ? 'Профессия и зарплата подставятся автоматически.' : 'Укажите зарплату вручную.');
  dom.salaryFormat.textContent = salary.format;

  const riskClass = RISK_LEVEL_MAP[tag] || 'risk-medium';
  dom.riskBadge.textContent = tag;
  dom.riskBadge.className = `scenario-badge ${riskClass}`;

  dom.riskPercent.textContent = `${risk}%`;
  dom.riskBarFill.className = `risk-bar-fill ${riskClass}`;
  dom.riskBarFill.style.width = `${risk}%`;
  dom.riskBarFill.setAttribute('aria-valuenow', String(risk));

  const note = document.getElementById('estimate-note');
  note.replaceChildren();
  if (data.savedAt) {
    const date=new Date(data.savedAt).toLocaleDateString('ru-RU');
    note.append(createEl('p','task-meta','Оценка ИИ сохранена в общей базе ' + date + '. Чтобы получить новую оценку, нажмите «Обновить расчёт».'));
  }
  if (data.weights) {
    if (data.basis==='profile') note.append(createEl('p','task-meta',
      'Для расчёта взяли условную смену. Индекс показывает, какую долю рабочего времени мог бы сэкономить ИИ.'));
    const details = createEl('details','');
    details.append(createEl('summary','', 'Как рассчитан индекс ' + risk + '%'));
    const tasks = [...data.ai_tasks,...data.human_tasks];
    data.weights.forEach(([share,part],i) => {
      const contribution = (share*part/100).toLocaleString('ru-RU',{maximumFractionDigits:2});
      details.append(createEl('p','task-meta',tasks[i].task + ' · ' + share.toLocaleString('ru-RU') + '% времени × ' + part.toLocaleString('ru-RU') + '% автоматизации = ' + contribution + ' п. п.'));
    });
    details.append(createEl('p','task-meta','Доли времени приведены к 100%. Сумма вкладов округлена до целого и ограничена шкалой 5–95%.'));
    note.append(details);
  } else {
    note.textContent = data.basis === 'sector'
      ? 'Это ориентир для отрасли «' + profession.industry + '». Задачи, индекс и зарплата взяты из общего шаблона. Для оценки именно вашей специальности повторите запрос позже.'
      : 'Оценка по готовому профилю с учётом уровня опыта. Зарплата и индекс заданы в учебной базе.';
  }
  if (data.reference) {
    const reference = createEl('a', 'task-meta', 'Значение названия в Wikidata ↗');
    reference.href = 'https://www.wikidata.org/wiki/' + data.reference;
    reference.target = '_blank';
    reference.rel = 'noopener noreferrer';
    note.append(reference);
  }
  dom.forecastText.textContent = data.forecast_2026_2035;
}

function renderTasksDecomposition(aiTasks, humanTasks) {
  const aiFragment = document.createDocumentFragment();
  aiTasks.forEach(({ task, ai_tool_type }) => {
    const li = createEl('li', 'task-item task-item--ai');
    const title = createEl('p', 'task-text', task);
    const meta = createEl('span', 'task-meta', `Инструмент: ${ai_tool_type}`);
    li.append(title, meta);
    aiFragment.append(li);
  });
  dom.aiTasksList.replaceChildren(aiFragment);

  const humanFragment = document.createDocumentFragment();
  humanTasks.forEach(({ task, reason }) => {
    const li = createEl('li', 'task-item task-item--human');
    const title = createEl('p', 'task-text', task);
    const meta = createEl('span', 'task-meta', reason);
    li.append(title, meta);
    humanFragment.append(li);
  });
  dom.humanTasksList.replaceChildren(humanFragment);
}

function renderAiToolsList(tools) {
  const fragment = document.createDocumentFragment();
  tools.forEach((toolName) => {
    const li = createEl('li', 'tool-chip', toolName);
    fragment.append(li);
  });
  dom.aiToolsList.replaceChildren(fragment);
}

// Keep both links current, including a middle-click or opening in a new tab.
// The fragment is local to the browser and is not included in HTTP requests.
const calculatorLinks = document.querySelectorAll('a[href^="./calculator.html"]');
let analyzedJob = null;

function syncCalculatorLinks() {
  const job = dom.searchInput.value.trim();
  const params = new URLSearchParams();
  if (job) {
    params.set('job', analyzedJob?.input === job ? analyzedJob.job : job);
    if (analyzedJob?.input === job) {
      if (analyzedJob.net) params.set('net', analyzedJob.net);
      else params.set('manual', '1');
    }
  }
  for (const link of calculatorLinks) {
    link.href = job ? './calculator.html#' + params : './calculator.html';
  }
}

function prepareCalculator(data) {
  const net = data.basis === 'sector' ? null : data.salary.median;
  analyzedJob = { input:state.lastQuery, job:data.correctedTitle || state.lastQuery, net, manual:!net };
  try {
    sessionStorage.setItem('ai-job:context', JSON.stringify(analyzedJob));
  } catch { /* The fragment also works when storage is disabled. */ }
  syncCalculatorLinks();
}

function renderSkillsGrid() {
  if (!state.currentData) return;

  const skills = state.currentData.recommended_skills;
  const filtered =
    state.skillFilter === 'Все'
      ? skills
      : skills.filter((item) => item.category === state.skillFilter);

  const fragment = document.createDocumentFragment();

  if (filtered.length === 0) {
    fragment.append(
      createEl('p', 'skills-empty', 'В этой категории нет выделенных навыков для данной профессии.')
    );
  } else {
    filtered.forEach(({ name, category, advice }) => {
      const card = createEl('article', 'skill-card');
      const header = createEl('div', 'skill-card__header');
      const badgeClass = SKILL_CATEGORY_CLASS[category] || 'badge-pro';
      const badge = createEl('span', `skill-badge ${badgeClass}`, category);
      const title = createEl('h4', 'skill-card__title', name);
      const text = createEl('p', 'skill-card__advice', advice);

      header.append(badge);
      card.append(header, title, text);
      fragment.append(card);
    });
  }

  dom.skillsGrid.replaceChildren(fragment);
}

function resetSkillFilter() {
  state.skillFilter = 'Все';
  if (!dom.skillsFilterContainer) return;

  dom.skillsFilterContainer
    .querySelectorAll('[data-skill-category]')
    .forEach((btn) => {
      const isAll = btn.dataset.skillCategory === 'Все';
      btn.classList.toggle('is-active', isAll);
      btn.setAttribute('aria-pressed', String(isAll));
    });
}

function renderDashboard(data) {
  state.currentData = data;

  renderOverviewAndMetrics(data);
  renderTasksDecomposition(data.ai_tasks, data.human_tasks);
  renderAiToolsList(data.cost_comparison.ai_tools_examples);
  prepareCalculator(data);
  resetSkillFilter();
  renderSkillsGrid();

  setUIState('results');
  dom.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runAnalysis(query, { bypassCache = false, sectorOnly = false } = {}) {
  state.activeController?.abort();
  const trimmed = query.trim();
  if (!trimmed) {
    dom.searchInput.focus();
    setUIState('error', {
      type: 'validation',
      title: 'Пустой запрос',
      message: 'Введите название профессии, например: «Бухгалтер» или «Сварщик».',
      canRetry: false,
    });
    return;
  }

  const controller = new AbortController();
  state.activeController = controller;
  const refreshing = bypassCache && !dom.resultsSection.hidden && state.lastQuery === trimmed;
  state.lastQuery = trimmed;
  syncCalculatorLinks();

  setUIState(refreshing ? 'refreshing' : 'loading');

  try {
    const data = await analyzeProfession(trimmed, {
      signal: controller.signal,
      bypassCache, sectorOnly,
      onRetry() {
        if (controller.signal.aborted) return;
        stopLoadingMessages();
        const status = refreshing ? dom.refreshMessage : dom.loadingText;
        status.textContent = 'Уточняем специальность и проверяем задачи повторно…';
      },
    });

    if (controller.signal.aborted) return;
    if (!data.is_valid_job) {
      setUIState('error', {
        type: 'validation',
        title: 'Не похоже на профессию',
        message: data.error_message,
        canRetry: false,
      });
      return;
    }

    renderDashboard(data);
  } catch (error) {
    if (controller.signal.aborted || (error instanceof ApiError && error.code === 'ABORTED')) {
      return;
    }

    if (error instanceof ApiError) {
      const isRetryable = !['VALIDATION', 'AUTH'].includes(error.code);
      setUIState('error', {
        type: error.code.toLowerCase(),
        title:
          error.code === 'VALIDATION'
            ? 'Проверьте запрос'
            : error.reference ? '«' + error.matched + '» есть в справочнике. Расчёт пока недоступен'
            : error.code === 'NO_PROFILE' ? 'Онлайн-анализ временно недоступен' : 'Не удалось выполнить анализ',
        message: error.message,
        canRetry: isRetryable,
        sector: error.sector,
        reference: error.reference,
      });
      return;
    }

    setUIState('error', {
      type: 'unknown',
      title: 'Непредвиденная ошибка',
      message: 'Произошёл сбой в приложении. Обновите страницу и повторите попытку.',
      canRetry: true,
    });
  }
}

function initFromUrlQuery() {
  const params = new URLSearchParams(window.location.search);
  const jobFromUrl = params.get('job');
  if (jobFromUrl && jobFromUrl.trim()) {
    const cleanJob = jobFromUrl.trim();
    dom.searchInput.value = cleanJob;
    runAnalysis(cleanJob);
  }
}

function bindEvents() {
  dom.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runAnalysis(dom.searchInput.value);
  });

  if (dom.exampleChipsContainer) {
    dom.exampleChipsContainer.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-example-job]');
      if (!chip) return;
      const job = chip.dataset.exampleJob;
      dom.searchInput.value = job;
      runAnalysis(job);
    });
  }

  if (dom.retryBtn) {
    dom.retryBtn.addEventListener('click', () => {
      if (dom.searchInput.value.trim()) {
        runAnalysis(dom.searchInput.value, { bypassCache: true });
      }
    });
  }

  dom.sectorBtn.addEventListener('click', () => {
    if (state.lastQuery) runAnalysis(state.lastQuery, {sectorOnly:true});
  });

  if (dom.refreshBtn) {
    dom.refreshBtn.addEventListener('click', () => {
      if (dom.searchInput.value.trim()) {
        runAnalysis(dom.searchInput.value, { bypassCache: true });
      }
    });
  }

  if (dom.skillsFilterContainer) {
    dom.skillsFilterContainer.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-skill-category]');
      if (!btn) return;

      state.skillFilter = btn.dataset.skillCategory;
      dom.skillsFilterContainer
        .querySelectorAll('[data-skill-category]')
        .forEach((item) => {
          const active = item === btn;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-pressed', String(active));
        });

      renderSkillsGrid();
    });
  }

  dom.searchInput.addEventListener('input', () => {
    syncCalculatorLinks();
    if (dom.searchInput.value.trim() !== state.lastQuery) {
      state.activeController?.abort();
      setUIState('idle');
    }
  });
  window.addEventListener('pageshow', syncCalculatorLinks);
  for (const link of calculatorLinks) {
    link.addEventListener('click', syncCalculatorLinks);
  }
  initFromUrlQuery();
  syncCalculatorLinks();
}

// Гарантированная инициализация независимо от состояния загрузки документа
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindEvents);
} else {
  bindEvents();
}
