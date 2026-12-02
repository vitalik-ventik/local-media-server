export type AppLocale = 'en' | 'ru' | 'uk';

export interface TvStrings {
  nav: {
    home: string;
    movies: string;
    series: string;
    cartoons: string;
    search: string;
    settings: string;
  };
  home: {
    continueWatching: string;
    nextEpisodes: string;
    recentlyAdded: string;
    emptyTitle: string;
    emptySubtitle: string;
    goToAdmin: string;
  };
  browse: {
    moviesTitle: string;
    seriesTitle: string;
    cartoonsTitle: string;
    searchPlaceholder: string;
    noResults: string;
    episodesCount: string;
    filesAvailable: string;
    optimizedBadge: string;
  };
  details: {
    play: string;
    resume: string;
    nextEpisode: string;
    back: string;
    seasons: string;
    episodes: string;
    versionSelect: string;
    originalFile: string;
    optimizedFile: string;
    missingFile: string;
    watched: string;
  };
  player: {
    play: string;
    pause: string;
    modeLabel: string;
    modeAuto: string;
    modeDirectPlay: string;
    modeDirectStream: string;
    modeTranscode: string;
    switchingMode: string;
    audioTrack: string;
    subtitleTrack: string;
    subtitlesOff: string;
    externalSrt: string;
    bitmapUnsupported: string;
    saveScopeLabel: string;
    scopeOnce: string;
    scopeSeries: string;
    scopeGlobal: string;
    closePlayer: string;
    errorBanner: string;
    retryDirectPlay: string;
    switchToTranscodeHint: string;
  };
  settings: {
    title: string;
    uiLanguage: string;
    uiLanguageNote: string;
    deviceName: string;
    saveDeviceName: string;
    capabilityProfile: string;
    profileBrowser: string;
    profileAndroidTv: string;
    trackPrefsTitle: string;
    preferredAudioLang: string;
    preferredSubLang: string;
    preferSdh: string;
    savePreferences: string;
    savedConfirmation: string;
    langAny: string;
    langNone: string;
    langEn: string;
    langRu: string;
    langUk: string;
  };
}

export const TV_TRANSLATIONS: Record<AppLocale, TvStrings> = {
  en: {
    nav: {
      home: 'Home',
      movies: 'Movies',
      series: 'Series',
      cartoons: 'Cartoons',
      search: 'Search',
      settings: 'Settings',
    },
    home: {
      continueWatching: 'Continue Watching',
      nextEpisodes: 'Up Next',
      recentlyAdded: 'Library Catalog',
      emptyTitle: 'No media indexed yet',
      emptySubtitle: 'Open Server Admin to add library folders or generate the sample media library.',
      goToAdmin: 'Open Server Admin',
    },
    browse: {
      moviesTitle: 'Movies',
      seriesTitle: 'Series',
      cartoonsTitle: 'Cartoons & Animation',
      searchPlaceholder: 'Search titles, series, or descriptions...',
      noResults: 'No matching titles found.',
      episodesCount: 'Episodes',
      filesAvailable: 'versions',
      optimizedBadge: 'Optimized',
    },
    details: {
      play: 'Play',
      resume: 'Resume',
      nextEpisode: 'Next Episode',
      back: 'Back',
      seasons: 'Seasons',
      episodes: 'Episodes',
      versionSelect: 'Source Version',
      originalFile: 'Original',
      optimizedFile: 'Optimized Copy',
      missingFile: 'File Missing',
      watched: 'Watched',
    },
    player: {
      play: 'Play',
      pause: 'Pause',
      modeLabel: 'Playback Mode',
      modeAuto: 'Automatic',
      modeDirectPlay: 'Original (Direct Play)',
      modeDirectStream: 'Direct Stream / Remux',
      modeTranscode: 'Transcode on the fly',
      switchingMode: 'Preparing transcoded stream near your position...',
      audioTrack: 'Audio Track',
      subtitleTrack: 'Subtitles',
      subtitlesOff: 'Off (Disabled)',
      externalSrt: 'External SRT',
      bitmapUnsupported: 'Bitmap (Client support required)',
      saveScopeLabel: 'Apply track choice to',
      scopeOnce: 'This playback only',
      scopeSeries: 'This title / series',
      scopeGlobal: 'All titles (Global)',
      closePlayer: 'Back to Details',
      errorBanner: 'Playback could not be started in the selected mode.',
      retryDirectPlay: 'Retry Direct Play',
      switchToTranscodeHint: 'Switch to Transcode',
    },
    settings: {
      title: 'TV Client Settings',
      uiLanguage: 'Interface Language',
      uiLanguageNote: 'Changes only the application UI. Audio and subtitle preferences stay independent.',
      deviceName: 'Client Friendly Name',
      saveDeviceName: 'Save Name',
      capabilityProfile: 'Client Decoder Profile',
      profileBrowser: 'Web Browser (H.264 8-bit / AAC)',
      profileAndroidTv: 'Android TV Box (HEVC 10-bit / E-AC3)',
      trackPrefsTitle: 'Global Audio & Subtitle Preferences',
      preferredAudioLang: 'Preferred Audio Language',
      preferredSubLang: 'Preferred Subtitle Language',
      preferSdh: 'Prefer SDH / Hearing-Impaired subtitles',
      savePreferences: 'Save Preferences',
      savedConfirmation: 'Settings saved',
      langAny: 'File Default',
      langNone: 'Disabled (Off)',
      langEn: 'English',
      langRu: 'Russian',
      langUk: 'Ukrainian',
    },
  },
  ru: {
    nav: {
      home: 'Главная',
      movies: 'Фильмы',
      series: 'Сериалы',
      cartoons: 'Мультфильмы',
      search: 'Поиск',
      settings: 'Настройки',
    },
    home: {
      continueWatching: 'Продолжить просмотр',
      nextEpisodes: 'Следующие серии',
      recentlyAdded: 'Каталог библиотеки',
      emptyTitle: 'Медиафайлы ещё не добавлены',
      emptySubtitle: 'Откройте панель администратора, чтобы добавить папки или создать тестовую библиотеку.',
      goToAdmin: 'Открыть админ-панель',
    },
    browse: {
      moviesTitle: 'Фильмы',
      seriesTitle: 'Сериалы',
      cartoonsTitle: 'Мультфильмы и анимация',
      searchPlaceholder: 'Поиск по названию или описанию...',
      noResults: 'Ничего не найдено.',
      episodesCount: 'Серии',
      filesAvailable: 'версии',
      optimizedBadge: 'Оптимизировано',
    },
    details: {
      play: 'Смотреть',
      resume: 'Продолжить',
      nextEpisode: 'Следующая серия',
      back: 'Назад',
      seasons: 'Сезоны',
      episodes: 'Серии',
      versionSelect: 'Версия файла',
      originalFile: 'Оригинал',
      optimizedFile: 'Оптимизированная копия',
      missingFile: 'Файл недоступен',
      watched: 'Просмотрено',
    },
    player: {
      play: 'Воспроизвести',
      pause: 'Пауза',
      modeLabel: 'Режим воспроизведения',
      modeAuto: 'Автоматически',
      modeDirectPlay: 'Оригинал (Direct Play)',
      modeDirectStream: 'Прямой поток (Remux)',
      modeTranscode: 'Транскодирование на лету',
      switchingMode: 'Подготовка транскодированного потока с текущей позиции...',
      audioTrack: 'Аудиодорожка',
      subtitleTrack: 'Субтитры',
      subtitlesOff: 'Выключены',
      externalSrt: 'Внешний SRT',
      bitmapUnsupported: 'Растровые (требуется поддержка плеером)',
      saveScopeLabel: 'Применить выбор дорожки',
      scopeOnce: 'Только сейчас',
      scopeSeries: 'Для этого сериала / фильма',
      scopeGlobal: 'Глобально для всех',
      closePlayer: 'Вернуться',
      errorBanner: 'Не удалось запустить воспроизведение в выбранном режиме.',
      retryDirectPlay: 'Повторить Direct Play',
      switchToTranscodeHint: 'Переключить на транскодирование',
    },
    settings: {
      title: 'Настройки ТВ-клиента',
      uiLanguage: 'Язык интерфейса',
      uiLanguageNote: 'Меняет только язык меню приложения. Предпочтения аудио и субтитров остаются независимыми.',
      deviceName: 'Имя устройства',
      saveDeviceName: 'Сохранить имя',
      capabilityProfile: 'Профиль декодера клиента',
      profileBrowser: 'Веб-браузер (H.264 8-bit / AAC)',
      profileAndroidTv: 'Android TV приставка (HEVC 10-bit / E-AC3)',
      trackPrefsTitle: 'Глобальные настройки аудио и субтитров',
      preferredAudioLang: 'Предпочитаемый язык аудио',
      preferredSubLang: 'Предпочитаемый язык субтитров',
      preferSdh: 'Предпочитать субтитры SDH',
      savePreferences: 'Сохранить настройки',
      savedConfirmation: 'Настройки сохранены',
      langAny: 'По умолчанию файла',
      langNone: 'Отключены',
      langEn: 'Английский',
      langRu: 'Русский',
      langUk: 'Украинский',
    },
  },
  uk: {
    nav: {
      home: 'Головна',
      movies: 'Фільми',
      series: 'Серіали',
      cartoons: 'Мультфільми',
      search: 'Пошук',
      settings: 'Налаштування',
    },
    home: {
      continueWatching: 'Продовжити перегляд',
      nextEpisodes: 'Наступні серії',
      recentlyAdded: 'Каталог бібліотеки',
      emptyTitle: 'Медіафайли ще не додані',
      emptySubtitle: 'Відкрийте панель адміністратора, щоб додати папки або створити тестову бібліотеку.',
      goToAdmin: 'Відкрити адмін-панель',
    },
    browse: {
      moviesTitle: 'Фільми',
      seriesTitle: 'Серіали',
      cartoonsTitle: 'Мультфільми та анімація',
      searchPlaceholder: 'Пошук за назвою або описом...',
      noResults: 'Нічого не знайдено.',
      episodesCount: 'Серії',
      filesAvailable: 'версії',
      optimizedBadge: 'Оптимізовано',
    },
    details: {
      play: 'Дивитися',
      resume: 'Продовжити',
      nextEpisode: 'Наступна серія',
      back: 'Назад',
      seasons: 'Сезони',
      episodes: 'Серії',
      versionSelect: 'Версія файлу',
      originalFile: 'Оригінал',
      optimizedFile: 'Оптимізована копія',
      missingFile: 'Файл недоступний',
      watched: 'Переглянуто',
    },
    player: {
      play: 'Відтворити',
      pause: 'Пауза',
      modeLabel: 'Режим відтворення',
      modeAuto: 'Автоматично',
      modeDirectPlay: 'Оригінал (Direct Play)',
      modeDirectStream: 'Прямий потік (Remux)',
      modeTranscode: 'Транскодування на льоту',
      switchingMode: 'Підготовка транскодованого потоку з поточної позиції...',
      audioTrack: 'Аудіодоріжка',
      subtitleTrack: 'Субтитри',
      subtitlesOff: 'Вимкнено',
      externalSrt: 'Зовнішній SRT',
      bitmapUnsupported: 'Растрові (потрібна підтримка плеєром)',
      saveScopeLabel: 'Застосувати вибір доріжки',
      scopeOnce: 'Лише зараз',
      scopeSeries: 'Для цього серіалу / фільму',
      scopeGlobal: 'Глобально для всіх',
      closePlayer: 'Повернутися',
      errorBanner: 'Не вдалося запустити відтворення у вибраному режимі.',
      retryDirectPlay: 'Повторити Direct Play',
      switchToTranscodeHint: 'Перемкнути на транскодування',
    },
    settings: {
      title: 'Налаштування ТВ-клієнта',
      uiLanguage: 'Мова інтерфейсу',
      uiLanguageNote: 'Змінює лише мову меню. Налаштування аудіо та субтитрів залишаються незалежними.',
      deviceName: 'Назва пристрою',
      saveDeviceName: 'Зберегти назву',
      capabilityProfile: 'Профіль декодера клієнта',
      profileBrowser: 'Веб-браузер (H.264 8-bit / AAC)',
      profileAndroidTv: 'Android TV приставка (HEVC 10-bit / E-AC3)',
      trackPrefsTitle: 'Глобальні налаштування аудіо та субтитрів',
      preferredAudioLang: 'Бажана мова аудіо',
      preferredSubLang: 'Бажана мова субтитрів',
      preferSdh: 'Надавати перевагу субтитрам SDH',
      savePreferences: 'Зберегти налаштування',
      savedConfirmation: 'Налаштування збережено',
      langAny: 'За замовчуванням файлу',
      langNone: 'Вимкнено',
      langEn: 'Англійська',
      langRu: 'Російська',
      langUk: 'Українська',
    },
  },
};

export function detectInitialLocale(): AppLocale {
  try {
    const saved = localStorage.getItem('lms_tv_locale');
    if (saved === 'en' || saved === 'ru' || saved === 'uk') {
      return saved;
    }
    const navLang = (navigator.language || 'en').slice(0, 2).toLowerCase();
    if (navLang === 'ru' || navLang === 'uk' || navLang === 'en') {
      return navLang;
    }
  } catch {
    // ignore storage errors
  }
  return 'en';
}
