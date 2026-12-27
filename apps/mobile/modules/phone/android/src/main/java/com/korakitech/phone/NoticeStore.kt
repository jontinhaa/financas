package com.korakitech.phone

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings
import android.service.notification.NotificationListenerService
import org.json.JSONArray
import org.json.JSONObject

/**
 * O que a pessoa escolheu e os avisos de compra que o app ainda não leu. Fica na pasta privada
 * do app, fora do backup, e some quando o app lê ou quando a função é desligada (ADR 0050).
 */
internal class NoticeStore(private val context: Context) {
  private val prefs = context.getSharedPreferences("fin4n_bank_notices", Context.MODE_PRIVATE)
  private val component = ComponentName(context, BankNoticeListener::class.java)

  val on: Boolean get() = prefs.getBoolean("on", false)
  val apps: Set<String> get() = prefs.getStringSet("apps", emptySet())?.toSet() ?: emptySet()

  /** A pessoa liberou "Acesso às notificações" nos ajustes do Android. */
  fun allowed(): Boolean {
    val list = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
    return (list ?: "").split(":").any { ComponentName.unflattenFromString(it) == component }
  }

  fun save(on: Boolean, apps: List<String>) {
    prefs.edit().putBoolean("on", on).putStringSet("apps", apps.toSet()).apply()
    // Desligada, a peça nem existe para o Android: some da lista de acesso às notificações.
    context.packageManager.setComponentEnabledSetting(
      component,
      if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED
      else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
      PackageManager.DONT_KILL_APP
    )
    if (!on) prefs.edit().remove("waiting").apply()
    else if (allowed()) NotificationListenerService.requestRebind(component)
  }

  fun waiting(): String = synchronized(LOCK) { prefs.getString("waiting", null) ?: "[]" }

  fun add(app: String, key: String, title: String, text: String, at: Long) = synchronized(LOCK) {
    val list = JSONArray(prefs.getString("waiting", null) ?: "[]")
    for (i in 0 until list.length()) {
      val old = list.getJSONObject(i)
      // O banco atualiza o mesmo aviso: a mesma chave, igual e logo em seguida. Com outra
      // chave é outra compra, como duas passagens de ônibus de mesmo valor.
      if (old.optString("key") == key && old.getString("text") == text &&
        old.getString("title") == title && at - old.getLong("at") < SAME_MS
      ) return@synchronized
    }
    if (list.length() >= MAX) list.remove(0)
    list.put(
      JSONObject().put("id", "$app:$at:${key.hashCode()}").put("app", app).put("key", key).put("title", title)
        .put("text", text).put("at", at)
    )
    prefs.edit().putString("waiting", list.toString()).commit()
  }

  /** O app já leu e guardou estes. O que chegou no meio tempo fica. */
  fun drop(ids: Set<String>) = synchronized(LOCK) {
    val list = JSONArray(prefs.getString("waiting", null) ?: "[]")
    val left = JSONArray()
    for (i in 0 until list.length()) {
      val item = list.getJSONObject(i)
      if (item.getString("id") !in ids) left.put(item)
    }
    prefs.edit().putString("waiting", left.toString()).commit()
  }

  private companion object {
    val LOCK = Any()
    const val SAME_MS = 30 * 1000L
    const val MAX = 200
  }
}
