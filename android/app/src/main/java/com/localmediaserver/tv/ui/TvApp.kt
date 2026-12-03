package com.localmediaserver.tv.ui

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.localmediaserver.tv.BuildConfig
import com.localmediaserver.tv.R
import com.localmediaserver.tv.data.*
import com.localmediaserver.tv.updater.AppUpdater
import com.localmediaserver.tv.updater.ReleaseInfo
import com.localmediaserver.tv.updater.UpdateCheckResult
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class TvTab(val titleRes: Int) {
    HOME(R.string.nav_home),
    MOVIES(R.string.nav_movies),
    SERIES(R.string.nav_series),
    CARTOONS(R.string.nav_cartoons),
    SEARCH(R.string.nav_search),
    SETTINGS(R.string.nav_settings)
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

        val savedServerUrl by prefs.serverUrlFlow.collectAsState(initial = "")
        val savedFriendlyName by prefs.friendlyNameFlow.collectAsState(initial = "Android TV Box")

        var apiClient by remember { mutableStateOf(ServerApiClient(savedServerUrl)) }
        var installationId by remember { mutableStateOf("") }
        var registeredClientId by remember { mutableStateOf<String?>(null) }
        var connectedServerName by remember { mutableStateOf<String?>(null) }
        var connectionError by remember { mutableStateOf(false) }

        var activeTab by remember { mutableStateOf(TvTab.HOME) }
        var selectedItemId by remember { mutableStateOf<String?>(null) }
        var activePlayback by remember { mutableStateOf<ActivePlaybackRequest?>(null) }
        var progressVersion by remember { mutableIntStateOf(0) }

        // Library state
        var continueWatching by remember { mutableStateOf<List<ContinueWatchingItemModel>>(emptyList()) }
        var movies by remember { mutableStateOf<List<MediaItemModel>>(emptyList()) }
        var series by remember { mutableStateOf<List<MediaItemModel>>(emptyList()) }
        var cartoons by remember { mutableStateOf<List<MediaItemModel>>(emptyList()) }
        var searchQuery by remember { mutableStateOf("") }
        var searchResults by remember { mutableStateOf<List<MediaItemModel>>(emptyList()) }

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
                runCatching {
                    movies = client.fetchCatalog("/api/v1/catalog/movies", lang)
                    series = client.fetchCatalog("/api/v1/catalog/series", lang)
                    cartoons = client.fetchCatalog("/api/v1/catalog/cartoons", lang)
                    if (!clientId.isNullOrBlank()) {
                        continueWatching = client.getContinueWatching(clientId, lang)
                    }
                }
            }
        }

        suspend fun connectToServer(url: String, friendlyName: String): Boolean {
            val clean = url.trim().trimEnd('/')
            if (clean.isBlank()) return false
            val client = ServerApiClient(clean)
            return runCatching {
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
        }

        LaunchedEffect(Unit) {
            installationId = prefs.getOrCreateInstallationId()
            // Silent check for GitHub Releases APK update on app launch
            updateResult = AppUpdater.checkForUpdates()
        }

        LaunchedEffect(savedServerUrl) {
            if (savedServerUrl.isNotBlank() && connectedServerName == null) {
                connectToServer(savedServerUrl, savedFriendlyName)
            }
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
                                    apiClient.getNextEpisode(playbackReq.mediaItemId, clientIdForPlayback)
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
                if (connectedServerName == null && activeTab != TvTab.SETTINGS) {
                    // If not connected yet and not explicitly in Settings, show Server Connection setup
                    ServerConnectionScreen(
                        initialUrl = savedServerUrl,
                        hasError = connectionError,
                        updateAvailable = (updateResult as? UpdateCheckResult.UpdateAvailable)?.release,
                        onConnect = { url ->
                            scope.launch {
                                connectToServer(url, savedFriendlyName)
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
                        onStartPlayback = { req -> activePlayback = req }
                    )
                } else {
                    BackHandler(enabled = activeTab != TvTab.HOME) {
                        activeTab = TvTab.HOME
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 36.dp, vertical = 24.dp)
                    ) {
                // Top Bar with Navigation Tabs + Update Notification Pill
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column {
                        Text(
                            text = stringResource(R.string.app_name),
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                        connectedServerName?.let { name ->
                            Text(
                                text = stringResource(R.string.server_connected, name),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        val availRelease = (updateResult as? UpdateCheckResult.UpdateAvailable)?.release
                        if (availRelease != null && activeTab != TvTab.SETTINGS) {
                            FocusableActionButton(
                                onClick = { activeTab = TvTab.SETTINGS },
                                containerColor = Color(0xFF065F46)
                            ) {
                                Icon(Icons.Default.SystemUpdate, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(stringResource(R.string.update_available_banner, availRelease.versionName))
                            }
                        }

                        TvTab.entries.forEach { tab ->
                            val isSelected = activeTab == tab
                            FocusableTabButton(
                                selected = isSelected,
                                label = stringResource(tab.titleRes),
                                onClick = { activeTab = tab }
                            )
                        }
                    }
                }

                Spacer(Modifier.height(24.dp))

                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    when (activeTab) {
                        TvTab.HOME -> HomeTabContent(
                            continueWatching = continueWatching,
                            recentCatalog = (movies + series + cartoons).distinctBy { it.id },
                            onSelectMedia = { selectedItemId = it },
                            onStartPlayback = { req -> activePlayback = req },
                            onRefresh = { refreshLibraryData(apiClient, registeredClientId) }
                        )
                        TvTab.MOVIES -> CatalogGridContent(
                            items = movies,
                            onSelectMedia = { selectedItemId = it }
                        )
                        TvTab.SERIES -> CatalogGridContent(
                            items = series,
                            onSelectMedia = { selectedItemId = it }
                        )
                        TvTab.CARTOONS -> CatalogGridContent(
                            items = cartoons,
                            onSelectMedia = { selectedItemId = it }
                        )
                        TvTab.SEARCH -> SearchTabContent(
                            query = searchQuery,
                            results = searchResults,
                            onQueryChange = { q ->
                                searchQuery = q
                                scope.launch {
                                    searchResults = if (q.isBlank()) {
                                        emptyList()
                                    } else {
                                        runCatching {
                                            apiClient.fetchCatalog("/api/v1/search?q=${Uri.encode(q)}", currentLocale)
                                        }.getOrDefault(emptyList())
                                    }
                                }
                            },
                            onSelectMedia = { selectedItemId = it }
                        )
                        TvTab.SETTINGS -> SettingsTabContent(
                            currentLocale = currentLocale,
                            onChangeLocale = onChangeLocale,
                            serverUrl = savedServerUrl,
                            friendlyName = savedFriendlyName,
                            api = apiClient,
                            isConnected = connectedServerName != null,
                            onSaveServerAndDevice = { newUrl, newName ->
                                scope.launch {
                                    prefs.saveFriendlyName(newName)
                                    connectToServer(newUrl, newName)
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
                                            updateStatusError = err.message ?: "Failed to launch installer"
                                        }
                                    }.onFailure { err ->
                                        updateStatusError = err.message ?: "Download failed"
                                    }
                                }
                            }
                        )
                    }
                }
            }
                }
            }
        }
    }
}

@Composable
private fun ServerConnectionScreen(
    initialUrl: String,
    hasError: Boolean,
    updateAvailable: ReleaseInfo?,
    onConnect: (String) -> Unit,
    onOpenSettings: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var urlInput by remember(initialUrl) { mutableStateOf(initialUrl.ifBlank { "http://192.168.1.100:3000" }) }
    var discovering by remember { mutableStateOf(false) }
    var discovered by remember { mutableStateOf<List<DiscoveredServer>>(emptyList()) }
    val connectFocusRequester = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        delay(50)
        runCatching { connectFocusRequester.requestFocus() }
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

                Spacer(Modifier.height(20.dp))
                OutlinedTextField(
                    value = urlInput,
                    onValueChange = { urlInput = it },
                    label = { Text(stringResource(R.string.server_url_label)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (hasError) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = stringResource(R.string.server_unreachable),
                        color = Color(0xFFF87171),
                        style = MaterialTheme.typography.bodyMedium
                    )
                }

                Spacer(Modifier.height(20.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    FocusableActionButton(
                        onClick = { onConnect(urlInput) },
                        modifier = Modifier.focusRequester(connectFocusRequester)
                    ) {
                        Text(stringResource(R.string.server_connect_btn))
                    }
                    FocusableActionButton(
                        onClick = {
                            if (!discovering) {
                                scope.launch {
                                    discovering = true
                                    discovered = LanDiscovery.discoverServers(context)
                                    discovering = false
                                }
                            }
                        },
                        containerColor = MaterialTheme.colorScheme.surfaceVariant
                    ) {
                        Text(
                            if (discovering) stringResource(R.string.server_discovering)
                            else stringResource(R.string.server_discover_btn)
                        )
                    }
                }

                if (discovered.isNotEmpty()) {
                    Spacer(Modifier.height(20.dp))
                    discovered.forEach { srv ->
                        FocusableActionButton(
                            onClick = {
                                urlInput = srv.baseUrl
                                onConnect(srv.baseUrl)
                            },
                            containerColor = Color(0xFF0F172A),
                            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)
                        ) {
                            Text("${srv.serverName} — ${srv.baseUrl}")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeTabContent(
    continueWatching: List<ContinueWatchingItemModel>,
    recentCatalog: List<MediaItemModel>,
    onSelectMedia: (String) -> Unit,
    onStartPlayback: (ActivePlaybackRequest) -> Unit,
    onRefresh: () -> Unit
) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(24.dp)) {
        if (continueWatching.isNotEmpty()) {
            item {
                Text(
                    text = stringResource(R.string.section_continue_watching),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold
                )
                Spacer(Modifier.height(12.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    items(continueWatching, key = { "${it.mediaItemId}:${it.episodeId ?: ""}" }) { cw ->
                        ContinueWatchingCard(
                            cw = cw,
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
                                        )
                                    )
                                } else {
                                    onSelectMedia(cw.mediaItemId)
                                }
                            }
                        )
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = stringResource(R.string.section_catalog),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold
                )
                FocusableActionButton(
                    onClick = onRefresh,
                    containerColor = MaterialTheme.colorScheme.surfaceVariant
                ) {
                    Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                }
            }
        }

        if (recentCatalog.isEmpty()) {
            item {
                Text(
                    text = stringResource(R.string.empty_catalog),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodyLarge
                )
            }
        } else {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    items(recentCatalog) { item ->
                        MediaPosterCard(item = item, onClick = { onSelectMedia(item.id) })
                    }
                }
            }
        }
    }
}

@Composable
private fun CatalogGridContent(
    items: List<MediaItemModel>,
    onSelectMedia: (String) -> Unit
) {
    if (items.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(
                text = stringResource(R.string.empty_catalog),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodyLarge
            )
        }
        return
    }

    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = 180.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp)
    ) {
        items(items) { item ->
            MediaPosterCard(item = item, onClick = { onSelectMedia(item.id) })
        }
    }
}

@Composable
private fun SearchTabContent(
    query: String,
    results: List<MediaItemModel>,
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
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(20.dp))
        CatalogGridContent(items = results, onSelectMedia = onSelectMedia)
    }
}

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
            runCatching { api.getSeasonEpisodes(targetSeasonId, clientId) }
                .onSuccess { episodes = it }
        }
        runCatching { api.getNextEpisode(mediaItemId, clientId) }
            .onSuccess { nextEpisode = it }
    }

    LaunchedEffect(mediaItemId, currentLocale) {
        detailsReady = false
        runCatching {
            val details = api.getMediaItemDetails(mediaItemId, currentLocale)
            val availFiles = details.files.filter { it.availability == "AVAILABLE" }
            var loadedSeasonId: String? = null
            var loadedEpisodes: List<EpisodeModel> = emptyList()
            var loadedNextEpisode: EpisodeModel? = null
            if (details.seasons.isNotEmpty()) {
                loadedNextEpisode = api.getNextEpisode(mediaItemId, clientId)
                val targetSeason = loadedNextEpisode?.let { next ->
                    details.seasons.firstOrNull { it.seasonNumber == next.seasonNumber }
                } ?: details.seasons.first()
                loadedSeasonId = targetSeason.id
                loadedEpisodes = api.getSeasonEpisodes(loadedSeasonId, clientId)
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

    LaunchedEffect(progressVersion) {
        if (detailsReady && seasons.isNotEmpty()) {
            reloadSeriesProgress(selectedSeasonId)
        }
    }

    LaunchedEffect(selectedSeasonId) {
        val sId = selectedSeasonId ?: return@LaunchedEffect
        if (sId == initialSeasonIdLoaded) {
            initialSeasonIdLoaded = null
            return@LaunchedEffect
        }
        runCatching {
            episodes = api.getSeasonEpisodes(sId, clientId)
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

    val hasMoviePlayButton = currentItem.type == "MOVIE" && files.isNotEmpty()
    val nextEp = nextEpisode
    val hasSeriesNextEpButton = currentItem.type == "SERIES" && nextEp != null && nextEp.files.isNotEmpty()
    val firstPlayableEpId = episodes.firstOrNull { ep -> ep.files.any { it.availability == "AVAILABLE" } }?.id
    val isSeriesLayout = seasons.isNotEmpty()
    val episodesListState = rememberLazyListState()

    LaunchedEffect(selectedSeasonId) {
        if (episodes.isNotEmpty()) {
            runCatching { episodesListState.scrollToItem(0) }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 32.dp, vertical = 18.dp)
    ) {
        // Pinned Top Section: Hero Poster, Metadata, Primary CTA & Back button
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(24.dp),
            verticalAlignment = Alignment.Top
        ) {
            Box(
                modifier = Modifier
                    .width(if (isSeriesLayout) 112.dp else 170.dp)
                    .height(if (isSeriesLayout) 158.dp else 240.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(MaterialTheme.colorScheme.surface)
            ) {
                if (!currentItem.posterUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = currentItem.posterUrl,
                        contentDescription = currentItem.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
            }

            Column(modifier = Modifier.weight(1f)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                        Text(
                            text = currentItem.title,
                            style = if (isSeriesLayout) MaterialTheme.typography.headlineSmall else MaterialTheme.typography.headlineMedium,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        currentItem.year?.let { y ->
                            Text(
                                text = "$y · ${currentItem.type}",
                                style = MaterialTheme.typography.titleSmall,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                    }

                    FocusableActionButton(
                        onClick = onBack,
                        containerColor = MaterialTheme.colorScheme.surfaceVariant,
                        modifier = Modifier.focusProperties { canFocus = initialFocusAssigned }
                    ) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(stringResource(R.string.btn_back))
                    }
                }

                if (currentItem.overview.isNotBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = currentItem.overview,
                        style = if (isSeriesLayout) MaterialTheme.typography.bodyMedium else MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = if (isSeriesLayout) 2 else 4,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Spacer(Modifier.height(if (isSeriesLayout) 10.dp else 14.dp))

                // Movie Version Selector & Play button
                if (hasMoviePlayButton) {
                    if (files.size > 1) {
                        Text(
                            text = stringResource(R.string.label_version),
                            style = MaterialTheme.typography.labelLarge
                        )
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            files.forEach { f ->
                                val isOpt = f.fileKind == "OPTIMIZED"
                                FocusableTabButton(
                                    selected = selectedFileId == f.id,
                                    label = if (isOpt) stringResource(R.string.label_optimized)
                                    else stringResource(R.string.label_original),
                                    onClick = { selectedFileId = f.id }
                                )
                            }
                        }
                        Spacer(Modifier.height(14.dp))
                    }

                    val chosenFile = files.firstOrNull { it.id == selectedFileId } ?: files.first()
                    FocusableActionButton(
                        modifier = Modifier.focusRequester(primaryActionFocusRequester),
                        onClick = {
                            onStartPlayback(
                                ActivePlaybackRequest(
                                    mediaItemId = currentItem.id,
                                    episodeId = null,
                                    file = chosenFile,
                                    title = currentItem.title,
                                    initialPositionMs = 0L
                                )
                            )
                        }
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text(stringResource(R.string.btn_play))
                    }
                }

                // Series Next Episode Action
                if (hasSeriesNextEpButton && nextEp != null) {
                    val epFile = nextEp.files.firstOrNull { it.availability == "AVAILABLE" }
                    if (epFile != null) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            FocusableActionButton(
                                modifier = Modifier.focusRequester(primaryActionFocusRequester),
                                onClick = {
                                    onStartPlayback(
                                        ActivePlaybackRequest(
                                            mediaItemId = currentItem.id,
                                            episodeId = nextEp.id,
                                            file = epFile,
                                            title = "${currentItem.title} · S${nextEp.seasonNumber}E${nextEp.episodeNumber} ${nextEp.title}".trim(),
                                            initialPositionMs = if (nextEp.isCompleted) 0L else nextEp.positionMs,
                                            seriesTitle = currentItem.title
                                        )
                                    )
                                }
                            ) {
                                Icon(Icons.Default.PlayArrow, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    if (nextEp.positionMs > 0 && !nextEp.isCompleted) {
                                        "${stringResource(R.string.btn_resume)}: S${nextEp.seasonNumber}E${nextEp.episodeNumber}"
                                    } else {
                                        "${stringResource(R.string.btn_next_episode)}: S${nextEp.seasonNumber}E${nextEp.episodeNumber}"
                                    }
                                )
                            }

                            if (clientId != null) {
                                FocusableActionButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching {
                                                api.markWatched(clientId, currentItem.id, nextEp.id, true)
                                            }
                                            reloadSeriesProgress(selectedSeasonId)
                                            onProgressChanged()
                                        }
                                    },
                                    containerColor = MaterialTheme.colorScheme.surfaceVariant
                                ) {
                                    Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text(stringResource(R.string.btn_mark_watched))
                                }
                            }
                        }
                    }
                }
            }
        }

        // Middle Section: Seasons & Independently Scrollable Episodes List with visible scrollbar
        if (isSeriesLayout) {
            Spacer(Modifier.height(12.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                itemsIndexed(seasons) { idx, s ->
                    val attachSeasonFocus = !hasMoviePlayButton &&
                        !hasSeriesNextEpButton &&
                        firstPlayableEpId == null &&
                        idx == 0
                    FocusableTabButton(
                        selected = selectedSeasonId == s.id,
                        label = stringResource(R.string.label_season_n, s.seasonNumber),
                        modifier = if (attachSeasonFocus) Modifier.focusRequester(primaryActionFocusRequester) else Modifier,
                        onClick = { selectedSeasonId = s.id }
                    )
                }
            }
            Spacer(Modifier.height(10.dp))
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                val playableEpisodes = remember(episodes) {
                    episodes.mapNotNull { ep ->
                        val epFile = ep.files.firstOrNull { it.availability == "AVAILABLE" } ?: return@mapNotNull null
                        ep to epFile
                    }
                }
                LazyColumn(
                    state = episodesListState,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(end = 16.dp)
                ) {
                    items(playableEpisodes, key = { it.first.id }) { (ep, epFile) ->
                        val attachEpFocus = !hasMoviePlayButton &&
                            !hasSeriesNextEpButton &&
                            ep.id == firstPlayableEpId
                        val epPct = epFile.durationSeconds
                            ?.takeIf { it > 0 && ep.positionMs > 0 && !ep.isCompleted }
                            ?.let { durSec -> ((ep.positionMs / (durSec * 1000.0)) * 100).toInt().coerceIn(1, 99) }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            FocusableActionButton(
                                onClick = {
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
                                },
                                containerColor = MaterialTheme.colorScheme.surface,
                                modifier = Modifier
                                    .weight(1f)
                                    .then(if (attachEpFocus) Modifier.focusRequester(primaryActionFocusRequester) else Modifier)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = stringResource(R.string.label_episode_n, ep.episodeNumber, ep.title),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                    Spacer(Modifier.width(12.dp))
                                    Text(
                                        text = when {
                                            ep.isCompleted -> "✓ ${stringResource(R.string.btn_watched)}"
                                            ep.positionMs > 0 && epPct != null -> "${stringResource(R.string.btn_resume)} · $epPct%"
                                            ep.positionMs > 0 -> stringResource(R.string.btn_resume)
                                            else -> stringResource(R.string.btn_play)
                                        },
                                        color = if (ep.isCompleted) Color(0xFF4ADE80) else MaterialTheme.colorScheme.primary,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }

                            if (clientId != null) {
                                FocusableActionButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching {
                                                api.markWatched(clientId, currentItem.id, ep.id, !ep.isCompleted)
                                            }
                                            reloadSeriesProgress(selectedSeasonId)
                                            onProgressChanged()
                                        }
                                    },
                                    containerColor = if (ep.isCompleted) Color(0xFF065F46) else MaterialTheme.colorScheme.surfaceVariant
                                ) {
                                    Icon(
                                        imageVector = if (ep.isCompleted) Icons.Default.CheckCircle else Icons.Default.Check,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(Modifier.width(6.dp))
                                    Text(
                                        text = if (ep.isCompleted) stringResource(R.string.btn_watched)
                                        else stringResource(R.string.btn_mark_watched)
                                    )
                                }
                            }
                        }
                    }
                }

                VerticalLazyScrollbar(
                    listState = episodesListState,
                    modifier = Modifier.align(Alignment.CenterEnd)
                )
            }
        } else {
            Spacer(Modifier.weight(1f))
        }

        // Pinned Bottom Section: Compact Cast Row (localized name + photo only)
        if (cast.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            Text(
                text = stringResource(R.string.label_cast),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold
            )
            Spacer(Modifier.height(8.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                items(cast, key = { it.id }) { actor ->
                    CastMemberTile(actor = actor, compact = isSeriesLayout)
                }
            }
        }
    }
}

@Composable
private fun VerticalLazyScrollbar(
    listState: LazyListState,
    modifier: Modifier = Modifier
) {
    val layoutInfo = listState.layoutInfo
    val totalItems = layoutInfo.totalItemsCount
    val visibleItems = layoutInfo.visibleItemsInfo
    if (totalItems == 0 || visibleItems.isEmpty()) return
    val canScroll = listState.canScrollForward || listState.canScrollBackward
    if (!canScroll) return

    val firstIndex = visibleItems.first().index.toFloat()
    val firstFraction = if (visibleItems.first().size > 0) {
        (-visibleItems.first().offset).coerceAtLeast(0).toFloat() / visibleItems.first().size.toFloat()
    } else 0f
    val viewportHeight = (layoutInfo.viewportEndOffset - layoutInfo.viewportStartOffset).coerceAtLeast(1)
    val avgItemSize = visibleItems.sumOf { it.size }.toFloat() / visibleItems.size.coerceAtLeast(1)
    val visibleCountFraction = if (avgItemSize > 0f) (viewportHeight / avgItemSize) else visibleItems.size.toFloat()

    val thumbFraction = (visibleCountFraction / totalItems.toFloat()).coerceIn(0.15f, 1f)
    val maxStart = (totalItems.toFloat() - visibleCountFraction).coerceAtLeast(0.01f)
    val scrollProgress = ((firstIndex + firstFraction) / maxStart).coerceIn(0f, 1f)

    BoxWithConstraints(
        modifier = modifier
            .width(6.dp)
            .fillMaxHeight()
            .background(Color(0xFF1E293B), RoundedCornerShape(3.dp))
    ) {
        val trackHeight = maxHeight
        val thumbHeight = (trackHeight * thumbFraction).coerceAtLeast(24.dp)
        val availableTravel = (trackHeight - thumbHeight).coerceAtLeast(0.dp)
        Box(
            modifier = Modifier
                .padding(top = availableTravel * scrollProgress)
                .width(6.dp)
                .height(thumbHeight)
                .background(Color(0xFF38BDF8), RoundedCornerShape(3.dp))
        )
    }
}

@Composable
private fun CastMemberTile(
    actor: CastMemberModel,
    compact: Boolean = false
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.04f else 1f, label = "castScale")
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
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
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
                        model = actor.profileUrl,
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
                        } else if (isDownloadingApk) {
                            LinearProgressIndicator(
                                progress = { downloadProgress / 100f },
                                modifier = Modifier.fillMaxWidth().height(8.dp)
                            )
                            Spacer(Modifier.height(8.dp))
                            Text(
                                text = stringResource(R.string.update_downloading, downloadProgress),
                                style = MaterialTheme.typography.bodyMedium
                            )
                        } else {
                            FocusableActionButton(
                                onClick = { onDownloadAndInstall(release) },
                                containerColor = Color(0xFF065F46)
                            ) {
                                Icon(Icons.Default.CloudDownload, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(stringResource(R.string.update_download_install_btn))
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
                FocusableActionButton(onClick = { onSaveServerAndDevice(urlInput, nameInput) }) {
                    Text(stringResource(R.string.server_connect_btn))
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

@Composable
private fun MediaPosterCard(
    item: MediaItemModel,
    onClick: () -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.04f else 1f, label = "posterScale")
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = if (focused) Color(0xFF1E293B) else MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            width = if (focused) 3.dp else 1.dp,
            color = if (focused) Color.White else Color(0xFF283548)
        ),
        shadowElevation = if (focused) 12.dp else 0.dp,
        modifier = Modifier
            .width(180.dp)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .onFocusChanged { focused = it.isFocused }
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(250.dp)
                    .background(Color(0xFF0F172A))
            ) {
                if (!item.posterUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = item.posterUrl,
                        contentDescription = item.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
            }
            Column(modifier = Modifier.padding(12.dp)) {
                Text(
                    text = item.title,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = if (focused) Color.White else MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = listOfNotNull(item.year?.toString(), item.type).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (focused) Color(0xFFBAE6FD) else MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun ContinueWatchingCard(
    cw: ContinueWatchingItemModel,
    onClick: () -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.04f else 1f, label = "cwScale")
    val progressFraction = if (cw.durationMs > 0) {
        (cw.positionMs.toFloat() / cw.durationMs.toFloat()).coerceIn(0f, 1f)
    } else 0f

    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = if (focused) Color(0xFF1E293B) else MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            width = if (focused) 3.dp else 1.dp,
            color = if (focused) Color.White else Color(0xFF283548)
        ),
        shadowElevation = if (focused) 12.dp else 0.dp,
        modifier = Modifier
            .width(260.dp)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .onFocusChanged { focused = it.isFocused }
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(146.dp)
                    .background(Color(0xFF0F172A))
            ) {
                if (!cw.posterUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = cw.posterUrl,
                        contentDescription = cw.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
            }
            LinearProgressIndicator(
                progress = { progressFraction },
                modifier = Modifier.fillMaxWidth().height(4.dp)
            )
            Column(modifier = Modifier.padding(12.dp)) {
                Text(
                    text = cw.title,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = if (focused) Color.White else MaterialTheme.colorScheme.onSurface
                )
                val actionLabel = if (cw.isUpNext) {
                    stringResource(R.string.btn_continue)
                } else {
                    stringResource(R.string.btn_resume)
                }
                val subtitle = if (cw.seasonNumber != null && cw.episodeNumber != null) {
                    "$actionLabel · S${cw.seasonNumber}E${cw.episodeNumber} ${cw.episodeTitle ?: ""}".trim()
                } else {
                    actionLabel
                }
                Text(
                    text = subtitle,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.Medium,
                    color = if (focused) Color(0xFFBAE6FD) else MaterialTheme.colorScheme.primary
                )
            }
        }
    }
}

@Composable
private fun FocusableTabButton(
    selected: Boolean,
    label: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.06f else 1f, label = "tabScale")
    Surface(
        onClick = onClick,
        modifier = modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .onFocusChanged { focused = it.isFocused },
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
        ),
        shadowElevation = if (focused) 10.dp else 0.dp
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
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.03f else 1f, label = "actionScale")
    Button(
        onClick = onClick,
        modifier = modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .onFocusChanged { focused = it.isFocused },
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
