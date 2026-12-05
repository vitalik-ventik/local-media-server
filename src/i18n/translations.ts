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
    markWatched: string;
    continueEpisode: string;
    cast: string;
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
      markWatched: 'Mark Watched',
      continueEpisode: 'Continue',
      cast: 'Cast',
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
      markWatched: 'Отметить просмотренной',
      continueEpisode: 'Продолжить',
      cast: 'Актёры',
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
      markWatched: 'Позначити переглянутою',
      continueEpisode: 'Продовжити',
      cast: 'Актори',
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
    const saved = localStorage.getItem('lms_tv_locale') || localStorage.getItem('lms_locale');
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

export function saveLocale(locale: AppLocale): void {
  try {
    localStorage.setItem('lms_tv_locale', locale);
    localStorage.setItem('lms_locale', locale);
  } catch {
    // ignore storage errors
  }
}

export interface HeaderStrings {
  brand: string;
  serverAdmin: string;
  tvClient: string;
  androidPreview: string;
  launchTvMode: string;
  openAdmin: string;
  languageLabel: string;
}

export const HEADER_TRANSLATIONS: Record<AppLocale, HeaderStrings> = {
  en: {
    brand: 'Local Media Server',
    serverAdmin: 'Server Admin',
    tvClient: 'TV Client',
    androidPreview: 'Android Player Preview',
    launchTvMode: 'Launch TV Mode',
    openAdmin: 'Open Admin',
    languageLabel: 'Language',
  },
  ru: {
    brand: 'Локальный медиасервер',
    serverAdmin: 'Управление сервером',
    tvClient: 'ТВ-клиент',
    androidPreview: 'Макет Android-плеера',
    launchTvMode: 'Открыть ТВ-режим',
    openAdmin: 'Открыть админку',
    languageLabel: 'Язык',
  },
  uk: {
    brand: 'Локальний медіасервер',
    serverAdmin: 'Керування сервером',
    tvClient: 'ТБ-клієнт',
    androidPreview: 'Макет Android-плеєра',
    launchTvMode: 'Відкрити ТБ-режим',
    openAdmin: 'Відкрити адмінку',
    languageLabel: 'Мова',
  },
};

export interface AdminStrings {
  tabs: {
    dashboard: string;
    libraries: string;
    media: string;
    optimization: string;
    settings: string;
  };
  sidebar: {
    activeTranscodes: string;
    connectedClients: string;
  };
  dashboard: {
    lanEndpoint: string;
    apiLabel: string;
    tmdbConnected: string;
    offlineMetadata: string;
    scanAllLibraries: string;
    openTvClient: string;
    onboardingTitle: string;
    onboardingDesc: string;
    createSampleBtn: string;
    creatingSampleBtn: string;
    addCustomFolderBtn: string;
    kpiMovies: string;
    kpiSeries: string;
    kpiCartoons: string;
    kpiFiles: string;
    kpiSessions: string;
    backgroundJobs: string;
    noJobs: string;
    stopBtn: string;
    jobRunningFor: string;
    jobTook: string;
    /** {time} is replaced with the estimate */
    jobTimeLeft: string;
    activeClients: string;
    noClients: string;
    recentEvents: string;
    colTime: string;
    colLevel: string;
    colComponent: string;
    colCode: string;
    colMessage: string;
  };
  libraries: {
    title: string;
    subtitle: string;
    generateSample: string;
    generating: string;
    scanAll: string;
    fetchMissingMetadata: string;
    fetchMissingHint: string;
    refreshAllMetadata: string;
    refreshAllHint: string;
    refreshAllConfirm: string;
    newLibName: string;
    newLibPlaceholder: string;
    description: string;
    descPlaceholder: string;
    createLibrary: string;
    cancel: string;
    addRootFolder: string;
    scanLibrary: string;
    remove: string;
    rootPathPlaceholder: string;
    hintAuto: string;
    hintMovies: string;
    hintSeries: string;
    hintAnimation: string;
    excludesPlaceholder: string;
    saveRoot: string;
    noRoots: string;
    hintLabel: string;
    maxDepthLabel: string;
    accessible: string;
    unavailable: string;
    removeRoot: string;
  };
  media: {
    title: string;
    subtitle: string;
    filterPlaceholder: string;
    filterBtn: string;
    kindAll: string;
    kindMovies: string;
    kindSeries: string;
    kindCartoons: string;
    logicalItems: string;
    animationTag: string;
    playbackWarning: string;
    playbackOptimized: string;
    reasonTranscodeVideo: string;
    reasonTranscodeAudio: string;
    reasonVideo10bit: string;
    reasonHeavyBitrate: string;
    filesWord: string;
    optimizedWord: string;
    editRematch: string;
    physicalFiles: string;
    colFile: string;
    colKind: string;
    colStatus: string;
    colSize: string;
    colStreams: string;
    colActions: string;
    inspectFfprobe: string;
    optimizeCopy: string;
    itemFilesTitle: string;
    selectAll: string;
    clearSelection: string;
    collapseAll: string;
    expandAll: string;
    collapseGroup: string;
    expandGroup: string;
    optimizeSelected: string;
    seasonLabel: string;
    otherFiles: string;
    noFiles: string;
    hasOptimizedCopy: string;
    loadingFiles: string;
    noItemsFound: string;
    cleanupMissingBtn: string;
    cleanupTitle: string;
    cleanupDesc: string;
    cleanupNone: string;
    cleanupConfirm: string;
    cleanupCopies: string;
    cleanupDeletedFiles: string;
    cleanupDone: string;
  };
  optimization: {
    title: string;
    subtitle: string;
    jobsTitle: string;
    noJobs: string;
    progressLabel: string;
    outputLabel: string;
    cancel: string;
    copiesTitle: string;
    noCopies: string;
    derivedFrom: string;
    deleteCopy: string;
  };
  settings: {
    title: string;
    subtitle: string;
    backupSqlite: string;
    exportDiagnostics: string;
    serverDisplayName: string;
    maxLiveTranscodes: string;
    ffmpegPath: string;
    ffprobePath: string;
    optimizedDir: string;
    optimizedDirHint: string;
    tmdbApiKey: string;
    configured: string;
    notConfigured: string;
    tmdbPlaceholder: string;
    tmdbKeyMalformed: string;
    completionThreshold: string;
    optimizationMode: string;
    optOff: string;
    optManual: string;
    optAuto: string;
    adminPin: string;
    pinProtected: string;
    pinDisabled: string;
    pinPlaceholder: string;
    uiLanguageLabel: string;
    dbLabel: string;
    optCacheLabel: string;
    tempLabel: string;
    backupsLabel: string;
    saveSettings: string;
  };
  modals: {
    reprobe: string;
    close: string;
    container: string;
    duration: string;
    kind: string;
    colType: string;
    colCodec: string;
    colLang: string;
    colDetails: string;
    sidecarsTitle: string;
    editTitle: string;
    fieldTitle: string;
    fieldYear: string;
    fieldOverview: string;
    includeCartoons: string;
    saveManual: string;
    searchTmdbProvider: string;
    searchTmdbBtn: string;
    typeMovie: string;
    typeSeries: string;
    selectBtn: string;
  };
  messages: {
    sampleCreated: string;
    libraryCreated: string;
    libraryRemoved: string;
    rootAdded: string;
    rootRemoved: string;
    scanStarted: string;
    metadataRefreshStarted: string;
    cancelRequested: string;
    reprobeDone: string;
    optimizeQueued: string;
    optimizedDeleted: string;
    tmdbMissing: string;
    tmdbNoResults: string;
    rematched: string;
    manualSaved: string;
    settingsSaved: string;
    backupCreated: string;
  };
}

export const ADMIN_TRANSLATIONS: Record<AppLocale, AdminStrings> = {
  en: {
    tabs: {
      dashboard: 'Dashboard',
      libraries: 'Libraries & Roots',
      media: 'Media & Metadata',
      optimization: 'Optimization Queue',
      settings: 'Settings & Diagnostics',
    },
    sidebar: {
      activeTranscodes: 'Active Transcodes',
      connectedClients: 'Connected Clients',
    },
    dashboard: {
      lanEndpoint: 'LAN Endpoint',
      apiLabel: 'API',
      tmdbConnected: 'TMDB Connected',
      offlineMetadata: 'Offline Metadata Mode',
      scanAllLibraries: 'Scan All Libraries',
      openTvClient: 'Open TV Client',
      onboardingTitle: 'Configure your first media library',
      onboardingDesc:
        'Add existing folders from your computer as library roots, or generate a ready-to-play sample library with real multi-track MP4/MKV videos and external SRT subtitles to test Direct Play, HLS transcoding, and track preferences immediately.',
      createSampleBtn: 'Create Sample Media Library',
      creatingSampleBtn: 'Generating Sample Media...',
      addCustomFolderBtn: 'Add Custom Folder',
      kpiMovies: 'Movies',
      kpiSeries: 'Series',
      kpiCartoons: 'Cartoons',
      kpiFiles: 'Indexed Files',
      kpiSessions: 'Active Sessions',
      backgroundJobs: 'Background Jobs',
      noJobs: 'No background jobs recorded yet.',
      stopBtn: 'Stop',
      jobRunningFor: 'running',
      jobTook: 'took',
      jobTimeLeft: '~{time} left',
      activeClients: 'Active Clients & Playback Sessions',
      noClients: 'No connected clients yet.',
      recentEvents: 'Recent Server Events',
      colTime: 'Time',
      colLevel: 'Level',
      colComponent: 'Component',
      colCode: 'Code',
      colMessage: 'Message',
    },
    libraries: {
      title: 'Libraries & Roots',
      subtitle:
        'Removing a library or root only removes its server configuration. Source files on disk are never modified or deleted.',
      generateSample: 'Generate Sample Library',
      generating: 'Generating...',
      scanAll: 'Scan All',
      fetchMissingMetadata: 'Fetch missing metadata',
      fetchMissingHint: 'Download what is not cached yet from TMDB: descriptions, cast, posters, backdrops, episode names and stills, for every language clients use.',
      refreshAllMetadata: 'Refresh all metadata',
      refreshAllHint: 'Ask TMDB again for every item and replace cached descriptions and artwork. Items you locked are kept.',
      refreshAllConfirm: 'Refresh metadata for the whole library from TMDB? This can take a while for a large library.',
      newLibName: 'New Library Name',
      newLibPlaceholder: 'e.g. Family Movies',
      description: 'Description',
      descPlaceholder: 'Optional notes',
      createLibrary: 'Create Library',
      cancel: 'Cancel',
      addRootFolder: 'Add Root Folder',
      scanLibrary: 'Scan Library',
      remove: 'Remove',
      rootPathPlaceholder: '/path/to/media or D:\\Movies',
      hintAuto: 'Auto Detect',
      hintMovies: 'Movies',
      hintSeries: 'Series',
      hintAnimation: 'Animation / Cartoons',
      excludesPlaceholder: 'Exclude patterns (comma separated, e.g. Samples, Extras)',
      saveRoot: 'Save Root',
      noRoots: 'No root folders configured for this library.',
      hintLabel: 'Hint',
      maxDepthLabel: 'Max depth',
      accessible: 'Accessible',
      unavailable: 'Drive / Folder Unavailable',
      removeRoot: 'Remove Root',
    },
    media: {
      title: 'Media & Metadata',
      subtitle: 'Inspect logical items, FFprobe technical streams, external SRT sidecars, and manual overrides.',
      filterPlaceholder: 'Filter files or titles...',
      kindAll: 'All',
      kindMovies: 'Movies',
      kindSeries: 'Series',
      kindCartoons: 'Cartoons',
      filterBtn: 'Filter',
      logicalItems: 'Logical Catalog Items',
      animationTag: 'Animation',
      playbackWarning: 'Will likely play poorly on the TV: {reasons}. Better to optimize it ({done} of {total} files optimized).',
      playbackOptimized: 'Has an optimized copy that plays smoothly on the TV.',
      reasonTranscodeVideo: 'the TV cannot decode the video and the server would convert it on the fly',
      reasonTranscodeAudio: 'audio the TV cannot play (AC3, E-AC3, DTS…), the server converts it on the fly',
      reasonVideo10bit: '10-bit video that the TV plays unreliably',
      reasonHeavyBitrate: 'very high bitrate that the network may not keep up with',
      filesWord: 'files',
      optimizedWord: 'optimized',
      editRematch: 'Edit / Rematch',
      physicalFiles: 'Physical Media Files',
      colFile: 'File',
      colKind: 'Kind',
      colStatus: 'Status',
      colSize: 'Size',
      colStreams: 'Streams',
      colActions: 'Actions',
      inspectFfprobe: 'Inspect FFprobe',
      optimizeCopy: 'Optimize Copy',
      itemFilesTitle: 'Files',
      selectAll: 'Select all',
      clearSelection: 'Clear selection',
      collapseAll: 'Collapse all',
      expandAll: 'Expand all',
      collapseGroup: 'Collapse',
      expandGroup: 'Expand',
      optimizeSelected: 'Optimize selected',
      seasonLabel: 'Season',
      otherFiles: 'Other files',
      noFiles: 'No files are linked to this item.',
      hasOptimizedCopy: 'has optimized copy',
      loadingFiles: 'Loading files…',
      noItemsFound: 'Nothing matches the filter.',
      cleanupMissingBtn: 'Clean up missing',
      cleanupTitle: 'Titles deleted from disk',
      cleanupDesc: 'None of the files of these titles are on disk any more. Cleaning up removes them from the catalog together with their artwork, cached metadata, watch progress and optimized copies. This cannot be undone.',
      cleanupNone: 'There are no titles with deleted files.',
      cleanupConfirm: 'Remove permanently',
      cleanupCopies: 'optimized copies',
      cleanupDeletedFiles: 'deleted files',
      cleanupDone: 'Removed titles: {items}, optimized copies: {copies} ({size}), images: {artwork}.',
    },
    optimization: {
      title: 'Pre-Optimization',
      subtitle:
        'Generated H.264 8-bit + AAC copies stored in the separate optimized cache. Source media files are never altered or deleted.',
      jobsTitle: 'Optimization Jobs',
      noJobs: 'No optimization jobs yet. Queue an optimization from Media & Metadata.',
      progressLabel: 'Progress',
      outputLabel: 'Output',
      cancel: 'Cancel',
      copiesTitle: 'Generated Optimized Copies',
      noCopies: 'No generated optimized files stored.',
      derivedFrom: 'Derived from',
      deleteCopy: 'Delete Optimized Copy',
    },
    settings: {
      title: 'Server Settings & Diagnostics',
      subtitle: 'Configure interface language, worker concurrency, FFmpeg/FFprobe binaries, TMDB credentials, and backups.',
      backupSqlite: 'Backup SQLite',
      exportDiagnostics: 'Export Diagnostics',
      serverDisplayName: 'Server Display Name',
      maxLiveTranscodes: 'Max Live Transcodes',
      ffmpegPath: 'FFmpeg Binary Path',
      ffprobePath: 'FFprobe Binary Path',
      optimizedDir: 'Optimized Copies Folder',
      optimizedDirHint: 'Absolute path. Leave empty for the default folder inside the server data. Existing copies stay where they are.',
      tmdbApiKey: 'TMDB API Key',
      configured: 'Configured',
      notConfigured: 'Not configured',
      tmdbPlaceholder: 'Enter new TMDB v3 API key to update',
      tmdbKeyMalformed: 'The saved key does not look like a TMDB key: the browser may have filled in a saved password. Paste the key from themoviedb.org again.',
      completionThreshold: 'Completion Threshold (0.50 - 0.99)',
      optimizationMode: 'Optimization Mode',
      optOff: 'Off',
      optManual: 'Manual (Recommended)',
      optAuto: 'Automatic when needed',
      adminPin: 'Optional Admin PIN',
      pinProtected: 'Protected',
      pinDisabled: 'Disabled',
      pinPlaceholder: 'Leave blank to keep unchanged',
      uiLanguageLabel: 'Server Interface Language',
      dbLabel: 'Database',
      optCacheLabel: 'Optimized Cache',
      tempLabel: 'Transcode Temp',
      backupsLabel: 'Backups',
      saveSettings: 'Save Server Settings',
    },
    modals: {
      reprobe: 'Re-probe',
      close: 'Close',
      container: 'Container',
      duration: 'Duration',
      kind: 'Kind',
      colType: 'Type',
      colCodec: 'Codec',
      colLang: 'Lang',
      colDetails: 'Details',
      sidecarsTitle: 'External Subtitle Sidecars',
      editTitle: 'Edit & Rematch Metadata',
      fieldTitle: 'Title',
      fieldYear: 'Year',
      fieldOverview: 'Overview',
      includeCartoons: 'Include in Cartoons / Animation',
      saveManual: 'Save Manual Correction',
      searchTmdbProvider: 'Search TMDB Provider',
      searchTmdbBtn: 'Search TMDB',
      typeMovie: 'Movie',
      typeSeries: 'Series',
      selectBtn: 'Select',
    },
    messages: {
      sampleCreated: 'Sample media library generated and scan queued.',
      libraryCreated: 'Library created.',
      libraryRemoved: 'Library configuration removed (source media files untouched).',
      rootAdded: 'Root folder added.',
      rootRemoved: 'Root folder association removed (files on disk untouched).',
      scanStarted: 'Library scan started.',
      metadataRefreshStarted: 'Metadata refresh started.',
      cancelRequested: 'Cancellation requested.',
      reprobeDone: 'FFprobe re-analysis completed.',
      optimizeQueued: 'Pre-optimization job queued.',
      optimizedDeleted: 'Generated optimized copy deleted (source file untouched).',
      tmdbMissing: 'TMDB API key is not configured in Settings; you can still edit metadata manually.',
      tmdbNoResults: 'Nothing found on TMDB among movies or series.',
      rematched: 'Metadata rematched and locked against automatic rescans.',
      manualSaved: 'Manual metadata corrections saved.',
      settingsSaved: 'Server configuration saved.',
      backupCreated: 'Database backup created:',
    },
  },
  ru: {
    tabs: {
      dashboard: 'Обзор',
      libraries: 'Библиотеки и папки',
      media: 'Медиа и метаданные',
      optimization: 'Очередь оптимизации',
      settings: 'Настройки и диагностика',
    },
    sidebar: {
      activeTranscodes: 'Активные транскоды',
      connectedClients: 'Подключённые клиенты',
    },
    dashboard: {
      lanEndpoint: 'Локальный адрес',
      apiLabel: 'API',
      tmdbConnected: 'TMDB подключён',
      offlineMetadata: 'Автономный режим метаданных',
      scanAllLibraries: 'Сканировать всё',
      openTvClient: 'Открыть ТВ-клиент',
      onboardingTitle: 'Настройте первую медиатеку',
      onboardingDesc:
        'Добавьте папки с фильмами или сериалами на этом компьютере либо создайте тестовую библиотеку с реальными многодорожечными MP4/MKV видео и субтитрами SRT для проверки Direct Play и HLS.',
      createSampleBtn: 'Создать тестовую библиотеку',
      creatingSampleBtn: 'Создание тестовой библиотеки...',
      addCustomFolderBtn: 'Добавить папку',
      kpiMovies: 'Фильмы',
      kpiSeries: 'Сериалы',
      kpiCartoons: 'Мультфильмы',
      kpiFiles: 'Файлов в индексе',
      kpiSessions: 'Активные сессии',
      backgroundJobs: 'Фоновые задачи',
      noJobs: 'Фоновых задач пока нет.',
      stopBtn: 'Стоп',
      jobRunningFor: 'идёт',
      jobTook: 'заняло',
      jobTimeLeft: 'осталось ~{time}',
      activeClients: 'Активные клиенты и сеансы воспроизведения',
      noClients: 'Подключённых клиентов пока нет.',
      recentEvents: 'Последние события сервера',
      colTime: 'Время',
      colLevel: 'Уровень',
      colComponent: 'Модуль',
      colCode: 'Код',
      colMessage: 'Сообщение',
    },
    libraries: {
      title: 'Библиотеки и корневые папки',
      subtitle:
        'Удаление библиотеки или корневой папки удаляет только настройки сервера. Исходные файлы на диске никогда не изменяются и не удаляются.',
      generateSample: 'Создать тестовую библиотеку',
      generating: 'Создание...',
      scanAll: 'Сканировать всё',
      fetchMissingMetadata: 'Догрузить метаданные',
      fetchMissingHint: 'Скачать с TMDB то, чего ещё нет в кеше: описания, актёров, постеры, фоны, названия и кадры серий — для всех языков клиентов.',
      refreshAllMetadata: 'Обновить все метаданные',
      refreshAllHint: 'Заново запросить TMDB для всех элементов и заменить описания и картинки в кеше. Заблокированные вручную не меняются.',
      refreshAllConfirm: 'Обновить метаданные всей библиотеки из TMDB? Для большой библиотеки это займёт время.',
      newLibName: 'Название библиотеки',
      newLibPlaceholder: 'например, Семейные фильмы',
      description: 'Описание',
      descPlaceholder: 'Необязательные заметки',
      createLibrary: 'Создать библиотеку',
      cancel: 'Отмена',
      addRootFolder: 'Добавить папку',
      scanLibrary: 'Сканировать',
      remove: 'Удалить',
      rootPathPlaceholder: 'D:\\Movies или /path/to/media',
      hintAuto: 'Автоопределение',
      hintMovies: 'Фильмы',
      hintSeries: 'Сериалы',
      hintAnimation: 'Мультфильмы / Анимация',
      excludesPlaceholder: 'Исключения (через запятую, например Samples, Extras)',
      saveRoot: 'Сохранить папку',
      noRoots: 'Для этой библиотеки ещё не добавлены папки.',
      hintLabel: 'Тип',
      maxDepthLabel: 'Макс. глубина',
      accessible: 'Доступна',
      unavailable: 'Диск / папка недоступны',
      removeRoot: 'Убрать папку',
    },
    media: {
      title: 'Медиа и метаданные',
      subtitle: 'Просмотр элементов каталога, дорожек FFprobe, внешних субтитров SRT и ручных правок.',
      filterPlaceholder: 'Фильтр по файлам и названиям...',
      kindAll: 'Все',
      kindMovies: 'Фильмы',
      kindSeries: 'Сериалы',
      kindCartoons: 'Мультфильмы',
      filterBtn: 'Найти',
      logicalItems: 'Элементы каталога',
      animationTag: 'Анимация',
      playbackWarning: 'Скорее всего будет плохо воспроизводиться на ТВ: {reasons}. Лучше оптимизировать (оптимизировано {done} из {total} файлов).',
      playbackOptimized: 'Есть оптимизированная версия, она будет воспроизводиться на ТВ без проблем.',
      reasonTranscodeVideo: 'ТВ не умеет декодировать видео, и сервер будет перекодировать его на лету',
      reasonTranscodeAudio: 'звук, который ТВ не воспроизводит (AC3, E-AC3, DTS…), сервер перекодирует его на лету',
      reasonVideo10bit: '10-битное видео, ТВ воспроизводит его ненадёжно',
      reasonHeavyBitrate: 'очень высокий битрейт, сеть может не успевать',
      filesWord: 'файл(ов)',
      optimizedWord: 'оптим.',
      editRematch: 'Правка / Сопоставить',
      physicalFiles: 'Физические медиафайлы',
      colFile: 'Файл',
      colKind: 'Вид',
      colStatus: 'Статус',
      colSize: 'Размер',
      colStreams: 'Дорожки',
      colActions: 'Действия',
      inspectFfprobe: 'Инспект FFprobe',
      optimizeCopy: 'Оптимизировать копию',
      itemFilesTitle: 'Файлы',
      selectAll: 'Выбрать все',
      clearSelection: 'Снять выделение',
      collapseAll: 'Свернуть все',
      expandAll: 'Развернуть все',
      collapseGroup: 'Свернуть',
      expandGroup: 'Развернуть',
      optimizeSelected: 'Оптимизировать отмеченные',
      seasonLabel: 'Сезон',
      otherFiles: 'Прочие файлы',
      noFiles: 'К этому элементу не привязано ни одного файла.',
      hasOptimizedCopy: 'есть оптимизированная копия',
      loadingFiles: 'Загрузка файлов…',
      noItemsFound: 'По фильтру ничего не найдено.',
      cleanupMissingBtn: 'Очистить отсутствующие',
      cleanupTitle: 'Удалённые с диска',
      cleanupDesc: 'Ни одного файла этих фильмов и сериалов на диске больше нет. Очистка удалит их из каталога вместе с картинками, сохранёнными метаданными, прогрессом просмотра и оптимизированными копиями. Отменить это нельзя.',
      cleanupNone: 'Фильмов и сериалов с удалёнными файлами нет.',
      cleanupConfirm: 'Удалить безвозвратно',
      cleanupCopies: 'оптимизированных копий',
      cleanupDeletedFiles: 'удалённых файлов',
      cleanupDone: 'Удалено фильмов и сериалов: {items}, оптимизированных копий: {copies} ({size}), картинок: {artwork}.',
    },
    optimization: {
      title: 'Предоптимизация',
      subtitle:
        'Сгенерированные копии H.264 8-bit + AAC сохраняются в отдельном кэше. Исходные медиафайлы не изменяются и не удаляются.',
      jobsTitle: 'Задачи оптимизации',
      noJobs: 'Задач оптимизации пока нет. Запустите её в разделе «Медиа и метаданные».',
      progressLabel: 'Прогресс',
      outputLabel: 'Результат',
      cancel: 'Отмена',
      copiesTitle: 'Готовые оптимизированные копии',
      noCopies: 'Готовых оптимизированных файлов нет.',
      derivedFrom: 'Создан из',
      deleteCopy: 'Удалить копию',
    },
    settings: {
      title: 'Настройки сервера и диагностика',
      subtitle: 'Выбор языка интерфейса, настройка потоков, FFmpeg/FFprobe, ключа TMDB и резервных копий.',
      backupSqlite: 'Бэкап SQLite',
      exportDiagnostics: 'Экспорт диагностики',
      serverDisplayName: 'Имя сервера',
      maxLiveTranscodes: 'Макс. одновременных транскодов',
      ffmpegPath: 'Путь к FFmpeg',
      ffprobePath: 'Путь к FFprobe',
      optimizedDir: 'Папка для оптимизированных копий',
      optimizedDirHint: 'Абсолютный путь. Пусто — папка по умолчанию в данных сервера. Уже созданные копии остаются на месте.',
      tmdbApiKey: 'API-ключ TMDB',
      configured: 'Настроен',
      notConfigured: 'Не настроен',
      tmdbPlaceholder: 'Введите новый TMDB v3 API-ключ для обновления',
      tmdbKeyMalformed: 'Сохранённый ключ не похож на ключ TMDB — возможно, браузер подставил сохранённый пароль. Вставьте ключ с themoviedb.org заново.',
      completionThreshold: 'Порог завершения просмотра (0.50 - 0.99)',
      optimizationMode: 'Режим оптимизации',
      optOff: 'Выключен',
      optManual: 'Вручную (рекомендуется)',
      optAuto: 'Автоматически при необходимости',
      adminPin: 'PIN-код администратора',
      pinProtected: 'Защищено',
      pinDisabled: 'Отключён',
      pinPlaceholder: 'Оставьте пустым, чтобы не менять',
      uiLanguageLabel: 'Язык интерфейса сервера',
      dbLabel: 'База данных',
      optCacheLabel: 'Кэш оптимизации',
      tempLabel: 'Временные транскоды',
      backupsLabel: 'Резервные копии',
      saveSettings: 'Сохранить настройки',
    },
    modals: {
      reprobe: 'Пересканировать FFprobe',
      close: 'Закрыть',
      container: 'Контейнер',
      duration: 'Длительность',
      kind: 'Тип',
      colType: 'Тип',
      colCodec: 'Кодек',
      colLang: 'Язык',
      colDetails: 'Параметры',
      sidecarsTitle: 'Внешние файлы субтитров',
      editTitle: 'Редактирование и поиск метаданных',
      fieldTitle: 'Название',
      fieldYear: 'Год',
      fieldOverview: 'Описание',
      includeCartoons: 'Показывать в разделе «Мультфильмы»',
      saveManual: 'Сохранить вручную',
      searchTmdbProvider: 'Поиск в TMDB',
      searchTmdbBtn: 'Найти в TMDB',
      typeMovie: 'Фильм',
      typeSeries: 'Сериал',
      selectBtn: 'Выбрать',
    },
    messages: {
      sampleCreated: 'Тестовая библиотека создана, запущено сканирование.',
      libraryCreated: 'Библиотека создана.',
      libraryRemoved: 'Настройки библиотеки удалены (исходные файлы не затронуты).',
      rootAdded: 'Корневая папка добавлена.',
      rootRemoved: 'Папка отвязана (файлы на диске не затронуты).',
      scanStarted: 'Сканирование библиотеки запущено.',
      metadataRefreshStarted: 'Обновление метаданных запущено.',
      cancelRequested: 'Запрос на отмену отправлен.',
      reprobeDone: 'Повторный анализ FFprobe завершён.',
      optimizeQueued: 'Задача оптимизации добавлена в очередь.',
      optimizedDeleted: 'Оптимизированная копия удалена (оригинал сохранён).',
      tmdbMissing: 'API-ключ TMDB не указан в настройках; метаданные можно отредактировать вручную.',
      tmdbNoResults: 'В TMDB ничего не найдено ни среди фильмов, ни среди сериалов.',
      rematched: 'Метаданные обновлены и зафиксированы от перезаписи.',
      manualSaved: 'Ручные исправления сохранены.',
      settingsSaved: 'Конфигурация сервера сохранена.',
      backupCreated: 'Создана резервная копия базы:',
    },
  },
  uk: {
    tabs: {
      dashboard: 'Огляд',
      libraries: 'Бібліотеки та теки',
      media: 'Медіа та метадані',
      optimization: 'Черга оптимізації',
      settings: 'Налаштування та діагностика',
    },
    sidebar: {
      activeTranscodes: 'Активні транскоди',
      connectedClients: 'Підключені клієнти',
    },
    dashboard: {
      lanEndpoint: 'Локальна адреса',
      apiLabel: 'API',
      tmdbConnected: 'TMDB підключено',
      offlineMetadata: 'Автономний режим метаданих',
      scanAllLibraries: 'Сканувати все',
      openTvClient: 'Відкрити ТБ-клієнт',
      onboardingTitle: 'Налаштуйте першу медіатеку',
      onboardingDesc:
        'Додайте теки з фільмами чи серіалами на вашому компʼютері або створіть тестову бібліотеку з реальними багатодоріжковими MP4/MKV відео та субтитрами SRT для перевірки Direct Play і HLS.',
      createSampleBtn: 'Створити тестову бібліотеку',
      creatingSampleBtn: 'Створення тестової бібліотеки...',
      addCustomFolderBtn: 'Додати теку',
      kpiMovies: 'Фільми',
      kpiSeries: 'Серіали',
      kpiCartoons: 'Мультфільми',
      kpiFiles: 'Файлів в індексі',
      kpiSessions: 'Активні сесії',
      backgroundJobs: 'Фонові завдання',
      noJobs: 'Фонових завдань поки немає.',
      stopBtn: 'Зупинити',
      jobRunningFor: 'триває',
      jobTook: 'тривало',
      jobTimeLeft: 'залишилось ~{time}',
      activeClients: 'Активні клієнти та сеанси відтворення',
      noClients: 'Підключених клієнтів поки немає.',
      recentEvents: 'Останні події сервера',
      colTime: 'Час',
      colLevel: 'Рівень',
      colComponent: 'Модуль',
      colCode: 'Код',
      colMessage: 'Повідомлення',
    },
    libraries: {
      title: 'Бібліотеки та кореневі теки',
      subtitle:
        'Видалення бібліотеки або кореневої теки видаляє лише конфігурацію сервера. Вихідні файли на диску ніколи не змінюються та не видаляються.',
      generateSample: 'Створити тестову бібліотеку',
      generating: 'Створення...',
      scanAll: 'Сканувати все',
      fetchMissingMetadata: 'Довантажити метадані',
      fetchMissingHint: 'Завантажити з TMDB те, чого ще немає в кеші: описи, акторів, постери, фони, назви й кадри серій — для всіх мов клієнтів.',
      refreshAllMetadata: 'Оновити всі метадані',
      refreshAllHint: 'Знову запитати TMDB для всіх елементів і замінити описи та зображення в кеші. Заблоковані вручну не змінюються.',
      refreshAllConfirm: 'Оновити метадані всієї бібліотеки з TMDB? Для великої бібліотеки це займе час.',
      newLibName: 'Назва бібліотеки',
      newLibPlaceholder: 'наприклад, Сімейні фільми',
      description: 'Опис',
      descPlaceholder: 'Необовʼязкові нотатки',
      createLibrary: 'Створити бібліотеку',
      cancel: 'Скасувати',
      addRootFolder: 'Додати теку',
      scanLibrary: 'Сканувати',
      remove: 'Видалити',
      rootPathPlaceholder: 'D:\\Movies або /path/to/media',
      hintAuto: 'Автовизначення',
      hintMovies: 'Фільми',
      hintSeries: 'Серіали',
      hintAnimation: 'Мультфільми / Анімація',
      excludesPlaceholder: 'Винятки (через кому, напр. Samples, Extras)',
      saveRoot: 'Зберегти теку',
      noRoots: 'Для цієї бібліотеки ще не додано тек.',
      hintLabel: 'Тип',
      maxDepthLabel: 'Макс. глибина',
      accessible: 'Доступна',
      unavailable: 'Диск / тека недоступні',
      removeRoot: 'Прибрати теку',
    },
    media: {
      title: 'Медіа та метадані',
      subtitle: 'Перегляд елементів каталогу, технічних потоків FFprobe, зовнішніх SRT та ручних правок.',
      filterPlaceholder: 'Фільтр за файлами чи назвами...',
      kindAll: 'Усі',
      kindMovies: 'Фільми',
      kindSeries: 'Серіали',
      kindCartoons: 'Мультфільми',
      filterBtn: 'Фільтр',
      logicalItems: 'Елементи каталогу',
      animationTag: 'Анімація',
      playbackWarning: 'Найімовірніше погано відтворюватиметься на ТВ: {reasons}. Краще оптимізувати (оптимізовано {done} з {total} файлів).',
      playbackOptimized: 'Є оптимізована версія, вона відтворюватиметься на ТВ без проблем.',
      reasonTranscodeVideo: 'ТВ не вміє декодувати відео, і сервер перекодовуватиме його на льоту',
      reasonTranscodeAudio: 'звук, який ТВ не відтворює (AC3, E-AC3, DTS…), сервер перекодовує його на льоту',
      reasonVideo10bit: '10-бітне відео, ТВ відтворює його ненадійно',
      reasonHeavyBitrate: 'дуже високий бітрейт, мережа може не встигати',
      filesWord: 'файл(ів)',
      optimizedWord: 'оптим.',
      editRematch: 'Редагувати / Зіставити',
      physicalFiles: 'Фізичні медіафайли',
      colFile: 'Файл',
      colKind: 'Тип',
      colStatus: 'Статус',
      colSize: 'Розмір',
      colStreams: 'Доріжки',
      colActions: 'Дії',
      inspectFfprobe: 'Аналіз FFprobe',
      optimizeCopy: 'Оптимізувати копію',
      itemFilesTitle: 'Файли',
      selectAll: 'Вибрати всі',
      clearSelection: 'Зняти виділення',
      collapseAll: 'Згорнути все',
      expandAll: 'Розгорнути все',
      collapseGroup: 'Згорнути',
      expandGroup: 'Розгорнути',
      optimizeSelected: 'Оптимізувати позначені',
      seasonLabel: 'Сезон',
      otherFiles: 'Інші файли',
      noFiles: 'До цього елемента не прив’язано жодного файлу.',
      hasOptimizedCopy: 'є оптимізована копія',
      loadingFiles: 'Завантаження файлів…',
      noItemsFound: 'За фільтром нічого не знайдено.',
      cleanupMissingBtn: 'Очистити відсутні',
      cleanupTitle: 'Видалені з диска',
      cleanupDesc: 'Жодного файлу цих фільмів і серіалів на диску більше немає. Очищення видалить їх із каталогу разом із зображеннями, збереженими метаданими, прогресом перегляду та оптимізованими копіями. Скасувати це неможливо.',
      cleanupNone: 'Фільмів і серіалів із видаленими файлами немає.',
      cleanupConfirm: 'Видалити назавжди',
      cleanupCopies: 'оптимізованих копій',
      cleanupDeletedFiles: 'видалених файлів',
      cleanupDone: 'Видалено фільмів і серіалів: {items}, оптимізованих копій: {copies} ({size}), зображень: {artwork}.',
    },
    optimization: {
      title: 'Попередня оптимізація',
      subtitle:
        'Згенеровані копії H.264 8-bit + AAC зберігаються в окремому кеші. Оригінальні медіафайли ніколи не змінюються та не видаляються.',
      jobsTitle: 'Завдання оптимізації',
      noJobs: 'Завдань оптимізації поки немає. Додайте файл у чергу в розділі «Медіа та метадані».',
      progressLabel: 'Прогрес',
      outputLabel: 'Результат',
      cancel: 'Скасувати',
      copiesTitle: 'Готові оптимізовані копії',
      noCopies: 'Збережених оптимізованих файлів немає.',
      derivedFrom: 'Створено з',
      deleteCopy: 'Видалити копію',
    },
    settings: {
      title: 'Налаштування сервера та діагностика',
      subtitle: 'Мова інтерфейсу, налаштування потоків, FFmpeg/FFprobe, ключа TMDB та резервних копій.',
      backupSqlite: 'Бекап SQLite',
      exportDiagnostics: 'Експорт діагностики',
      serverDisplayName: 'Назва сервера',
      maxLiveTranscodes: 'Макс. одночасних транскодів',
      ffmpegPath: 'Шлях до FFmpeg',
      ffprobePath: 'Шлях до FFprobe',
      optimizedDir: 'Тека для оптимізованих копій',
      optimizedDirHint: 'Абсолютний шлях. Порожньо — тека за замовчуванням у даних сервера. Уже створені копії залишаються на місці.',
      tmdbApiKey: 'API-ключ TMDB',
      configured: 'Налаштовано',
      notConfigured: 'Не налаштовано',
      tmdbPlaceholder: 'Введіть новий TMDB v3 API-ключ',
      tmdbKeyMalformed: 'Збережений ключ не схожий на ключ TMDB — можливо, браузер підставив збережений пароль. Вставте ключ з themoviedb.org заново.',
      completionThreshold: 'Поріг завершення перегляду (0.50 - 0.99)',
      optimizationMode: 'Режим оптимізації',
      optOff: 'Вимкнено',
      optManual: 'Вручну (рекомендовано)',
      optAuto: 'Автоматично за потреби',
      adminPin: 'PIN-код адміністратора',
      pinProtected: 'Захищено',
      pinDisabled: 'Вимкнено',
      pinPlaceholder: 'Залиште порожнім, щоб не змінювати',
      uiLanguageLabel: 'Мова інтерфейсу сервера',
      dbLabel: 'База даних',
      optCacheLabel: 'Кеш оптимізації',
      tempLabel: 'Тимчасові транскоди',
      backupsLabel: 'Резервні копії',
      saveSettings: 'Зберегти налаштування',
    },
    modals: {
      reprobe: 'Перевірити FFprobe',
      close: 'Закрити',
      container: 'Контейнер',
      duration: 'Тривалість',
      kind: 'Тип',
      colType: 'Тип',
      colCodec: 'Кодек',
      colLang: 'Мова',
      colDetails: 'Деталі',
      sidecarsTitle: 'Зовнішні файли субтитрів',
      editTitle: 'Редагування та пошук метаданих',
      fieldTitle: 'Назва',
      fieldYear: 'Рік',
      fieldOverview: 'Опис',
      includeCartoons: 'Показувати в розділі «Мультфільми»',
      saveManual: 'Зберегти вручну',
      searchTmdbProvider: 'Пошук у TMDB',
      searchTmdbBtn: 'Знайти у TMDB',
      typeMovie: 'Фільм',
      typeSeries: 'Серіал',
      selectBtn: 'Обрати',
    },
    messages: {
      sampleCreated: 'Тестову бібліотеку створено, сканування додано до черги.',
      libraryCreated: 'Бібліотеку створено.',
      libraryRemoved: 'Конфігурацію бібліотеки видалено (вихідні файли не змінено).',
      rootAdded: 'Кореневу теку додано.',
      rootRemoved: 'Теку відвʼязано (файли на диску не змінено).',
      scanStarted: 'Сканування бібліотеки запущено.',
      metadataRefreshStarted: 'Оновлення метаданих запущено.',
      cancelRequested: 'Запит на скасування надіслано.',
      reprobeDone: 'Повторний аналіз FFprobe завершено.',
      optimizeQueued: 'Завдання оптимізації додано до черги.',
      optimizedDeleted: 'Оптимізовану копію видалено (оригінал збережено).',
      tmdbMissing: 'API-ключ TMDB не налаштовано; ви все одно можете редагувати метадані вручну.',
      tmdbNoResults: 'У TMDB нічого не знайдено ні серед фільмів, ні серед серіалів.',
      rematched: 'Метадані зіставлено та зафіксовано від автоперезапису.',
      manualSaved: 'Ручні виправлення збережено.',
      settingsSaved: 'Конфігурацію сервера збережено.',
      backupCreated: 'Створено резервну копію бази:',
    },
  },
};

