/**
 * blog.js — Контроллер страницы блога (blog.html)
 * Фильтрация статей по рубрикам, модальное окно чтения и переход к проверке профессии на главной.
 */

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
  {
    id: 'copywriting-ai-2026',
    category: 'Кейсы ИИ',
    date: '19 ноября 2026',
    readTime: '3 мин чтения',
    title: 'Рынок контента и копирайтинга: переход от потоковых текстов к экспертной редактуре',
    excerpt:
      'Спрос на шаблонный рерайт упал, но компании всё активнее ищут шеф-редакторов и авторов, умеющих добывать живую фактуру.',
    relatedJob: 'Копирайтер',
    body: [
      'Генерация карточек товаров, базовых SEO-текстов и черновиков рассылок в 2026 году почти повсеместно автоматизирована. Однако поток однотипного ИИ-контента быстро привёл к падению доверия аудитории.',
      'Редакции и бренды перераспределяют бюджеты в пользу специалистов, которые проводят живые интервью с экспертами, проверяют факты, отвечают за юридическую чистоту публикаций и управляют нейросетями как командой младших авторов.',
    ],
  },
  {
    id: 'how-data-works-2026',
    category: 'Тренды 2026',
    date: '12 ноября 2026',
    readTime: '3 мин чтения',
    title: 'Зачем считать экономику внедрения ИИ: скрытые расходы помимо стоимости подписки',
    excerpt:
      'Почему замена сотрудника на нейросеть редко обходится в цену базового тарифа и как калькулятор ФОТ помогает избежать ошибок планирования.',
    relatedJob: 'Юрист',
    body: [
      'На практике внедрение ИИ-стека в бизнес включает не только подписки на языковые модели, но и оплату API-токенов, интеграцию с корпоративными системами, обучение персонала и обязательное время квалифицированного специалиста на валидацию результата.',
      'Именно поэтому в калькуляторе затрат нашего сервиса сравнивается полная стоимость владения штатом (зарплата «на руки» + налоги, взносы и рабочее место) с реалистичным бюджетом на ИИ-стек и контроль качества.',
    ],
  },
];

const state = {
  newsFilter: 'Все',
};

const dom = {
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

function createEl(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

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
      dom.newsModalTryJob.textContent = `Проверить в анализаторе: ${article.relatedJob}`;
      dom.newsModalTryJob.href = `./index.html?job=${encodeURIComponent(article.relatedJob)}`;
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
}

function bindEvents() {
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

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeNewsModal();
    }
  });

  renderNewsGrid();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindEvents);
} else {
  bindEvents();
}
