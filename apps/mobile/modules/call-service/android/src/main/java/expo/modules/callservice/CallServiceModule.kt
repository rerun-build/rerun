package expo.modules.callservice

import android.content.Context
import android.content.Intent
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class OngoingCall : Record {
  @Field var name: String = ""
  @Field var text: String = ""
  @Field var endLabel: String = ""
  @Field var endUrl: String = "rerun://call-end"
  @Field var since: Double = 0.0
  @Field var channel: String = ""
}

// Starts and stops the foreground service of a call. Started while the app is in front (Android
// refuses a microphone service started from the background), stopped on hang-up.
class CallServiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("CallService")

    AsyncFunction("start") { call: OngoingCall ->
      val intent = Intent(context, CallService::class.java)
        .putExtra(CallService.EXTRA_NAME, call.name)
        .putExtra(CallService.EXTRA_TEXT, call.text)
        .putExtra(CallService.EXTRA_END_LABEL, call.endLabel)
        .putExtra(CallService.EXTRA_END_URL, call.endUrl)
        .putExtra(CallService.EXTRA_SINCE, call.since.toLong())
        .putExtra(CallService.EXTRA_CHANNEL, call.channel)
      context.startForegroundService(intent)
      Unit
    }

    AsyncFunction("stop") {
      context.stopService(Intent(context, CallService::class.java))
      Unit
    }
  }
}
