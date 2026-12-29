import ExpoModulesCore

// The system's photo gallery drawn inside the app: it runs in its own process, so it needs no access
// to the library and the app only ever sees what is picked.
public class AttachGalleryModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AttachGallery")

    Constant("embedded") { true }

    AsyncFunction("read") { (id: String) async throws -> [String: Any] in
      try await GalleryStore.shared.read(id).dictionary
    }

    Function("release") { (ids: [String]) in
      GalleryStore.shared.release(ids)
    }

    View(GalleryView.self) {
      Events("onPick")

      Prop("mode") { (view: GalleryView, mode: String) in
        view.compact = mode == "strip"
      }

      Prop("limit") { (view: GalleryView, limit: Int) in
        view.limit = limit
      }

      Prop("selected") { (view: GalleryView, selected: [String]) in
        view.selected = selected
      }

      Prop("scheme") { (view: GalleryView, scheme: String) in
        view.overrideUserInterfaceStyle = scheme == "dark" ? .dark : .light
      }

      OnViewDidUpdateProps { view in
        view.propsReady()
      }
    }
  }
}
