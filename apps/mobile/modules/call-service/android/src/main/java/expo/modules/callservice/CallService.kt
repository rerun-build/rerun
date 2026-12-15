package expo.modules.callservice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder

// The ongoing notification of a call: the coworker's name, the length of the call and an End action
// that opens the app's hang-up link. Android keeps the microphone of an app only while it runs one.
class CallService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val name = intent?.getStringExtra(EXTRA_NAME).orEmpty()
    val text = intent?.getStringExtra(EXTRA_TEXT).orEmpty()
    val endLabel = intent?.getStringExtra(EXTRA_END_LABEL).orEmpty()
    val endUrl = intent?.getStringExtra(EXTRA_END_URL) ?: "rerun://call-end"
    val since = intent?.getLongExtra(EXTRA_SINCE, System.currentTimeMillis()) ?: System.currentTimeMillis()
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, intent?.getStringExtra(EXTRA_CHANNEL) ?: name, NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
    val open = packageManager.getLaunchIntentForPackage(packageName)?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val tap = open?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
    val end = PendingIntent.getActivity(this, 1, Intent(Intent.ACTION_VIEW, Uri.parse(endUrl)).setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val notification = Notification.Builder(this, CHANNEL_ID)
      .setSmallIcon(smallIcon())
      .setContentTitle(name)
      .setContentText(text)
      .setWhen(since)
      .setUsesChronometer(true)
      .setOngoing(true)
      .setCategory(Notification.CATEGORY_CALL)
      .setContentIntent(tap)
      .addAction(Notification.Action.Builder(null, endLabel, end).build())
      .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    else startForeground(NOTIFICATION_ID, notification)
    return START_NOT_STICKY
  }

  private fun smallIcon(): Int {
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
    return if (icon != 0) icon else applicationInfo.icon
  }

  companion object {
    const val CHANNEL_ID = "rerun-call"
    const val NOTIFICATION_ID = 7301
    const val EXTRA_NAME = "name"
    const val EXTRA_TEXT = "text"
    const val EXTRA_END_LABEL = "endLabel"
    const val EXTRA_END_URL = "endUrl"
    const val EXTRA_SINCE = "since"
    const val EXTRA_CHANNEL = "channel"
  }
}
