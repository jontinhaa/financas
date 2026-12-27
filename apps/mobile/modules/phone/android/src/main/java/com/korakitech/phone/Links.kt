package com.korakitech.phone

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri

/** Endereços do próprio app: o de teste e o definitivo têm esquemas diferentes (app.config.ts). */
internal object Links {
  fun intent(context: Context, path: String): Intent {
    val scheme = if (context.packageName.endsWith(".dev")) "fin4n-dev" else "fin4n"
    return Intent(Intent.ACTION_VIEW, Uri.parse("$scheme://$path"))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  }

  fun pending(context: Context, path: String): PendingIntent =
    PendingIntent.getActivity(
      context,
      path.hashCode(),
      intent(context, path),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
}
