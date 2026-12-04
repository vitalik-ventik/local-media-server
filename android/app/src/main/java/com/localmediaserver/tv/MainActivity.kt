package com.localmediaserver.tv

import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.runtime.*
import androidx.core.os.LocaleListCompat
import com.localmediaserver.tv.data.AppPreferences
import com.localmediaserver.tv.ui.TvApp
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

class MainActivity : AppCompatActivity() {
    var activeKeyInterceptor: ((KeyEvent) -> Boolean)? = null

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (activeKeyInterceptor?.invoke(event) == true) {
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val prefs = AppPreferences(applicationContext)

        // Apply the saved UI language before the first frame, so the app never flashes in another language.
        // A single small DataStore read; done synchronously on purpose.
        val savedLocale = runBlocking { prefs.uiLocaleFlow.first() }
        applyAppLocale(savedLocale)

        setContent {
            val scope = rememberCoroutineScope()
            val currentLocale by prefs.uiLocaleFlow.collectAsState(initial = savedLocale)

            TvApp(
                prefs = prefs,
                currentLocale = currentLocale,
                onChangeLocale = { nextLocale ->
                    scope.launch {
                        prefs.saveUiLocale(nextLocale)
                        applyAppLocale(nextLocale)
                    }
                }
            )
        }
    }

    private fun applyAppLocale(localeCode: String) {
        val currentTags = AppCompatDelegate.getApplicationLocales().toLanguageTags()
        if (currentTags != localeCode) {
            AppCompatDelegate.setApplicationLocales(
                LocaleListCompat.forLanguageTags(localeCode)
            )
        }
    }
}
