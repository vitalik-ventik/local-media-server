package com.localmediaserver.tv.data

import android.content.Context
import android.net.Uri
import android.net.wifi.WifiManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.concurrent.TimeUnit

/** Watch progress of an item for this client (present only when the request carried clientId). */
data class ItemProgressModel(
    val positionMs: Long,
    val durationMs: Long,
    val isCompleted: Boolean,
    val watchedEpisodes: Int,
    val totalEpisodes: Int
) {
    val isInProgress: Boolean get() = !isCompleted && positionMs > 0
    val fraction: Float
        get() = if (durationMs > 0) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
    val allEpisodesWatched: Boolean get() = totalEpisodes > 0 && watchedEpisodes >= totalEpisodes
}

data class MediaItemModel(
    val id: String,
    val type: String,
    val title: String,
    val overview: String,
    val year: Int?,
    val posterUrl: String?,
    val isAnimation: Boolean,
    val backdropUrl: String? = null,
    val progress: ItemProgressModel? = null
)

data class CatalogPage(
    val items: List<MediaItemModel>,
    val hasMore: Boolean
)

data class CastMemberModel(
    val id: String,
    val name: String,
    val profileUrl: String?
)

data class MediaDetailsResponse(
    val item: MediaItemModel,
    val files: List<MediaFileModel>,
    val seasons: List<SeasonModel>,
    val cast: List<CastMemberModel>
)

data class MediaStreamModel(
    val streamIndex: Int,
    val streamType: String,
    val codec: String,
    val language: String?,
    val title: String?,
    val channels: Int?,
    val isSdh: Boolean,
    val isBitmapSubtitle: Boolean
)

data class SubtitleSidecarModel(
    val id: String,
    val fileName: String,
    val language: String?
)

data class MediaFileModel(
    val id: String,
    val fileName: String,
    val fileKind: String,
    val availability: String,
    val container: String?,
    val durationSeconds: Double?,
    val streams: List<MediaStreamModel>,
    val sidecars: List<SubtitleSidecarModel>
)

data class SeasonModel(
    val id: String,
    val seasonNumber: Int,
    val name: String
)

data class EpisodeModel(
    val id: String,
    val episodeNumber: Int,
    val seasonNumber: Int,
    val title: String,
    val files: List<MediaFileModel>,
    val positionMs: Long,
    val isCompleted: Boolean,
    /** Episode still from TMDB, when the server has one. */
    val stillUrl: String? = null,
    val overview: String = ""
)

data class PlaybackSessionModel(
    val sessionId: String,
    val selectedMode: String,
    val playbackUrl: String,
    val protocol: String,
    val positionMs: Long,
    val selectedAudioStreamIndex: Int?,
    val selectedSubtitleRef: String?
)

data class ContinueWatchingItemModel(
    val mediaItemId: String,
    val episodeId: String?,
    val title: String,
    val type: String,
    val year: Int?,
    val posterUrl: String?,
    val backdropUrl: String? = null,
    val positionMs: Long,
    val durationMs: Long,
    val seasonNumber: Int?,
    val episodeNumber: Int?,
    val episodeTitle: String?,
    val isUpNext: Boolean = false,
    val file: MediaFileModel? = null
)

data class DiscoveredServer(
    val baseUrl: String,
    val serverName: String
)

class ServerApiClient(private var baseUrl: String) {
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .build()

    fun setBaseUrl(url: String) {
        baseUrl = url.trim().trimEnd('/')
    }

    fun getBaseUrl(): String = baseUrl

    fun absoluteUrl(pathOrUrl: String?): String? {
        if (pathOrUrl.isNullOrBlank()) return null
        if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl
        return "$baseUrl$pathOrUrl"
    }

    private suspend fun getJson(path: String): JSONObject = withContext(Dispatchers.IO) {
        val req = Request.Builder().url("$baseUrl$path").build()
        client.newCall(req).execute().use { res ->
            val body = res.body?.string() ?: "{}"
            if (!res.isSuccessful) throw IllegalStateException(parseError(body, res.code))
            JSONObject(body)
        }
    }

    private suspend fun sendJson(method: String, path: String, payload: JSONObject): JSONObject =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("$baseUrl$path")
                .method(method, payload.toString().toRequestBody(jsonType))
                .build()
            client.newCall(req).execute().use { res ->
                val body = res.body?.string() ?: "{}"
                if (!res.isSuccessful) throw IllegalStateException(parseError(body, res.code))
                JSONObject(body)
            }
        }

    private fun parseError(body: String, code: Int): String {
        return try {
            val err = JSONObject(body).optJSONObject("error")
            err?.optString("message")?.takeIf { it.isNotBlank() } ?: "HTTP $code"
        } catch (_: Exception) {
            "HTTP $code"
        }
    }

    suspend fun getServerName(): String {
        val info = getJson("/api/v1/server/info")
        return info.optString("serverName", "Local Media Server")
    }

    suspend fun registerClient(installationId: String, friendlyName: String): String {
        val cap = JSONObject().apply {
            put("supportedContainers", JSONArray(listOf("mp4", "mkv", "matroska", "mov", "webm", "ts")))
            put("supportedVideoCodecs", JSONArray(listOf("h264", "avc", "hevc", "h265", "vp9")))
            put("maxVideoBitDepth", 10)
            put("maxWidth", 3840)
            put("maxHeight", 2160)
            // No AC3/E-AC3: Media3 has no software decoder for them, so they depend on the TV's own and
            // in practice play without sound or stutter. The server converts them to AAC on the fly instead.
            put("supportedAudioCodecs", JSONArray(listOf("aac", "mp3", "flac", "opus")))
            put("maxAudioChannels", 6)
            put("supportedTextSubtitles", JSONArray(listOf("srt", "subrip", "ass", "ssa", "tx3g", "webvtt")))
            put("supportsBitmapSubtitles", true)
            put("supportsHls", true)
        }
        val payload = JSONObject().apply {
            put("installationId", installationId)
            put("friendlyName", friendlyName)
            put("clientType", "ANDROID_TV")
            put("appVersion", com.localmediaserver.tv.BuildConfig.VERSION_NAME)
            put("capabilityProfile", cap)
        }
        val res = sendJson("POST", "/api/v1/clients/register", payload)
        return res.getJSONObject("client").getString("id")
    }

    private fun appendQuery(path: String, name: String, value: String?): String {
        val clean = value?.trim()
        if (clean.isNullOrEmpty()) return path
        val sep = if (path.contains('?')) '&' else '?'
        return "$path$sep$name=${Uri.encode(clean)}"
    }

    private fun appendLang(path: String, lang: String?): String = appendQuery(path, "lang", lang)

    suspend fun fetchCatalog(endpoint: String, lang: String? = null, clientId: String? = null): List<MediaItemModel> {
        val json = getJson(appendQuery(appendLang(endpoint, lang), "clientId", clientId))
        val arr = json.optJSONArray("items") ?: JSONArray()
        return (0 until arr.length()).map { i -> parseItem(arr.getJSONObject(i)) }
    }

    /** The server pages catalog lists (at most 100 per request); load every page. */
    /**
     * Loads items [offset, offset + count) of a paged catalog in requests of at most 100
     * (the server's cap). `hasMore` is false once the server returned a short page.
     */
    suspend fun fetchCatalogRange(
        endpoint: String,
        offset: Int,
        count: Int,
        lang: String?,
        clientId: String?
    ): CatalogPage {
        val maxPage = 100
        val all = mutableListOf<MediaItemModel>()
        var next = offset
        var hasMore = true
        while (all.size < count) {
            val want = minOf(maxPage, count - all.size)
            val page = fetchCatalog("$endpoint?limit=$want&offset=$next", lang, clientId)
            all += page
            next += page.size
            if (page.size < want) {
                hasMore = false
                break
            }
        }
        return CatalogPage(all, hasMore)
    }

    private fun parseItem(o: JSONObject): MediaItemModel {
        val p = o.optJSONObject("progress")
        return MediaItemModel(
            id = o.getString("id"),
            type = o.getString("type"),
            title = o.getString("title"),
            overview = o.optString("overview", ""),
            year = if (o.isNull("year")) null else o.optInt("year"),
            posterUrl = absoluteUrl(if (o.isNull("posterUrl")) null else o.optString("posterUrl")),
            isAnimation = o.optBoolean("is_animation", false),
            backdropUrl = absoluteUrl(if (o.isNull("backdropUrl")) null else o.optString("backdropUrl")),
            progress = p?.let {
                ItemProgressModel(
                    positionMs = it.optLong("positionMs", 0L),
                    durationMs = it.optLong("durationMs", 0L),
                    isCompleted = it.optBoolean("isCompleted", false),
                    watchedEpisodes = it.optInt("watchedEpisodes", 0),
                    totalEpisodes = it.optInt("totalEpisodes", 0)
                )
            }
        )
    }

    private fun parseFile(f: JSONObject): MediaFileModel {
        val sArr = f.optJSONArray("streams") ?: JSONArray()
        val streams = (0 until sArr.length()).map { i ->
            val s = sArr.getJSONObject(i)
            MediaStreamModel(
                streamIndex = s.getInt("stream_index"),
                streamType = s.getString("stream_type"),
                codec = s.optString("codec", ""),
                language = if (s.isNull("language")) null else s.optString("language"),
                title = if (s.isNull("title")) null else s.optString("title"),
                channels = if (s.isNull("channels")) null else s.optInt("channels"),
                isSdh = s.optInt("is_sdh", 0) == 1,
                isBitmapSubtitle = s.optInt("is_bitmap_subtitle", 0) == 1
            )
        }
        val scArr = f.optJSONArray("sidecars") ?: JSONArray()
        val sidecars = (0 until scArr.length()).map { i ->
            val sc = scArr.getJSONObject(i)
            SubtitleSidecarModel(
                id = sc.getString("id"),
                fileName = sc.getString("file_name"),
                language = if (sc.isNull("language")) null else sc.optString("language")
            )
        }
        return MediaFileModel(
            id = f.getString("id"),
            fileName = f.getString("file_name"),
            fileKind = f.optString("file_kind", "ORIGINAL"),
            availability = f.optString("availability", "AVAILABLE"),
            container = if (f.isNull("container")) null else f.optString("container"),
            durationSeconds = if (f.isNull("duration_seconds")) null else f.optDouble("duration_seconds"),
            streams = streams,
            sidecars = sidecars
        )
    }

    suspend fun getMediaItemDetails(
        mediaItemId: String,
        lang: String? = null,
        clientId: String? = null
    ): MediaDetailsResponse {
        val json = getJson(appendQuery(appendLang("/api/v1/media-items/$mediaItemId", lang), "clientId", clientId))
        val item = parseItem(json.getJSONObject("item"))
        val fArr = json.optJSONArray("files") ?: JSONArray()
        val files = (0 until fArr.length()).map { parseFile(fArr.getJSONObject(it)) }
        val sArr = json.optJSONArray("seasons") ?: JSONArray()
        val seasons = (0 until sArr.length()).map { i ->
            val s = sArr.getJSONObject(i)
            SeasonModel(s.getString("id"), s.getInt("season_number"), s.getString("name"))
        }
        val cArr = json.optJSONArray("cast") ?: JSONArray()
        val cast = (0 until cArr.length()).mapNotNull { i ->
            val c = cArr.optJSONObject(i) ?: return@mapNotNull null
            val name = c.optString("name", "").trim()
            if (name.isEmpty()) return@mapNotNull null
            CastMemberModel(
                id = c.optString("id", i.toString()),
                name = name,
                profileUrl = absoluteUrl(if (c.isNull("profileUrl")) null else c.optString("profileUrl"))
            )
        }
        return MediaDetailsResponse(item = item, files = files, seasons = seasons, cast = cast)
    }

    suspend fun getSeasonEpisodes(seasonId: String, clientId: String?, lang: String? = null): List<EpisodeModel> {
        val json = getJson(appendQuery(appendLang("/api/v1/seasons/$seasonId/episodes", lang), "clientId", clientId))
        val arr = json.optJSONArray("episodes") ?: JSONArray()
        return (0 until arr.length()).map { i ->
            val e = arr.getJSONObject(i)
            val fArr = e.optJSONArray("files") ?: JSONArray()
            val prog = e.optJSONObject("progress")
            EpisodeModel(
                id = e.getString("id"),
                episodeNumber = e.getInt("episode_number"),
                seasonNumber = e.optInt("season_number", 1),
                title = e.getString("title"),
                files = (0 until fArr.length()).map { parseFile(fArr.getJSONObject(it)) },
                positionMs = prog?.optLong("position_ms", 0L) ?: 0L,
                isCompleted = prog?.optInt("is_completed", 0) == 1,
                stillUrl = absoluteUrl(if (e.isNull("stillUrl")) null else e.optString("stillUrl")),
                overview = e.optString("overview", "")
            )
        }
    }

    suspend fun getContinueWatching(clientId: String, lang: String? = null): List<ContinueWatchingItemModel> {
        val json = getJson(appendLang("/api/v1/clients/$clientId/continue-watching", lang))
        val arr = json.optJSONArray("items") ?: JSONArray()
        return (0 until arr.length()).map { i ->
            val r = arr.getJSONObject(i)
            val fileObj = r.optJSONObject("file")
            ContinueWatchingItemModel(
                mediaItemId = r.getString("media_item_id"),
                episodeId = if (r.isNull("episode_id")) null else r.optString("episode_id"),
                title = r.getString("title"),
                type = r.getString("type"),
                year = if (r.isNull("year")) null else r.optInt("year"),
                posterUrl = absoluteUrl(if (r.isNull("posterUrl")) null else r.optString("posterUrl")),
                backdropUrl = absoluteUrl(if (r.isNull("backdropUrl")) null else r.optString("backdropUrl")),
                positionMs = r.optLong("position_ms", 0L),
                durationMs = r.optLong("duration_ms", 0L),
                seasonNumber = if (r.isNull("season_number")) null else r.optInt("season_number"),
                episodeNumber = if (r.isNull("episode_number")) null else r.optInt("episode_number"),
                episodeTitle = if (r.isNull("episode_title")) null else r.optString("episode_title"),
                isUpNext = r.optBoolean("is_up_next", false),
                file = fileObj?.let { parseFile(it) }
            )
        }
    }

    suspend fun getNextEpisode(seriesId: String, clientId: String?, lang: String? = null): EpisodeModel? {
        val json = getJson(appendQuery(appendLang("/api/v1/series/$seriesId/next-episode", lang), "clientId", clientId))
        val ep = json.optJSONObject("nextEpisode") ?: return null
        val fArr = ep.optJSONArray("files") ?: JSONArray()
        return EpisodeModel(
            id = ep.getString("id"),
            episodeNumber = ep.getInt("episode_number"),
            seasonNumber = ep.optInt("season_number", 1),
            title = ep.getString("title"),
            files = (0 until fArr.length()).map { parseFile(fArr.getJSONObject(it)) },
            positionMs = ep.optLong("position_ms", 0L),
            isCompleted = ep.optInt("is_completed", 0) == 1,
            stillUrl = absoluteUrl(if (ep.isNull("stillUrl")) null else ep.optString("stillUrl")),
            overview = ep.optString("overview", "")
        )
    }

    suspend fun startPlaybackSession(
        clientId: String,
        mediaFileId: String,
        mode: String = "AUTO",
        startPositionMs: Long = 0L
    ): PlaybackSessionModel {
        val payload = JSONObject().apply {
            put("clientId", clientId)
            put("mediaFileId", mediaFileId)
            put("requestedMode", mode)
            put("startPositionMs", startPositionMs)
        }
        val res = sendJson("POST", "/api/v1/playback/sessions", payload)
        return PlaybackSessionModel(
            sessionId = res.getString("sessionId"),
            selectedMode = res.getString("selectedMode"),
            playbackUrl = absoluteUrl(res.getString("playbackUrl"))!!,
            protocol = res.getString("protocol"),
            positionMs = res.optLong("positionMs", 0L),
            selectedAudioStreamIndex = if (res.isNull("selectedAudioStreamIndex")) null else res.optInt("selectedAudioStreamIndex"),
            selectedSubtitleRef = if (res.isNull("selectedSubtitleRef")) null else res.optString("selectedSubtitleRef")
        )
    }

    suspend fun switchPlaybackMode(
        sessionId: String,
        requestedMode: String,
        currentPositionMs: Long,
        audioIdx: Int?,
        subRef: String?
    ): PlaybackSessionModel {
        val payload = JSONObject().apply {
            put("requestedMode", requestedMode)
            put("currentPositionMs", currentPositionMs)
            if (audioIdx != null) put("selectedAudioStreamIndex", audioIdx)
            if (subRef != null) {
                put("selectedSubtitleRef", if (subRef.isBlank()) JSONObject.NULL else subRef)
            }
        }
        val res = sendJson("POST", "/api/v1/playback/sessions/$sessionId/switch-mode", payload)
        return PlaybackSessionModel(
            sessionId = res.getString("sessionId"),
            selectedMode = res.getString("selectedMode"),
            playbackUrl = absoluteUrl(res.getString("playbackUrl"))!!,
            protocol = res.getString("protocol"),
            positionMs = res.optLong("positionMs", 0L),
            selectedAudioStreamIndex = if (res.isNull("selectedAudioStreamIndex")) null else res.optInt("selectedAudioStreamIndex"),
            selectedSubtitleRef = if (res.isNull("selectedSubtitleRef")) null else res.optString("selectedSubtitleRef")
        )
    }

    suspend fun saveProgress(clientId: String, mediaItemId: String, episodeId: String?, posMs: Long, durMs: Long) {
        val payload = JSONObject().apply {
            put("clientId", clientId)
            put("mediaItemId", mediaItemId)
            if (episodeId != null) put("episodeId", episodeId)
            put("positionMs", posMs)
            put("durationMs", durMs)
        }
        sendJson("PUT", "/api/v1/progress", payload)
    }

    suspend fun markWatched(clientId: String, mediaItemId: String, episodeId: String?, watched: Boolean) {
        val payload = JSONObject().apply {
            put("clientId", clientId)
            put("mediaItemId", mediaItemId)
            if (episodeId != null) put("episodeId", episodeId)
            put("watched", watched)
        }
        sendJson("POST", "/api/v1/progress/mark-watched", payload)
    }

    /** Keeps the server-side session (and its ffmpeg process) alive, also while paused. */
    suspend fun heartbeat(sessionId: String, positionMs: Long, state: String) {
        sendJson(
            "POST",
            "/api/v1/playback/sessions/$sessionId/heartbeat",
            JSONObject().apply {
                put("positionMs", positionMs)
                put("state", state)
            }
        )
    }

    suspend fun closeSession(sessionId: String) = withContext(Dispatchers.IO) {
        val req = Request.Builder().url("$baseUrl/api/v1/playback/sessions/$sessionId").delete().build()
        runCatching { client.newCall(req).execute().close() }
    }

    suspend fun getGlobalTrackPreferences(): Triple<String, String, Boolean> {
        val json = getJson("/api/v1/track-preferences")
        val arr = json.optJSONArray("preferences") ?: JSONArray()
        var audioLang = ""
        var subLang = ""
        var preferSdh = false
        for (i in 0 until arr.length()) {
            val p = arr.getJSONObject(i)
            if (p.optString("scopeType") == "GLOBAL") {
                val langs = p.optJSONArray("preferredLanguages")
                val firstLang = if (langs != null && langs.length() > 0) langs.optString(0, "") else ""
                when (p.optString("streamType")) {
                    "AUDIO" -> audioLang = firstLang
                    "SUBTITLE" -> {
                        subLang = firstLang
                        preferSdh = p.optBoolean("preferSdh", false)
                    }
                }
            }
        }
        return Triple(audioLang, subLang, preferSdh)
    }

    /**
     * Saves a scoped track preference (e.g. SERIES / MOVIE) so the server picks the same
     * track for the next episode. [titlePattern] must already be a regex-safe pattern.
     */
    suspend fun saveTrackPreference(
        scopeType: String,
        scopeId: String,
        streamType: String,
        preferredLanguages: List<String>,
        preferSdh: Boolean = false,
        titlePattern: String? = null,
        preferredChannels: Int? = null,
        trackOrdinal: Int? = null
    ) {
        sendJson(
            "PUT",
            "/api/v1/track-preferences",
            JSONObject().apply {
                put("scopeType", scopeType)
                put("scopeId", scopeId)
                put("streamType", streamType)
                put("preferredLanguages", JSONArray(preferredLanguages))
                put("preferSdh", preferSdh)
                put("preferredTitlePattern", titlePattern ?: JSONObject.NULL)
                put("preferredChannels", preferredChannels ?: JSONObject.NULL)
                put("preferredTrackOrdinal", trackOrdinal ?: JSONObject.NULL)
            }
        )
    }

    suspend fun saveGlobalTrackPreferences(audioLang: String, subLang: String, preferSdh: Boolean) {
        sendJson(
            "PUT",
            "/api/v1/track-preferences",
            JSONObject().apply {
                put("scopeType", "GLOBAL")
                put("streamType", "AUDIO")
                put("preferredLanguages", if (audioLang.isNotBlank()) JSONArray(listOf(audioLang)) else JSONArray())
            }
        )
        sendJson(
            "PUT",
            "/api/v1/track-preferences",
            JSONObject().apply {
                put("scopeType", "GLOBAL")
                put("streamType", "SUBTITLE")
                put("preferredLanguages", if (subLang.isNotBlank()) JSONArray(listOf(subLang)) else JSONArray())
                put("preferSdh", preferSdh)
            }
        )
    }
}

object LanDiscovery {
    suspend fun discoverServers(context: Context, port: Int = 3000): List<DiscoveredServer> =
        withContext(Dispatchers.IO) {
            val prefix = getLocalSubnetPrefix(context) ?: return@withContext emptyList()
            val probeClient = OkHttpClient.Builder()
                .connectTimeout(400, TimeUnit.MILLISECONDS)
                .readTimeout(600, TimeUnit.MILLISECONDS)
                .build()

            coroutineScope {
                (1..254).chunked(32).flatMap { batch ->
                    batch.map { hostOctet ->
                        async {
                            val candidateUrl = "http://$prefix.$hostOctet:$port"
                            try {
                                val req = Request.Builder().url("$candidateUrl/api/v1/server/info").build()
                                probeClient.newCall(req).execute().use { res ->
                                    if (res.isSuccessful) {
                                        val body = res.body?.string() ?: return@async null
                                        val name = JSONObject(body).optString("serverName", "Local Media Server")
                                        DiscoveredServer(candidateUrl, name)
                                    } else null
                                }
                            } catch (_: Exception) {
                                null
                            }
                        }
                    }.awaitAll().filterNotNull()
                }
            }
        }

    private fun getLocalSubnetPrefix(context: Context): String? {
        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val parts = addr.hostAddress?.split(".") ?: continue
                        if (parts.size == 4) return "${parts[0]}.${parts[1]}.${parts[2]}"
                    }
                }
            }
        }
        val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        val ip = wm?.connectionInfo?.ipAddress ?: 0
        if (ip != 0) {
            return "${ip and 0xff}.${ip shr 8 and 0xff}.${ip shr 16 and 0xff}"
        }
        return null
    }
}
