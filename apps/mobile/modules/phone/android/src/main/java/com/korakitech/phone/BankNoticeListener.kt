package com.korakitech.phone

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Lê o aviso de compra dos bancos que a pessoa escolheu. Tudo o que não é deles, não fala de
 * dinheiro ou parece código de segurança é descartado aqui, sem ser guardado.
 */
class BankNoticeListener : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    val store = NoticeStore(this)
    if (!store.on || sbn.packageName !in store.apps) return
    val notification = sbn.notification ?: return
    if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
    val extras = notification.extras ?: return
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: ""
    val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
      ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString()?.trim() ?: ""
    if (!NoticeFilter.keeps(title, text)) return
    store.add(sbn.packageName, sbn.key, title.take(120), text.take(400), sbn.postTime)
  }
}

internal object NoticeFilter {
  private val MONEY = Regex("""R\$\s?\d""")
  private val SECRET = Regex("""c[oó]digo|token|senha|\bpin\b|\bcvv\b""", RegexOption.IGNORE_CASE)

  fun keeps(title: String, text: String): Boolean {
    val all = "$title $text"
    return MONEY.containsMatchIn(all) && !SECRET.containsMatchIn(all)
  }
}
