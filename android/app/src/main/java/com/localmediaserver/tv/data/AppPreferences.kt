package com.localmediaserver.tv.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.util.Locale
import java.util.UUID

private val Context.dataStore by preferencesDataStore(name = "tv_client_prefs")

class AppPreferences(private val context: Context) {
    companion object {
        private val KEY_INSTALLATION_ID = stringPreferencesKey("installation_id")
        private val KEY_FRIENDLY_NAME = stringPreferencesKey("friendly_name")
        private val KEY_SERVER_URL = stringPreferencesKey("server_url")
        private val KEY_UI_LOCALE = stringPreferencesKey("ui_locale")
        val SUPPORTED_LOCALES = setOf("en", "ru", "uk")
    }

    val serverUrlFlow: Flow<String> = context.dataStore.data.map { it[KEY_SERVER_URL] ?: "" }
    val friendlyNameFlow: Flow<String> = context.dataStore.data.map { it[KEY_FRIENDLY_NAME] ?: "Android TV Box" }
    val uiLocaleFlow: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[KEY_UI_LOCALE] ?: defaultSupportedDeviceLocale()
    }

    private fun defaultSupportedDeviceLocale(): String {
        val sys = Locale.getDefault().language.lowercase()
        return if (sys in SUPPORTED_LOCALES) sys else "en"
    }

    suspend fun getOrCreateInstallationId(): String {
        val current = context.dataStore.data.first()[KEY_INSTALLATION_ID]
        if (!current.isNullOrBlank()) return current
        val generated = "android-tv-${UUID.randomUUID()}"
        context.dataStore.edit { it[KEY_INSTALLATION_ID] = generated }
        return generated
    }

    suspend fun saveServerUrl(url: String) {
        val clean = url.trim().trimEnd('/')
        context.dataStore.edit { it[KEY_SERVER_URL] = clean }
    }

    suspend fun saveFriendlyName(name: String) {
        context.dataStore.edit { it[KEY_FRIENDLY_NAME] = name.trim() }
    }

    suspend fun saveUiLocale(locale: String) {
        val clean = if (locale in SUPPORTED_LOCALES) locale else "en"
        context.dataStore.edit { it[KEY_UI_LOCALE] = clean }
    }
}
