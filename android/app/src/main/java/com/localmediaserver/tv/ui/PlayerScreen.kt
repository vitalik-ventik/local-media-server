package com.localmediaserver.tv.ui

import android.net.Uri
import android.view.KeyEvent
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ClosedCaption
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import com.localmediaserver.tv.R
import com.localmediaserver.tv.data.MediaFileModel
import com.localmediaserver.tv.data.PlaybackSessionModel
import com.localmediaserver.tv.data.ServerApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale

private const val SEEK_STEP_MS = 10_000L
private const val OSD_HIDE_TIMEOUT_MS = 5_000L

@OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    api: ServerApiClient,
    clientId: String,
    mediaItemId: String,
    episodeId: String?,
    mediaFile: MediaFileModel,
    title: String,
    initialPositionMs: Long,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var session by remember { mutableStateOf<PlaybackSessionModel?>(null) }
    var isSwitching by remember { mutableStateOf(true) }
    var isPlaying by remember { mutableStateOf(true) }
    var hasError by remember { mutableStateOf(false) }
    var errorDetail by remember { mutableStateOf<String?>(null) }
    var showOverlay by remember { mutableStateOf(true) }
    var interactionNonce by remember { mutableIntStateOf(0) }
    var activePanel by remember { mutableStateOf<String?>(null) } // "MODE" | "AUDIO" | "SUB"
    var focusedRow by remember { mutableIntStateOf(1) } // 1 = Play/Pause + Tracker Row, 2 = Config Row
    var currentPosMs by remember { mutableLongStateOf(initialPositionMs) }
    var durationMs by remember { mutableLongStateOf(((mediaFile.durationSeconds ?: 0.0) * 1000).toLong()) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubPosMs by remember { mutableLongStateOf(0L) }

    val rootFocusRequester = remember { FocusRequester() }
    val playPauseFocusRequester = remember { FocusRequester() }
    val modeButtonFocusRequester = remember { FocusRequester() }

    val exoPlayer = remember {
        ExoPlayer.Builder(context).build()
    }

    fun bumpOverlayTimer() {
        showOverlay = true
        interactionNonce++
    }

    fun seekBy(deltaMs: Long) {
        val basePos = if (exoPlayer.currentPosition >= 0) exoPlayer.currentPosition else currentPosMs
        val maxDur = exoPlayer.duration.takeIf { it > 0 } ?: durationMs.takeIf { it > 0 } ?: Long.MAX_VALUE
        val target = (basePos + deltaMs).coerceIn(0L, maxDur)
        exoPlayer.seekTo(target)
        currentPosMs = target
        bumpOverlayTimer()
    }

    fun togglePlayPause() {
        if (exoPlayer.isPlaying) {
            exoPlayer.pause()
        } else {
            exoPlayer.play()
        }
        bumpOverlayTimer()
    }

    fun applyMediaSource(s: PlaybackSessionModel) {
        val subConfigs = if (s.protocol != "HLS") {
            mediaFile.sidecars.mapNotNull { sc ->
                val url = api.absoluteUrl("/api/v1/subtitles/${sc.id}") ?: return@mapNotNull null
                val mime = when {
                    sc.fileName.endsWith(".vtt", true) -> MimeTypes.TEXT_VTT
                    sc.fileName.endsWith(".ass", true) || sc.fileName.endsWith(".ssa", true) -> MimeTypes.TEXT_SSA
                    else -> MimeTypes.APPLICATION_SUBRIP
                }
                MediaItem.SubtitleConfiguration.Builder(Uri.parse(url))
                    .setMimeType(mime)
                    .setLanguage(sc.language)
                    .setLabel(sc.fileName)
                    .setSelectionFlags(
                        if (s.selectedSubtitleRef == "sidecar:${sc.id}") C.SELECTION_FLAG_DEFAULT else 0
                    )
                    .build()
            }
        } else {
            emptyList()
        }

        val builder = MediaItem.Builder()
            .setUri(s.playbackUrl)
            .setSubtitleConfigurations(subConfigs)

        if (s.protocol == "HLS") {
            builder.setMimeType(MimeTypes.APPLICATION_M3U8)
        }

        exoPlayer.setMediaItem(builder.build())
        exoPlayer.prepare()
        if (s.positionMs > 0 && s.protocol != "HLS") {
            exoPlayer.seekTo(s.positionMs)
        }
        exoPlayer.playWhenReady = true
    }

    fun switchModeOrTrack(
        requestedMode: String,
        audioIdx: Int?,
        subRef: String?
    ) {
        val curSession = session ?: return
        val resumePos = if (exoPlayer.currentPosition > 0) exoPlayer.currentPosition else currentPosMs
        scope.launch {
            isSwitching = true
            hasError = false
            errorDetail = null
            runCatching {
                api.switchPlaybackMode(
                    sessionId = curSession.sessionId,
                    requestedMode = requestedMode,
                    currentPositionMs = resumePos,
                    audioIdx = audioIdx,
                    subRef = subRef
                )
            }.onSuccess { updated ->
                session = updated
                applyMediaSource(updated)
                isSwitching = false
                activePanel = null
                bumpOverlayTimer()
            }.onFailure { err ->
                isSwitching = false
                hasError = true
                errorDetail = err.message
            }
        }
    }

    LaunchedEffect(mediaFile.id) {
        isSwitching = true
        hasError = false
        runCatching {
            api.startPlaybackSession(
                clientId = clientId,
                mediaFileId = mediaFile.id,
                mode = "AUTO",
                startPositionMs = initialPositionMs
            )
        }.onSuccess { created ->
            session = created
            applyMediaSource(created)
            isSwitching = false
            bumpOverlayTimer()
        }.onFailure { err ->
            isSwitching = false
            hasError = true
            errorDetail = err.message
        }
    }

    // Auto-hide OSD overlay after inactivity timeout while playing
    LaunchedEffect(showOverlay, isPlaying, activePanel, hasError, isSwitching, interactionNonce) {
        if (showOverlay && isPlaying && activePanel == null && !hasError && !isSwitching) {
            delay(OSD_HIDE_TIMEOUT_MS)
            showOverlay = false
        }
    }

    // Manage focus deterministically when OSD opens/closes
    LaunchedEffect(showOverlay, hasError, activePanel) {
        if (!hasError && activePanel == null) {
            if (showOverlay) {
                focusedRow = 1
                runCatching { playPauseFocusRequester.requestFocus() }
            } else {
                runCatching { rootFocusRequester.requestFocus() }
            }
        }
    }

    DisposableEffect(exoPlayer) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
                if (!playing) {
                    showOverlay = true
                } else {
                    interactionNonce++
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                hasError = true
                errorDetail = error.localizedMessage
                showOverlay = true
            }
        }
        exoPlayer.addListener(listener)
        onDispose {
            val lastPos = exoPlayer.currentPosition.coerceAtLeast(currentPosMs)
            val totalDur = exoPlayer.duration.coerceAtLeast(durationMs)
            val activeSessionId = session?.sessionId
            exoPlayer.removeListener(listener)
            exoPlayer.release()
            CoroutineScope(Dispatchers.IO).launch {
                runCatching {
                    api.saveProgress(clientId, mediaItemId, episodeId, lastPos, totalDur)
                }
                if (activeSessionId != null) {
                    api.closeSession(activeSessionId)
                }
            }
        }
    }

    // Smooth timeline tracker updates + periodic server progress sync
    LaunchedEffect(exoPlayer, session) {
        var lastServerSyncAt = 0L
        while (true) {
            delay(500)
            val pos = exoPlayer.currentPosition
            val dur = exoPlayer.duration
            if (pos >= 0 && !isScrubbing) currentPosMs = pos
            if (dur > 0) durationMs = dur
            val now = System.currentTimeMillis()
            if (exoPlayer.isPlaying && pos > 0 && now - lastServerSyncAt >= 10_000L) {
                lastServerSyncAt = now
                runCatching {
                    api.saveProgress(clientId, mediaItemId, episodeId, pos, dur.coerceAtLeast(0L))
                }
            }
        }
    }

    BackHandler {
        when {
            activePanel != null -> {
                activePanel = null
                bumpOverlayTimer()
            }
            showOverlay -> {
                showOverlay = false
            }
            else -> {
                onClose()
            }
        }
    }

    val audioStreams = remember(mediaFile) {
        mediaFile.streams.filter { it.streamType.equals("AUDIO", ignoreCase = true) }
    }
    val embeddedSubs = remember(mediaFile) {
        mediaFile.streams.filter { it.streamType.equals("SUBTITLE", ignoreCase = true) }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusRequester(rootFocusRequester)
            .focusable()
            .onPreviewKeyEvent { keyEvent ->
                if (keyEvent.type != KeyEventType.KeyDown) {
                    return@onPreviewKeyEvent false
                }
                val code = keyEvent.nativeKeyEvent.keyCode

                // Global USB keyboard & remote media transport keys
                when (code) {
                    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                    KeyEvent.KEYCODE_SPACE,
                    KeyEvent.KEYCODE_P -> {
                        togglePlayPause()
                        return@onPreviewKeyEvent true
                    }
                    KeyEvent.KEYCODE_MEDIA_PLAY -> {
                        exoPlayer.play()
                        bumpOverlayTimer()
                        return@onPreviewKeyEvent true
                    }
                    KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                        exoPlayer.pause()
                        bumpOverlayTimer()
                        return@onPreviewKeyEvent true
                    }
                    KeyEvent.KEYCODE_MEDIA_REWIND,
                    KeyEvent.KEYCODE_MEDIA_STEP_BACKWARD -> {
                        seekBy(-SEEK_STEP_MS)
                        return@onPreviewKeyEvent true
                    }
                    KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
                    KeyEvent.KEYCODE_MEDIA_STEP_FORWARD -> {
                        seekBy(SEEK_STEP_MS)
                        return@onPreviewKeyEvent true
                    }
                    KeyEvent.KEYCODE_ESCAPE -> {
                        when {
                            activePanel != null -> {
                                activePanel = null
                                bumpOverlayTimer()
                            }
                            showOverlay -> {
                                showOverlay = false
                            }
                            else -> onClose()
                        }
                        return@onPreviewKeyEvent true
                    }
                }

                if (hasError) return@onPreviewKeyEvent false

                // If overlay is hidden, D-pad keys display the controls (Left/Right also seek)
                if (!showOverlay) {
                    when (code) {
                        KeyEvent.KEYCODE_DPAD_UP,
                        KeyEvent.KEYCODE_DPAD_DOWN,
                        KeyEvent.KEYCODE_DPAD_CENTER,
                        KeyEvent.KEYCODE_ENTER,
                        KeyEvent.KEYCODE_MENU -> {
                            focusedRow = 1
                            bumpOverlayTimer()
                            return@onPreviewKeyEvent true
                        }
                        KeyEvent.KEYCODE_DPAD_LEFT -> {
                            focusedRow = 1
                            seekBy(-SEEK_STEP_MS)
                            return@onPreviewKeyEvent true
                        }
                        KeyEvent.KEYCODE_DPAD_RIGHT -> {
                            focusedRow = 1
                            seekBy(SEEK_STEP_MS)
                            return@onPreviewKeyEvent true
                        }
                    }
                    return@onPreviewKeyEvent false
                }

                // Overlay is visible
                bumpOverlayTimer()

                if (activePanel != null) {
                    // Let sub-panel handle D-pad navigation among chips
                    return@onPreviewKeyEvent false
                }

                when (focusedRow) {
                    1 -> when (code) {
                        KeyEvent.KEYCODE_DPAD_LEFT -> {
                            seekBy(-SEEK_STEP_MS)
                            true
                        }
                        KeyEvent.KEYCODE_DPAD_RIGHT -> {
                            seekBy(SEEK_STEP_MS)
                            true
                        }
                        KeyEvent.KEYCODE_DPAD_DOWN -> {
                            focusedRow = 2
                            runCatching { modeButtonFocusRequester.requestFocus() }
                            true
                        }
                        KeyEvent.KEYCODE_DPAD_UP -> true
                        KeyEvent.KEYCODE_DPAD_CENTER,
                        KeyEvent.KEYCODE_ENTER -> {
                            togglePlayPause()
                            true
                        }
                        else -> false
                    }
                    2 -> when (code) {
                        KeyEvent.KEYCODE_DPAD_UP -> {
                            focusedRow = 1
                            runCatching { playPauseFocusRequester.requestFocus() }
                            true
                        }
                        KeyEvent.KEYCODE_DPAD_DOWN -> true
                        else -> false
                    }
                    else -> false
                }
            }
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    player = exoPlayer
                    useController = false
                    isFocusable = false
                    isFocusableInTouchMode = false
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                }
            },
            modifier = Modifier.fillMaxSize()
        )

        if (isSwitching) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.72f)),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.height(16.dp))
                    Text(
                        text = stringResource(R.string.player_switching),
                        color = Color.White,
                        style = MaterialTheme.typography.titleMedium
                    )
                }
            }
        }

        if (hasError) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.84f)),
                contentAlignment = Alignment.Center
            ) {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = Color(0xFF1A1F2C),
                    border = BorderStroke(1.dp, Color(0xFFEF4444))
                ) {
                    Column(
                        modifier = Modifier.padding(28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = stringResource(R.string.player_error),
                            style = MaterialTheme.typography.titleLarge,
                            color = Color.White,
                            fontWeight = FontWeight.Bold
                        )
                        if (!errorDetail.isNullOrBlank()) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                text = errorDetail ?: "",
                                style = MaterialTheme.typography.bodyMedium,
                                color = Color(0xFF94A3B8)
                            )
                        }
                        Spacer(Modifier.height(20.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Button(onClick = {
                                switchModeOrTrack(
                                    requestedMode = "TRANSCODE",
                                    audioIdx = session?.selectedAudioStreamIndex,
                                    subRef = session?.selectedSubtitleRef
                                )
                            }) {
                                Text(stringResource(R.string.player_switch_transcode))
                            }
                            OutlinedButton(onClick = onClose) {
                                Text(stringResource(R.string.btn_back))
                            }
                        }
                    }
                }
            }
        }

        // Top & Bottom TV Remote OSD (auto-hides after timeout)
        AnimatedVisibility(
            visible = showOverlay && !hasError,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(32.dp),
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                // Top Header Bar (clickable Back for pointer/touch, non-focusable for D-pad so Up/Down stay on rows 1 & 2)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color.Black.copy(alpha = 0.65f), RoundedCornerShape(12.dp))
                        .padding(horizontal = 20.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        OutlinedButton(
                            onClick = onClose,
                            modifier = Modifier.focusProperties { canFocus = false },
                            border = BorderStroke(1.dp, Color(0xFF475569)),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White)
                        ) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.btn_back))
                        }
                        Spacer(Modifier.width(20.dp))
                        Text(
                            text = title,
                            color = Color.White,
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    session?.let { s ->
                        Text(
                            text = s.selectedMode,
                            color = Color(0xFF38BDF8),
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                // Bottom 2-Row Controls & Sub-panels
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color.Black.copy(alpha = 0.78f), RoundedCornerShape(16.dp))
                        .padding(20.dp)
                ) {
                    if (activePanel == "MODE") {
                        Text(
                            text = stringResource(R.string.player_mode),
                            color = Color.White,
                            style = MaterialTheme.typography.titleMedium
                        )
                        Spacer(Modifier.height(10.dp))
                        val modes = listOf(
                            "AUTO" to R.string.mode_auto,
                            "DIRECT_PLAY" to R.string.mode_direct_play,
                            "DIRECT_STREAM" to R.string.mode_direct_stream,
                            "TRANSCODE" to R.string.mode_transcode
                        )
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            items(modes) { (code, labelRes) ->
                                val selected = session?.selectedMode == code
                                TvChoiceChip(
                                    selected = selected,
                                    label = stringResource(labelRes),
                                    onClick = {
                                        switchModeOrTrack(
                                            requestedMode = code,
                                            audioIdx = session?.selectedAudioStreamIndex,
                                            subRef = session?.selectedSubtitleRef
                                        )
                                    }
                                )
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                    } else if (activePanel == "AUDIO") {
                        Text(
                            text = stringResource(R.string.player_audio),
                            color = Color.White,
                            style = MaterialTheme.typography.titleMedium
                        )
                        Spacer(Modifier.height(10.dp))
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            items(audioStreams) { stream ->
                                val label = listOfNotNull(
                                    stream.language?.uppercase(),
                                    stream.codec.uppercase(),
                                    stream.title
                                ).joinToString(" · ")
                                val selected = session?.selectedAudioStreamIndex == stream.streamIndex
                                TvChoiceChip(
                                    selected = selected,
                                    label = label,
                                    onClick = {
                                        if (session?.protocol == "HLS") {
                                            switchModeOrTrack(
                                                requestedMode = session?.selectedMode ?: "TRANSCODE",
                                                audioIdx = stream.streamIndex,
                                                subRef = session?.selectedSubtitleRef
                                            )
                                        } else {
                                            val audioGroup = exoPlayer.currentTracks.groups
                                                .firstOrNull { it.type == C.TRACK_TYPE_AUDIO && it.mediaTrackGroup.length > 0 }
                                            val matchingIndex = audioStreams.indexOfFirst { it.streamIndex == stream.streamIndex }
                                            if (audioGroup != null && matchingIndex in 0 until audioGroup.mediaTrackGroup.length) {
                                                exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters
                                                    .buildUpon()
                                                    .setOverrideForType(
                                                        TrackSelectionOverride(audioGroup.mediaTrackGroup, listOf(matchingIndex))
                                                    )
                                                    .build()
                                            }
                                            session = session?.copy(selectedAudioStreamIndex = stream.streamIndex)
                                            activePanel = null
                                            bumpOverlayTimer()
                                        }
                                    }
                                )
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                    } else if (activePanel == "SUB") {
                        Text(
                            text = stringResource(R.string.player_subtitles),
                            color = Color.White,
                            style = MaterialTheme.typography.titleMedium
                        )
                        Spacer(Modifier.height(10.dp))
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            item {
                                TvChoiceChip(
                                    selected = session?.selectedSubtitleRef.isNullOrBlank(),
                                    label = stringResource(R.string.player_subtitles_off),
                                    onClick = {
                                        if (session?.protocol == "HLS") {
                                            switchModeOrTrack(
                                                requestedMode = session?.selectedMode ?: "TRANSCODE",
                                                audioIdx = session?.selectedAudioStreamIndex,
                                                subRef = ""
                                            )
                                        } else {
                                            exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters
                                                .buildUpon()
                                                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                                                .build()
                                            session = session?.copy(selectedSubtitleRef = null)
                                            activePanel = null
                                            bumpOverlayTimer()
                                        }
                                    }
                                )
                            }
                            items(embeddedSubs) { sub ->
                                val ref = "embedded:${sub.streamIndex}"
                                val label = listOfNotNull(
                                    sub.language?.uppercase(),
                                    sub.title ?: sub.codec.uppercase()
                                ).joinToString(" · ")
                                TvChoiceChip(
                                    selected = session?.selectedSubtitleRef == ref,
                                    label = label,
                                    onClick = {
                                        if (sub.isBitmapSubtitle && session?.protocol != "HLS") {
                                            switchModeOrTrack("TRANSCODE", session?.selectedAudioStreamIndex, ref)
                                        } else if (session?.protocol == "HLS") {
                                            switchModeOrTrack(session?.selectedMode ?: "TRANSCODE", session?.selectedAudioStreamIndex, ref)
                                        } else {
                                            exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters
                                                .buildUpon()
                                                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                                                .build()
                                            session = session?.copy(selectedSubtitleRef = ref)
                                            activePanel = null
                                            bumpOverlayTimer()
                                        }
                                    }
                                )
                            }
                            items(mediaFile.sidecars) { sc ->
                                val ref = "sidecar:${sc.id}"
                                val label = listOfNotNull(sc.language?.uppercase(), sc.fileName).joinToString(" · ")
                                TvChoiceChip(
                                    selected = session?.selectedSubtitleRef == ref,
                                    label = label,
                                    onClick = {
                                        if (session?.protocol == "HLS") {
                                            switchModeOrTrack(session?.selectedMode ?: "TRANSCODE", session?.selectedAudioStreamIndex, ref)
                                        } else {
                                            exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters
                                                .buildUpon()
                                                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                                                .build()
                                            session = session?.copy(selectedSubtitleRef = ref)
                                            activePanel = null
                                            bumpOverlayTimer()
                                        }
                                    }
                                )
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                    }

                    // ROW 1: Play/Pause + Timeline Tracker Slider + Time Labels
                    val displayPos = if (isScrubbing) scrubPosMs else currentPosMs
                    val safeDur = durationMs.coerceAtLeast(1L)
                    val progressFraction = (displayPos.toFloat() / safeDur.toFloat()).coerceIn(0f, 1f)

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        var playFocused by remember { mutableStateOf(false) }
                        FilledIconButton(
                            onClick = { togglePlayPause() },
                            modifier = Modifier
                                .size(48.dp)
                                .focusRequester(playPauseFocusRequester)
                                .onFocusChanged {
                                    playFocused = it.isFocused
                                    if (it.isFocused) {
                                        focusedRow = 1
                                        bumpOverlayTimer()
                                    }
                                }
                                .focusProperties { down = modeButtonFocusRequester }
                                .focusable(),
                            shape = CircleShape,
                            colors = IconButtonDefaults.filledIconButtonColors(
                                containerColor = if (playFocused) Color(0xFF0284C7) else Color(0xFF1E293B),
                                contentColor = Color.White
                            )
                        ) {
                            Icon(
                                imageVector = if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                contentDescription = null
                            )
                        }

                        Text(
                            text = formatTimeMs(displayPos),
                            color = Color.White,
                            style = MaterialTheme.typography.labelLarge
                        )

                        Slider(
                            value = progressFraction,
                            onValueChange = { frac ->
                                isScrubbing = true
                                scrubPosMs = (frac * safeDur).toLong()
                                bumpOverlayTimer()
                            },
                            onValueChangeFinished = {
                                val target = scrubPosMs
                                isScrubbing = false
                                exoPlayer.seekTo(target)
                                currentPosMs = target
                                bumpOverlayTimer()
                            },
                            modifier = Modifier
                                .weight(1f)
                                .focusProperties { canFocus = false },
                            colors = SliderDefaults.colors(
                                thumbColor = if (focusedRow == 1) Color(0xFF38BDF8) else Color.White,
                                activeTrackColor = Color(0xFF38BDF8),
                                inactiveTrackColor = Color(0xFF334155)
                            )
                        )

                        Text(
                            text = formatTimeMs(durationMs),
                            color = Color(0xFF94A3B8),
                            style = MaterialTheme.typography.labelLarge
                        )
                    }

                    Spacer(Modifier.height(12.dp))

                    // ROW 2: Configuration Buttons (Mode, Audio, Subtitles)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        TvConfigButton(
                            modifier = Modifier
                                .focusRequester(modeButtonFocusRequester)
                                .focusProperties { up = playPauseFocusRequester },
                            onFocused = {
                                focusedRow = 2
                                bumpOverlayTimer()
                            },
                            onClick = {
                                activePanel = if (activePanel == "MODE") null else "MODE"
                                bumpOverlayTimer()
                            }
                        ) {
                            Icon(Icons.Default.Settings, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.player_mode))
                        }

                        TvConfigButton(
                            modifier = Modifier.focusProperties { up = playPauseFocusRequester },
                            onFocused = {
                                focusedRow = 2
                                bumpOverlayTimer()
                            },
                            onClick = {
                                activePanel = if (activePanel == "AUDIO") null else "AUDIO"
                                bumpOverlayTimer()
                            }
                        ) {
                            Icon(Icons.Default.VolumeUp, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.player_audio))
                        }

                        TvConfigButton(
                            modifier = Modifier.focusProperties { up = playPauseFocusRequester },
                            onFocused = {
                                focusedRow = 2
                                bumpOverlayTimer()
                            },
                            onClick = {
                                activePanel = if (activePanel == "SUB") null else "SUB"
                                bumpOverlayTimer()
                            }
                        ) {
                            Icon(Icons.Default.ClosedCaption, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.player_subtitles))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TvConfigButton(
    modifier: Modifier = Modifier,
    onFocused: () -> Unit,
    onClick: () -> Unit,
    content: @Composable RowScope.() -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    Button(
        onClick = onClick,
        modifier = modifier
            .onFocusChanged {
                focused = it.isFocused
                if (it.isFocused) onFocused()
            }
            .focusable(),
        border = if (focused) BorderStroke(2.dp, Color(0xFF38BDF8)) else null,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (focused) Color(0xFF1E3A8A) else Color(0xFF1E293B),
            contentColor = Color.White
        ),
        content = content
    )
}

@Composable
private fun TvChoiceChip(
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
                selected -> Color(0xFF22C55E)
                else -> Color(0xFF475569)
            }
        ),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (selected) Color(0xFF0F291E) else Color(0xFF0F172A),
            contentColor = Color.White
        )
    ) {
        Text(label)
    }
}

private fun formatTimeMs(ms: Long): String {
    val totalSec = (ms / 1000).coerceAtLeast(0L)
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    return if (h > 0) {
        String.format(Locale.US, "%d:%02d:%02d", h, m, s)
    } else {
        String.format(Locale.US, "%02d:%02d", m, s)
    }
}
