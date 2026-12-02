package com.localmediaserver.tv.ui

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CloudDownload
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.localmediaserver.tv.BuildConfig
import com.localmediaserver.tv.R
import com.localmediaserver.tv.data.*
import com.localmediaserver.tv.updater.AppUpdater
import com.localmediaserver.tv.updater.ReleaseInfo
import com.localmediaserver.tv.updater.UpdateCheckResult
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
    val initialPositionMs: Long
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

        fun refreshLibraryData(client: ServerApiClient, clientId: String?) {
            scope.launch {
                runCatching {
                    movies = client.fetchCatalog("/api/v1/catalog/movies")
                    series = client.fetchCatalog("/api/v1/catalog/series")
                    cartoons = client.fetchCatalog("/api/v1/catalog/cartoons")
                    if (!clientId.isNullOrBlank()) {
                        continueWatching = client.getContinueWatching(clientId)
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
                refreshLibraryData(client, cId)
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

        // Full-screen Media3 Player or Main Shell
        val playbackReq = activePlayback
        val clientIdForPlayback = registeredClientId
        if (playbackReq != null && clientIdForPlayback != null) {
            PlayerScreen(
                api = apiClient,
                clientId = clientIdForPlayback,
                mediaItemId = playbackReq.mediaItemId,
                episodeId = playbackReq.episodeId,
                mediaFile = playbackReq.file,
                title = playbackReq.title,
                initialPositionMs = playbackReq.initialPositionMs,
                onClose = {
                    activePlayback = null
                    refreshLibraryData(apiClient, registeredClientId)
                }
            )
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
                        onBack = { selectedItemId = null },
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
                                            apiClient.fetchCatalog("/api/v1/search?q=${Uri.encode(q)}")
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
                    FocusableActionButton(onClick = { onConnect(urlInput) }) {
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
                    items(continueWatching) { cw ->
                        ContinueWatchingCard(cw = cw, onClick = { onSelectMedia(cw.mediaItemId) })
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
    onBack: () -> Unit,
    onStartPlayback: (ActivePlaybackRequest) -> Unit
) {
    var item by remember { mutableStateOf<MediaItemModel?>(null) }
    var files by remember { mutableStateOf<List<MediaFileModel>>(emptyList()) }
    var seasons by remember { mutableStateOf<List<SeasonModel>>(emptyList()) }
    var selectedSeasonId by remember { mutableStateOf<String?>(null) }
    var episodes by remember { mutableStateOf<List<EpisodeModel>>(emptyList()) }
    var nextEpisode by remember { mutableStateOf<EpisodeModel?>(null) }
    var selectedFileId by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(mediaItemId) {
        runCatching {
            val (loadedItem, loadedFiles, loadedSeasons) = api.getMediaItemDetails(mediaItemId)
            item = loadedItem
            files = loadedFiles.filter { it.availability == "AVAILABLE" }
            selectedFileId = files.firstOrNull()?.id
            seasons = loadedSeasons
            if (loadedSeasons.isNotEmpty()) {
                val firstSeasonId = loadedSeasons.first().id
                selectedSeasonId = firstSeasonId
                episodes = api.getSeasonEpisodes(firstSeasonId, clientId)
                nextEpisode = api.getNextEpisode(mediaItemId, clientId)
            }
        }
    }

    LaunchedEffect(selectedSeasonId) {
        val sId = selectedSeasonId ?: return@LaunchedEffect
        runCatching {
            episodes = api.getSeasonEpisodes(sId, clientId)
        }
    }

    val currentItem = item
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(36.dp)
            .verticalScroll(rememberScrollState())
    ) {
        FocusableActionButton(
            onClick = onBack,
            containerColor = MaterialTheme.colorScheme.surfaceVariant
        ) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.btn_back))
        }

        if (currentItem == null) {
            Box(modifier = Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        } else {
            Spacer(Modifier.height(24.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(28.dp)) {
            Box(
                modifier = Modifier
                    .width(220.dp)
                    .height(320.dp)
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
                Text(
                    text = currentItem.title,
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold
                )
                currentItem.year?.let { y ->
                    Text(
                        text = "$y · ${currentItem.type}",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
                if (currentItem.overview.isNotBlank()) {
                    Spacer(Modifier.height(12.dp))
                    Text(
                        text = currentItem.overview,
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                Spacer(Modifier.height(20.dp))

                // Movie Version Selector & Play button
                if (currentItem.type == "MOVIE" && files.isNotEmpty()) {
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
                        Spacer(Modifier.height(16.dp))
                    }

                    val chosenFile = files.firstOrNull { it.id == selectedFileId } ?: files.first()
                    FocusableActionButton(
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
                val nextEp = nextEpisode
                if (currentItem.type == "SERIES" && nextEp != null && nextEp.files.isNotEmpty()) {
                    val epFile = nextEp.files.firstOrNull { it.availability == "AVAILABLE" }
                    if (epFile != null) {
                        FocusableActionButton(
                            onClick = {
                                onStartPlayback(
                                    ActivePlaybackRequest(
                                        mediaItemId = currentItem.id,
                                        episodeId = nextEp.id,
                                        file = epFile,
                                        title = "${currentItem.title} · S${nextEp.seasonNumber}E${nextEp.episodeNumber}",
                                        initialPositionMs = nextEp.positionMs
                                    )
                                )
                            }
                        ) {
                            Icon(Icons.Default.PlayArrow, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text(
                                "${stringResource(R.string.btn_next_episode)}: S${nextEp.seasonNumber}E${nextEp.episodeNumber}"
                            )
                        }
                    }
                }
            }
        }

        // Series Seasons & Episodes
        if (seasons.isNotEmpty()) {
            Spacer(Modifier.height(28.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(seasons) { s ->
                    FocusableTabButton(
                        selected = selectedSeasonId == s.id,
                        label = stringResource(R.string.label_season_n, s.seasonNumber),
                        onClick = { selectedSeasonId = s.id }
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
            episodes.forEach { ep ->
                val epFile = ep.files.firstOrNull { it.availability == "AVAILABLE" }
                if (epFile != null) {
                    FocusableActionButton(
                        onClick = {
                            onStartPlayback(
                                ActivePlaybackRequest(
                                    mediaItemId = currentItem.id,
                                    episodeId = ep.id,
                                    file = epFile,
                                    title = "${currentItem.title} · S${ep.seasonNumber}E${ep.episodeNumber} ${ep.title}",
                                    initialPositionMs = ep.positionMs
                                )
                            )
                        },
                        containerColor = MaterialTheme.colorScheme.surface,
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(stringResource(R.string.label_episode_n, ep.episodeNumber, ep.title))
                            Text(
                                text = if (ep.positionMs > 0) stringResource(R.string.btn_resume)
                                else stringResource(R.string.btn_play),
                                color = MaterialTheme.colorScheme.primary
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
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            width = if (focused) 3.dp else 1.dp,
            color = if (focused) MaterialTheme.colorScheme.primary else Color(0xFF283548)
        ),
        modifier = Modifier
            .width(180.dp)
            .onFocusChanged { focused = it.isFocused }
            .focusable()
            .clickable(onClick = onClick)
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
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = listOfNotNull(item.year?.toString(), item.type).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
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
    val progressFraction = if (cw.durationMs > 0) {
        (cw.positionMs.toFloat() / cw.durationMs.toFloat()).coerceIn(0f, 1f)
    } else 0f

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            width = if (focused) 3.dp else 1.dp,
            color = if (focused) MaterialTheme.colorScheme.primary else Color(0xFF283548)
        ),
        modifier = Modifier
            .width(260.dp)
            .onFocusChanged { focused = it.isFocused }
            .focusable()
            .clickable(onClick = onClick)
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
                    fontWeight = FontWeight.SemiBold
                )
                val subtitle = if (cw.seasonNumber != null && cw.episodeNumber != null) {
                    "S${cw.seasonNumber}E${cw.episodeNumber} · ${cw.episodeTitle ?: ""}"
                } else {
                    stringResource(R.string.btn_resume)
                }
                Text(
                    text = subtitle,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun FocusableTabButton(
    selected: Boolean,
    label: String,
    onClick: () -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    OutlinedButton(
        onClick = onClick,
        modifier = Modifier
            .onFocusChanged { focused = it.isFocused }
            .focusable(),
        border = BorderStroke(
            width = if (focused || selected) 2.dp else 1.dp,
            color = when {
                focused -> Color(0xFF38BDF8)
                selected -> Color(0xFF818CF8)
                else -> Color(0xFF334155)
            }
        ),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (selected) Color(0xFF1E293B) else Color.Transparent,
            contentColor = Color.White
        )
    ) {
        Text(label)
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
    Button(
        onClick = onClick,
        modifier = modifier
            .onFocusChanged { focused = it.isFocused }
            .focusable(),
        border = if (focused) BorderStroke(2.dp, Color.White) else null,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (focused) containerColor.copy(alpha = 0.9f) else containerColor,
            contentColor = Color.White
        ),
        content = content
    )
}
