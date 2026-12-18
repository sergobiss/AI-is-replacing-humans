/**
 * main.js — Контроллер интерфейса ИИ-анализатора профессий (2026–2035)
 * Связывает форму поиска, api.js, рендеринг 5 модулей, калькулятор затрат и новостной блог.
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

const NEWS_ARTICLES = [
  {
    id: 'wef-2026-skills',
    category: 'Исследования',
    date: '16 декабря 2026',
    readTime: '3 мин чтения',
    title: 'WEF и ILO: к 2030 году трансформируется 22% рабочих мест, но полная замена грозит меньшинству',
    excerpt:
      'Международные отчёты подтверждают: генеративный ИИ чаще забирает отдельные рутинные операции, а не уничтожает профессию целиком.',
    relatedJob: 'Бухгалтер',
    body: [
      'По оценкам World Economic Forum и Международной организации труда (ILO), структурная трансформация рынка труда до 2030 года затронет около 22% всех существующих позиций. При этом ключевой сценарий для большинства офисных специальностей — не полная ликвидация, а пересборка должностных обязанностей.',
      'Наибольшему давлению подвергаются роли с высокой долей шаблонной работы с текстами, таблицами и первичной документацией. В таких профессиях, как бухгалтерия и базовый копирайтинг, один специалист с настроенным ИИ-стеком закрывает объём, который раньше требовал команды из двух-трёх человек.',
      'Главный вывод для студентов и специалистов: устойчивость на рынке труда в 2026–2035 годах определяется умением проверять работу алгоритмов, нести юридическую или управленческую ответственность и решать нестандартные задачи на стыке предметных областей.',
    ],
  },
  {
    id: 'junior-it-2026',
    category: 'Тренды 2026',
    date: '11 декабря 2026',
    readTime: '4 мин чтения',
    title: 'Как изменился вход в IT для Junior-разработчиков на фоне агентных ИИ-инструментов',
    excerpt:
      'Кодогенераторы ускорили вёрстку и написание типовых компонентов в 2–3 раза — требования к новичкам сместились в сторону архитектуры и валидации.',
    relatedJob: 'Junior Frontend-разработчик',
    body: [
      'В 2026 году использование ИИ-ассистентов в IDE стало базовым стандартом разработки. Типовые CRUD-интерфейсы, адаптивная вёрстка и модульные тесты генерируются за минуты, из-за чего компании реже нанимают стажёров исключительно на шаблонную реализацию макетов.',
      'При этом спрос на инженеров, способных проектировать архитектуру, отлаживать сложные баги производительности и проводить строгий аудит сгенерированного кода, остаётся стабильно высоким.',
      'Начинающим разработчикам важно осваивать не только синтаксис фреймворков, но и системное мышление: работу с контрактами API, безопасность клиентских данных и декомпозицию задач для ИИ-агентов.',
    ],
  },
  {
    id: 'ecom-ai-cases',
    category: 'Кейсы ИИ',
    date: '4 декабря 2026',
    readTime: '3 мин чтения',
    title: 'Автоматизация в e-commerce: как ИИ-биддеры и LLM меняют работу менеджеров маркетплейсов',
    excerpt:
      'Генерация карточек, SEO-описания и ответы на отзывы всё чаще работают в полуавтоматическом режиме. За что бизнес продолжает платить человеку?',
    relatedJob: 'Менеджер маркетплейсов',
    body: [
      'В электронной коммерции рутинное ведение сотен товарных карточек практически полностью перешло на связки из LLM-генераторов контента, ИИ-инфографики и автоматических биддеров рекламных ставок.',
      'Однако практика показывает, что алгоритмы не заменяют коммерческое мышление: переговоры с поставщиками, контроль брака, расчёт чистой маржи при изменении комиссий площадок и антикризисные решения остаются в зоне ответственности человека.',
      'Компании готовы платить выше рынка тем специалистам, которые используют ИИ для масштабирования рутины, а своё время направляют на юнит-экономику и развитие бренда.',
    ],
  },
  {
    id: 'human-critical-2026',
    category: 'Исследования',
    date: '27 ноября 2026',
    readTime: '3 мин чтения',
    title: 'Профессии с минимальным риском замены: медицина, сложное производство и живое наставничество',
    excerpt:
      'Почему ИИ остаётся лишь вспомогательным инструментом для хирургов, сварщиков и педагогов даже при стремительном росте точности нейросетей.',
    relatedJob: 'Врач-хирург',
    body: [
      'Анализ McKinsey Global Institute и OECD показывает, что наименьший индекс риска автоматизации (5–25%) стабильно сохраняется в профессиях, где сочетаются сложная мелкая моторика в непредсказуемой физической среде, высокая цена ошибки и живое человеческое доверие.',
      'В медицине системы компьютерного зрения уже помогают врачам быстрее находить патологии на КТ и МРТ, а голосовые модели избавляют от ручного заполнения карт. Тем не менее принятие клинического решения и проведение вмешательства юридически и этически закреплены за человеком.',
      'Аналогичная ситуация наблюдается в промышленности и строительстве: квалифицированные технические специалисты, умеющие работать в паре с цифровыми датчиками и диагностикой, демонстрируют устойчивый рост зарплат.',
    ],
  },
];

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
  newsFilter: 'Все',
  activeArticle: null,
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

  newsFilterContainer: document.getElementById('news-filter'),
  newsGrid: document.getElementById('news-grid'),
  newsModal: document.getElementById('news-modal'),
  newsModalCategory: document.getElementById('news-modal-category'),
  newsModalDate: document.getElementById('news-modal-date'),
  newsModalReadtime: document.getElementById('news-modal-readtime'),
  newsModalTitle: document.getElementById('news-modal-title'),
  newsModalBody: document.getElementById('news-modal-body'),
  newsModalTryJob: document.getElementById('news-modal-try-job'),
  newsModalClose: document.getElementById('news-modal-close'),
  newsModalCloseBottom: document.getElementById('news-modal-close-bottom'),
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

/* ==========================================================================
   Новостная сводка и модальное окно чтения статьи
   ========================================================================== */

function renderNewsGrid() {
  if (!dom.newsGrid) return;

  const filtered =
    state.newsFilter === 'Все'
      ? NEWS_ARTICLES
      : NEWS_ARTICLES.filter((item) => item.category === state.newsFilter);

  const fragment = document.createDocumentFragment();

  if (filtered.length === 0) {
    fragment.append(
      createEl('p', 'skills-empty', 'В выбранной рубрике пока нет публикаций.')
    );
  } else {
    filtered.forEach((article) => {
      const card = createEl('article', 'news-card');

      const top = createEl('div');
      const meta = createEl('div', 'news-card__meta');
      meta.append(
        createEl('span', 'pill-tag', article.category),
        createEl('span', 'news-meta-text', article.date)
      );

      const title = createEl('h3', 'news-card__title', article.title);
      const excerpt = createEl('p', 'news-card__excerpt', article.excerpt);
      top.append(meta, title, excerpt);

      const footer = createEl('div', 'news-card__footer');
      const readTime = createEl('span', 'news-meta-text', article.readTime);
      const readBtn = createEl('button', 'news-read-btn', 'Читать далее →');
      readBtn.type = 'button';
      readBtn.dataset.articleId = article.id;

      footer.append(readTime, readBtn);
      card.append(top, footer);
      fragment.append(card);
    });
  }

  dom.newsGrid.replaceChildren(fragment);
}

function openNewsModal(articleId) {
  const article = NEWS_ARTICLES.find((item) => item.id === articleId);
  if (!article || !dom.newsModal) return;

  state.activeArticle = article;
  dom.newsModalCategory.textContent = article.category;
  dom.newsModalDate.textContent = article.date;
  dom.newsModalReadtime.textContent = `· ${article.readTime}`;
  dom.newsModalTitle.textContent = article.title;

  const bodyFragment = document.createDocumentFragment();
  article.body.forEach((paragraph) => {
    bodyFragment.append(createEl('p', '', paragraph));
  });
  dom.newsModalBody.replaceChildren(bodyFragment);

  if (dom.newsModalTryJob) {
    if (article.relatedJob) {
      dom.newsModalTryJob.hidden = false;
      dom.newsModalTryJob.textContent = `Проверить: ${article.relatedJob}`;
      dom.newsModalTryJob.dataset.tryJob = article.relatedJob;
    } else {
      dom.newsModalTryJob.hidden = true;
    }
  }

  dom.newsModal.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeNewsModal() {
  if (!dom.newsModal || dom.newsModal.hidden) return;
  dom.newsModal.hidden = true;
  document.body.style.overflow = '';
  state.activeArticle = null;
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

  if (state.activeController) {
    state.activeController.abort();
  }
  state.activeController = new AbortController();
  state.lastQuery = trimmed;

  setUIState('loading');

  try {
    const data = await analyzeProfession(trimmed, {
      signal: state.activeController.signal,
      bypassCache,
    });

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
    if (error instanceof ApiError && error.code === 'ABORTED') {
      return;
    }

    if (error instanceof ApiError) {
      const isRetryable = !['VALIDATION', 'AUTH'].includes(error.code);
      setUIState('error', {
        type: error.code.toLowerCase(),
        title:
          error.code === 'VALIDATION'
            ? 'Проверьте запрос'
            : 'Не удалось выполнить анализ',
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

  if (dom.newsFilterContainer) {
    dom.newsFilterContainer.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-news-category]');
      if (!btn) return;

      state.newsFilter = btn.dataset.newsCategory;
      dom.newsFilterContainer
        .querySelectorAll('[data-news-category]')
        .forEach((item) => {
          const active = item === btn;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-pressed', String(active));
        });

      renderNewsGrid();
    });
  }

  if (dom.newsGrid) {
    dom.newsGrid.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-article-id]');
      if (!btn) return;
      openNewsModal(btn.dataset.articleId);
    });
  }

  if (dom.newsModal) {
    dom.newsModal.addEventListener('click', (event) => {
      if (event.target === dom.newsModal) {
        closeNewsModal();
      }
    });
  }

  if (dom.newsModalClose) {
    dom.newsModalClose.addEventListener('click', closeNewsModal);
  }

  if (dom.newsModalCloseBottom) {
    dom.newsModalCloseBottom.addEventListener('click', closeNewsModal);
  }

  if (dom.newsModalTryJob) {
    dom.newsModalTryJob.addEventListener('click', () => {
      const job = dom.newsModalTryJob.dataset.tryJob;
      if (!job) return;
      closeNewsModal();
      dom.searchInput.value = job;
      runAnalysis(job);
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeNewsModal();
    }
  });

  renderNewsGrid();
}

// Гарантированная инициализация независимо от состояния загрузки документа
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindEvents);
} else {
  bindEvents();
}
