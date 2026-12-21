/**
 * main.js — Контроллер главной страницы ИИ-анализатора профессий (2026–2035)
 * Связывает форму поиска, api.js, рендеринг 5 модулей, калькулятор затрат и автозапуск по ?job=...
 */

import { analyzeProfession, ApiError } from './api.js';

const LOADING_MESSAGES = [
  'Проверяем и нормализуем название профессии…',
  'Запрашиваем аналитику ИИ по рынку РФ (2026)…',
  'Декомпозируем рабочие задачи на ИИ и человека…',
  'Рассчитываем экономику штата и стек инструментов…',
  'Формируем навигатор устойчивых навыков…',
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

const NUMBER_FORMATTER = new Intl.NumberFormat('ru-RU');

const state = {
  activeController: null,
  loadingTimerId: null,
  lastQuery: '',
  currentData: null,
  staffCount: 1,
  periodMonths: 1,
  skillFilter: 'Все',
};

const dom = {
  searchForm: document.getElementById('search-form'),
  searchInput: document.getElementById('job-input'),
  submitBtn: document.getElementById('search-submit'),
  refreshBtn: document.getElementById('refresh-btn'),
  exampleChipsContainer: document.getElementById('example-chips'),

  loadingSection: document.getElementById('loading-state'),
  loadingText: document.getElementById('loading-status-text'),
  errorSection: document.getElementById('error-state'),
  errorTitle: document.getElementById('error-title'),
  errorText: document.getElementById('error-message'),
  retryBtn: document.getElementById('retry-btn'),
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

  staffRange: document.getElementById('staff-range'),
  staffNumber: document.getElementById('staff-number'),
  periodToggle: document.getElementById('period-toggle'),
  employeeTotalCost: document.getElementById('employee-total-cost'),
  aiStackTotalCost: document.getElementById('ai-stack-total-cost'),
  employeeCostBar: document.getElementById('employee-cost-bar'),
  aiStackCostBar: document.getElementById('ai-stack-cost-bar'),
  savingsLabel: document.getElementById('savings-label'),
  savingsValue: document.getElementById('savings-value'),
  savingsPercent: document.getElementById('savings-percent'),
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

function clampStaffCount(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(100, parsed);
}

function stopLoadingMessages() {
  if (state.loadingTimerId) {
    clearInterval(state.loadingTimerId);
    state.loadingTimerId = null;
  }
}

function setUIState(mode, errorPayload = null) {
  stopLoadingMessages();

  const isLoading = mode === 'loading';
  const isError = mode === 'error';
  const isResults = mode === 'results';

  dom.loadingSection.hidden = !isLoading;
  dom.errorSection.hidden = !isError;
  dom.resultsSection.hidden = !isResults;

  dom.submitBtn.disabled = isLoading;
  if (dom.refreshBtn) dom.refreshBtn.disabled = isLoading;
  dom.searchForm.setAttribute('aria-busy', String(isLoading));

  if (isLoading) {
    let step = 0;
    dom.loadingText.textContent = LOADING_MESSAGES[0];
    state.loadingTimerId = setInterval(() => {
      step = (step + 1) % LOADING_MESSAGES.length;
      dom.loadingText.textContent = LOADING_MESSAGES[step];
    }, 1800);
  }

  if (isError && errorPayload) {
    dom.errorTitle.textContent = errorPayload.title;
    dom.errorText.textContent = errorPayload.message;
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

  dom.jobTitle.textContent = profession.normalized_title;
  dom.jobIndustry.textContent = profession.industry;
  dom.jobGrade.textContent = profession.grade;

  if (dom.sourceBadge && meta?.providerLabel) {
    dom.sourceBadge.hidden = false;
    dom.sourceBadge.textContent = meta.providerLabel;
    dom.sourceBadge.className = `source-badge ${
      meta.mode === 'online' ? 'source-badge--online' : 'source-badge--offline'
    }`;
    dom.sourceBadge.title = meta.fallbackReason
      ? `Переключено автоматически: ${meta.fallbackReason}`
      : 'Данные получены в реальном времени от нейросети';
  }

  dom.salaryMin.textContent = formatRub(salary.min);
  dom.salaryMedian.textContent = formatRub(salary.median);
  dom.salaryMax.textContent = formatRub(salary.max);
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
  if (data.weights) {
    const details = createEl('details','');
    details.append(createEl('summary','', 'Как рассчитан индекс ' + risk + '%'));
    const tasks = [...data.ai_tasks,...data.human_tasks];
    data.weights.forEach(([share,part],i) => {
      const contribution = (share*part/100).toLocaleString('ru-RU',{maximumFractionDigits:2});
      details.append(createEl('p','task-meta',tasks[i].task + ' · ' + share + '% времени × ' + part + '% автоматизации = ' + contribution + ' п. п.'));
    });
    details.append(createEl('p','task-meta','Сумма округлена до целого и ограничена шкалой 5–95%. Доли задач и зарплата оценены моделью.'));
    note.append(details);
  } else {
    note.textContent = data.basis === 'sector'
      ? 'Это ориентир для отрасли «' + profession.industry + '». Задачи, индекс и зарплата взяты из общего шаблона. Для оценки именно вашей специальности повторите запрос позже.'
      : 'Оценка по готовому профилю с учётом уровня опыта. Зарплата и индекс заданы в учебной базе.';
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

function updateCostCalculator() {
  if (!state.currentData) return;

  const { employee_monthly_cost_rub: empMonthly, ai_stack_monthly_cost_rub: aiMonthly } =
    state.currentData.cost_comparison;

  // Carry the current estimate to the detailed calculator without sending it to the server.
  const context = {
    job: state.currentData.profession.normalized_title,
    net: state.currentData.salary.median,
    staff: state.staffCount,
    period: state.periodMonths
  };
  try {
    sessionStorage.setItem('ai-job:context', JSON.stringify(context));
  } catch {
    const hash = new URLSearchParams(context).toString();
    document.querySelectorAll('a[href^="./calculator.html"]').forEach(link => {
      link.href = './calculator.html#' + hash;
    });
  }

  const multiplier = state.staffCount * state.periodMonths;
  const employeeTotal = empMonthly * multiplier;
  const aiStackTotal = aiMonthly * multiplier;
  const diff = employeeTotal - aiStackTotal;

  dom.staffRange.value = String(state.staffCount);
  dom.staffNumber.value = String(state.staffCount);

  dom.employeeTotalCost.textContent = formatRub(employeeTotal);
  dom.aiStackTotalCost.textContent = formatRub(aiStackTotal);

  const maxCost = Math.max(employeeTotal, aiStackTotal, 1);
  dom.employeeCostBar.style.width = `${Math.round((employeeTotal / maxCost) * 100)}%`;
  dom.aiStackCostBar.style.width = `${Math.round((aiStackTotal / maxCost) * 100)}%`;

  const periodLabel = state.periodMonths === 12 ? 'в год' : 'в месяц';
  const staffWord =
    state.staffCount === 1
      ? '1 сотрудника'
      : `${NUMBER_FORMATTER.format(state.staffCount)} сотрудников`;

  if (diff >= 0) {
    const pct = employeeTotal > 0 ? Math.round((diff / employeeTotal) * 100) : 0;
    dom.savingsLabel.textContent = `Потенциальная экономия ${periodLabel} (${staffWord})`;
    dom.savingsValue.textContent = formatRub(diff);
    dom.savingsValue.className = 'savings-value savings-positive';
    dom.savingsPercent.textContent = `−${pct}% к расходам на ФОТ`;
  } else {
    const overpay = Math.abs(diff);
    const pct = employeeTotal > 0 ? Math.round((overpay / employeeTotal) * 100) : 0;
    dom.savingsLabel.textContent = `Дополнительные расходы ${periodLabel} (${staffWord})`;
    dom.savingsValue.textContent = `+${formatRub(overpay)}`;
    dom.savingsValue.className = 'savings-value savings-negative';
    dom.savingsPercent.textContent = `+${pct}% к текущим затратам`;
  }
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
  updateCostCalculator();
  resetSkillFilter();
  renderSkillsGrid();

  setUIState('results');
  dom.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runAnalysis(query, { bypassCache = false } = {}) {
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
  state.lastQuery = trimmed;

  setUIState('loading');

  try {
    const data = await analyzeProfession(trimmed, {
      signal: controller.signal,
      bypassCache,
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
            : error.code === 'NO_PROFILE' ? 'Недостаточно данных' : 'Не удалось выполнить анализ',
        message: error.message,
        canRetry: isRetryable,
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
      if (state.lastQuery) {
        runAnalysis(state.lastQuery, { bypassCache: true });
      }
    });
  }

  if (dom.refreshBtn) {
    dom.refreshBtn.addEventListener('click', () => {
      if (state.lastQuery) {
        runAnalysis(state.lastQuery, { bypassCache: true });
      }
    });
  }

  dom.staffRange.addEventListener('input', (event) => {
    state.staffCount = clampStaffCount(event.target.value);
    updateCostCalculator();
  });

  dom.staffNumber.addEventListener('input', (event) => {
    if (event.target.value === '') return;
    state.staffCount = clampStaffCount(event.target.value);
    updateCostCalculator();
  });

  dom.staffNumber.addEventListener('blur', (event) => {
    state.staffCount = clampStaffCount(event.target.value);
    updateCostCalculator();
  });

  if (dom.periodToggle) {
    dom.periodToggle.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-period-months]');
      if (!btn) return;

      const months = Number(btn.dataset.periodMonths) === 12 ? 12 : 1;
      if (months === state.periodMonths) return;

      state.periodMonths = months;
      dom.periodToggle
        .querySelectorAll('[data-period-months]')
        .forEach((item) => {
          const active = item === btn;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-pressed', String(active));
        });

      updateCostCalculator();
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

  initFromUrlQuery();
}

// Гарантированная инициализация независимо от состояния загрузки документа
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindEvents);
} else {
  bindEvents();
}
