package expo.modules.pushportrait

import android.content.Context
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.LocusIdCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.notifications.notifications.model.Notification
import expo.modules.notifications.notifications.model.NotificationBehaviorRecord
import expo.modules.notifications.notifications.model.NotificationAction
import expo.modules.notifications.notifications.model.TextInputNotificationAction
import expo.modules.notifications.notifications.model.triggers.FirebaseNotificationTrigger
import expo.modules.notifications.service.NotificationsService
import expo.modules.notifications.service.delegates.ExpoPresentationDelegate

// Draws a coworker's notification as a conversation, its portrait at the left. Built over the one
// expo-notifications draws, which keeps its buttons, its tap, its channel and its data, and shown as that
// one when anything fails.
open class PortraitPresentationDelegate(
  context: Context,
  private val inTheCar: () -> Boolean = { CarProjection.isProjecting(context) }
) : ExpoPresentationDelegate(context) {
  public override suspend fun createNotification(notification: Notification, notificationBehavior: NotificationBehaviorRecord?): android.app.Notification {
    val plain = super.createNotification(notification, notificationBehavior)
    return runCatching { conversation(notification, plain) }
      .onFailure { Log.e("PushPortrait", "A push is shown without its portrait", it) }
      .getOrNull() ?: plain
  }

  private fun conversation(notification: Notification, plain: android.app.Notification): android.app.Notification? {
    val content = notification.notificationRequest.content
    val sender = PushSender.from(content.body) ?: return null
    // A push was given its portrait on arrival; a notification of the app's own has still to get it.
    val fromPush = notification.notificationRequest.trigger is FirebaseNotificationTrigger
    val portrait = (if (fromPush) Portraits.cached(context, sender.image) else Portraits.fetch(context, sender.image)) ?: return null

    val icon = IconCompat.createWithAdaptiveBitmap(Portraits.adaptive(portrait))
    val coworker = Person.Builder().setKey(sender.key).setName(sender.name).setIcon(icon).setImportant(true).build()
    CoworkerShortcuts.publish(context, sender, coworker, icon)

    // Android titles a conversation with its shortcut's name, so what the push's own title says beside the
    // name (`Scout · Question`) moves in front of the text.
    val text = listOf(sender.state, content.text.orEmpty()).filter { it.isNotBlank() }.joinToString(" · ")
    val me = Person.Builder().setName(context.applicationInfo.loadLabel(context.packageManager)).build()
    val style = NotificationCompat.MessagingStyle(me)
      .setGroupConversation(false)
      .addMessage(text, notification.originDate.time, coworker)

    val builder = NotificationCompat.Builder(context, plain)
      .setStyle(style)
      .setShortcutId(sender.key)
      .setLocusId(LocusIdCompat(sender.key))
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setWhen(notification.originDate.time)
      .setShowWhen(true)
    if (inTheCar()) answeredInTheCar(builder, notification, plain)
    return builder.build()
  }

  // Android Auto reads the message out loud and dictates the answer, through a reply and a mark as read
  // that act without opening anything: the answer leaves from the background task, as an iPhone's does.
  // Only while the phone shows on the car's screen: out of it, a locked phone's buttons keep opening the
  // app (`categories.ts`).
  private fun answeredInTheCar(builder: NotificationCompat.Builder, notification: Notification, plain: android.app.Notification) {
    val actions = plain.actions.orEmpty()
    val phoneReply = actions.firstOrNull { !it.remoteInputs.isNullOrEmpty() }
    if (phoneReply != null) {
      builder.clearActions()
      val reply = TextInputNotificationAction(REPLY_ACTION, phoneReply.title.toString(), false, phoneReply.remoteInputs?.firstOrNull()?.label?.toString())
      val input = RemoteInput.Builder(NotificationsService.USER_TEXT_RESPONSE_KEY).setLabel(reply.placeholder).build()
      builder.addAction(
        NotificationCompat.Action.Builder(phoneReply.getIcon()?.let { IconCompat.createFromIcon(context, it) }, reply.title, NotificationsService.createNotificationResponseIntent(context, notification, reply))
          .addRemoteInput(input)
          .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
          .setShowsUserInterface(false)
          .build()
      )
      actions.filter { it !== phoneReply }.forEach { builder.addAction(NotificationCompat.Action.Builder.fromAndroidAction(it).build()) }
    }
    val read = NotificationAction(READ_ACTION, "Mark as read", false)
    builder.addInvisibleAction(
      NotificationCompat.Action.Builder(null, read.title, NotificationsService.createNotificationResponseIntent(context, notification, read))
        .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ)
        .setShowsUserInterface(false)
        .build()
    )
  }

  companion object {
    // Named the same in `categories.ts`, whose `answerFromPush` answers them.
    const val REPLY_ACTION = "reply"
    const val READ_ACTION = "read"
  }
}
