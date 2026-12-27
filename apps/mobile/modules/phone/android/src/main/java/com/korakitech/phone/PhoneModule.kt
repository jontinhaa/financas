package com.korakitech.phone

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.WindowManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest

/** O que o app precisa do Android e o Expo não traz pronto: widget, avisos do banco e instalador. */
class PhoneModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun open(intent: Intent) {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  override fun definition() = ModuleDefinition {
    Name("Fin4nPhone")

    Function("setWidget") { title: String?, value: String?, day: String? ->
      LauncherWidget.save(context, title, value, day)
    }

    /** Pede ao Android para pôr o widget na tela. Falso: o lançador do celular não aceita o pedido. */
    Function("pinWidget") {
      val manager = AppWidgetManager.getInstance(context)
      manager != null && manager.isRequestPinAppWidgetSupported &&
        manager.requestPinAppWidget(ComponentName(context, LauncherWidget::class.java), null, null)
    }

    /** Atalhos ao segurar o ícone do app: caminho e nome, na ordem. */
    Function("setShortcuts") { items: List<Map<String, String>> ->
      val icon = Icon.createWithResource(context, context.applicationInfo.icon)
      context.getSystemService(ShortcutManager::class.java)?.dynamicShortcuts =
        items.mapIndexed { index, item ->
          ShortcutInfo.Builder(context, "fin4n-$index")
            .setShortLabel(item["title"] ?: "")
            .setIcon(icon)
            .setRank(index)
            .setIntent(Links.intent(context, item["path"] ?: ""))
            .build()
        }
      Unit
    }

    Function("noticeState") {
      val store = NoticeStore(context)
      mapOf("on" to store.on, "allowed" to store.allowed(), "apps" to store.apps.toList())
    }

    Function("setNotices") { on: Boolean, apps: List<String> ->
      NoticeStore(context).save(on, apps)
    }

    Function("openNoticeSettings") {
      open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }

    /** Página do app nos ajustes: é lá que ficam as "configurações restritas" do APK de fora da loja. */
    Function("openAppSettings") {
      open(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
      )
    }

    /** Nome de cada um que está instalado. Só enxerga os listados no manifesto deste módulo. */
    Function("installedApps") { ids: List<String> ->
      val manager = context.packageManager
      ids.mapNotNull { id ->
        runCatching {
          val name = manager.getApplicationLabel(manager.getApplicationInfo(id, 0)).toString()
          mapOf("id" to id, "name" to name)
        }.getOrNull()
      }
    }

    Function("readNotices") { NoticeStore(context).waiting() }
    Function("dropNotices") { ids: List<String> -> NoticeStore(context).drop(ids.toSet()) }

    /**
     * Tela com segredo, no Android 12 ou mais antigo: some da lista de aplicativos abertos (e da
     * foto da tela, que nesses não dá para separar). Do 13 em diante o app inteiro já some.
     */
    Function("hideInRecents") { on: Boolean ->
      if (Build.VERSION.SDK_INT < 33) {
        val activity = appContext.currentActivity
        activity?.runOnUiThread {
          if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
          else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      }
    }

    Function("canInstall") { context.packageManager.canRequestPackageInstalls() }

    Function("openInstallSettings") {
      open(
        Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${context.packageName}")
        )
      )
    }

    /** Soma de verificação do arquivo baixado, lida aos poucos para não encher a memória. */
    AsyncFunction("sha256") { uri: String ->
      val digest = MessageDigest.getInstance("SHA-256")
      val input = context.contentResolver.openInputStream(Uri.parse(uri))
        ?: throw IllegalStateException("arquivo não abriu")
      input.use {
        val buffer = ByteArray(64 * 1024)
        while (true) {
          val read = it.read(buffer)
          if (read < 0) break
          digest.update(buffer, 0, read)
        }
      }
      digest.digest().joinToString("") { byte -> "%02x".format(byte) }
    }

    /** Abre o instalador do Android. Quem confirma é a pessoa; assinatura diferente, ele recusa. */
    Function("install") { contentUri: String ->
      open(
        Intent(Intent.ACTION_VIEW)
          .setDataAndType(Uri.parse(contentUri), "application/vnd.android.package-archive")
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      )
    }
  }
}
