package com.localmediaserver.tv

import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.runtime.*
import androidx.core.os.LocaleListCompat
import androidx.lifecycle.lifecycleScope
import com.localmediaserver.tv.data.AppPreferences
import com.localmediaserver.tv.ui.TvApp
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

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

        lifecycleScope.launch {
            val savedLocale = prefs.uiLocaleFlow.first()
            applyAppLocale(savedLocale)
        }

        setContent {
            val scope = rememberCoroutineScope()
            val currentLocale by prefs.uiLocaleFlow.collectAsState(initial = "en")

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
