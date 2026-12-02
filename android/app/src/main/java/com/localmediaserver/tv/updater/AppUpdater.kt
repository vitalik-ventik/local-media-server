package com.localmediaserver.tv.updater

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.localmediaserver.tv.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

data class ReleaseInfo(
    val versionName: String,
    val tagName: String,
    val releaseNotes: String,
    val apkDownloadUrl: String?,
    val apkSizeBytes: Long,
    val htmlUrl: String
)

sealed class UpdateCheckResult {
    data class UpdateAvailable(val release: ReleaseInfo, val repo: String) : UpdateCheckResult()
    data class UpToDate(val currentVersion: String, val latestRemoteVersion: String, val repo: String) : UpdateCheckResult()
    data class Error(val message: String, val repo: String) : UpdateCheckResult()
}

object AppUpdater {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    fun isNewerVersion(remoteTagOrVersion: String, currentVersion: String): Boolean {
        val remoteParts = remoteTagOrVersion.trim().removePrefix("v")
            .split(".", "-", "+")
            .mapNotNull { it.toIntOrNull() }
        val localParts = currentVersion.trim().removePrefix("v")
            .split(".", "-", "+")
            .mapNotNull { it.toIntOrNull() }

        val maxLen = maxOf(remoteParts.size, localParts.size)
        for (i in 0 until maxLen) {
            val r = remoteParts.getOrElse(i) { 0 }
            val l = localParts.getOrElse(i) { 0 }
            if (r > l) return true
            if (r < l) return false
        }
        return false
    }

    suspend fun checkForUpdates(
        githubRepo: String = BuildConfig.GITHUB_REPO
    ): UpdateCheckResult = withContext(Dispatchers.IO) {
        val url = "https://api.github.com/repos/$githubRepo/releases?per_page=10"
        val request = Request.Builder()
            .url(url)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "LocalMediaServerTV/${BuildConfig.VERSION_NAME}")
            .build()

        try {
            client.newCall(request).execute().use { response ->
                if (response.code == 404) {
                    return@withContext UpdateCheckResult.Error(
                        "HTTP 404: Repository or releases not visible ($githubRepo)",
                        githubRepo
                    )
                }
                if (!response.isSuccessful) {
                    return@withContext UpdateCheckResult.Error("HTTP ${response.code}", githubRepo)
                }
                val bodyStr = response.body?.string()
                    ?: return@withContext UpdateCheckResult.Error("Empty response", githubRepo)
                val releases = JSONArray(bodyStr)
                if (releases.length() == 0) {
                    return@withContext UpdateCheckResult.Error(
                        "No GitHub Releases published yet for $githubRepo",
                        githubRepo
                    )
                }

                var bestRelease: ReleaseInfo? = null
                for (rIdx in 0 until releases.length()) {
                    val json = releases.getJSONObject(rIdx)
                    if (json.optBoolean("draft", false)) continue

                    val tagName = json.optString("tag_name", "")
                    val cleanVersion = tagName.removePrefix("v").trim()
                    if (cleanVersion.isBlank()) continue

                    val assets = json.optJSONArray("assets")
                    var apkUrl: String? = null
                    var apkSize = 0L
                    if (assets != null) {
                        for (i in 0 until assets.length()) {
                            val asset = assets.getJSONObject(i)
                            val name = asset.optString("name", "")
                            if (name.endsWith(".apk", ignoreCase = true)) {
                                apkUrl = asset.optString("browser_download_url", "")
                                apkSize = asset.optLong("size", 0L)
                                break
                            }
                        }
                    }

                    val candidate = ReleaseInfo(
                        versionName = cleanVersion,
                        tagName = tagName,
                        releaseNotes = json.optString("body", ""),
                        apkDownloadUrl = apkUrl?.takeIf { it.isNotBlank() },
                        apkSizeBytes = apkSize,
                        htmlUrl = json.optString("html_url", "")
                    )

                    if (bestRelease == null || isNewerVersion(candidate.versionName, bestRelease.versionName)) {
                        bestRelease = candidate
                    }
                }

                val latest = bestRelease
                    ?: return@withContext UpdateCheckResult.Error(
                        "No published releases found in $githubRepo",
                        githubRepo
                    )

                if (!isNewerVersion(latest.versionName, BuildConfig.VERSION_NAME)) {
                    return@withContext UpdateCheckResult.UpToDate(
                        currentVersion = BuildConfig.VERSION_NAME,
                        latestRemoteVersion = latest.versionName,
                        repo = githubRepo
                    )
                }

                UpdateCheckResult.UpdateAvailable(latest, githubRepo)
            }
        } catch (e: Exception) {
            UpdateCheckResult.Error(e.message ?: "Network error", githubRepo)
        }
    }

    suspend fun downloadApk(
        context: Context,
        downloadUrl: String,
        onProgress: (Int) -> Unit
    ): Result<File> = withContext(Dispatchers.IO) {
        try {
            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            val targetFile = File(updatesDir, "local-media-server-tv-update.apk")
            if (targetFile.exists()) targetFile.delete()

            val request = Request.Builder()
                .url(downloadUrl)
                .header("User-Agent", "LocalMediaServerTV/${BuildConfig.VERSION_NAME}")
                .build()

            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("HTTP ${response.code}"))
                }
                val body = response.body ?: return@withContext Result.failure(IllegalStateException("Empty APK body"))
                val totalBytes = body.contentLength()

                body.byteStream().use { input ->
                    FileOutputStream(targetFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        var downloaded = 0L
                        var lastPct = -1
                        while (true) {
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloaded += read
                            if (totalBytes > 0) {
                                val pct = ((downloaded * 100) / totalBytes).toInt().coerceIn(0, 100)
                                if (pct != lastPct) {
                                    lastPct = pct
                                    withContext(Dispatchers.Main) { onProgress(pct) }
                                }
                            }
                        }
                        output.flush()
                    }
                }
            }
            Result.success(targetFile)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun canInstallPackages(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    fun openInstallPermissionSettings(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
    }

    fun installApk(context: Context, apkFile: File): Result<Unit> {
        return runCatching {
            val uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                apkFile
            )
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(intent)
        }
    }
}
