package com.localmediaserver.tv.ui

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Animation
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material.icons.filled.Tv
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.memory.MemoryCache
import coil.request.ImageRequest
import com.localmediaserver.tv.BuildConfig
import com.localmediaserver.tv.R
import com.localmediaserver.tv.data.*
import com.localmediaserver.tv.updater.AppUpdater
import com.localmediaserver.tv.updater.ReleaseInfo
import com.localmediaserver.tv.updater.UpdateCheckResult
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.util.Locale

/** Side rail sections, top to bottom; Settings sits apart at the bottom of the rail. */
private enum class TvTab(val titleRes: Int, val icon: ImageVector) {
    SEARCH(R.string.nav_search, Icons.Default.Search),
    HOME(R.string.nav_home, Icons.Default.Home),
    MOVIES(R.string.nav_movies, Icons.Default.Movie),
    SERIES(R.string.nav_series, Icons.Default.Tv),
    CARTOONS(R.string.nav_cartoons, Icons.Default.Animation),
    SETTINGS(R.string.nav_settings, Icons.Default.Settings)
}

private data class ActivePlaybackRequest(
    val mediaItemId: String,
    val episodeId: String?,
    val file: MediaFileModel,
    val title: String,
    val initialPositionMs: Long,
    val seriesTitle: String? = null
)

private val TvDarkColorScheme = darkColorScheme(
    primary = Color(0xFF38BDF8),
    onPrimary = Color(0xFF04131E),
    secondary = Color(0xFF818CF8),
    background = Color(0xFF0A0E17),
    surface = Color(0xFF131A29),
    surfaceVariant = Color(0xFF1E293B),
    onBackground = Color(0xFFF8FAFC),
    onSurface = Color(0xFFF1F5F9),
    onSurfaceVariant = Color(0xFF94A3B8)
)

@Composable
fun TvApp(
    prefs: AppPreferences,
    currentLocale: String,
    onChangeLocale: (String) -> Unit
) {
    MaterialTheme(colorScheme = TvDarkColorScheme) {
        val context = LocalContext.current
        val scope = rememberCoroutineScope()

        // null until DataStore has been read, so the connect screen does not flash on startup
        val serverUrlOrNullFlow = remember(prefs) { prefs.serverUrlFlow.map<String, String?> { it } }
        val savedServerUrlOrNull by serverUrlOrNullFlow.collectAsState(initial = null)
        val savedServerUrl = savedServerUrlOrNull ?: ""
        val savedFriendlyName by prefs.friendlyNameFlow.collectAsState(initial = "Android TV Box")

        var apiClient by remember { mutableStateOf(ServerApiClient(savedServerUrl)) }
        var installationId by remember { mutableStateOf("") }
        var registeredClientId by remember { mutableStateOf<String?>(null) }
        var connectedServerName by remember { mutableStateOf<String?>(null) }
        var connectionError by remember { mutableStateOf(false) }
        var isConnecting by remember { mutableStateOf(false) }
        // True while the automatic connect to the saved server runs at startup
        var autoConnectPending by remember { mutableStateOf(true) }
        // Result of the last connect started from Settings: null = none yet
        var settingsConnectResult by remember { mutableStateOf<Boolean?>(null) }

        var activeTab by remember { mutableStateOf(TvTab.HOME) }
        // Picking a section in the side menu hands focus to the page, which collapses the menu.
        // Bumped on every pick (even of the current section) so the effect below runs each time.
        val contentFocusRequester = remember { FocusRequester() }
        var railHasFocus by remember { mutableStateOf(false) }
        var focusContentRequest by remember { mutableIntStateOf(0) }
        val focusManager = LocalFocusManager.current
        LaunchedEffect(focusContentRequest) {
            if (focusContentRequest == 0) return@LaunchedEffect
            // Let the new section compose (and lay out its first cards) before moving focus there
            delay(CONTENT_FOCUS_DELAY_MS)
            runCatching { contentFocusRequester.requestFocus() }
            // A page with nothing focusable yet keeps focus in the menu: step right as a fallback
            if (railHasFocus) focusManager.moveFocus(FocusDirection.Right)
        }
        var selectedItemId by remember { mutableStateOf<String?>(null) }
        var activePlayback by remember { mutableStateOf<ActivePlaybackRequest?>(null) }
        var progressVersion by remember { mutableIntStateOf(0) }
        // Card to focus again when returning from the detail screen or the player
        var restoreFocusKey by remember { mutableStateOf<String?>(null) }
        // At launch nothing is focused: the first card of the top home row takes focus once the library loads
        var homeInitialFocusPending by remember { mutableStateOf(true) }

        // Library state
        var continueWatching by remember { mutableStateOf<List<ContinueWatchingItemModel>>(emptyList()) }
        var recentlyAdded by remember { mutableStateOf<List<MediaItemModel>>(emptyList()) }
        // Grids load page by page as the user scrolls, not the whole library at startup
        val movies = remember { PagedCatalog("/api/v1/catalog/movies") }
        val series = remember { PagedCatalog("/api/v1/catalog/series") }
        val cartoons = remember { PagedCatalog("/api/v1/catalog/cartoons") }
        val pagedCatalogs = remember { listOf(movies, series, cartoons) }
        var libraryLoading by remember { mutableStateOf(false) }
        var libraryError by remember { mutableStateOf(false) }
        var searchQuery by remember { mutableStateOf("") }
        var searchResults by remember { mutableStateOf<List<MediaItemModel>>(emptyList()) }
        var searchInFlight by remember { mutableStateOf(false) }
        var searchJob by remember { mutableStateOf<Job?>(null) }

        // Scroll positions live here so they survive the detail screen and the player
        val homeListState = rememberLazyListState()
        // Home hero: the card in focus, shown once focus rests on it (read only by the home screen)
        val homeHeroFocused = remember { mutableStateOf<HomeHero?>(null) }
        val homeHero = remember { mutableStateOf<HomeHero?>(null) }
        LaunchedEffect(Unit) {
            snapshotFlow { homeHeroFocused.value }
                .filterNotNull()
                .collectLatest { next ->
                    // Scrolling along a row passes many cards: only the one focus stops on loads its backdrop
                    if (homeHero.value != null) delay(HERO_SETTLE_MS)
                    homeHero.value = next
                }
        }
        val continueRowState = rememberLazyListState()
        val recentRowState = rememberLazyListState()
        val moviesGridState = rememberLazyGridState()
        val seriesGridState = rememberLazyGridState()
        val cartoonsGridState = rememberLazyGridState()
        val searchGridState = rememberLazyGridState()

        // App Updater state
        var updateChecking by remember { mutableStateOf(false) }
        var updateResult by remember { mutableStateOf<UpdateCheckResult?>(null) }
        var isDownloadingApk by remember { mutableStateOf(false) }
        var downloadProgress by remember { mutableIntStateOf(0) }
        var updateStatusError by remember { mutableStateOf<String?>(null) }
        var needsInstallPermission by remember { mutableStateOf(false) }

        fun runUpdateCheck() {
            scope.launch {
                updateChecking = true
                updateStatusError = null
                updateResult = AppUpdater.checkForUpdates()
                updateChecking = false
            }
        }

        fun refreshLibraryData(client: ServerApiClient, clientId: String?, lang: String = currentLocale) {
            scope.launch {
                libraryLoading = true
                // Lists load in parallel; one failing list no longer blocks the others
                // A refresh replaces what is loaded; a page load still in flight must not append to it
                pagedCatalogs.forEach { it.generation++ }
                val results = coroutineScope {
                    // Reload as many items as are already shown, so progress updates keep the grid's scroll position
                    val catalogReqs = pagedCatalogs.map { cat ->
                        val count = maxOf(CATALOG_PAGE_SIZE, cat.items.size)
                        async { runCatching { client.fetchCatalogRange(cat.endpoint, 0, count, lang, clientId) } }
                    }
                    val recentReq = async { runCatching { client.fetchCatalog("/api/v1/catalog/recent?limit=30", lang, clientId) } }
                    val cwReq = async {
                        if (clientId.isNullOrBlank()) Result.success(emptyList<ContinueWatchingItemModel>())
                        else runCatching { client.getContinueWatching(clientId, lang) }
                    }
                    Triple(catalogReqs.awaitAll(), recentReq.await(), cwReq.await())
                }
                val (pages, recent, cw) = results
                pages.forEachIndexed { i, page ->
                    page.onSuccess { pagedCatalogs[i].replaceWith(it) }
                }
                recent.onSuccess { recentlyAdded = it }
                cw.onSuccess { continueWatching = it }
                libraryError = pages.any { it.isFailure } || recent.isFailure || cw.isFailure
                libraryLoading = false
            }
        }

        suspend fun connectToServer(url: String, friendlyName: String): Boolean {
            val clean = normalizeServerUrl(url)
            if (clean.isBlank()) return false
            val client = ServerApiClient(clean)
            isConnecting = true
            val ok = runCatching {
                val name = client.getServerName()
                val instId = installationId.ifBlank { prefs.getOrCreateInstallationId() }
                installationId = instId
                val cId = client.registerClient(instId, friendlyName)
                prefs.saveServerUrl(clean)
                apiClient = client
                connectedServerName = name
                registeredClientId = cId
                connectionError = false
                refreshLibraryData(client, cId, currentLocale)
                true
            }.getOrElse {
                connectionError = true
                false
            }
            isConnecting = false
            return ok
        }

        fun loadMore(cat: PagedCatalog) {
            if (cat.loadingMore || !cat.hasMore || libraryLoading) return
            val generation = cat.generation
            val client = apiClient
            cat.loadingMore = true
            scope.launch {
                val page = runCatching {
                    client.fetchCatalogRange(cat.endpoint, cat.items.size, CATALOG_PAGE_SIZE, currentLocale, registeredClientId)
                }.getOrNull()
                if (page != null && generation == cat.generation) cat.append(page)
                // After a failed page, wait before the grid may ask again, so an offline server is not hammered
                if (page == null) delay(LOAD_MORE_RETRY_MS)
                cat.loadingMore = false
            }
        }

        fun openMedia(itemId: String, focusKey: String) {
            restoreFocusKey = focusKey
            selectedItemId = itemId
        }

        fun startPlayback(req: ActivePlaybackRequest, focusKey: String?) {
            restoreFocusKey = focusKey
            activePlayback = req
        }

        LaunchedEffect(Unit) {
            installationId = prefs.getOrCreateInstallationId()
            // Silent check for GitHub Releases APK update on app launch
            updateResult = AppUpdater.checkForUpdates()
        }

        LaunchedEffect(savedServerUrlOrNull) {
            val saved = savedServerUrlOrNull ?: return@LaunchedEffect
            if (saved.isNotBlank() && connectedServerName == null && !isConnecting) {
                connectToServer(saved, savedFriendlyName)
            }
            autoConnectPending = false
        }

        LaunchedEffect(currentLocale) {
            if (connectedServerName != null) {
                refreshLibraryData(apiClient, registeredClientId, currentLocale)
            }
        }

        // Full-screen Media3 Player or Main Shell
        val playbackReq = activePlayback
        val clientIdForPlayback = registeredClientId
        if (playbackReq != null && clientIdForPlayback != null) {
            key(playbackReq.mediaItemId, playbackReq.episodeId, playbackReq.file.id) {
                PlayerScreen(
                    api = apiClient,
                    clientId = clientIdForPlayback,
                    mediaItemId = playbackReq.mediaItemId,
                    episodeId = playbackReq.episodeId,
                    mediaFile = playbackReq.file,
                    title = playbackReq.title,
                    initialPositionMs = playbackReq.initialPositionMs,
                    hasNextEpisode = playbackReq.episodeId != null,
                    onNextEpisode = if (playbackReq.episodeId != null) {
                        {
                            scope.launch {
                                val nextEp = runCatching {
                                    apiClient.getNextEpisode(playbackReq.mediaItemId, clientIdForPlayback, currentLocale)
                                }.getOrNull()
                                val nextFile = nextEp?.files?.firstOrNull { it.availability == "AVAILABLE" }
                                if (nextEp != null && nextFile != null) {
                                    val baseSeriesTitle = playbackReq.seriesTitle ?: playbackReq.title.substringBefore(" · ")
                                    activePlayback = ActivePlaybackRequest(
                                        mediaItemId = playbackReq.mediaItemId,
                                        episodeId = nextEp.id,
                                        file = nextFile,
                                        title = "$baseSeriesTitle · S${nextEp.seasonNumber}E${nextEp.episodeNumber} ${nextEp.title}".trim(),
                                        initialPositionMs = if (nextEp.isCompleted) 0L else nextEp.positionMs,
                                        seriesTitle = baseSeriesTitle
                                    )
                                } else {
                                    activePlayback = null
                                    progressVersion++
                                    refreshLibraryData(apiClient, registeredClientId)
                                }
                            }
                        }
                    } else null,
                    peekNextEpisodeLabel = if (playbackReq.episodeId != null) {
                        suspend {
                            apiClient.getNextEpisode(playbackReq.mediaItemId, clientIdForPlayback, currentLocale)
                                ?.takeIf { next ->
                                    next.id != playbackReq.episodeId &&
                                        next.files.any { it.availability == "AVAILABLE" }
                                }
                                ?.let { next -> "S${next.seasonNumber}E${next.episodeNumber} ${next.title}".trim() }
                        }
                    } else null,
                    onClose = {
                        activePlayback = null
                        progressVersion++
                        refreshLibraryData(apiClient, registeredClientId)
                    }
                )
            }
        } else {
            Surface(
                modifier = Modifier.fillMaxSize(),
                color = MaterialTheme.colorScheme.background
            ) {
                val currentItemId = selectedItemId
                val showStartupSplash = savedServerUrlOrNull == null ||
                    (autoConnectPending && savedServerUrl.isNotBlank() && connectedServerName == null)
                if (showStartupSplash && activeTab != TvTab.SETTINGS) {
                    StartupSplash(serverUrl = savedServerUrl)
                } else if (connectedServerName == null && activeTab != TvTab.SETTINGS) {
                    // If not connected yet and not explicitly in Settings, show Server Connection setup
                    ServerConnectionScreen(
                        initialUrl = savedServerUrl,
                        hasError = connectionError,
                        isConnecting = isConnecting,
                        updateAvailable = (updateResult as? UpdateCheckResult.UpdateAvailable)?.release,
                        onConnect = { url ->
                            if (!isConnecting) {
                                scope.launch {
                                    connectToServer(url, savedFriendlyName)
                                }
                            }
                        },
                        onOpenSettings = { activeTab = TvTab.SETTINGS }
                    )
                } else if (currentItemId != null) {
                    // Detail view when an item card is selected
                    BackHandler { selectedItemId = null }
                    MediaDetailScreen(
                        api = apiClient,
                        clientId = registeredClientId,
                        mediaItemId = currentItemId,
                        currentLocale = currentLocale,
                        progressVersion = progressVersion,
                        onBack = { selectedItemId = null },
                        onProgressChanged = { refreshLibraryData(apiClient, registeredClientId) },
                        onStartPlayback = { req -> startPlayback(req, restoreFocusKey) }
                    )
                } else {
                    BackHandler(enabled = activeTab != TvTab.HOME) {
                        restoreFocusKey = null
                        activeTab = TvTab.HOME
                    }
                    val availRelease = (updateResult as? UpdateCheckResult.UpdateAvailable)?.release
                    Box(modifier = Modifier.fillMaxSize()) {
                if (activeTab == TvTab.HOME) HomeBackdrop(homeHero)
                // Content sits right of the collapsed rail, inside the TV-safe area;
                // lists add FOCUS_ROOM themselves so focused cards are never cut off
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(start = CONTENT_START, end = SAFE_END - FOCUS_ROOM, top = SAFE_TOP - FOCUS_ROOM)
                        .focusRequester(contentFocusRequester)
                        .focusGroup()
                ) {
                    val onFocusRestored = { restoreFocusKey = null }
                    when (activeTab) {
                        TvTab.HOME -> HomeTabContent(
                            continueWatching = continueWatching,
                            recentlyAdded = recentlyAdded,
                            isLoading = libraryLoading,
                            hasError = libraryError,
                            hero = homeHero,
                            onHeroFocus = { homeHeroFocused.value = it },
                            listState = homeListState,
                            continueRowState = continueRowState,
                            recentRowState = recentRowState,
                            restoreFocusKey = restoreFocusKey,
                            onFocusRestored = onFocusRestored,
                            initialFocusPending = homeInitialFocusPending && !railHasFocus,
                            onInitialFocusDone = { homeInitialFocusPending = false },
                            onSelectMedia = { id, focusKey -> openMedia(id, focusKey) },
                            onStartPlayback = { req, focusKey -> startPlayback(req, focusKey) },
                            onRefresh = { refreshLibraryData(apiClient, registeredClientId) }
                        )
                        TvTab.MOVIES -> CatalogGridContent(
                            title = stringResource(R.string.nav_movies),
                            items = movies.items,
                            isLoading = libraryLoading,
                            isLoadingMore = movies.loadingMore,
                            onLoadMore = { loadMore(movies) },
                            gridState = moviesGridState,
                            restoreFocusKey = restoreFocusKey,
                            onFocusRestored = onFocusRestored,
                            onSelectMedia = { openMedia(it, it) }
                        )
                        TvTab.SERIES -> CatalogGridContent(
                            title = stringResource(R.string.nav_series),
                            items = series.items,
                            isLoading = libraryLoading,
                            isLoadingMore = series.loadingMore,
                            onLoadMore = { loadMore(series) },
                            gridState = seriesGridState,
                            restoreFocusKey = restoreFocusKey,
                            onFocusRestored = onFocusRestored,
                            onSelectMedia = { openMedia(it, it) }
                        )
                        TvTab.CARTOONS -> CatalogGridContent(
                            title = stringResource(R.string.nav_cartoons),
                            items = cartoons.items,
                            isLoading = libraryLoading,
                            isLoadingMore = cartoons.loadingMore,
                            onLoadMore = { loadMore(cartoons) },
                            gridState = cartoonsGridState,
                            restoreFocusKey = restoreFocusKey,
                            onFocusRestored = onFocusRestored,
                            onSelectMedia = { openMedia(it, it) }
                        )
                        TvTab.SEARCH -> SearchTabContent(
                            query = searchQuery,
                            results = searchResults,
                            isSearching = searchInFlight,
                            gridState = searchGridState,
                            restoreFocusKey = restoreFocusKey,
                            onFocusRestored = onFocusRestored,
                            onQueryChange = { q ->
                                searchQuery = q
                                // Debounce typing and drop the previous request, so late answers never overwrite newer ones
                                searchJob?.cancel()
                                if (q.isBlank()) {
                                    searchResults = emptyList()
                                    searchInFlight = false
                                } else {
                                    searchInFlight = true
                                    searchJob = scope.launch {
                                        delay(SEARCH_DEBOUNCE_MS)
                                        val found = runCatching {
                                            apiClient.fetchCatalog(
                                                "/api/v1/search?q=${Uri.encode(q.trim())}",
                                                currentLocale,
                                                registeredClientId
                                            )
                                        }.getOrDefault(emptyList())
                                        // runCatching also swallows cancellation: a superseded search must not touch the UI
                                        ensureActive()
                                        searchResults = found
                                        searchInFlight = false
                                    }
                                }
                            },
                            onSelectMedia = { openMedia(it, it) }
                        )
                        TvTab.SETTINGS -> SettingsTabContent(
                            currentLocale = currentLocale,
                            onChangeLocale = onChangeLocale,
                            serverUrl = savedServerUrl,
                            friendlyName = savedFriendlyName,
                            api = apiClient,
                            isConnected = connectedServerName != null,
                            connectedServerName = connectedServerName,
                            isConnecting = isConnecting,
                            connectResult = settingsConnectResult,
                            onSaveServerAndDevice = { newUrl, newName ->
                                if (!isConnecting) {
                                    settingsConnectResult = null
                                    scope.launch {
                                        prefs.saveFriendlyName(newName)
                                        settingsConnectResult = connectToServer(newUrl, newName)
                                    }
                                }
                            },
                            updateChecking = updateChecking,
                            updateResult = updateResult,
                            isDownloadingApk = isDownloadingApk,
                            downloadProgress = downloadProgress,
                            updateStatusError = updateStatusError,
                            needsInstallPermission = needsInstallPermission,
                            onCheckUpdates = { runUpdateCheck() },
                            onDownloadAndInstall = { release ->
                                val apkUrl = release.apkDownloadUrl ?: return@SettingsTabContent
                                if (!AppUpdater.canInstallPackages(context)) {
                                    needsInstallPermission = true
                                    AppUpdater.openInstallPermissionSettings(context)
                                    return@SettingsTabContent
                                }
                                needsInstallPermission = false
                                scope.launch {
                                    isDownloadingApk = true
                                    downloadProgress = 0
                                    updateStatusError = null
                                    val res = AppUpdater.downloadApk(context, apkUrl) { pct ->
                                        downloadProgress = pct
                                    }
                                    isDownloadingApk = false
                                    res.onSuccess { apkFile ->
                                        AppUpdater.installApk(context, apkFile).onFailure { err ->
                                            updateStatusError = err.message
                                                ?: context.getString(R.string.update_install_failed)
                                        }
                                    }.onFailure { err ->
                                        updateStatusError = err.message
                                            ?: context.getString(R.string.update_download_failed)
                                    }
                                }
                            }
                        )
                    }
                }
                // Drawn last so its expanded labels cover the content instead of pushing it aside
                SideRail(
                    activeTab = activeTab,
                    serverName = connectedServerName,
                    updateAvailable = availRelease != null,
                    onFocusChange = { railHasFocus = it },
                    onSelect = { tab ->
                        if (activeTab != tab) restoreFocusKey = null
                        homeInitialFocusPending = false
                        activeTab = tab
                        focusContentRequest++
                    }
                )
            }
                }
            }
        }
    }
}

private const val SEARCH_DEBOUNCE_MS = 350L
private const val CONTENT_FOCUS_DELAY_MS = 80L
private const val HERO_SETTLE_MS = 250L
private val CW_WIDTH = 208.dp
private val EPISODE_WIDTH = 196.dp

// TV-safe area: televisions may crop the picture edges (overscan), so text and focusable
// items stay inside these margins of a 960x540 dp screen.
private val SAFE_TOP = 27.dp
private val SAFE_BOTTOM = 27.dp
private val SAFE_END = 48.dp
private val RAIL_WIDTH = 88.dp
private val RAIL_EXPANDED_WIDTH = 240.dp
/** Left edge of the screen content, right of the collapsed side rail. */
private val CONTENT_START = 104.dp

/**
 * A focused card grows by FOCUS_SCALE. Lazy rows and grids clip their children,
 * so every list of scaling cards keeps FOCUS_ROOM free around its items: the grown
 * card and its white frame then stay whole at the first/last column and the top row.
 */
private const val FOCUS_SCALE = 1.05f
private val FOCUS_ROOM = 8.dp
private val FOCUS_FRAME = 3.dp
private val POSTER_WIDTH = 120.dp
private const val CATALOG_PAGE_SIZE = 60
/** Start loading the next page when focus gets within this many items of the end. */
private const val LOAD_MORE_THRESHOLD = 12
private const val LOAD_MORE_RETRY_MS = 3000L

/** One catalog grid's loaded items; more pages are appended as the user scrolls. */
private class PagedCatalog(val endpoint: String) {
    var items by mutableStateOf<List<MediaItemModel>>(emptyList())
    var hasMore by mutableStateOf(true)
    var loadingMore by mutableStateOf(false)
    /** Bumped by every full refresh; a page loaded for an older generation is dropped. */
    var generation = 0

    fun replaceWith(page: CatalogPage) {
        items = page.items.distinctBy { it.id }
        hasMore = page.hasMore
    }

    fun append(page: CatalogPage) {
        items = (items + page.items).distinctBy { it.id }
        hasMore = page.hasMore
    }
}
private const val DEFAULT_SERVER_PORT = 3000

/**
 * Accepts what people type on a TV remote: adds http:// when the scheme is missing,
 * and the default port when neither scheme nor port was given (e.g. "192.168.1.50").
 */
private fun normalizeServerUrl(raw: String): String {
    val trimmed = raw.trim().trimEnd('/')
    if (trimmed.isBlank()) return ""
    if (trimmed.contains("://")) return trimmed
    val hostPart = trimmed.substringBefore('/')
    val hasPort = hostPart.substringAfterLast(']').contains(':')
    return if (hasPort) "http://$trimmed" else "http://$hostPart:$DEFAULT_SERVER_PORT${trimmed.removePrefix(hostPart)}"
}

@Composable
private fun StartupSplash(serverUrl: String) {
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            CircularProgressIndicator()
            if (serverUrl.isNotBlank()) {
                Spacer(Modifier.height(16.dp))
                Text(
                    text = stringResource(R.string.loading_connecting, serverUrl),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun ServerConnectionScreen(
    initialUrl: String,
    hasError: Boolean,
    isConnecting: Boolean,
    updateAvailable: ReleaseInfo?,
    onConnect: (String) -> Unit,
    onOpenSettings: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    // The address stays prefilled: editing a few digits with a remote is easier than typing it all
    var urlInput by remember(initialUrl) { mutableStateOf(initialUrl.ifBlank { "http://192.168.1.100:3000" }) }
    var discovering by remember { mutableStateOf(false) }
    var discovered by remember { mutableStateOf<List<DiscoveredServer>>(emptyList()) }
    var discoveryFinished by remember { mutableStateOf(false) }
    val discoverFocusRequester = remember { FocusRequester() }
    val firstFoundFocusRequester = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        delay(50)
        runCatching { discoverFocusRequester.requestFocus() }
    }

    LaunchedEffect(discovered) {
        if (discovered.isNotEmpty()) {
            delay(50)
            runCatching { firstFoundFocusRequester.requestFocus() }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(48.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Surface(
            modifier = Modifier.widthIn(max = 680.dp).fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, Color(0xFF334155))
        ) {
            Column(modifier = Modifier.padding(32.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = stringResource(R.string.server_connect_title),
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold
                    )
                    FocusableActionButton(onClick = onOpenSettings) {
                        Icon(Icons.Default.Settings, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(stringResource(R.string.nav_settings))
                    }
                }

                if (updateAvailable != null) {
                    Spacer(Modifier.height(12.dp))
                    FocusableActionButton(
                        onClick = onOpenSettings,
                        containerColor = Color(0xFF065F46)
                    ) {
                        Icon(Icons.Default.SystemUpdate, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.update_available_banner, updateAvailable.versionName))
                    }
                }

                // LAN discovery first: it is the quickest path with a remote, so it gets the initial focus
                Spacer(Modifier.height(20.dp))
                FocusableActionButton(
                    onClick = {
                        if (!discovering) {
                            scope.launch {
                                discovering = true
                                discoveryFinished = false
                                discovered = LanDiscovery.discoverServers(context)
                                discovering = false
                                discoveryFinished = true
                            }
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(discoverFocusRequester)
                ) {
                    Icon(Icons.Default.Search, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        if (discovering) stringResource(R.string.server_discovering)
                        else stringResource(R.string.server_discover_btn)
                    )
                }

                if (discovered.isNotEmpty()) {
                    Spacer(Modifier.height(12.dp))
                    discovered.forEachIndexed { index, srv ->
                        FocusableActionButton(
                            onClick = {
                                urlInput = srv.baseUrl
                                onConnect(srv.baseUrl)
                            },
                            containerColor = Color(0xFF0F172A),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp)
                                .then(if (index == 0) Modifier.focusRequester(firstFoundFocusRequester) else Modifier)
                        ) {
                            Text("${srv.serverName} — ${srv.baseUrl}")
                        }
                    }
                } else if (discoveryFinished) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = stringResource(R.string.server_discover_none),
                        color = Color(0xFFFBBF24),
                        style = MaterialTheme.typography.bodyMedium
                    )
                }

                Spacer(Modifier.height(20.dp))
                OutlinedTextField(
                    value = urlInput,
                    onValueChange = { urlInput = it },
                    label = { Text(stringResource(R.string.server_url_label)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (hasError && !isConnecting) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = stringResource(R.string.server_unreachable),
                        color = Color(0xFFF87171),
                        style = MaterialTheme.typography.bodyMedium
                    )
                }

                Spacer(Modifier.height(20.dp))
                FocusableActionButton(
                    onClick = { onConnect(urlInput) },
                    containerColor = MaterialTheme.colorScheme.surfaceVariant
                ) {
                    if (isConnecting) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = Color.White
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.server_connecting))
                    } else {
                        Text(stringResource(R.string.server_connect_btn))
                    }
                }
            }
        }
    }
}

/**
 * Section navigation on the left. Collapsed it shows icons only; while it holds focus it
 * widens over the content to show labels. Moving left into it lands on the current section.
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun SideRail(
    activeTab: TvTab,
    serverName: String?,
    updateAvailable: Boolean,
    onFocusChange: (Boolean) -> Unit,
    onSelect: (TvTab) -> Unit
) {
    val requesters = remember { TvTab.entries.associateWith { FocusRequester() } }
    var expanded by remember { mutableStateOf(false) }
    val width by animateDpAsState(if (expanded) RAIL_EXPANDED_WIDTH else RAIL_WIDTH, label = "railWidth")
    val background = MaterialTheme.colorScheme.background
    Column(
        modifier = Modifier
            .fillMaxHeight()
            .width(width)
            .then(
                if (expanded) {
                    Modifier.background(
                        Brush.horizontalGradient(
                            0f to background,
                            0.8f to background.copy(alpha = 0.97f),
                            1f to background.copy(alpha = 0f)
                        )
                    )
                } else Modifier
            )
            .padding(start = 22.dp, end = if (expanded) 28.dp else 22.dp, top = SAFE_TOP, bottom = SAFE_BOTTOM)
            .onFocusChanged {
                expanded = it.hasFocus
                onFocusChange(it.hasFocus)
            }
            .focusProperties { enter = { requesters.getValue(activeTab) } }
            .focusGroup(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.height(44.dp)) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .padding(6.dp)
                    .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(9.dp)),
                contentAlignment = Alignment.Center
            ) {
                Text("LM", color = Color(0xFF04131E), fontWeight = FontWeight.ExtraBold, style = MaterialTheme.typography.labelLarge)
            }
            if (expanded) {
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(
                        text = stringResource(R.string.app_name),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (serverName != null) {
                        Text(
                            text = serverName,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(20.dp))
        TvTab.entries.forEach { tab ->
            if (tab == TvTab.SETTINGS) Spacer(Modifier.weight(1f))
            SideRailItem(
                tab = tab,
                selected = tab == activeTab,
                expanded = expanded,
                showDot = tab == TvTab.SETTINGS && updateAvailable,
                requester = requesters.getValue(tab),
                onClick = { onSelect(tab) }
            )
        }
    }
}

@Composable
private fun SideRailItem(
    tab: TvTab,
    selected: Boolean,
    expanded: Boolean,
    showDot: Boolean,
    requester: FocusRequester,
    onClick: () -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    val contentColor = when {
        focused -> Color(0xFF0B0F14)
        selected -> Color.White
        else -> Color(0xFF8A94A6)
    }
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(12.dp),
        color = when {
            focused -> Color.White
            selected -> Color.White.copy(alpha = 0.14f)
            else -> Color.Transparent
        },
        modifier = Modifier
            .height(44.dp)
            .then(if (expanded) Modifier.fillMaxWidth() else Modifier.width(44.dp))
            .focusRequester(requester)
            .onFocusChanged { focused = it.isFocused }
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(horizontal = 12.dp)
        ) {
            Box {
                Icon(
                    imageVector = tab.icon,
                    contentDescription = stringResource(tab.titleRes),
                    tint = contentColor,
                    modifier = Modifier.size(20.dp)
                )
                if (showDot) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .offset(x = 3.dp, y = (-3).dp)
                            .size(8.dp)
                            .background(Color(0xFF4ADE80), RoundedCornerShape(4.dp))
                    )
                }
            }
            if (expanded) {
                Spacer(Modifier.width(14.dp))
                Text(
                    text = stringResource(tab.titleRes),
                    color = contentColor,
                    fontWeight = if (selected || focused) FontWeight.Bold else FontWeight.Medium,
                    style = MaterialTheme.typography.labelLarge,
                    maxLines = 1
                )
            }
        }
    }
}

/** What the home hero shows: the card focus rests on. */
private data class HomeHero(
    val key: String,
    val overline: String,
    val title: String,
    val description: String,
    val backdropUrl: String?
)

/**
 * Backdrop of the home hero, top right, fading into the background to the left and bottom.
 * While a new backdrop loads, the previous one stays on screen instead of a blank area.
 */
@Composable
private fun HomeBackdrop(hero: State<HomeHero?>) {
    HeroBackdrop(url = hero.value?.backdropUrl, widthFraction = 0.75f)
}

/**
 * A backdrop at the top right covering [widthFraction] of the screen width, fading into the
 * background to the left and bottom. While a new one loads the previous stays on screen.
 */
@Composable
private fun HeroBackdrop(url: String?, widthFraction: Float) {
    val sizedUrl = rememberArtworkUrl(url, 640.dp) ?: return
    val context = LocalContext.current
    var shownKey by remember { mutableStateOf<MemoryCache.Key?>(null) }
    val request = remember(sizedUrl) {
        ImageRequest.Builder(context)
            .data(sizedUrl)
            .placeholderMemoryCacheKey(shownKey)
            .build()
    }
    val background = MaterialTheme.colorScheme.background
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.TopEnd) {
        Box(
            modifier = Modifier
                .fillMaxWidth(widthFraction)
                .aspectRatio(16f / 9f)
        ) {
            AsyncImage(
                model = request,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onSuccess = { shownKey = it.result.memoryCacheKey },
                modifier = Modifier.fillMaxSize()
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.horizontalGradient(
                            0f to background,
                            0.27f to background.copy(alpha = 0.85f),
                            0.67f to background.copy(alpha = 0f)
                        )
                    )
                    .background(
                        Brush.verticalGradient(
                            0.55f to background.copy(alpha = 0f),
                            1f to background
                        )
                    )
            )
        }
    }
}

@Composable
private fun HomeHeroText(hero: State<HomeHero?>) {
    val h = hero.value
    Column(
        modifier = Modifier
            .padding(start = FOCUS_ROOM, top = FOCUS_ROOM)
            .width(440.dp)
            .height(140.dp)
    ) {
        if (h == null) return@Column
        Text(
            text = h.overline.uppercase(),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.primary,
            maxLines = 1
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = h.title,
            style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.ExtraBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        if (h.description.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = h.description,
                style = MaterialTheme.typography.bodyMedium,
                color = Color(0xFFB4BDC9),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun HomeTabContent(
    continueWatching: List<ContinueWatchingItemModel>,
    recentlyAdded: List<MediaItemModel>,
    isLoading: Boolean,
    hasError: Boolean,
    hero: State<HomeHero?>,
    onHeroFocus: (HomeHero) -> Unit,
    listState: LazyListState,
    continueRowState: LazyListState,
    recentRowState: LazyListState,
    restoreFocusKey: String?,
    onFocusRestored: () -> Unit,
    initialFocusPending: Boolean,
    onInitialFocusDone: () -> Unit,
    onSelectMedia: (itemId: String, focusKey: String) -> Unit,
    onStartPlayback: (ActivePlaybackRequest, focusKey: String) -> Unit,
    onRefresh: () -> Unit
) {
    val movieLabel = stringResource(R.string.type_movie)
    val seriesLabel = stringResource(R.string.type_series)
    val typeLabel = { type: String ->
        when (type) {
            "MOVIE" -> movieLabel
            "SERIES" -> seriesLabel
            else -> type
        }
    }
    val cwSubtitles = continueWatching.associate { it.key() to continueWatchingSubtitle(it) }
    fun heroOfItem(item: MediaItemModel) = HomeHero(
        key = "item:${item.id}",
        overline = listOfNotNull(typeLabel(item.type), item.year?.toString()).joinToString(" · "),
        title = item.title,
        description = item.overview,
        backdropUrl = item.backdropUrl
    )
    fun heroOfCw(cw: ContinueWatchingItemModel) = HomeHero(
        key = "cw:${cw.key()}",
        overline = listOfNotNull(typeLabel(cw.type), cw.year?.toString()).joinToString(" · "),
        title = cw.title,
        description = cwSubtitles[cw.key()].orEmpty(),
        backdropUrl = cw.backdropUrl
    )
    // Before anything is focused the hero shows the first card
    LaunchedEffect(continueWatching, recentlyAdded) {
        if (hero.value == null) {
            (continueWatching.firstOrNull()?.let(::heroOfCw) ?: recentlyAdded.firstOrNull()?.let(::heroOfItem))
                ?.let(onHeroFocus)
        }
    }

    // First launch: focus the first card of the top row (not whatever the system picks)
    val initialFocusKey = if (initialFocusPending && restoreFocusKey == null) {
        continueWatching.firstOrNull()?.let { "cw:${it.mediaItemId}" }
            ?: recentlyAdded.firstOrNull()?.let { "recent:${it.id}" }
    } else null
    val onInitialFocused = {
        onFocusRestored()
        onInitialFocusDone()
    }
    // The home screen shows before the library loads, so "Continue watching" is inserted above the
    // "Recently added" header later. LazyColumn keeps the old first item in place, which would leave the
    // new top row scrolled off screen: scroll back to the top when the row appears.
    val hasContinueWatching = continueWatching.isNotEmpty()
    var hadContinueWatching by remember { mutableStateOf(hasContinueWatching) }
    LaunchedEffect(hasContinueWatching) {
        if (hasContinueWatching && !hadContinueWatching) listState.scrollToItem(0)
        hadContinueWatching = hasContinueWatching
    }

    Column(modifier = Modifier.fillMaxSize()) {
    HomeHeroText(hero)
    LazyColumn(
        state = listState,
        verticalArrangement = Arrangement.spacedBy(4.dp),
        contentPadding = PaddingValues(bottom = SAFE_BOTTOM),
        modifier = Modifier.weight(1f).fillMaxWidth()
    ) {
        if (hasError) {
            item(key = "library-error") {
                Box(Modifier.padding(horizontal = FOCUS_ROOM)) {
                    LibraryErrorBanner(onRetry = onRefresh)
                }
            }
        }

        if (continueWatching.isNotEmpty()) {
            item(key = "continue-watching") {
                HomeRowTitle(stringResource(R.string.section_continue_watching))
                LazyRow(
                    state = continueRowState,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    contentPadding = PaddingValues(FOCUS_ROOM + 4.dp)
                ) {
                    items(continueWatching, key = { it.key() }) { cw ->
                        val focusKey = "cw:${cw.mediaItemId}"
                        val initial = initialFocusKey == focusKey && cw === continueWatching.first()
                        ContinueWatchingCard(
                            cw = cw,
                            subtitle = cwSubtitles[cw.key()].orEmpty(),
                            requestFocusOnAppear = restoreFocusKey == focusKey || initial,
                            onFocusRestored = if (initial) onInitialFocused else onFocusRestored,
                            onFocused = { onHeroFocus(heroOfCw(cw)) },
                            onClick = {
                                val cwFile = cw.file
                                if (cwFile != null) {
                                    val displayTitle = if (cw.seasonNumber != null && cw.episodeNumber != null) {
                                        "${cw.title} · S${cw.seasonNumber}E${cw.episodeNumber} ${cw.episodeTitle ?: ""}".trim()
                                    } else {
                                        cw.title
                                    }
                                    onStartPlayback(
                                        ActivePlaybackRequest(
                                            mediaItemId = cw.mediaItemId,
                                            episodeId = cw.episodeId,
                                            file = cwFile,
                                            title = displayTitle,
                                            initialPositionMs = cw.positionMs,
                                            seriesTitle = if (cw.episodeId != null) cw.title else null
                                        ),
                                        focusKey
                                    )
                                } else {
                                    onSelectMedia(cw.mediaItemId, focusKey)
                                }
                            }
                        )
                    }
                }
            }
        }

        item(key = "recent-header") {
            Row(
                modifier = Modifier.fillMaxWidth().padding(end = FOCUS_ROOM),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                HomeRowTitle(stringResource(R.string.section_recently_added))
                FocusableActionButton(
                    onClick = onRefresh,
                    containerColor = MaterialTheme.colorScheme.surfaceVariant
                ) {
                    if (isLoading) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = Color.White
                        )
                    } else {
                        Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }

        if (recentlyAdded.isEmpty()) {
            item(key = "recent-empty") {
                Box(Modifier.padding(horizontal = FOCUS_ROOM)) {
                    if (isLoading) {
                        CircularProgressIndicator()
                    } else {
                        Text(
                            text = stringResource(R.string.empty_catalog),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.bodyLarge
                        )
                    }
                }
            }
        } else {
            item(key = "recent-row") {
                LazyRow(
                    state = recentRowState,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    contentPadding = PaddingValues(FOCUS_ROOM + 4.dp)
                ) {
                    items(recentlyAdded, key = { it.id }) { item ->
                        val focusKey = "recent:${item.id}"
                        val initial = initialFocusKey == focusKey
                        MediaPosterCard(
                            item = item,
                            modifier = Modifier.width(POSTER_WIDTH),
                            requestFocusOnAppear = restoreFocusKey == focusKey || initial,
                            onFocusRestored = if (initial) onInitialFocused else onFocusRestored,
                            onFocused = { onHeroFocus(heroOfItem(item)) },
                            onClick = { onSelectMedia(item.id, focusKey) }
                        )
                    }
                }
            }
        }
    }
    }
}

@Composable
private fun HomeRowTitle(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(start = FOCUS_ROOM)
    )
}

private fun ContinueWatchingItemModel.key() = "$mediaItemId:${episodeId ?: ""}"

/** "S1E3 · 24 min left", "Next: S2E1" or "1 h 52 min left". */
@Composable
private fun continueWatchingSubtitle(cw: ContinueWatchingItemModel): String {
    val episode = if (cw.seasonNumber != null && cw.episodeNumber != null) "S${cw.seasonNumber} E${cw.episodeNumber}" else null
    if (cw.isUpNext) {
        return if (episode != null) stringResource(R.string.label_up_next, episode) else stringResource(R.string.btn_continue)
    }
    val leftMin = ((cw.durationMs - cw.positionMs) / 60_000L).toInt()
    val left = when {
        cw.durationMs <= 0 || leftMin < 1 -> null
        leftMin >= 60 -> stringResource(R.string.label_time_left_hm, leftMin / 60, leftMin % 60)
        else -> stringResource(R.string.label_time_left_m, leftMin)
    }
    return listOfNotNull(episode, left).joinToString(" · ").ifEmpty { stringResource(R.string.btn_resume) }
}

@Composable
private fun LibraryErrorBanner(onRetry: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = Color(0xFF3F1D1D),
        border = BorderStroke(1.dp, Color(0xFFEF4444)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 18.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text(
                text = stringResource(R.string.library_load_error),
                color = Color(0xFFFCA5A5),
                style = MaterialTheme.typography.bodyLarge,
                modifier = Modifier.weight(1f)
            )
            FocusableActionButton(onClick = onRetry, containerColor = MaterialTheme.colorScheme.surfaceVariant) {
                Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(stringResource(R.string.btn_retry))
            }
        }
    }
}

@Composable
private fun CatalogGridContent(
    items: List<MediaItemModel>,
    title: String? = null,
    isLoading: Boolean,
    gridState: LazyGridState,
    restoreFocusKey: String?,
    onFocusRestored: () -> Unit,
    onSelectMedia: (String) -> Unit,
    emptyText: String? = null,
    isLoadingMore: Boolean = false,
    onLoadMore: (() -> Unit)? = null
) {
    if (onLoadMore != null) {
        val currentOnLoadMore by rememberUpdatedState(onLoadMore)
        // Restarts when loading ends too, so a grid already scrolled to the end asks again
        LaunchedEffect(gridState, items.size, isLoading, isLoadingMore) {
            snapshotFlow { gridState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1 }
                .map { last -> items.isNotEmpty() && last >= items.size - LOAD_MORE_THRESHOLD }
                .distinctUntilChanged()
                .filter { it }
                .collect { currentOnLoadMore() }
        }
    }

    if (items.isEmpty()) {
        Column(modifier = Modifier.fillMaxSize().padding(start = FOCUS_ROOM, top = FOCUS_ROOM)) {
        if (title != null) CatalogTitle(title)
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            if (isLoading) {
                CircularProgressIndicator()
            } else {
                Text(
                    text = emptyText ?: stringResource(R.string.empty_catalog),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodyLarge
                )
            }
        }
        }
        return
    }

    LazyVerticalGrid(
        state = gridState,
        // 6 columns of about 120 dp at 960 dp wide; more on boxes that report a larger screen
        columns = GridCells.Adaptive(minSize = 116.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        contentPadding = PaddingValues(
            start = FOCUS_ROOM,
            end = FOCUS_ROOM,
            top = FOCUS_ROOM,
            bottom = SAFE_BOTTOM
        )
    ) {
        if (title != null) {
            item(key = "title", span = { GridItemSpan(maxLineSpan) }) {
                CatalogTitle(title)
            }
        }
        items(items, key = { it.id }) { item ->
            MediaPosterCard(
                item = item,
                modifier = Modifier.fillMaxWidth(),
                requestFocusOnAppear = restoreFocusKey == item.id,
                onFocusRestored = onFocusRestored,
                onClick = { onSelectMedia(item.id) }
            )
        }
        if (isLoadingMore) {
            item(key = "loading-more", span = { GridItemSpan(maxLineSpan) }) {
                Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(modifier = Modifier.size(28.dp), strokeWidth = 3.dp)
                }
            }
        }
    }
}

@Composable
private fun CatalogTitle(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.headlineSmall,
        fontWeight = FontWeight.ExtraBold
    )
}

@Composable
private fun SearchTabContent(
    query: String,
    results: List<MediaItemModel>,
    isSearching: Boolean,
    gridState: LazyGridState,
    restoreFocusKey: String?,
    onFocusRestored: () -> Unit,
    onQueryChange: (String) -> Unit,
    onSelectMedia: (String) -> Unit
) {
    Column(modifier = Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = onQueryChange,
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
            placeholder = { Text(stringResource(R.string.search_hint)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(start = FOCUS_ROOM, end = FOCUS_ROOM, top = FOCUS_ROOM)
        )
        Spacer(Modifier.height(8.dp))
        when {
            query.isBlank() -> Unit
            isSearching && results.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    text = stringResource(R.string.search_searching),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodyLarge
                )
            }
            else -> CatalogGridContent(
                items = results,
                isLoading = false,
                gridState = gridState,
                restoreFocusKey = restoreFocusKey,
                onFocusRestored = onFocusRestored,
                onSelectMedia = onSelectMedia,
                emptyText = stringResource(R.string.search_no_results, query.trim())
            )
        }
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun MediaDetailScreen(
    api: ServerApiClient,
    clientId: String?,
    mediaItemId: String,
    currentLocale: String,
    progressVersion: Int,
    onBack: () -> Unit,
    onProgressChanged: () -> Unit,
    onStartPlayback: (ActivePlaybackRequest) -> Unit
) {
    val scope = rememberCoroutineScope()
    var item by remember { mutableStateOf<MediaItemModel?>(null) }
    var files by remember { mutableStateOf<List<MediaFileModel>>(emptyList()) }
    var seasons by remember { mutableStateOf<List<SeasonModel>>(emptyList()) }
    var cast by remember { mutableStateOf<List<CastMemberModel>>(emptyList()) }
    var selectedSeasonId by remember { mutableStateOf<String?>(null) }
    var initialSeasonIdLoaded by remember { mutableStateOf<String?>(null) }
    var episodes by remember { mutableStateOf<List<EpisodeModel>>(emptyList()) }
    var nextEpisode by remember { mutableStateOf<EpisodeModel?>(null) }
    var selectedFileId by remember { mutableStateOf<String?>(null) }
    var detailsReady by remember(mediaItemId, currentLocale) { mutableStateOf(false) }
    var initialFocusAssigned by remember(mediaItemId) { mutableStateOf(false) }

    val primaryActionFocusRequester = remember { FocusRequester() }

    suspend fun reloadSeriesProgress(targetSeasonId: String?) {
        if (targetSeasonId != null) {
            runCatching { api.getSeasonEpisodes(targetSeasonId, clientId, currentLocale) }
                .onSuccess { episodes = it }
        }
        runCatching { api.getNextEpisode(mediaItemId, clientId, currentLocale) }
            .onSuccess { nextEpisode = it }
    }

    LaunchedEffect(mediaItemId, currentLocale) {
        detailsReady = false
        runCatching {
            val details = api.getMediaItemDetails(mediaItemId, currentLocale, clientId)
            val availFiles = details.files.filter { it.availability == "AVAILABLE" }
            var loadedSeasonId: String? = null
            var loadedEpisodes: List<EpisodeModel> = emptyList()
            var loadedNextEpisode: EpisodeModel? = null
            if (details.seasons.isNotEmpty()) {
                loadedNextEpisode = api.getNextEpisode(mediaItemId, clientId, currentLocale)
                val targetSeason = loadedNextEpisode?.let { next ->
                    details.seasons.firstOrNull { it.seasonNumber == next.seasonNumber }
                } ?: details.seasons.first()
                loadedSeasonId = targetSeason.id
                loadedEpisodes = api.getSeasonEpisodes(loadedSeasonId, clientId, currentLocale)
            }
            item = details.item
            files = availFiles
            selectedFileId = availFiles.firstOrNull()?.id
            seasons = details.seasons
            cast = details.cast
            initialSeasonIdLoaded = loadedSeasonId
            selectedSeasonId = loadedSeasonId
            episodes = loadedEpisodes
            nextEpisode = loadedNextEpisode
        }
        detailsReady = true
    }

    suspend fun reloadMovieProgress() {
        runCatching { api.getMediaItemDetails(mediaItemId, currentLocale, clientId) }
            .onSuccess { item = it.item }
    }

    LaunchedEffect(progressVersion) {
        if (!detailsReady) return@LaunchedEffect
        if (seasons.isNotEmpty()) reloadSeriesProgress(selectedSeasonId) else reloadMovieProgress()
    }

    LaunchedEffect(selectedSeasonId) {
        val sId = selectedSeasonId ?: return@LaunchedEffect
        if (sId == initialSeasonIdLoaded) {
            initialSeasonIdLoaded = null
            return@LaunchedEffect
        }
        runCatching {
            episodes = api.getSeasonEpisodes(sId, clientId, currentLocale)
        }
    }

    LaunchedEffect(detailsReady) {
        if (detailsReady && !initialFocusAssigned) {
            delay(32)
            runCatching { primaryActionFocusRequester.requestFocus() }
            initialFocusAssigned = true
        }
    }

    val currentItem = item
    if (!detailsReady || currentItem == null) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        return
    }

    val isSeries = seasons.isNotEmpty()
    val playableEpisodes = remember(episodes) {
        episodes.mapNotNull { ep ->
            ep.files.firstOrNull { it.availability == "AVAILABLE" }?.let { ep to it }
        }
    }
    val nextEp = nextEpisode
    val nextEpFile = nextEp?.files?.firstOrNull { it.availability == "AVAILABLE" }
    val chosenFile = files.firstOrNull { it.id == selectedFileId } ?: files.firstOrNull()
    val episodesRowState = rememberLazyListState()
    var overviewExpanded by remember(mediaItemId) { mutableStateOf(false) }
    var overviewOverflows by remember(mediaItemId) { mutableStateOf(false) }
    var actionHint by remember { mutableStateOf<String?>(null) }
    var focusedEpisodeId by remember(mediaItemId) { mutableStateOf<String?>(null) }

    // A season's episodes open at the one to watch next, or at the start
    LaunchedEffect(playableEpisodes) {
        if (playableEpisodes.isEmpty()) return@LaunchedEffect
        val idx = playableEpisodes.indexOfFirst { it.first.id == nextEpisode?.id }.coerceAtLeast(0)
        runCatching { episodesRowState.scrollToItem(idx) }
    }

    fun playEpisode(ep: EpisodeModel, epFile: MediaFileModel) {
        onStartPlayback(
            ActivePlaybackRequest(
                mediaItemId = currentItem.id,
                episodeId = ep.id,
                file = epFile,
                title = "${currentItem.title} · S${ep.seasonNumber}E${ep.episodeNumber} ${ep.title}".trim(),
                initialPositionMs = if (ep.isCompleted) 0L else ep.positionMs,
                seriesTitle = currentItem.title
            )
        )
    }

    fun playMovie(file: MediaFileModel, fromMs: Long) {
        onStartPlayback(
            ActivePlaybackRequest(
                mediaItemId = currentItem.id,
                episodeId = null,
                file = file,
                title = currentItem.title,
                initialPositionMs = fromMs
            )
        )
    }

    // Overline: "SERIES · 2022 · 2 SEASONS"
    val overline = listOfNotNull(
        mediaTypeLabel(currentItem.type),
        currentItem.year?.toString(),
        if (isSeries) pluralStringResource(R.plurals.label_seasons_count, seasons.size, seasons.size) else null
    ).joinToString(" · ")

    // Chips: audio and subtitle languages of what Play would start, and series progress
    val chipFile = if (isSeries) nextEpFile ?: playableEpisodes.firstOrNull()?.second else chosenFile
    val chips = buildList {
        if (chipFile != null) {
            val audio = chipFile.streams
                .filter { it.streamType.equals("AUDIO", ignoreCase = true) }
                .mapNotNull { shortLanguage(it.language) }
                .distinct()
            if (audio.isNotEmpty()) add(audio.take(4).joinToString(" · "))
            val subs = (chipFile.streams.filter { it.streamType.equals("SUBTITLE", ignoreCase = true) }.map { it.language } +
                chipFile.sidecars.map { it.language })
                .mapNotNull { shortLanguage(it) }
                .distinct()
            if (subs.isNotEmpty()) add(stringResource(R.string.label_subtitles_chip, subs.take(3).joinToString(", ")))
        }
        val p = currentItem.progress
        if (isSeries && p != null && p.totalEpisodes > 0 && p.watchedEpisodes > 0) {
            add(stringResource(R.string.label_watched_of, p.watchedEpisodes, p.totalEpisodes))
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        HeroBackdrop(url = currentItem.backdropUrl, widthFraction = 0.67f)
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = 48.dp - FOCUS_ROOM,
                end = SAFE_END - FOCUS_ROOM,
                top = SAFE_TOP - FOCUS_ROOM,
                bottom = SAFE_BOTTOM
            ),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            item(key = "header") {
                Column(
                    modifier = Modifier
                        .padding(start = FOCUS_ROOM, top = FOCUS_ROOM)
                        .widthIn(max = 500.dp)
                ) {
                    Text(
                        text = overline.uppercase(),
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 1
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = currentItem.title,
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.ExtraBold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (chips.isNotEmpty()) {
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            chips.forEach { DetailChip(it) }
                        }
                    }
                    if (currentItem.overview.isNotBlank()) {
                        Spacer(Modifier.height(10.dp))
                        Text(
                            text = currentItem.overview,
                            style = MaterialTheme.typography.bodyMedium,
                            color = Color(0xFFB4BDC9),
                            maxLines = if (overviewExpanded) Int.MAX_VALUE else 3,
                            overflow = TextOverflow.Ellipsis,
                            onTextLayout = { if (!overviewExpanded) overviewOverflows = it.hasVisualOverflow }
                        )
                    }

                    // Movie version choice (original / optimized)
                    if (!isSeries && files.size > 1) {
                        Spacer(Modifier.height(12.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            files.forEach { f ->
                                FocusableTabButton(
                                    selected = selectedFileId == f.id,
                                    label = if (f.fileKind == "OPTIMIZED") stringResource(R.string.label_optimized)
                                    else stringResource(R.string.label_original),
                                    onClick = { selectedFileId = f.id }
                                )
                            }
                        }
                    }

                    Spacer(Modifier.height(16.dp))
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        val primaryModifier = Modifier.focusRequester(primaryActionFocusRequester)
                        if (isSeries) {
                            val target = if (nextEp != null && nextEpFile != null) nextEp to nextEpFile else playableEpisodes.firstOrNull()
                            if (target != null) {
                                val (ep, epFile) = target
                                val episodeLabel = stringResource(R.string.label_episode_short, ep.seasonNumber, ep.episodeNumber)
                                val inProgress = ep.positionMs > 0 && !ep.isCompleted
                                val left = if (inProgress) timeLeftText(epFile, ep.positionMs) else null
                                PrimaryPillButton(
                                    text = listOfNotNull(
                                        "${stringResource(if (inProgress) R.string.btn_resume else R.string.btn_play)} $episodeLabel",
                                        left
                                    ).joinToString(" · "),
                                    onClick = { playEpisode(ep, epFile) },
                                    modifier = primaryModifier
                                )
                                if (clientId != null && nextEp != null && nextEpFile != null) {
                                    RoundIconButton(
                                        icon = Icons.Default.Check,
                                        label = stringResource(R.string.label_mark_episode_watched, nextEp.episodeNumber),
                                        onHint = { actionHint = it },
                                        onClick = {
                                            scope.launch {
                                                runCatching { api.markWatched(clientId, currentItem.id, nextEp.id, true) }
                                                reloadSeriesProgress(selectedSeasonId)
                                                onProgressChanged()
                                            }
                                        }
                                    )
                                }
                            }
                        } else if (chosenFile != null) {
                            val movieProgress = currentItem.progress
                            val resumeAtMs = movieProgress?.takeIf { it.isInProgress }?.positionMs ?: 0L
                            PrimaryPillButton(
                                text = if (resumeAtMs > 0) stringResource(R.string.btn_resume_from, formatClockTime(resumeAtMs))
                                else stringResource(R.string.btn_play),
                                onClick = { playMovie(chosenFile, resumeAtMs) },
                                modifier = primaryModifier
                            )
                            if (resumeAtMs > 0) {
                                RoundIconButton(
                                    icon = Icons.Default.Replay,
                                    label = stringResource(R.string.btn_start_over),
                                    onHint = { actionHint = it },
                                    onClick = { playMovie(chosenFile, 0L) }
                                )
                            }
                            if (clientId != null) {
                                val watched = movieProgress?.isCompleted == true
                                RoundIconButton(
                                    icon = if (watched) Icons.Default.CheckCircle else Icons.Default.Check,
                                    label = stringResource(if (watched) R.string.btn_watched else R.string.btn_mark_watched),
                                    tint = if (watched) Color(0xFF4ADE80) else null,
                                    onHint = { actionHint = it },
                                    onClick = {
                                        scope.launch {
                                            runCatching { api.markWatched(clientId, currentItem.id, null, !watched) }
                                            reloadMovieProgress()
                                            onProgressChanged()
                                        }
                                    }
                                )
                            }
                        }
                        if (overviewOverflows || overviewExpanded) {
                            RoundIconButton(
                                icon = Icons.Default.Info,
                                label = stringResource(if (overviewExpanded) R.string.btn_less_info else R.string.btn_more_info),
                                onHint = { actionHint = it },
                                onClick = { overviewExpanded = !overviewExpanded }
                            )
                        }
                    }
                    // Names the focused round button: icons alone are easy to misread on a TV
                    Text(
                        text = actionHint.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        modifier = Modifier.padding(top = 6.dp).height(18.dp)
                    )
                }
            }

            if (isSeries) {
                item(key = "seasons") {
                    SeasonTabs(
                        seasons = seasons,
                        selectedSeasonId = selectedSeasonId,
                        onSelect = { selectedSeasonId = it }
                    )
                }
                item(key = "episodes") {
                    LazyRow(
                        state = episodesRowState,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                        contentPadding = PaddingValues(FOCUS_ROOM + 4.dp)
                    ) {
                        items(playableEpisodes, key = { it.first.id }) { (ep, epFile) ->
                            EpisodeCard(
                                episode = ep,
                                file = epFile,
                                onFocused = { focusedEpisodeId = ep.id },
                                onClick = { playEpisode(ep, epFile) }
                            )
                        }
                    }
                }
                if (clientId != null) {
                    // Acts on the episode focus last rested on in the row above
                    val markTarget = playableEpisodes.firstOrNull { it.first.id == focusedEpisodeId }?.first
                        ?: playableEpisodes.firstOrNull { it.first.id == nextEp?.id }?.first
                        ?: playableEpisodes.firstOrNull()?.first
                    if (markTarget != null) {
                        item(key = "mark-episode") {
                            Box(Modifier.padding(start = FOCUS_ROOM)) {
                                FocusableActionButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching {
                                                api.markWatched(clientId, currentItem.id, markTarget.id, !markTarget.isCompleted)
                                            }
                                            reloadSeriesProgress(selectedSeasonId)
                                            onProgressChanged()
                                        }
                                    },
                                    containerColor = MaterialTheme.colorScheme.surfaceVariant
                                ) {
                                    Icon(
                                        imageVector = if (markTarget.isCompleted) Icons.Default.CheckCircle else Icons.Default.Check,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(Modifier.width(6.dp))
                                    Text(
                                        stringResource(
                                            if (markTarget.isCompleted) R.string.label_mark_episode_unwatched
                                            else R.string.label_mark_episode_watched,
                                            markTarget.episodeNumber
                                        )
                                    )
                                }
                            }
                        }
                    }
                }
            }

            if (cast.isNotEmpty()) {
                item(key = "cast") {
                    Column {
                        Spacer(Modifier.height(10.dp))
                        HomeRowTitle(stringResource(R.string.label_cast))
                        LazyRow(
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            contentPadding = PaddingValues(FOCUS_ROOM)
                        ) {
                            items(cast, key = { it.id }) { actor ->
                                CastMemberTile(actor = actor)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DetailChip(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelMedium,
        fontWeight = FontWeight.SemiBold,
        color = Color(0xFFE6EAF0),
        maxLines = 1,
        modifier = Modifier
            .background(Color.White.copy(alpha = 0.12f), RoundedCornerShape(6.dp))
            .padding(horizontal = 8.dp, vertical = 3.dp)
    )
}

/** Main action: a pill, translucent at rest and solid white with dark text when focused. */
@Composable
private fun PrimaryPillButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    var focused by remember { mutableStateOf(false) }
    val content = if (focused) Color(0xFF0B0F14) else Color.White
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(22.dp),
        color = if (focused) Color.White else Color.White.copy(alpha = 0.14f),
        modifier = modifier
            .height(44.dp)
            .onFocusChanged { focused = it.isFocused }
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(start = 18.dp, end = 22.dp)
        ) {
            Icon(Icons.Default.PlayArrow, contentDescription = null, tint = content)
            Spacer(Modifier.width(8.dp))
            Text(text, color = content, fontWeight = FontWeight.Bold, maxLines = 1, style = MaterialTheme.typography.labelLarge)
        }
    }
}

/** Secondary action: a round icon; its name shows under the buttons while it has focus. */
@Composable
private fun RoundIconButton(
    icon: ImageVector,
    label: String,
    onHint: (String?) -> Unit,
    onClick: () -> Unit,
    tint: Color? = null
) {
    var focused by remember { mutableStateOf(false) }
    val currentLabel by rememberUpdatedState(label)
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(22.dp),
        color = if (focused) Color.White else Color.White.copy(alpha = 0.14f),
        modifier = Modifier
            .size(44.dp)
            .onFocusChanged {
                val was = focused
                focused = it.isFocused
                if (it.isFocused) onHint(currentLabel) else if (was) onHint(null)
            }
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = if (focused) Color(0xFF0B0F14) else tint ?: Color.White,
                modifier = Modifier.size(20.dp)
            )
        }
    }
    if (focused) {
        // The label can change while focused (e.g. after marking watched)
        LaunchedEffect(label) { onHint(label) }
    }
}

/**
 * Season names as text tabs. Moving focus onto a season shows its episodes; coming down
 * from the buttons above lands on the season shown.
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun SeasonTabs(
    seasons: List<SeasonModel>,
    selectedSeasonId: String?,
    onSelect: (String) -> Unit
) {
    val requesters = remember(seasons) { seasons.associate { it.id to FocusRequester() } }
    Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
            .padding(top = 4.dp)
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = FOCUS_ROOM)
            .focusProperties {
                enter = { requesters[selectedSeasonId] ?: FocusRequester.Default }
            }
            .focusGroup()
    ) {
        seasons.forEach { s ->
            var focused by remember { mutableStateOf(false) }
            val selected = s.id == selectedSeasonId
            Surface(
                onClick = { onSelect(s.id) },
                shape = RoundedCornerShape(18.dp),
                color = if (focused) Color.White else Color.Transparent,
                modifier = Modifier
                    .focusRequester(requesters.getValue(s.id))
                    .onFocusChanged {
                        focused = it.isFocused
                        if (it.isFocused && !selected) onSelect(s.id)
                    }
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                ) {
                    Text(
                        text = stringResource(R.string.label_season_n, s.seasonNumber),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        color = when {
                            focused -> Color(0xFF0B0F14)
                            selected -> Color.White
                            else -> Color(0xFF6B7686)
                        }
                    )
                    Box(
                        modifier = Modifier
                            .padding(top = 3.dp)
                            .width(24.dp)
                            .height(2.dp)
                            .background(
                                if (selected && !focused) MaterialTheme.colorScheme.primary else Color.Transparent,
                                RoundedCornerShape(1.dp)
                            )
                    )
                }
            }
        }
    }
}

/**
 * Episode tile: a 16:9 card with the episode still (or its number when there is none),
 * progress along the bottom, and the title and length or time left underneath.
 */
@Composable
private fun EpisodeCard(
    episode: EpisodeModel,
    file: MediaFileModel,
    onFocused: () -> Unit,
    onClick: () -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) FOCUS_SCALE else 1f, label = "episodeScale")
    val durationMs = ((file.durationSeconds ?: 0.0) * 1000).toLong()
    val inProgress = episode.positionMs > 0 && !episode.isCompleted
    val fraction = when {
        episode.isCompleted -> 1f
        inProgress && durationMs > 0 -> (episode.positionMs.toFloat() / durationMs).coerceIn(0f, 1f)
        else -> 0f
    }
    Column(modifier = Modifier.width(EPISODE_WIDTH)) {
        Surface(
            onClick = onClick,
            shape = RoundedCornerShape(10.dp),
            color = if (focused) Color(0xFF2A3341) else Color(0xFF1A212C),
            border = if (focused) BorderStroke(FOCUS_FRAME, Color.White) else null,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                }
                .onFocusChanged {
                    focused = it.isFocused
                    if (it.isFocused) onFocused()
                }
        ) {
            Box(modifier = Modifier.fillMaxSize()) {
                if (!episode.stillUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = rememberArtworkUrl(episode.stillUrl, EPISODE_WIDTH),
                        contentDescription = episode.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    // No still on the server (yet): the episode number stands in for it
                    Text(
                        text = episode.episodeNumber.toString(),
                        style = MaterialTheme.typography.displayMedium,
                        fontWeight = FontWeight.ExtraBold,
                        color = Color.White.copy(alpha = 0.10f),
                        modifier = Modifier.align(Alignment.Center)
                    )
                }
                Text(
                    text = "E${episode.episodeNumber}",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    modifier = Modifier
                        .padding(start = 8.dp, top = 6.dp)
                        .background(Color.Black.copy(alpha = 0.6f), RoundedCornerShape(5.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp)
                )
                if (fraction > 0f) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .fillMaxWidth()
                            .height(3.dp)
                            .background(Color.White.copy(alpha = 0.25f))
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(fraction)
                                .background(if (episode.isCompleted) Color(0xFF4ADE80) else MaterialTheme.colorScheme.primary)
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(10.dp))
        Text(
            text = episode.title,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
            color = if (focused) Color.White else MaterialTheme.colorScheme.onSurface
        )
        val length = if (durationMs > 0) stringResource(R.string.label_minutes, (durationMs / 60_000L).toInt()) else null
        Text(
            text = when {
                episode.isCompleted -> listOfNotNull("✓ ${stringResource(R.string.btn_watched)}", length).joinToString(" · ")
                inProgress -> timeLeftText(file, episode.positionMs) ?: stringResource(R.string.btn_resume)
                else -> length.orEmpty()
            },
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodySmall,
            color = when {
                episode.isCompleted -> Color(0xFF4ADE80)
                inProgress -> MaterialTheme.colorScheme.primary
                else -> MaterialTheme.colorScheme.onSurfaceVariant
            }
        )
    }
}

/** "24 min left" / "1 h 52 min left" for a file played up to [positionMs]; null if its length is unknown. */
@Composable
private fun timeLeftText(file: MediaFileModel, positionMs: Long): String? {
    val durationMs = ((file.durationSeconds ?: return null) * 1000).toLong()
    val leftMin = ((durationMs - positionMs) / 60_000L).toInt()
    return when {
        durationMs <= 0 || leftMin < 1 -> null
        leftMin >= 60 -> stringResource(R.string.label_time_left_hm, leftMin / 60, leftMin % 60)
        else -> stringResource(R.string.label_time_left_m, leftMin)
    }
}

private val ISO3_TO_ISO2: Map<String, String> by lazy {
    Locale.getISOLanguages().associateBy { code -> runCatching { Locale(code).isO3Language }.getOrDefault("") }
}

/** "rus" / "ru" / "ger" -> "RU" / "RU" / "DE"; unknown or undetermined -> null. */
internal fun shortLanguage(code: String?): String? {
    val c = code?.trim()?.lowercase()?.takeIf { it.isNotEmpty() && it != "und" } ?: return null
    val two = when {
        c.length == 2 -> c
        c.length == 3 -> ISO3_TO_ISO2[c] ?: when (c) {
            "ger" -> "de"; "fre" -> "fr"; "chi" -> "zh"; "cze" -> "cs"; "dut" -> "nl"; "gre" -> "el"
            "per" -> "fa"; "rum" -> "ro"; "slo" -> "sk"; "alb" -> "sq"; "arm" -> "hy"; "geo" -> "ka"
            else -> c
        }
        else -> return null
    }
    return two.uppercase()
}

@Composable
private fun CastMemberTile(
    actor: CastMemberModel,
    compact: Boolean = false
) {
    // Frame only, no growth: the cast row has no spare room around it
    var focused by remember { mutableStateOf(false) }
    Surface(
        onClick = {},
        shape = RoundedCornerShape(10.dp),
        color = if (focused) Color(0xFF1E293B) else MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            width = if (focused) 2.5.dp else 1.dp,
            color = if (focused) Color.White else Color(0xFF283548)
        ),
        modifier = Modifier
            .width(if (compact) 92.dp else 114.dp)
            .onFocusChanged { focused = it.isFocused }
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(if (compact) 86.dp else 128.dp)
                    .background(Color(0xFF0F172A)),
                contentAlignment = Alignment.Center
            ) {
                if (!actor.profileUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = rememberArtworkUrl(actor.profileUrl, if (compact) 92.dp else 114.dp),
                        contentDescription = actor.name,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    Icon(
                        imageVector = Icons.Default.Person,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(if (compact) 28.dp else 38.dp)
                    )
                }
            }
            Text(
                text = actor.name,
                maxLines = if (compact) 1 else 2,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.Medium,
                color = if (focused) Color.White else MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 6.dp)
            )
        }
    }
}

@Composable
private fun SettingsTabContent(
    currentLocale: String,
    onChangeLocale: (String) -> Unit,
    serverUrl: String,
    friendlyName: String,
    api: ServerApiClient,
    isConnected: Boolean,
    connectedServerName: String?,
    isConnecting: Boolean,
    connectResult: Boolean?,
    onSaveServerAndDevice: (String, String) -> Unit,
    updateChecking: Boolean,
    updateResult: UpdateCheckResult?,
    isDownloadingApk: Boolean,
    downloadProgress: Int,
    updateStatusError: String?,
    needsInstallPermission: Boolean,
    onCheckUpdates: () -> Unit,
    onDownloadAndInstall: (ReleaseInfo) -> Unit
) {
    val scope = rememberCoroutineScope()
    var urlInput by remember(serverUrl) { mutableStateOf(serverUrl) }
    var nameInput by remember(friendlyName) { mutableStateOf(friendlyName) }

    var audioPref by remember { mutableStateOf("") }
    var subPref by remember { mutableStateOf("") }
    var preferSdh by remember { mutableStateOf(false) }
    var savedBanner by remember { mutableStateOf(false) }

    LaunchedEffect(isConnected) {
        if (isConnected) {
            runCatching { api.getGlobalTrackPreferences() }.onSuccess { (a, s, sdh) ->
                audioPref = a
                subPref = s
                preferSdh = sdh
            }
        }
    }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(20.dp),
        contentPadding = PaddingValues(start = FOCUS_ROOM, end = FOCUS_ROOM, top = FOCUS_ROOM, bottom = SAFE_BOTTOM),
        modifier = Modifier.fillMaxSize()
    ) {
        item {
            Text(
                text = stringResource(R.string.settings_title),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold
            )
        }

        // App Updates (GitHub Releases APK Check, Download, Install)
        item {
            SettingsCard {
                Text(
                    text = stringResource(R.string.update_section_title),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    text = stringResource(
                        R.string.update_current_version,
                        BuildConfig.VERSION_NAME,
                        BuildConfig.VERSION_CODE,
                        BuildConfig.GITHUB_REPO
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(14.dp))

                when (val res = updateResult) {
                    is UpdateCheckResult.UpdateAvailable -> {
                        val release = res.release
                        Text(
                            text = stringResource(R.string.update_available_title, release.versionName),
                            style = MaterialTheme.typography.titleSmall,
                            color = Color(0xFF4ADE80),
                            fontWeight = FontWeight.Bold
                        )
                        if (release.releaseNotes.isNotBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Text(
                                text = release.releaseNotes.take(400),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Spacer(Modifier.height(12.dp))
                        if (release.apkDownloadUrl.isNullOrBlank()) {
                            Text(
                                text = stringResource(R.string.update_no_apk_asset),
                                color = Color(0xFFFBBF24),
                                style = MaterialTheme.typography.bodyMedium
                            )
                        } else {
                            // The button stays in place while downloading: removing the focused button
                            // would send focus to the side menu, which then opens over the settings.
                            // Progress sits to its right so nothing below shifts.
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(16.dp)
                            ) {
                                FocusableActionButton(
                                    onClick = { if (!isDownloadingApk) onDownloadAndInstall(release) },
                                    containerColor = Color(0xFF065F46)
                                ) {
                                    Icon(Icons.Default.CloudDownload, contentDescription = null)
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        if (isDownloadingApk) stringResource(R.string.update_downloading, downloadProgress)
                                        else stringResource(R.string.update_download_install_btn)
                                    )
                                }
                                if (isDownloadingApk) {
                                    LinearProgressIndicator(
                                        progress = { downloadProgress / 100f },
                                        modifier = Modifier.weight(1f).height(8.dp)
                                    )
                                }
                            }
                        }
                        if (needsInstallPermission) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                text = stringResource(R.string.update_install_permission),
                                color = Color(0xFFFBBF24),
                                style = MaterialTheme.typography.bodyMedium
                            )
                        }
                    }
                    is UpdateCheckResult.UpToDate -> {
                        Text(
                            text = stringResource(
                                R.string.update_up_to_date,
                                res.currentVersion,
                                res.latestRemoteVersion
                            ),
                            color = Color(0xFF4ADE80),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                    is UpdateCheckResult.Error -> {
                        Text(
                            text = stringResource(R.string.update_error, res.message),
                            color = Color(0xFFF87171),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                    null -> Unit
                }

                if (!updateStatusError.isNullOrBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = stringResource(R.string.update_error, updateStatusError),
                        color = Color(0xFFF87171),
                        style = MaterialTheme.typography.bodyMedium
                    )
                }

                Spacer(Modifier.height(14.dp))
                FocusableActionButton(
                    onClick = { if (!updateChecking && !isDownloadingApk) onCheckUpdates() },
                    containerColor = MaterialTheme.colorScheme.surfaceVariant
                ) {
                    Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        if (updateChecking) stringResource(R.string.update_checking)
                        else stringResource(R.string.update_check_btn)
                    )
                }
            }
        }

        // Interface Language (independent of audio/subtitles)
        item {
            SettingsCard {
                Text(
                    text = stringResource(R.string.settings_ui_language),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = stringResource(R.string.settings_language_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    val locales = listOf(
                        "en" to "English",
                        "ru" to "Русский",
                        "uk" to "Українська"
                    )
                    locales.forEach { (code, label) ->
                        FocusableTabButton(
                            selected = currentLocale == code,
                            label = label,
                            onClick = { onChangeLocale(code) }
                        )
                    }
                }
            }
        }

        // Server Connection & Device Name
        item {
            SettingsCard {
                OutlinedTextField(
                    value = urlInput,
                    onValueChange = { urlInput = it },
                    label = { Text(stringResource(R.string.server_url_label)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = nameInput,
                    onValueChange = { nameInput = it },
                    label = { Text(stringResource(R.string.settings_device_name)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(12.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    FocusableActionButton(onClick = { onSaveServerAndDevice(urlInput, nameInput) }) {
                        if (isConnecting) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = Color.White
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.server_connecting))
                        } else {
                            Text(stringResource(R.string.server_connect_btn))
                        }
                    }
                    when {
                        isConnecting -> Unit
                        connectResult == true && connectedServerName != null -> Text(
                            text = stringResource(R.string.server_connect_ok, connectedServerName),
                            color = Color(0xFF4ADE80),
                            style = MaterialTheme.typography.bodyMedium
                        )
                        connectResult == false -> Text(
                            text = stringResource(R.string.server_unreachable),
                            color = Color(0xFFF87171),
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
            }
        }

        // Audio & Subtitle Track Preferences
        if (isConnected) {
            item {
                SettingsCard {
                    Text(
                        text = stringResource(R.string.settings_audio_pref),
                        style = MaterialTheme.typography.titleMedium
                    )
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        listOf(
                            "" to stringResource(R.string.lang_default),
                            "en" to "EN",
                            "ru" to "RU",
                            "uk" to "UK"
                        ).forEach { (code, label) ->
                            FocusableTabButton(
                                selected = audioPref == code,
                                label = label,
                                onClick = { audioPref = code }
                            )
                        }
                    }

                    Spacer(Modifier.height(16.dp))
                    Text(
                        text = stringResource(R.string.settings_sub_pref),
                        style = MaterialTheme.typography.titleMedium
                    )
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        listOf(
                            "" to stringResource(R.string.lang_off),
                            "en" to "EN",
                            "ru" to "RU",
                            "uk" to "UK"
                        ).forEach { (code, label) ->
                            FocusableTabButton(
                                selected = subPref == code,
                                label = label,
                                onClick = { subPref = code }
                            )
                        }
                    }

                    Spacer(Modifier.height(12.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Switch(checked = preferSdh, onCheckedChange = { preferSdh = it })
                        Text(stringResource(R.string.settings_prefer_sdh))
                    }

                    Spacer(Modifier.height(14.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        FocusableActionButton(onClick = {
                            scope.launch {
                                runCatching {
                                    api.saveGlobalTrackPreferences(audioPref, subPref, preferSdh)
                                }.onSuccess {
                                    savedBanner = true
                                }
                            }
                        }) {
                            Text(stringResource(R.string.settings_save))
                        }
                        if (savedBanner) {
                            Text(
                                text = stringResource(R.string.settings_saved),
                                color = Color(0xFF4ADE80)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, Color(0xFF283548)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(22.dp), content = content)
    }
}

/**
 * Poster with its title underneath. Only the poster grows and gets the white frame when focused;
 * the list around it must keep FOCUS_ROOM free (see FOCUS_SCALE).
 */
@Composable
private fun MediaPosterCard(
    item: MediaItemModel,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    requestFocusOnAppear: Boolean = false,
    onFocusRestored: () -> Unit = {},
    onFocused: () -> Unit = {}
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) FOCUS_SCALE else 1f, label = "posterScale")
    val progress = item.progress
    val fullyWatched = progress != null && (progress.isCompleted || progress.allEpisodesWatched)
    Column(modifier = modifier) {
        Surface(
            onClick = onClick,
            shape = RoundedCornerShape(10.dp),
            color = Color(0xFF1A212C),
            border = if (focused) BorderStroke(FOCUS_FRAME, Color.White) else null,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .restoreFocusOnAppear(requestFocusOnAppear, onFocusRestored)
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                }
                .onFocusChanged {
                    focused = it.isFocused
                    if (it.isFocused) onFocused()
                }
        ) {
            Box(modifier = Modifier.fillMaxSize()) {
                if (!item.posterUrl.isNullOrBlank()) {
                    AsyncImage(
                        // Cards are about 120 dp wide in grids and rows alike: one cached size
                        model = rememberArtworkUrl(item.posterUrl, POSTER_WIDTH),
                        contentDescription = item.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                if (fullyWatched) {
                    Icon(
                        imageVector = Icons.Default.CheckCircle,
                        contentDescription = stringResource(R.string.btn_watched),
                        tint = Color(0xFF4ADE80),
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(6.dp)
                            .size(22.dp)
                            .background(Color.Black.copy(alpha = 0.65f), RoundedCornerShape(11.dp))
                    )
                }
                if (progress != null && progress.isInProgress) {
                    LinearProgressIndicator(
                        progress = { progress.fraction },
                        color = Color(0xFF38BDF8),
                        trackColor = Color.White.copy(alpha = 0.25f),
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .height(3.dp)
                    )
                }
            }
        }
        // Clear of the poster's grown edge
        Spacer(Modifier.height(10.dp))
        Text(
            text = item.title,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
            color = if (focused) Color.White else MaterialTheme.colorScheme.onSurface
        )
        val seriesPartlyWatched = item.type == "SERIES" && progress != null &&
            progress.watchedEpisodes > 0 && !progress.allEpisodesWatched
        Text(
            text = if (seriesPartlyWatched && progress != null) {
                stringResource(R.string.label_episodes_watched, progress.watchedEpisodes, progress.totalEpisodes)
            } else {
                listOfNotNull(item.year?.toString(), mediaTypeLabel(item.type)).joinToString(" · ")
            },
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

/** 16:9 still with progress, title and what is left underneath; grows and gets the frame like a poster. */
@Composable
private fun ContinueWatchingCard(
    cw: ContinueWatchingItemModel,
    subtitle: String,
    onClick: () -> Unit,
    onFocused: () -> Unit = {},
    requestFocusOnAppear: Boolean = false,
    onFocusRestored: () -> Unit = {}
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) FOCUS_SCALE else 1f, label = "cwScale")
    val progressFraction = if (cw.durationMs > 0) {
        (cw.positionMs.toFloat() / cw.durationMs.toFloat()).coerceIn(0f, 1f)
    } else 0f

    Column(modifier = Modifier.width(CW_WIDTH)) {
        Surface(
            onClick = onClick,
            shape = RoundedCornerShape(10.dp),
            color = Color(0xFF1A212C),
            border = if (focused) BorderStroke(FOCUS_FRAME, Color.White) else null,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .restoreFocusOnAppear(requestFocusOnAppear, onFocusRestored)
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                }
                .onFocusChanged {
                    focused = it.isFocused
                    if (it.isFocused) onFocused()
                }
        ) {
            Box(modifier = Modifier.fillMaxSize()) {
                // A landscape backdrop fits this 16:9 card; a portrait poster is only the fallback
                val cwImage = cw.backdropUrl ?: cw.posterUrl
                if (!cwImage.isNullOrBlank()) {
                    AsyncImage(
                        model = rememberArtworkUrl(cwImage, CW_WIDTH),
                        contentDescription = cw.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                if (!cw.isUpNext && progressFraction > 0f) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .padding(8.dp)
                            .fillMaxWidth()
                            .height(3.dp)
                            .background(Color.White.copy(alpha = 0.25f), RoundedCornerShape(2.dp))
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(progressFraction)
                                .background(Color.White, RoundedCornerShape(2.dp))
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(10.dp))
        Text(
            text = cw.title,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
            color = if (focused) Color.White else MaterialTheme.colorScheme.onSurface
        )
        Text(
            text = subtitle,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun mediaTypeLabel(type: String): String = when (type) {
    "MOVIE" -> stringResource(R.string.type_movie)
    "SERIES" -> stringResource(R.string.type_series)
    else -> type
}

/** Asks the server for artwork no wider than the card shows it, so the box decodes fewer pixels. */
@Composable
private fun rememberArtworkUrl(url: String?, width: Dp): String? {
    val widthPx = with(LocalDensity.current) { width.roundToPx() }
    return remember(url, widthPx) { url?.let { withArtworkWidth(it, widthPx) } }
}

internal fun withArtworkWidth(url: String, widthPx: Int): String {
    if (widthPx <= 0 || !url.contains("/api/v1/artwork/")) return url
    return url + (if ('?' in url) "&" else "?") + "w=" + widthPx
}

private fun formatClockTime(ms: Long): String {
    val totalSec = (ms / 1000).coerceAtLeast(0L)
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val sec = totalSec % 60
    return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, sec)
    else String.format(Locale.US, "%d:%02d", m, sec)
}

/** Requests focus once when a card that the user left from (detail screen / player) is shown again. */
@Composable
private fun Modifier.restoreFocusOnAppear(enabled: Boolean, onRestored: () -> Unit): Modifier {
    if (!enabled) return this
    val requester = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        delay(60)
        runCatching { requester.requestFocus() }
        onRestored()
    }
    return this.focusRequester(requester)
}

@Composable
private fun FocusableTabButton(
    selected: Boolean,
    label: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    // Focus shows as colour and a white frame, without growing: buttons sit in rows and
    // lists that would cut a grown edge off
    var focused by remember { mutableStateOf(false) }
    Surface(
        onClick = onClick,
        modifier = modifier.onFocusChanged { focused = it.isFocused },
        shape = RoundedCornerShape(10.dp),
        color = when {
            focused && selected -> Color(0xFF0284C7) // Active tab currently focused
            focused -> Color(0xFF1D4ED8)             // Inactive tab currently focused
            selected -> Color(0xFF1E293B)            // Active tab, focus is elsewhere
            else -> Color(0xFF0F172A).copy(alpha = 0.55f)
        },
        border = BorderStroke(
            width = when {
                focused -> 2.5.dp
                selected -> 1.5.dp
                else -> 1.dp
            },
            color = when {
                focused -> Color.White
                selected -> Color(0xFF38BDF8)
                else -> Color(0xFF334155)
            }
        )
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 9.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(
                text = label,
                color = when {
                    focused -> Color.White
                    selected -> Color(0xFFE0F2FE)
                    else -> Color(0xFF94A3B8)
                },
                fontWeight = if (focused || selected) FontWeight.Bold else FontWeight.Medium,
                style = MaterialTheme.typography.labelLarge
            )
            Spacer(Modifier.height(4.dp))
            Box(
                modifier = Modifier
                    .width(if (selected) 24.dp else 0.dp)
                    .height(3.dp)
                    .background(
                        color = when {
                            selected && focused -> Color.White
                            selected -> Color(0xFF38BDF8)
                            else -> Color.Transparent
                        },
                        shape = RoundedCornerShape(2.dp)
                    )
            )
        }
    }
}

@Composable
private fun FocusableActionButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    containerColor: Color = Color(0xFF0284C7),
    content: @Composable RowScope.() -> Unit
) {
    // No growth, like FocusableTabButton
    var focused by remember { mutableStateOf(false) }
    Button(
        onClick = onClick,
        modifier = modifier.onFocusChanged { focused = it.isFocused },
        border = if (focused) BorderStroke(2.5.dp, Color.White) else null,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (focused) {
                if (containerColor == MaterialTheme.colorScheme.surface || containerColor == MaterialTheme.colorScheme.surfaceVariant) {
                    Color(0xFF1E3A8A)
                } else {
                    containerColor
                }
            } else containerColor,
            contentColor = Color.White
        ),
        content = content
    )
}
