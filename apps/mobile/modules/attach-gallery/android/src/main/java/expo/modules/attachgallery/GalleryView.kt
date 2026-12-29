package expo.modules.attachgallery

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.net.Uri
import android.util.Log
import android.widget.photopicker.EmbeddedPhotoPickerFeatureInfo
import android.widget.photopicker.EmbeddedPhotoPickerProviderFactory
import android.widget.photopicker.EmbeddedPhotoPickerSession
import androidx.photopicker.embedded.EmbeddedPhotoPickerView
import androidx.photopicker.embedded.ExperimentalPhotoPickerApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

// Drawn by the system above everything else of the window: nothing of the app shows over it, so the
// panel lays its buttons around it.
@SuppressLint("NewApi", "ViewConstructor")
@OptIn(ExperimentalPhotoPickerApi::class)
class GalleryView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onPick by EventDispatcher()
  private val onDone by EventDispatcher()

  // 0 is no limit.
  var limit = 0
  var dark = false

  private var expanded = false
  private var ready = false
  private var opened = false
  private var finishing = false
  private var gallery: EmbeddedPhotoPickerView? = null
  private var session: EmbeddedPhotoPickerSession? = null
  private val picked = mutableListOf<Uri>()

  override val shouldUseAndroidLayout = true

  private val listener = object : EmbeddedPhotoPickerView.EmbeddedPhotoPickerStateChangeListener {
    override fun onSessionOpened(newSession: EmbeddedPhotoPickerSession) {
      session = newSession
      newSession.notifyPhotoPickerExpanded(expanded)
    }

    override fun onSessionError(throwable: Throwable) {
      Log.w("AttachGallery", "The gallery stopped", throwable)
    }

    override fun onUriPermissionGranted(uris: List<Uri>) {
      uris.filterNot { it in picked }.forEach { uri ->
        GalleryStore.keep(context.contentResolver, context.cacheDir, uri)
        picked += uri
      }
      selectionChanged()
    }

    override fun onUriPermissionRevoked(uris: List<Uri>) {
      picked.removeAll(uris)
      selectionChanged()
    }

    override fun onSelectionComplete() {
      finish()
    }
  }

  // The gallery holds the focus of the window until it is gone, and no keyboard comes up before the app
  // has it back.
  private fun finish() {
    val shown = gallery ?: return
    gallery = null
    finishing = true
    shown.removeEmbeddedPhotoPickerStateChangeListener(listener)
    removeView(shown)
    if (hasWindowFocus()) finished() else postDelayed(::finished, FOCUS_PATIENCE_MS)
  }

  private fun finished() {
    if (!finishing) return
    finishing = false
    onDone(emptyMap())
  }

  override fun onWindowFocusChanged(focused: Boolean) {
    super.onWindowFocusChanged(focused)
    if (focused) finished()
  }

  fun setExpanded(value: Boolean) {
    expanded = value
    session?.notifyPhotoPickerExpanded(value)
  }

  fun propsReady() {
    ready = true
    openIfNeeded()
  }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    openIfNeeded()
  }

  // The session opens at the size of the view, which React lays out after it set the props.
  private fun openIfNeeded() {
    if (opened || !ready || width == 0 || height == 0 || !AttachGalleryModule.EMBEDDED) return
    // The gallery asks for the display, which only an activity's context knows.
    val activity = appContext.currentActivity ?: return
    opened = true
    val features = EmbeddedPhotoPickerFeatureInfo.Builder()
      .setOrderedSelection(true)
      .setAccentColor(ACCENT)
      .setThemeNightMode(if (dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
      .apply { if (limit > 0) setMaxSelectionLimit(limit) }
      .build()
    val view = EmbeddedPhotoPickerView(activity)
    view.addEmbeddedPhotoPickerStateChangeListener(listener)
    view.setProvider(EmbeddedPhotoPickerProviderFactory.create(activity))
    addView(view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    view.setEmbeddedPhotoPickerFeatureInfo(features)
    gallery = view
  }

  private fun selectionChanged() {
    onPick(mapOf("items" to picked.map { mapOf("id" to it.toString(), "video" to GalleryStore.isVideo(it.toString())) }))
  }

  companion object {
    private const val ACCENT = 0xFF4D34F7
    private const val FOCUS_PATIENCE_MS = 500L
  }
}
