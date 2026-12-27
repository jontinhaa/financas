package com.korakitech.phone

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Lançar e perguntar da tela inicial. O valor só aparece se a pessoa ligar no app, e só no
 * dia em que foi calculado: número velho engana mais do que ajuda.
 */
class LauncherWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) manager.updateAppWidget(id, views(context, manager, id))
  }

  /** A pessoa mudou o tamanho: o valor aparece ou sai. */
  override fun onAppWidgetOptionsChanged(
    context: Context,
    manager: AppWidgetManager,
    id: Int,
    options: Bundle?
  ) {
    manager.updateAppWidget(id, views(context, manager, id))
  }

  companion object {
    private const val PREFS = "fin4n_widget"
    /** Abaixo disto, o valor e os botões juntos saem cortados. */
    private const val ROOM_DP = 110

    /** O Android dá a altura em pé no máximo e a deitada no mínimo. */
    private fun hasRoom(context: Context, manager: AppWidgetManager, id: Int): Boolean {
      val upright = context.resources.configuration.orientation != Configuration.ORIENTATION_LANDSCAPE
      val key =
        if (upright) AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT
        else AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT
      return manager.getAppWidgetOptions(id).getInt(key) >= ROOM_DP
    }

    fun refresh(context: Context) {
      val manager = AppWidgetManager.getInstance(context) ?: return
      val ids = manager.getAppWidgetIds(ComponentName(context, LauncherWidget::class.java))
      for (id in ids) manager.updateAppWidget(id, views(context, manager, id))
    }

    /** `day` no formato 2026-12-25; sem valor, o widget fica só com os botões. */
    fun save(context: Context, title: String?, value: String?, day: String?) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      if (title == null || value == null || day == null) {
        prefs.clear()
      } else {
        prefs.putString("title", title).putString("value", value).putString("day", day)
      }
      prefs.apply()
      refresh(context)
    }

    private fun today(): String {
      val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
      format.timeZone = TimeZone.getTimeZone("America/Belem")
      return format.format(Date())
    }

    private fun views(context: Context, manager: AppWidgetManager, id: Int): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.fin4n_widget)
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val value = prefs.getString("value", null)
      if (value == null || !hasRoom(context, manager, id)) {
        views.setViewVisibility(R.id.fin4n_free, View.GONE)
      } else {
        val fresh = prefs.getString("day", null) == today()
        views.setViewVisibility(R.id.fin4n_free, View.VISIBLE)
        views.setTextViewText(R.id.fin4n_free_title, prefs.getString("title", ""))
        views.setTextViewText(R.id.fin4n_free_value, if (fresh) value else "Toque para atualizar")
        views.setOnClickPendingIntent(R.id.fin4n_free, Links.pending(context, ""))
      }
      views.setOnClickPendingIntent(R.id.fin4n_ask, Links.pending(context, "financin"))
      views.setOnClickPendingIntent(R.id.fin4n_new, Links.pending(context, "?lancar=1"))
      return views
    }
  }
}
