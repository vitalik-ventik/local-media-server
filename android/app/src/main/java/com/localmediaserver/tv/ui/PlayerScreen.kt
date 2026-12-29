package com.localmediaserver.tv.ui

import android.net.Uri
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ClosedCaption
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.RadioButtonChecked
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import com.localmediaserver.tv.MainActivity
import com.localmediaserver.tv.R
import com.localmediaserver.tv.data.MediaFileModel
import com.localmediaserver.tv.data.MediaStreamModel
import com.localmediaserver.tv.data.PlaybackSessionModel
import com.localmediaserver.tv.data.ServerApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale

private const val SEEK_STEP_MS = 10_000L
private const val OSD_HIDE_TIMEOUT_MS = 5_000L
/** Controls shown by playback start itself (no key pressed yet) leave sooner. */
private const val OSD_STARTUP_HIDE_TIMEOUT_MS = 2_000L
private const val SEEK_COMMIT_IDLE_MS = 700L
private const val HEARTBEAT_INTERVAL_MS = 15_000L
private const val UP_NEXT_COUNTDOWN_SEC = 10

/** Seek step grows while a seek key is held: 10 s, then 30 s, then 60 s per repeat. */
private fun seekStepForRepeat(repeatCount: Int): Long = when {
    repeatCount < 8 -> SEEK_STEP_MS
    repeatCount < 24 -> 30_000L
    else -> 60_000L
}

private fun isHoldSeekKey(code: Int): Boolean = when (code) {
    KeyEvent.KEYCODE_DPAD_LEFT,
    KeyEvent.KEYCODE_DPAD_RIGHT,
    KeyEvent.KEYCODE_MEDIA_REWIND,
    KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
    KeyEvent.KEYCODE_MEDIA_STEP_BACKWARD,
    KeyEvent.KEYCODE_MEDIA_STEP_FORWARD,
    KeyEvent.KEYCODE_J,
    KeyEvent.KEYCODE_L -> true
    else -> false
}

private data class PopupOption(
    val id: String,
    val label: String,
    val badge: String? = null,
    val selected: Boolean,
    val onSelect: () -> Unit
)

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
    hasNextEpisode: Boolean = false,
    onNextEpisode: (() -> Unit)? = null,
    /** Label of the episode that follows (e.g. "S1E3 Title"), or null at the end of the series. */
    peekNextEpisodeLabel: (suspend () -> String?)? = null,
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
    // True while the controls on screen came from playback starting, not from a key press
    var startupOsd by remember { mutableStateOf(true) }
    var activePanel by remember { mutableStateOf<String?>(null) } // "MODE" | "AUDIO" | "SUB"
    var focusedRow by remember { mutableIntStateOf(1) } // 1 = Play/Pause + Tracker Row, 2 = Config Row
    var currentPosMs by remember { mutableLongStateOf(initialPositionMs) }
    var durationMs by remember { mutableLongStateOf(((mediaFile.durationSeconds ?: 0.0) * 1000).toLong()) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubPosMs by remember { mutableLongStateOf(0L) }
    var closingOrAdvancing by remember { mutableStateOf(false) }
    // Seek target accumulated while a seek key is held; applied once on release
    var pendingSeekTargetMs by remember { mutableStateOf<Long?>(null) }
    var pendingSeekNonce by remember { mutableIntStateOf(0) }
    // "Next episode in N s" overlay shown after an episode ends
    var upNextActive by remember { mutableStateOf(false) }
    var upNextChecking by remember { mutableStateOf(false) }
    var upNextLabel by remember { mutableStateOf<String?>(null) }
    var upNextSecondsLeft by remember { mutableIntStateOf(UP_NEXT_COUNTDOWN_SEC) }

    val rootFocusRequester = remember { FocusRequester() }
    val playPauseFocusRequester = remember { FocusRequester() }
    val modeButtonFocusRequester = remember { FocusRequester() }
    val popupFocusRequester = remember { FocusRequester() }

    val latestSession by rememberUpdatedState(session)
    val latestHasNextEpisode by rememberUpdatedState(hasNextEpisode)
    val latestOnNextEpisode by rememberUpdatedState(onNextEpisode)
    val latestPeekNextEpisodeLabel by rememberUpdatedState(peekNextEpisodeLabel)

    val audioStreams = remember(mediaFile) {
        mediaFile.streams.filter { it.streamType.equals("AUDIO", ignoreCase = true) }
    }
    val embeddedSubs = remember(mediaFile) {
        mediaFile.streams.filter { it.streamType.equals("SUBTITLE", ignoreCase = true) }
    }

    val exoPlayer = remember {
        // Embedded subtitles are cut out of the source file on first request, which can take longer than
        // the default 8 s read timeout
        val httpFactory = DefaultHttpDataSource.Factory()
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(60_000)
        ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(context, httpFactory)))
            .build()
    }
    val mediaSession = remember(exoPlayer) {
        MediaSession.Builder(context, exoPlayer)
            .setId("lms_player_${System.identityHashCode(exoPlayer)}")
            .build()
    }

    fun bumpOverlayTimer() {
        showOverlay = true
        interactionNonce++
    }

    // Persist the user's track choice for this series/movie so the next episode starts with the same tracks
    val preferenceScopeType = if (episodeId != null) "SERIES" else "MOVIE"

    fun rememberAudioChoice(stream: MediaStreamModel) {
        val lang = stream.language?.trim()?.takeIf { it.isNotEmpty() }
        // Without a language tag the server falls back to the track's title, then its position
        val ordinal = if (lang == null) audioStreams.indexOf(stream).takeIf { it >= 0 } else null
        scope.launch {
            runCatching {
                api.saveTrackPreference(
                    scopeType = preferenceScopeType,
                    scopeId = mediaItemId,
                    streamType = "AUDIO",
                    preferredLanguages = listOfNotNull(lang),
                    titlePattern = exactTitlePattern(stream.title),
                    preferredChannels = stream.channels,
                    trackOrdinal = ordinal
                )
            }
        }
    }

    fun rememberSubtitleChoice(subRef: String?) {
        val languages: List<String>
        var preferSdh = false
        var titlePattern: String? = null
        var ordinal: Int? = null
        when {
            // "Off" is remembered as no language, no title and no position
            subRef.isNullOrBlank() -> languages = emptyList()
            subRef.startsWith("stream:") -> {
                val idx = subRef.removePrefix("stream:").toIntOrNull()
                val sub = embeddedSubs.firstOrNull { it.streamIndex == idx } ?: return
                val lang = sub.language?.trim()?.takeIf { it.isNotEmpty() }
                languages = listOfNotNull(lang)
                preferSdh = sub.isSdh
                titlePattern = exactTitlePattern(sub.title)
                // Position among all embedded subtitle streams, same order as on the server
                if (lang == null) ordinal = embeddedSubs.indexOf(sub).takeIf { it >= 0 }
            }
            subRef.startsWith("sidecar:") -> {
                val scId = subRef.removePrefix("sidecar:")
                val sc = mediaFile.sidecars.firstOrNull { it.id == scId } ?: return
                val lang = sc.language?.trim()?.takeIf { it.isNotEmpty() } ?: return
                // Sidecar file names differ per episode, so only the language is remembered
                languages = listOf(lang)
            }
            else -> return
        }
        scope.launch {
            runCatching {
                api.saveTrackPreference(
                    scopeType = preferenceScopeType,
                    scopeId = mediaItemId,
                    streamType = "SUBTITLE",
                    preferredLanguages = languages,
                    preferSdh = preferSdh,
                    titlePattern = titlePattern,
                    trackOrdinal = ordinal
                )
            }
        }
    }

    fun applySelectedTracks(tracks: Tracks, s: PlaybackSessionModel?) {
        if (s == null) return
        val builder = exoPlayer.trackSelectionParameters.buildUpon()

        // 1) Subtitles (Text Track selection / disable)
        val subRef = s.selectedSubtitleRef?.takeIf { it.isNotBlank() }
        val isBurningBitmap = s.protocol == "HLS" &&
            s.selectedMode == "TRANSCODE" &&
            subRef != null &&
            subRef.startsWith("stream:") &&
            embeddedSubs.any { "stream:${it.streamIndex}" == subRef && it.isBitmapSubtitle }

        if (subRef == null || isBurningBitmap) {
            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)
        } else {
            val textGroups = tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }
            var matchedGroup: Tracks.Group? = null
            var matchedIndex = -1

            // Prefer exact ID match from attached SubtitleConfiguration
            outer@ for (g in textGroups) {
                for (i in 0 until g.length) {
                    val fmtId = g.getTrackFormat(i).id
                    if (fmtId == subRef || fmtId?.endsWith(":$subRef") == true) {
                        matchedGroup = g
                        matchedIndex = i
                        break@outer
                    }
                }
            }

            // Fallback match by label / language if container embedded track lacked ID match
            if (matchedGroup == null) {
                val targetLabel = when {
                    subRef.startsWith("sidecar:") -> {
                        val scId = subRef.removePrefix("sidecar:")
                        mediaFile.sidecars.firstOrNull { it.id == scId }?.fileName
                    }
                    subRef.startsWith("stream:") -> {
                        val idx = subRef.removePrefix("stream:").toIntOrNull()
                        val st = embeddedSubs.firstOrNull { it.streamIndex == idx }
                        st?.title ?: st?.language
                    }
                    else -> null
                }
                if (!targetLabel.isNullOrBlank()) {
                    outer2@ for (g in textGroups) {
                        for (i in 0 until g.length) {
                            val fmt = g.getTrackFormat(i)
                            if (fmt.label.equals(targetLabel, ignoreCase = true) ||
                                fmt.language.equals(targetLabel, ignoreCase = true)
                            ) {
                                matchedGroup = g
                                matchedIndex = i
                                break@outer2
                            }
                        }
                    }
                }
            }

            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)
            if (matchedGroup != null && matchedIndex >= 0) {
                builder.addOverride(TrackSelectionOverride(matchedGroup.mediaTrackGroup, matchedIndex))
            }
        }

        // 2) Audio track selection in HTTP_DIRECT (multi-track containers)
        if (s.protocol != "HLS" && s.selectedAudioStreamIndex != null && audioStreams.isNotEmpty()) {
            val audioEntries = tracks.groups
                .filter { it.type == C.TRACK_TYPE_AUDIO }
                .flatMap { g -> (0 until g.length).map { idx -> g to idx } }
            val ordinal = audioStreams.indexOfFirst { it.streamIndex == s.selectedAudioStreamIndex }
            // Container track numbers start at 1 while ffprobe indexes start at 0, so they are compared only
            // when the player skipped some tracks and positions no longer line up. Merged sources prefix
            // the id ("0:2").
            val containerTrackId = (s.selectedAudioStreamIndex + 1).toString()
            val chosen = if (audioEntries.size == audioStreams.size) {
                audioEntries.getOrNull(ordinal)
            } else {
                audioEntries.firstOrNull { (g, idx) ->
                    g.getTrackFormat(idx).id?.substringAfterLast(':') == containerTrackId
                } ?: audioEntries.getOrNull(ordinal)
            }

            if (chosen != null) {
                builder.clearOverridesOfType(C.TRACK_TYPE_AUDIO)
                builder.addOverride(TrackSelectionOverride(chosen.first.mediaTrackGroup, chosen.second))
            }
        }

        val updatedParams = builder.build()
        if (updatedParams != exoPlayer.trackSelectionParameters) {
            exoPlayer.trackSelectionParameters = updatedParams
        }
    }

    fun applyMediaSource(s: PlaybackSessionModel) {
        val isTranscodeMode = s.protocol == "HLS" && s.selectedMode == "TRANSCODE"

        val sidecarConfigs = mediaFile.sidecars.mapNotNull { sc ->
            val ref = "sidecar:${sc.id}"
            val url = api.absoluteUrl("/api/v1/media/subtitles/${s.sessionId}/${Uri.encode(ref)}")
                ?: return@mapNotNull null
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(url))
                .setId(ref)
                .setMimeType(MimeTypes.TEXT_VTT)
                .setLanguage(sc.language)
                .setLabel(sc.fileName)
                .setSelectionFlags(if (s.selectedSubtitleRef == ref) C.SELECTION_FLAG_DEFAULT else 0)
                .build()
        }

        val embeddedTextConfigs = embeddedSubs
            .filter { !it.isBitmapSubtitle }
            .mapNotNull { sub ->
                val ref = "stream:${sub.streamIndex}"
                val url = api.absoluteUrl("/api/v1/media/subtitles/${s.sessionId}/${Uri.encode(ref)}")
                    ?: return@mapNotNull null
                val label = listOfNotNull(
                    sub.language?.uppercase(),
                    sub.title ?: sub.codec.uppercase()
                ).joinToString(" · ").ifBlank { context.getString(R.string.player_track_n, sub.streamIndex) }
                MediaItem.SubtitleConfiguration.Builder(Uri.parse(url))
                    .setId(ref)
                    .setMimeType(MimeTypes.TEXT_VTT)
                    .setLanguage(sub.language)
                    .setLabel(label)
                    .setSelectionFlags(if (s.selectedSubtitleRef == ref) C.SELECTION_FLAG_DEFAULT else 0)
                    .build()
            }

        val subConfigs = if (isTranscodeMode &&
            s.selectedSubtitleRef?.startsWith("stream:") == true &&
            embeddedSubs.any { "stream:${it.streamIndex}" == s.selectedSubtitleRef && it.isBitmapSubtitle }
        ) {
            // Bitmap subtitle is burned into the HLS video stream by FFmpeg
            emptyList()
        } else if (s.protocol == "HLS") {
            // Choosing another subtitle over HLS starts a new session, so only the selected track is needed.
            // Attaching every track made the server read the whole source file once per track next to the
            // live transcode, and those requests timed out.
            (sidecarConfigs + embeddedTextConfigs).filter { it.id == s.selectedSubtitleRef }
        } else {
            sidecarConfigs + embeddedTextConfigs
        }

        val builder = MediaItem.Builder()
            .setUri(s.playbackUrl)
            .setSubtitleConfigurations(subConfigs)

        if (s.protocol == "HLS") {
            builder.setMimeType(MimeTypes.APPLICATION_M3U8)
        }

        exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters
            .buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, s.selectedSubtitleRef.isNullOrBlank())
            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
            .build()

        exoPlayer.setMediaItem(builder.build())
        exoPlayer.prepare()
        if (s.positionMs > 0 && s.protocol != "HLS") {
            exoPlayer.seekTo(s.positionMs)
        }
        currentPosMs = s.positionMs
        exoPlayer.playWhenReady = true
    }

    fun switchModeOrTrack(
        requestedMode: String,
        audioIdx: Int?,
        subRef: String?,
        overridePositionMs: Long? = null
    ) {
        val curSession = session ?: return
        val hlsBase = if (curSession.protocol == "HLS") curSession.positionMs else 0L
        val computedPos = hlsBase + exoPlayer.currentPosition.coerceAtLeast(0L)
        val resumePos = overridePositionMs ?: if (computedPos > 0L) computedPos else currentPosMs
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
                val mustReloadSource = updated.sessionId != curSession.sessionId ||
                    updated.playbackUrl != curSession.playbackUrl ||
                    overridePositionMs != null
                session = updated
                if (mustReloadSource) {
                    applyMediaSource(updated)
                } else {
                    applySelectedTracks(exoPlayer.currentTracks, updated)
                }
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

    fun maxSeekPositionMs(): Long =
        durationMs.takeIf { it > 0 }
            ?: exoPlayer.duration.takeIf { it > 0 }
            ?: Long.MAX_VALUE

    /** Seeks to an absolute position; outside the ready HLS window this restarts the transcode there. */
    fun seekTo(targetMs: Long) {
        val curSession = session
        val target = targetMs.coerceIn(0L, maxSeekPositionMs())

        if (curSession?.protocol == "HLS") {
            val hlsBase = curSession.positionMs
            val bufferedDur = exoPlayer.duration.takeIf { it > 0 } ?: 0L
            val localTarget = target - hlsBase
            if (localTarget in 0L..bufferedDur) {
                exoPlayer.seekTo(localTarget)
                currentPosMs = target
                bumpOverlayTimer()
            } else {
                currentPosMs = target
                switchModeOrTrack(
                    requestedMode = curSession.selectedMode,
                    audioIdx = curSession.selectedAudioStreamIndex,
                    subRef = curSession.selectedSubtitleRef,
                    overridePositionMs = target
                )
            }
        } else {
            exoPlayer.seekTo(target)
            currentPosMs = target
            bumpOverlayTimer()
        }
    }

    fun seekBy(deltaMs: Long) = seekTo(currentPosMs + deltaMs)

    /**
     * Held seek keys only move the on-screen target (step grows the longer the key is held);
     * the actual seek happens once, on key release or after a short idle pause. This avoids
     * one server request per key repeat when the HLS stream has to be restarted.
     */
    fun queueSeek(direction: Int, repeatCount: Int) {
        val base = pendingSeekTargetMs ?: currentPosMs
        pendingSeekTargetMs = (base + direction * seekStepForRepeat(repeatCount)).coerceIn(0L, maxSeekPositionMs())
        pendingSeekNonce++
        bumpOverlayTimer()
    }

    fun commitPendingSeek() {
        val target = pendingSeekTargetMs ?: return
        pendingSeekTargetMs = null
        seekTo(target)
    }

    fun togglePlayPause() {
        if (exoPlayer.isPlaying) {
            exoPlayer.pause()
        } else {
            exoPlayer.play()
        }
        bumpOverlayTimer()
    }

    fun closeWithSave(forceCompleted: Boolean = false, afterSave: (() -> Unit)? = null) {
        if (closingOrAdvancing) return
        closingOrAdvancing = true
        val curSession = latestSession
        val activeSessionId = curSession?.sessionId
        val baseOffset = if (curSession?.protocol == "HLS") curSession.positionMs else 0L
        val playerPos = runCatching { exoPlayer.currentPosition }.getOrDefault(0L).coerceAtLeast(0L)
        val playerDur = runCatching { exoPlayer.duration }.getOrDefault(0L).coerceAtLeast(0L)
        val totalDur = durationMs.coerceAtLeast(playerDur).coerceAtLeast(1000L)
        val lastPos = if (forceCompleted) totalDur else (baseOffset + playerPos).coerceAtLeast(currentPosMs)

        runCatching { exoPlayer.pause() }
        scope.launch {
            runCatching {
                if (forceCompleted) {
                    api.markWatched(clientId, mediaItemId, episodeId, true)
                } else {
                    api.saveProgress(clientId, mediaItemId, episodeId, lastPos, totalDur)
                }
            }
            if (activeSessionId != null) {
                runCatching { api.closeSession(activeSessionId) }
            }
            if (afterSave != null) {
                afterSave()
            } else {
                onClose()
            }
        }
    }

    fun startNextEpisodeNow() {
        upNextActive = false
        closeWithSave(forceCompleted = true, afterSave = latestOnNextEpisode)
    }

    fun cancelUpNext() {
        upNextActive = false
        closeWithSave(forceCompleted = true)
    }

    /**
     * Episode finished: mark it watched, ask which episode follows and show the countdown only
     * if there is one (otherwise go back, e.g. after the series finale).
     */
    fun onEpisodeEnded() {
        val peek = latestPeekNextEpisodeLabel
        if (!latestHasNextEpisode || latestOnNextEpisode == null || peek == null) {
            closeWithSave(forceCompleted = true)
            return
        }
        upNextChecking = true
        scope.launch {
            runCatching { api.markWatched(clientId, mediaItemId, episodeId, true) }
            val label = runCatching { peek() }.getOrNull()
            upNextChecking = false
            if (closingOrAdvancing) return@launch
            if (label != null) {
                activePanel = null
                upNextLabel = label
                upNextActive = true
            } else {
                closeWithSave(forceCompleted = true)
            }
        }
    }

    // Countdown after an episode ended; plays the next one unless cancelled
    LaunchedEffect(upNextActive) {
        if (!upNextActive) return@LaunchedEffect
        upNextSecondsLeft = UP_NEXT_COUNTDOWN_SEC
        while (upNextSecondsLeft > 0) {
            delay(1_000)
            upNextSecondsLeft--
        }
        if (upNextActive) startNextEpisodeNow()
    }

    // Apply a held/queued seek once the key has been idle for a moment (in case the key-up was missed)
    LaunchedEffect(pendingSeekNonce) {
        if (pendingSeekTargetMs != null) {
            delay(SEEK_COMMIT_IDLE_MS)
            commitPendingSeek()
        }
    }

    LaunchedEffect(mediaFile.id) {
        isSwitching = true
        startupOsd = true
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

    // Auto-hide OSD ONLY while playing; keep controls visible continuously while paused
    LaunchedEffect(showOverlay, isPlaying, activePanel, hasError, isSwitching, interactionNonce, startupOsd) {
        if (showOverlay && isPlaying && activePanel == null && !hasError && !isSwitching) {
            delay(if (startupOsd) OSD_STARTUP_HIDE_TIMEOUT_MS else OSD_HIDE_TIMEOUT_MS)
            if (isPlaying) {
                showOverlay = false
                startupOsd = false
            }
        }
    }

    // Manage focus deterministically when OSD or popups open/close
    LaunchedEffect(showOverlay, hasError, activePanel, upNextActive) {
        if (!hasError && !upNextActive) {
            when {
                activePanel != null -> {
                    delay(40)
                    runCatching { popupFocusRequester.requestFocus() }
                }
                showOverlay -> {
                    focusedRow = 1
                    runCatching { playPauseFocusRequester.requestFocus() }
                }
                else -> {
                    runCatching { rootFocusRequester.requestFocus() }
                }
            }
        }
    }

    DisposableEffect(exoPlayer, mediaSession) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
                if (!playing) {
                    showOverlay = true
                } else {
                    interactionNonce++
                }
            }

            override fun onTracksChanged(tracks: Tracks) {
                applySelectedTracks(tracks, latestSession)
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED && latestSession != null && !hasError &&
                    !closingOrAdvancing && !upNextActive && !upNextChecking
                ) {
                    onEpisodeEnded()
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
            val alreadySaved = closingOrAdvancing
            val curSession = latestSession
            val baseOffset = if (curSession?.protocol == "HLS") curSession.positionMs else 0L
            val lastPos = (baseOffset + exoPlayer.currentPosition.coerceAtLeast(0L)).coerceAtLeast(currentPosMs)
            val totalDur = durationMs.coerceAtLeast(exoPlayer.duration.coerceAtLeast(0L))
            val activeSessionId = curSession?.sessionId
            exoPlayer.removeListener(listener)
            mediaSession.release()
            exoPlayer.release()
            if (!alreadySaved) {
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
    }

    // Smooth timeline tracker updates + periodic server progress sync
    LaunchedEffect(exoPlayer, session) {
        var lastServerSyncAt = 0L
        var lastHeartbeatAt = System.currentTimeMillis()
        while (true) {
            delay(500)
            val curSession = session
            val baseOffset = if (curSession?.protocol == "HLS") curSession.positionMs else 0L
            val rawPos = exoPlayer.currentPosition
            val dur = exoPlayer.duration
            if (rawPos >= 0 && !isScrubbing) {
                currentPosMs = baseOffset + rawPos
            }
            if (dur > 0 && curSession?.protocol != "HLS") {
                durationMs = dur
            }
            val now = System.currentTimeMillis()
            // Network calls run in their own coroutines so a slow server never freezes the timeline
            if (exoPlayer.isPlaying && rawPos > 0 && now - lastServerSyncAt >= 10_000L) {
                lastServerSyncAt = now
                val syncPos = baseOffset + rawPos
                val syncDur = durationMs.coerceAtLeast(dur).coerceAtLeast(1L)
                launch {
                    runCatching {
                        api.saveProgress(clientId, mediaItemId, episodeId, syncPos, syncDur)
                    }
                }
            }
            // Heartbeat also while paused, so the server does not stop an idle transcode under us
            if (curSession != null && now - lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS) {
                lastHeartbeatAt = now
                val hbPos = baseOffset + rawPos.coerceAtLeast(0L)
                val hbState = if (exoPlayer.isPlaying) "PLAYING" else "PAUSED"
                launch {
                    runCatching { api.heartbeat(curSession.sessionId, hbPos, hbState) }
                }
            }
        }
    }

    // Keep the TV from starting its screensaver while video is playing or about to continue
    val hostView = LocalView.current
    val keepAwake = isPlaying || isSwitching || upNextActive || upNextChecking
    DisposableEffect(hostView, keepAwake) {
        hostView.keepScreenOn = keepAwake
        onDispose { hostView.keepScreenOn = false }
    }

    // Pause (and save the position) when the app goes to the background, e.g. the Home button
    val lifecycleOwner = context as? LifecycleOwner
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event != Lifecycle.Event.ON_STOP || closingOrAdvancing) return@LifecycleEventObserver
            if (upNextActive) {
                cancelUpNext()
                return@LifecycleEventObserver
            }
            pendingSeekTargetMs = null
            runCatching { exoPlayer.pause() }
            val curSession = latestSession ?: return@LifecycleEventObserver
            val baseOffset = if (curSession.protocol == "HLS") curSession.positionMs else 0L
            val pos = baseOffset + exoPlayer.currentPosition.coerceAtLeast(0L)
            val dur = durationMs.coerceAtLeast(exoPlayer.duration.coerceAtLeast(0L)).coerceAtLeast(1L)
            if (pos > 0) {
                scope.launch {
                    runCatching { api.saveProgress(clientId, mediaItemId, episodeId, pos, dur) }
                }
            }
        }
        lifecycleOwner?.lifecycle?.addObserver(observer)
        onDispose { lifecycleOwner?.lifecycle?.removeObserver(observer) }
    }

    fun handleGlobalKeyEvent(event: KeyEvent): Boolean {
        val action = event.action
        if (action != KeyEvent.ACTION_DOWN && action != KeyEvent.ACTION_UP) {
            return false
        }
        val isDown = action == KeyEvent.ACTION_DOWN
        val isFirstDown = isDown && event.repeatCount == 0
        val code = event.keyCode

        // Releasing a held seek key applies the accumulated target once
        if (!isDown && isHoldSeekKey(code) && pendingSeekTargetMs != null) {
            commitPendingSeek()
            return true
        }

        // While "Next episode in N s" is shown, D-pad moves between its buttons; Back is handled by BackHandler
        if (upNextActive) {
            return when (code) {
                KeyEvent.KEYCODE_ESCAPE -> {
                    if (isFirstDown) cancelUpNext()
                    true
                }
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY,
                KeyEvent.KEYCODE_MEDIA_NEXT,
                KeyEvent.KEYCODE_HEADSETHOOK -> {
                    if (isFirstDown) startNextEpisodeNow()
                    true
                }
                else -> false
            }
        }

        when (code) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
            KeyEvent.KEYCODE_HEADSETHOOK -> {
                if (isFirstDown) togglePlayPause()
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PLAY -> {
                if (isFirstDown) {
                    exoPlayer.play()
                    bumpOverlayTimer()
                }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (isFirstDown) {
                    exoPlayer.pause()
                    bumpOverlayTimer()
                }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_STOP -> {
                if (isFirstDown) closeWithSave(forceCompleted = false)
                return true
            }
            KeyEvent.KEYCODE_SPACE,
            KeyEvent.KEYCODE_P,
            KeyEvent.KEYCODE_K -> {
                if (activePanel == null && !hasError) {
                    if (isFirstDown) togglePlayPause()
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_S,
            KeyEvent.KEYCODE_C,
            KeyEvent.KEYCODE_CAPTIONS -> {
                if (!hasError) {
                    if (isFirstDown) {
                        activePanel = if (activePanel == "SUB") null else "SUB"
                        showOverlay = true
                        bumpOverlayTimer()
                    }
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_A,
            KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK -> {
                if (!hasError) {
                    if (isFirstDown) {
                        activePanel = if (activePanel == "AUDIO") null else "AUDIO"
                        showOverlay = true
                        bumpOverlayTimer()
                    }
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_M -> {
                if (!hasError) {
                    if (isFirstDown) {
                        activePanel = if (activePanel == "MODE") null else "MODE"
                        showOverlay = true
                        bumpOverlayTimer()
                    }
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_INFO -> {
                if (!hasError && activePanel == null) {
                    if (isFirstDown) {
                        showOverlay = !showOverlay
                        if (showOverlay) bumpOverlayTimer()
                    }
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_MEDIA_REWIND,
            KeyEvent.KEYCODE_MEDIA_STEP_BACKWARD,
            KeyEvent.KEYCODE_J -> {
                if (activePanel == null && !hasError) {
                    if (isDown) queueSeek(-1, event.repeatCount)
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
            KeyEvent.KEYCODE_MEDIA_STEP_FORWARD,
            KeyEvent.KEYCODE_L -> {
                if (activePanel == null && !hasError) {
                    if (isDown) queueSeek(1, event.repeatCount)
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD,
            KeyEvent.KEYCODE_MEDIA_PREVIOUS -> {
                if (activePanel == null && !hasError) {
                    if (isDown) seekBy(-30_000L)
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD,
            KeyEvent.KEYCODE_MEDIA_NEXT -> {
                if (activePanel == null && !hasError) {
                    if (isDown) seekBy(30_000L)
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_N -> {
                if (activePanel == null && !hasError && hasNextEpisode && onNextEpisode != null) {
                    if (isFirstDown) closeWithSave(forceCompleted = true, afterSave = onNextEpisode)
                    return true
                }
                return false
            }
            KeyEvent.KEYCODE_ESCAPE -> {
                if (isFirstDown) {
                    when {
                        activePanel != null -> {
                            activePanel = null
                            bumpOverlayTimer()
                        }
                        showOverlay -> {
                            showOverlay = false
                        }
                        else -> closeWithSave(forceCompleted = false)
                    }
                }
                return true
            }
        }

        // Wake up hidden OSD on D-pad/Enter/Menu even when touch mode cleared Compose focus
        if (!showOverlay && activePanel == null && !hasError) {
            when (code) {
                KeyEvent.KEYCODE_DPAD_UP,
                KeyEvent.KEYCODE_DPAD_DOWN,
                KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_MENU -> {
                    if (isFirstDown) {
                        focusedRow = 1
                        bumpOverlayTimer()
                    }
                    return true
                }
                KeyEvent.KEYCODE_DPAD_LEFT -> {
                    if (isDown) {
                        focusedRow = 1
                        queueSeek(-1, event.repeatCount)
                    }
                    return true
                }
                KeyEvent.KEYCODE_DPAD_RIGHT -> {
                    if (isDown) {
                        focusedRow = 1
                        queueSeek(1, event.repeatCount)
                    }
                    return true
                }
            }
        }
        return false
    }

    val activity = context as? MainActivity
    val latestGlobalKeyHandler by rememberUpdatedState(newValue = { ev: KeyEvent -> handleGlobalKeyEvent(ev) })
    DisposableEffect(activity) {
        val interceptor: (KeyEvent) -> Boolean = { ev -> latestGlobalKeyHandler(ev) }
        activity?.activeKeyInterceptor = interceptor
        onDispose {
            if (activity?.activeKeyInterceptor === interceptor) {
                activity.activeKeyInterceptor = null
            }
        }
    }

    BackHandler {
        when {
            upNextActive -> cancelUpNext()
            activePanel != null -> {
                activePanel = null
                bumpOverlayTimer()
            }
            showOverlay -> {
                showOverlay = false
            }
            else -> {
                closeWithSave(forceCompleted = false)
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusRequester(rootFocusRequester)
            .focusable()
            .pointerInput(hasError, activePanel) {
                detectTapGestures {
                    if (!hasError && activePanel == null) {
                        togglePlayPause()
                    }
                }
            }
            .onPreviewKeyEvent { keyEvent ->
                if (keyEvent.type != KeyEventType.KeyDown) {
                    return@onPreviewKeyEvent false
                }
                // Any key press means the viewer wants the controls: full timeout from now on
                startupOsd = false
                val code = keyEvent.nativeKeyEvent.keyCode

                if (hasError || upNextActive) return@onPreviewKeyEvent false

                if (activePanel != null) {
                    // Prevent accidental seek with Left/Right while popup list is open
                    return@onPreviewKeyEvent when (code) {
                        KeyEvent.KEYCODE_DPAD_LEFT,
                        KeyEvent.KEYCODE_DPAD_RIGHT -> true
                        else -> false
                    }
                }

                if (!showOverlay) {
                    return@onPreviewKeyEvent false
                }

                // Overlay is visible
                bumpOverlayTimer()

                when (focusedRow) {
                    1 -> when (code) {
                        KeyEvent.KEYCODE_DPAD_LEFT -> {
                            queueSeek(-1, keyEvent.nativeKeyEvent.repeatCount)
                            true
                        }
                        KeyEvent.KEYCODE_DPAD_RIGHT -> {
                            queueSeek(1, keyEvent.nativeKeyEvent.repeatCount)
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
                    subtitleView?.apply {
                        visibility = View.VISIBLE
                        setApplyEmbeddedStyles(false)
                        setApplyEmbeddedFontSizes(false)
                        setStyle(
                            CaptionStyleCompat(
                                0xFFFFFFFF.toInt(),
                                0x80000000.toInt(),
                                0x00000000,
                                CaptionStyleCompat.EDGE_TYPE_OUTLINE,
                                0xFF000000.toInt(),
                                null
                            )
                        )
                        setFractionalTextSize(0.055f)
                    }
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
            val transcodeRetryFocusRequester = remember { FocusRequester() }
            LaunchedEffect(Unit) {
                delay(40)
                runCatching { transcodeRetryFocusRequester.requestFocus() }
            }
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
                            Button(
                                modifier = Modifier.focusRequester(transcodeRetryFocusRequester),
                                onClick = {
                                    switchModeOrTrack(
                                        requestedMode = "TRANSCODE",
                                        audioIdx = session?.selectedAudioStreamIndex,
                                        subRef = session?.selectedSubtitleRef
                                    )
                                }
                            ) {
                                Text(stringResource(R.string.player_switch_transcode))
                            }
                            OutlinedButton(onClick = { closeWithSave(forceCompleted = false) }) {
                                Text(stringResource(R.string.btn_back))
                            }
                        }
                    }
                }
            }
        }

        // On-screen controls: title and clock at the top, timeline and buttons at the bottom
        // over gradients (auto-hides while playing; stays visible when paused).
        // Remote keys: Left/Right on the timeline seek, OK pauses, Down moves to the buttons.
        AnimatedVisibility(
            visible = showOverlay && !hasError && !upNextActive,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            val displayPos = pendingSeekTargetMs ?: if (isScrubbing) scrubPosMs else currentPosMs
            val safeDur = durationMs.coerceAtLeast(1L)
            val progressFraction = (displayPos.toFloat() / safeDur.toFloat()).coerceIn(0f, 1f)
            var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
            LaunchedEffect(Unit) {
                while (true) {
                    nowMs = System.currentTimeMillis()
                    delay(10_000)
                }
            }
            val timeFormat = remember { android.text.format.DateFormat.getTimeFormat(context) }
            val (mainTitle, subTitle) = remember(title) { splitPlayerTitle(title) }

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(Unit) { detectTapGestures { bumpOverlayTimer() } }
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(130.dp)
                        .background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.75f), Color.Transparent)))
                )
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .height(230.dp)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.9f))))
                )

                Column(
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(start = 48.dp, top = 27.dp)
                        .fillMaxWidth(0.62f)
                ) {
                    Text(
                        text = mainTitle,
                        color = Color.White,
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.ExtraBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (subTitle != null) {
                        Text(
                            text = subTitle,
                            color = Color(0xFFC9D1DC),
                            style = MaterialTheme.typography.bodyMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Column(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(end = 48.dp, top = 27.dp),
                    horizontalAlignment = Alignment.End
                ) {
                    Text(
                        text = timeFormat.format(java.util.Date(nowMs)),
                        color = Color.White,
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold
                    )
                    if (durationMs > 0) {
                        val endsAt = nowMs + (durationMs - displayPos).coerceAtLeast(0L)
                        Text(
                            text = stringResource(R.string.player_ends_at, timeFormat.format(java.util.Date(endsAt))),
                            color = Color(0xFFC9D1DC),
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }

                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .padding(start = 48.dp, end = 48.dp, bottom = 27.dp)
                ) {
                    // Timeline: holds focus in row 1; the key handler above seeks and pauses
                    var timelineFocused by remember { mutableStateOf(false) }
                    BoxWithConstraints(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(24.dp)
                            .focusRequester(playPauseFocusRequester)
                            .onFocusChanged {
                                timelineFocused = it.isFocused
                                if (it.isFocused) {
                                    focusedRow = 1
                                    bumpOverlayTimer()
                                }
                            }
                            .focusProperties { down = modeButtonFocusRequester }
                            .focusable(),
                        contentAlignment = Alignment.CenterStart
                    ) {
                        val trackHeight = if (timelineFocused) 6.dp else 4.dp
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(trackHeight)
                                .background(Color.White.copy(alpha = 0.25f), RoundedCornerShape(3.dp))
                        )
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(progressFraction)
                                .height(trackHeight)
                                .background(Color(0xFF38BDF8), RoundedCornerShape(3.dp))
                        )
                        if (timelineFocused) {
                            val thumbX = maxWidth * progressFraction
                            Box(
                                modifier = Modifier
                                    .offset(x = thumbX - 12.dp)
                                    .size(24.dp)
                                    .background(Color(0xFF38BDF8).copy(alpha = 0.45f), CircleShape)
                                    .padding(4.dp)
                                    .background(Color.White, CircleShape)
                            )
                            val pending = pendingSeekTargetMs
                            if (pending != null) {
                                val delta = pending - currentPosMs
                                val sign = if (delta >= 0) "+" else "−"
                                Text(
                                    text = "$sign${formatTimeMs(kotlin.math.abs(delta))} · ${formatTimeMs(pending)}",
                                    color = Color.White,
                                    style = MaterialTheme.typography.labelLarge,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    modifier = Modifier
                                        .offset(
                                            x = (thumbX - 60.dp).coerceIn(0.dp, (maxWidth - 140.dp).coerceAtLeast(0.dp)),
                                            y = (-30).dp
                                        )
                                        .background(Color.Black.copy(alpha = 0.7f), RoundedCornerShape(6.dp))
                                        .padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = formatTimeMs(displayPos),
                            color = Color.White,
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = "−" + formatTimeMs((durationMs - displayPos).coerceAtLeast(0L)),
                            color = Color(0xFFC9D1DC),
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.SemiBold
                        )
                    }

                    Spacer(Modifier.height(12.dp))

                    // Row 2: track and mode choices, play/pause in the middle, next episode on the right
                    val toRow2 = {
                        focusedRow = 2
                        bumpOverlayTimer()
                    }
                    val currentAudio = audioStreams.firstOrNull { it.streamIndex == session?.selectedAudioStreamIndex }
                    val audioValue = currentAudio?.let { shortAudioLabel(it) } ?: "—"
                    val subRef = session?.selectedSubtitleRef?.takeIf { it.isNotBlank() }
                    val subValue = when {
                        subRef == null -> stringResource(R.string.player_subtitles_off)
                        subRef.startsWith("stream:") -> embeddedSubs
                            .firstOrNull { "stream:${it.streamIndex}" == subRef }
                            ?.let { shortLanguage(it.language) ?: it.title }
                        subRef.startsWith("sidecar:") -> mediaFile.sidecars
                            .firstOrNull { "sidecar:${it.id}" == subRef }
                            ?.let { shortLanguage(it.language) ?: it.fileName }
                        else -> null
                    } ?: "✓"
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            modifier = Modifier.weight(1f),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            PlayerPill(
                                icon = Icons.Default.VolumeUp,
                                label = stringResource(R.string.player_audio),
                                value = audioValue,
                                modifier = Modifier
                                    .focusRequester(modeButtonFocusRequester)
                                    .focusProperties { up = playPauseFocusRequester },
                                onFocused = toRow2,
                                onClick = {
                                    activePanel = if (activePanel == "AUDIO") null else "AUDIO"
                                    bumpOverlayTimer()
                                }
                            )
                            PlayerPill(
                                icon = Icons.Default.ClosedCaption,
                                label = stringResource(R.string.player_subtitles),
                                value = subValue,
                                modifier = Modifier.focusProperties { up = playPauseFocusRequester },
                                onFocused = toRow2,
                                onClick = {
                                    activePanel = if (activePanel == "SUB") null else "SUB"
                                    bumpOverlayTimer()
                                }
                            )
                            PlayerPill(
                                icon = Icons.Default.Settings,
                                label = stringResource(R.string.player_mode),
                                value = session?.let { playbackModeLabel(it.selectedMode) } ?: "—",
                                modifier = Modifier.focusProperties { up = playPauseFocusRequester },
                                onFocused = toRow2,
                                onClick = {
                                    activePanel = if (activePanel == "MODE") null else "MODE"
                                    bumpOverlayTimer()
                                }
                            )
                        }

                        var playFocused by remember { mutableStateOf(false) }
                        Surface(
                            onClick = { togglePlayPause() },
                            shape = CircleShape,
                            color = if (playFocused) Color.White else Color.White.copy(alpha = 0.14f),
                            modifier = Modifier
                                .padding(horizontal = 16.dp)
                                .size(52.dp)
                                .focusProperties { up = playPauseFocusRequester }
                                .onFocusChanged {
                                    playFocused = it.isFocused
                                    if (it.isFocused) toRow2()
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                    contentDescription = null,
                                    tint = if (playFocused) Color(0xFF0B0F14) else Color.White,
                                    modifier = Modifier.size(28.dp)
                                )
                            }
                        }

                        Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                            if (hasNextEpisode && onNextEpisode != null) {
                                PlayerPill(
                                    icon = Icons.Default.SkipNext,
                                    label = stringResource(R.string.btn_next_episode),
                                    value = null,
                                    modifier = Modifier.focusProperties { up = playPauseFocusRequester },
                                    onFocused = toRow2,
                                    onClick = { closeWithSave(forceCompleted = true, afterSave = onNextEpisode) }
                                )
                            }
                        }
                    }
                }
            }
        }

        // "Next episode in N s" card after an episode ends
        if (upNextActive && !hasError) {
            UpNextOverlay(
                secondsLeft = upNextSecondsLeft,
                nextLabel = upNextLabel,
                onPlayNow = { startNextEpisodeNow() },
                onCancel = { cancelUpNext() }
            )
        }

        // Centered Modal Popup List for Playback Mode, Audio Track, or Subtitles
        if (activePanel != null && !hasError) {
            val sidecarBadgeText = stringResource(R.string.player_sidecar_badge)
            val bitmapBadgeText = stringResource(R.string.player_bitmap_badge)

            val popupTitle = when (activePanel) {
                "AUDIO" -> stringResource(R.string.player_select_audio)
                "SUB" -> stringResource(R.string.player_select_subtitles)
                else -> stringResource(R.string.player_mode)
            }

            val options: List<PopupOption> = when (activePanel) {
                "MODE" -> {
                    listOf(
                        "AUTO" to stringResource(R.string.mode_auto),
                        "DIRECT_PLAY" to stringResource(R.string.mode_direct_play),
                        "DIRECT_STREAM" to stringResource(R.string.mode_direct_stream),
                        "TRANSCODE" to stringResource(R.string.mode_transcode)
                    ).map { (modeCode, label) ->
                        PopupOption(
                            id = modeCode,
                            label = label,
                            badge = modeCode,
                            selected = session?.selectedMode == modeCode,
                            onSelect = {
                                switchModeOrTrack(
                                    requestedMode = modeCode,
                                    audioIdx = session?.selectedAudioStreamIndex,
                                    subRef = session?.selectedSubtitleRef
                                )
                            }
                        )
                    }
                }
                "AUDIO" -> {
                    audioStreams.map { stream ->
                        val label = formatAudioTrackLabel(stream, context.getString(R.string.player_audio_n, stream.streamIndex))
                        PopupOption(
                            id = "audio:${stream.streamIndex}",
                            label = label,
                            badge = listOfNotNull(
                                stream.codec.uppercase().takeIf { it.isNotBlank() },
                                channelsLabel(stream.channels)
                            ).joinToString(" "),
                            selected = session?.selectedAudioStreamIndex == stream.streamIndex,
                            onSelect = {
                                rememberAudioChoice(stream)
                                if (session?.protocol == "HLS") {
                                    switchModeOrTrack(
                                        requestedMode = session?.selectedMode ?: "TRANSCODE",
                                        audioIdx = stream.streamIndex,
                                        subRef = session?.selectedSubtitleRef
                                    )
                                } else {
                                    val updated = session?.copy(selectedAudioStreamIndex = stream.streamIndex)
                                    session = updated
                                    applySelectedTracks(exoPlayer.currentTracks, updated)
                                    activePanel = null
                                    bumpOverlayTimer()
                                }
                            }
                        )
                    }
                }
                "SUB" -> {
                    val offOpt = PopupOption(
                        id = "off",
                        label = stringResource(R.string.player_subtitles_off),
                        selected = session?.selectedSubtitleRef.isNullOrBlank(),
                        onSelect = {
                            rememberSubtitleChoice(null)
                            if (session?.protocol == "HLS") {
                                switchModeOrTrack(
                                    requestedMode = session?.selectedMode ?: "TRANSCODE",
                                    audioIdx = session?.selectedAudioStreamIndex,
                                    subRef = ""
                                )
                            } else {
                                val updated = session?.copy(selectedSubtitleRef = null)
                                session = updated
                                applySelectedTracks(exoPlayer.currentTracks, updated)
                                activePanel = null
                                bumpOverlayTimer()
                            }
                        }
                    )
                    val embeddedOpts = embeddedSubs.map { sub ->
                        val ref = "stream:${sub.streamIndex}"
                        val label = listOfNotNull(
                            sub.language?.uppercase(),
                            compactTrackTitle(sub.title) ?: sub.codec.uppercase()
                        ).joinToString(" · ").ifBlank { context.getString(R.string.player_track_n, sub.streamIndex) }
                        val badge = when {
                            sub.isBitmapSubtitle -> bitmapBadgeText
                            sub.isSdh -> "SDH"
                            else -> sub.codec.uppercase()
                        }
                        PopupOption(
                            id = ref,
                            label = label,
                            badge = badge,
                            selected = session?.selectedSubtitleRef == ref,
                            onSelect = {
                                rememberSubtitleChoice(ref)
                                if (sub.isBitmapSubtitle || session?.protocol == "HLS") {
                                    switchModeOrTrack(
                                        requestedMode = if (sub.isBitmapSubtitle) "TRANSCODE" else (session?.selectedMode ?: "TRANSCODE"),
                                        audioIdx = session?.selectedAudioStreamIndex,
                                        subRef = ref
                                    )
                                } else {
                                    val updated = session?.copy(selectedSubtitleRef = ref)
                                    session = updated
                                    applySelectedTracks(exoPlayer.currentTracks, updated)
                                    activePanel = null
                                    bumpOverlayTimer()
                                }
                            }
                        )
                    }
                    val sidecarOpts = mediaFile.sidecars.map { sc ->
                        val ref = "sidecar:${sc.id}"
                        val label = listOfNotNull(sc.language?.uppercase(), sc.fileName).joinToString(" · ")
                        PopupOption(
                            id = ref,
                            label = label,
                            badge = sidecarBadgeText,
                            selected = session?.selectedSubtitleRef == ref,
                            onSelect = {
                                rememberSubtitleChoice(ref)
                                if (session?.protocol == "HLS") {
                                    switchModeOrTrack(
                                        requestedMode = session?.selectedMode ?: "TRANSCODE",
                                        audioIdx = session?.selectedAudioStreamIndex,
                                        subRef = ref
                                    )
                                } else {
                                    val updated = session?.copy(selectedSubtitleRef = ref)
                                    session = updated
                                    applySelectedTracks(exoPlayer.currentTracks, updated)
                                    activePanel = null
                                    bumpOverlayTimer()
                                }
                            }
                        )
                    }
                    listOf(offOpt) + embeddedOpts + sidecarOpts
                }
                else -> emptyList()
            }

            // The panel itself holds the focus and moves this index. Focusing the rows does not work for long
            // lists: LazyColumn creates only visible rows, so a selected row below the fold cannot take focus.
            var popupIndex by remember(activePanel) {
                mutableIntStateOf(options.indexOfFirst { it.selected }.coerceAtLeast(0))
            }
            var popupSelectPressed by remember(activePanel) { mutableStateOf(false) }
            val popupListState = remember(activePanel) { LazyListState(firstVisibleItemIndex = popupIndex) }
            LaunchedEffect(popupListState, popupIndex) {
                // Wait for layout, then keep the highlighted row about a third down the list
                withFrameNanos { }
                val viewportHeight = popupListState.layoutInfo.viewportSize.height
                popupListState.scrollToItem(popupIndex, -viewportHeight / 3)
            }

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.35f))
                    .pointerInput(Unit) {
                        detectTapGestures {
                            activePanel = null
                            bumpOverlayTimer()
                        }
                    },
                contentAlignment = Alignment.CenterEnd
            ) {
                // Choices slide in as a panel on the right, so the picture stays visible
                Surface(
                    modifier = Modifier
                        .fillMaxHeight()
                        .width(480.dp)
                        .pointerInput(Unit) { detectTapGestures { } }
                        .focusRequester(popupFocusRequester)
                        .onKeyEvent { keyEvent ->
                            val isDown = keyEvent.type == KeyEventType.KeyDown
                            val isFirstDown = isDown && keyEvent.nativeKeyEvent.repeatCount == 0
                            when (keyEvent.nativeKeyEvent.keyCode) {
                                KeyEvent.KEYCODE_DPAD_UP -> {
                                    // A held key stops at the edge; a new press wraps around
                                    if (isDown && popupIndex > 0) {
                                        popupIndex--
                                    } else if (isFirstDown && options.isNotEmpty()) {
                                        popupIndex = options.lastIndex
                                    }
                                    true
                                }
                                KeyEvent.KEYCODE_DPAD_DOWN -> {
                                    if (isDown && popupIndex < options.lastIndex) {
                                        popupIndex++
                                    } else if (isFirstDown) {
                                        popupIndex = 0
                                    }
                                    true
                                }
                                KeyEvent.KEYCODE_DPAD_CENTER,
                                KeyEvent.KEYCODE_ENTER,
                                KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                                    // Act on release, so the release does not click the control focused next
                                    if (isFirstDown) {
                                        popupSelectPressed = true
                                    } else if (!isDown && popupSelectPressed) {
                                        popupSelectPressed = false
                                        options.getOrNull(popupIndex)?.onSelect?.invoke()
                                    }
                                    true
                                }
                                else -> false
                            }
                        }
                        .focusable(),
                    color = Color(0xFF0B0F14).copy(alpha = 0.96f)
                ) {
                    Column(modifier = Modifier.padding(start = 24.dp, end = 48.dp, top = 27.dp, bottom = 27.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = popupTitle,
                                color = Color.White,
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold
                            )
                            IconButton(
                                onClick = {
                                    activePanel = null
                                    bumpOverlayTimer()
                                },
                                modifier = Modifier.focusProperties { canFocus = false }
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Close,
                                    contentDescription = null,
                                    tint = Color(0xFF94A3B8)
                                )
                            }
                        }

                        Spacer(Modifier.height(12.dp))
                        HorizontalDivider(color = Color(0xFF1E293B))
                        Spacer(Modifier.height(12.dp))

                        if (options.isEmpty()) {
                            Text(
                                text = stringResource(R.string.player_no_audio_tracks),
                                color = Color(0xFF94A3B8),
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(vertical = 12.dp)
                            )
                        } else {
                            LazyColumn(
                                state = popupListState,
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                itemsIndexed(options, key = { _, item -> item.id }) { index, opt ->
                                    PopupTrackListItem(
                                        option = opt,
                                        focused = index == popupIndex
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * Builds a case-insensitive exact-match pattern for a track title (e.g. "Дубляж", "LostFilm"),
 * used by the server's JavaScript RegExp to tell apart several tracks in the same language.
 */
private fun exactTitlePattern(title: String?): String? {
    val clean = title?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    val escaped = clean.replace(Regex("""[\\^$.|?*+()\[\]{}]""")) { "\\" + it.value }
    return "^\\s*$escaped\\s*$"
}

@Composable
private fun playbackModeLabel(mode: String): String = when (mode) {
    "AUTO" -> stringResource(R.string.mode_auto)
    "DIRECT_PLAY" -> stringResource(R.string.mode_direct_play)
    "DIRECT_STREAM" -> stringResource(R.string.mode_direct_stream)
    "TRANSCODE" -> stringResource(R.string.mode_transcode)
    else -> mode
}

@Composable
private fun UpNextOverlay(
    secondsLeft: Int,
    nextLabel: String?,
    onPlayNow: () -> Unit,
    onCancel: () -> Unit
) {
    val playNowFocusRequester = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        delay(40)
        runCatching { playNowFocusRequester.requestFocus() }
    }
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.55f))
            .padding(48.dp),
        contentAlignment = Alignment.BottomEnd
    ) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = Color(0xFF0B0F14).copy(alpha = 0.94f)
        ) {
            Column(modifier = Modifier.padding(24.dp)) {
                Text(
                    text = stringResource(R.string.up_next_countdown, secondsLeft),
                    color = Color.White,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold
                )
                if (!nextLabel.isNullOrBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = nextLabel,
                        color = Color(0xFF94A3B8),
                        style = MaterialTheme.typography.titleMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.widthIn(max = 520.dp)
                    )
                }
                Spacer(Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    PlayerPill(
                        icon = Icons.Default.SkipNext,
                        label = stringResource(R.string.btn_play_now),
                        value = null,
                        modifier = Modifier.focusRequester(playNowFocusRequester),
                        onFocused = {},
                        onClick = onPlayNow
                    )
                    PlayerPill(
                        icon = Icons.Default.Close,
                        label = stringResource(R.string.btn_cancel),
                        value = null,
                        onFocused = {},
                        onClick = onCancel
                    )
                }
            }
        }
    }
}

private fun formatAudioTrackLabel(stream: MediaStreamModel, fallback: String): String {
    // Codec and channels are in the badge
    return listOfNotNull(
        stream.language?.uppercase(),
        compactTrackTitle(stream.title)
    ).joinToString(" · ").ifBlank { fallback }
}

private val ENGLISH_LANGUAGE_NAMES: Set<String> by lazy {
    Locale.getISOLanguages().mapTo(HashSet()) { Locale(it).getDisplayLanguage(Locale.ENGLISH).lowercase(Locale.ROOT) }
}

/** Codec, bitrate or channel layout on its own, e.g. "E-AC-3", "192 kbps", "2.0 (stereo)". */
private val TECHNICAL_TITLE_PART = Regex(
    """(e-?)?ac-?3|(he-)?aac|dts(-?(hd|x))?(\s*ma)?|truehd|flac|opus|mp3|l?pcm|\d+([.,]\d+)?\s*[km]bps|\d\.\d(\s*\(.*\))?""",
    RegexOption.IGNORE_CASE
)

/**
 * Releases with many tracks use titles like "Ukrainian | AC-3 | 2.0 | 192 kbps | DUB | Studio", which all
 * start the same. Drops the parts already shown elsewhere and keeps what tells the tracks apart.
 */
private fun compactTrackTitle(title: String?): String? {
    val clean = title?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    if ('|' !in clean) return clean
    return clean.split('|')
        .map { it.trim() }
        .filter {
            it.isNotEmpty() && !TECHNICAL_TITLE_PART.matches(it) && it.lowercase(Locale.ROOT) !in ENGLISH_LANGUAGE_NAMES
        }
        .joinToString(" · ")
        .ifEmpty { null }
}

@Composable
private fun PopupTrackListItem(
    option: PopupOption,
    focused: Boolean
) {
    Surface(
        onClick = option.onSelect,
        // Still clickable by touch or mouse; the panel handles the remote's keys
        modifier = Modifier
            .fillMaxWidth()
            .focusProperties { canFocus = false },
        shape = RoundedCornerShape(10.dp),
        color = when {
            focused -> Color.White
            option.selected -> Color.White.copy(alpha = 0.10f)
            else -> Color.Transparent
        },
        contentColor = if (focused) Color(0xFF0B0F14) else Color.White
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f)
            ) {
                Icon(
                    imageVector = if (option.selected) Icons.Default.RadioButtonChecked else Icons.Default.RadioButtonUnchecked,
                    contentDescription = null,
                    tint = when {
                        focused -> Color(0xFF0B0F14)
                        option.selected -> Color(0xFF38BDF8)
                        else -> Color(0xFF6B7686)
                    },
                    modifier = Modifier.size(20.dp)
                )
                Spacer(Modifier.width(12.dp))
                Text(
                    text = option.label,
                    color = if (focused) Color(0xFF0B0F14) else Color.White,
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = if (option.selected) FontWeight.SemiBold else FontWeight.Normal,
                    maxLines = if (focused) 4 else 2,
                    overflow = TextOverflow.Ellipsis
                )
            }

            if (!option.badge.isNullOrBlank()) {
                Spacer(Modifier.width(12.dp))
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = if (focused) Color(0xFF0B0F14).copy(alpha = 0.08f) else Color.White.copy(alpha = 0.10f)
                ) {
                    Text(
                        text = option.badge,
                        color = if (focused) Color(0xFF334155) else Color(0xFFAEB7C4),
                        style = MaterialTheme.typography.labelSmall,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }
            } else if (option.selected) {
                Spacer(Modifier.width(12.dp))
                Icon(
                    imageVector = Icons.Default.Check,
                    contentDescription = null,
                    tint = Color(0xFF4ADE80),
                    modifier = Modifier.size(18.dp)
                )
            }
        }
    }
}

/** Button of the player's bottom row: icon, name and current value; solid white when focused. */
@Composable
private fun PlayerPill(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    value: String?,
    onFocused: () -> Unit,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    var focused by remember { mutableStateOf(false) }
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(18.dp),
        color = if (focused) Color.White else Color.White.copy(alpha = 0.14f),
        contentColor = if (focused) Color(0xFF0B0F14) else Color.White,
        modifier = modifier
            .height(36.dp)
            .onFocusChanged {
                focused = it.isFocused
                if (it.isFocused) onFocused()
            }
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(horizontal = 14.dp)
        ) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp))
            // The name shows while focused; at rest the icon and value are enough
            if (focused || value == null) {
                Spacer(Modifier.width(6.dp))
                Text(label, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
            if (value != null) {
                Spacer(Modifier.width(6.dp))
                Text(
                    text = value,
                    style = MaterialTheme.typography.labelLarge,
                    color = if (focused) Color(0xFF334155) else Color(0xFFAEB7C4),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = 140.dp)
                )
            }
        }
    }
}

/** "Series · S1E3 Episode" -> ("Series", "S1E3 Episode"); a movie title stays whole. */
private fun splitPlayerTitle(title: String): Pair<String, String?> {
    val i = title.indexOf(" · ")
    return if (i > 0) title.substring(0, i) to title.substring(i + 3).trim().ifEmpty { null } else title to null
}

private fun channelsLabel(channels: Int?): String? = when (channels) {
    null -> null
    1 -> "1.0"
    2 -> "2.0"
    6 -> "5.1"
    8 -> "7.1"
    else -> "${channels}ch"
}

/** "RU 5.1" from the track's language and channel count. */
private fun shortAudioLabel(stream: MediaStreamModel): String {
    return listOfNotNull(shortLanguage(stream.language) ?: stream.title, channelsLabel(stream.channels)).joinToString(" ").ifEmpty { "#${stream.streamIndex}" }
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
