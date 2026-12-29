package expo.modules.attachgallery

import android.os.Build
import android.os.ext.SdkExtensions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// The system's photo gallery drawn inside the app: it runs in its own process, so it needs no access
// to the library and the app only ever sees what is picked.
class AttachGalleryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AttachGallery")

    Constant("embedded") { EMBEDDED }

    AsyncFunction("read") Coroutine { id: String -> GalleryStore.read(id) }

    Function("release") { ids: List<String> -> GalleryStore.release(ids) }

    OnDestroy { GalleryStore.clear() }

    View(GalleryView::class) {
      Events("onPick", "onDone")

      Prop("mode") { view: GalleryView, mode: String -> view.setExpanded(mode == "grid") }

      Prop("limit") { view: GalleryView, limit: Int -> view.limit = limit }

      Prop("scheme") { view: GalleryView, scheme: String -> view.dark = scheme == "dark" }

      OnViewDidUpdateProps { view: GalleryView -> view.propsReady() }
    }
  }

  companion object {
    private const val EMBEDDED_EXTENSION = 15

    // Android 14 kept up to date, or later: elsewhere the gallery only opens over the app.
    val EMBEDDED = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
      SdkExtensions.getExtensionVersion(Build.VERSION_CODES.UPSIDE_DOWN_CAKE) >= EMBEDDED_EXTENSION
  }
}
