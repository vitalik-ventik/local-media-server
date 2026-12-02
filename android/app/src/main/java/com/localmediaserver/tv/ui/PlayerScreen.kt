package com.localmediaserver.tv.ui

import android.net.Uri
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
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
    var activePanel by remember { mutableStateOf<String?>(null) } // "MODE" | "AUDIO" | "SUB"
    var currentPosMs by remember { mutableLongStateOf(initialPositionMs) }
    var durationMs by remember { mutableLongStateOf(((mediaFile.durationSeconds ?: 0.0) * 1000).toLong()) }

    val exoPlayer = remember {
        ExoPlayer.Builder(context).build()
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
        }.onFailure { err ->
            isSwitching = false
            hasError = true
            errorDetail = err.message
        }
    }

    DisposableEffect(exoPlayer) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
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

    LaunchedEffect(exoPlayer, session) {
        while (true) {
            delay(5000)
            val pos = exoPlayer.currentPosition
            val dur = exoPlayer.duration
            if (pos > 0) currentPosMs = pos
            if (dur > 0) durationMs = dur
            if (exoPlayer.isPlaying && pos > 0) {
                runCatching {
                    api.saveProgress(clientId, mediaItemId, episodeId, pos, dur.coerceAtLeast(0L))
                }
            }
        }
    }

    BackHandler {
        if (activePanel != null) {
            activePanel = null
        } else {
            onClose()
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
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    player = exoPlayer
                    useController = false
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

        // Top & Bottom TV Remote OSD
        if (showOverlay && !hasError) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(32.dp),
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                // Top Header Bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color.Black.copy(alpha = 0.65f), RoundedCornerShape(12.dp))
                        .padding(horizontal = 20.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        TvButton(onClick = onClose) {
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

                // Bottom Controls & Sub-panels
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color.Black.copy(alpha = 0.72f), RoundedCornerShape(16.dp))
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
                                        }
                                    }
                                )
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                    }

                    // Action Buttons Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            TvButton(onClick = {
                                if (exoPlayer.isPlaying) exoPlayer.pause() else exoPlayer.play()
                            }) {
                                Icon(
                                    if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                    contentDescription = null
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(formatTimeMs(currentPosMs) + " / " + formatTimeMs(durationMs))
                            }

                            TvButton(onClick = {
                                activePanel = if (activePanel == "MODE") null else "MODE"
                            }) {
                                Icon(Icons.Default.Settings, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(stringResource(R.string.player_mode))
                            }

                            TvButton(onClick = {
                                activePanel = if (activePanel == "AUDIO") null else "AUDIO"
                            }) {
                                Icon(Icons.Default.VolumeUp, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(stringResource(R.string.player_audio))
                            }

                            TvButton(onClick = {
                                activePanel = if (activePanel == "SUB") null else "SUB"
                            }) {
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
}

@Composable
private fun TvButton(
    onClick: () -> Unit,
    content: @Composable RowScope.() -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    Button(
        onClick = onClick,
        modifier = Modifier
            .onFocusChanged { focused = it.isFocused }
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
    return if (h > 0) String.format("%d:%02d:%02d", h, m, s) else String.format("%02d:%02d", m, s)
}
