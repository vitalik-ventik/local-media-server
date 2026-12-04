package com.localmediaserver.tv

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache

class TvApplication : Application(), ImageLoaderFactory {

    override fun onCreate() {
        super.onCreate()
        // Earlier versions used Coil's default disk cache folder; images now live in "artwork",
        // so the old folder would only take space. Off the main thread: it can hold many files.
        Thread {
            cacheDir.resolve(LEGACY_IMAGE_CACHE_DIR).takeIf { it.exists() }?.deleteRecursively()
        }.apply { priority = Thread.MIN_PRIORITY }.start()
    }

    /**
     * One image loader for the whole app, tuned for a TV box:
     * - artwork URLs carry the asset id and never change content, so the disk cache
     *   keeps them across restarts regardless of HTTP cache headers;
     * - no crossfade: fewer frames to draw while scrolling rows and grids.
     */
    override fun newImageLoader(): ImageLoader =
        ImageLoader.Builder(this)
            .memoryCache {
                MemoryCache.Builder(this)
                    .maxSizePercent(0.20)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(cacheDir.resolve("artwork"))
                    .maxSizeBytes(150L * 1024 * 1024)
                    .build()
            }
            .respectCacheHeaders(false)
            .crossfade(false)
            .build()

    private companion object {
        /** Coil 2's default disk cache folder under cacheDir. */
        const val LEGACY_IMAGE_CACHE_DIR = "image_cache"
    }
}
