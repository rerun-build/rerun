package expo.modules.callaudio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.audiofx.AcousticEchoCanceler
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// A call puts the phone in communication mode, the one a phone call uses: the platform cancels the
// echo of what the loudspeaker plays out of what the microphone hears, so the coworker does not hear
// itself. A headset (wired, Bluetooth) is used when one is there, the loudspeaker otherwise. Leaving
// the call gives the phone back the mode and the route it had.
class CallAudioModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val audio: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private var previousMode: Int? = null
  private var focus: AudioFocusRequest? = null

  override fun definition() = ModuleDefinition {
    Name("CallAudio")

    AsyncFunction("start") {
      if (previousMode == null) previousMode = audio.mode
      audio.mode = AudioManager.MODE_IN_COMMUNICATION
      route()
      requestFocus()
      AcousticEchoCanceler.isAvailable()
    }

    AsyncFunction("stop") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice() else speakerphone(false)
      focus?.let { audio.abandonAudioFocusRequest(it) }
      focus = null
      previousMode?.let { audio.mode = it }
      previousMode = null
    }
  }

  private fun route() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val devices = audio.availableCommunicationDevices
      val headset = devices.firstOrNull { it.type in HEADSETS }
      val speaker = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
      (headset ?: speaker)?.let { audio.setCommunicationDevice(it) }
    } else {
      speakerphone(audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).none { it.type in HEADSETS })
    }
  }

  // Before Android 12, the only way to the loudspeaker in communication mode.
  @Suppress("DEPRECATION")
  private fun speakerphone(on: Boolean) {
    audio.isSpeakerphoneOn = on
  }

  private fun requestFocus() {
    val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attributes).build()
    audio.requestAudioFocus(request)
    focus = request
  }

  companion object {
    private val HEADSETS = setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_USB_HEADSET)
  }
}
