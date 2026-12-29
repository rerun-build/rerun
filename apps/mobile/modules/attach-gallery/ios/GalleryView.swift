import ExpoModulesCore
import PhotosUI

public final class GalleryView: ExpoView, PHPickerViewControllerDelegate {
  let onPick = EventDispatcher()

  var compact = false
  // 0 is no limit, as for the system.
  var limit = 0
  // Read when the gallery opens: from then on the selection is the person's.
  var selected: [String] = []

  private var ready = false
  private var picker: PHPickerViewController?

  func propsReady() {
    ready = true
    openIfNeeded()
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    openIfNeeded()
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    picker?.view.frame = bounds
  }

  public override func willMove(toSuperview newSuperview: UIView?) {
    super.willMove(toSuperview: newSuperview)
    if newSuperview == nil { close() }
  }

  private func openIfNeeded() {
    guard ready, picker == nil, window != nil, let host = hostController() else { return }
    var configuration = PHPickerConfiguration(photoLibrary: .shared())
    configuration.filter = .any(of: [.images, .videos])
    configuration.selection = .continuousAndOrdered
    configuration.selectionLimit = limit
    configuration.preselectedAssetIdentifiers = selected
    // A JPEG instead of the library's HEIC, which the models do not all read.
    configuration.preferredAssetRepresentationMode = .compatible
    configuration.mode = compact ? .compact : .default
    configuration.edgesWithoutContentMargins = .all
    configuration.disabledCapabilities = compact
      ? [.search, .collectionNavigation, .stagingArea, .selectionActions]
      : [.stagingArea, .selectionActions]

    let controller = PHPickerViewController(configuration: configuration)
    controller.delegate = self
    controller.view.backgroundColor = .clear
    host.addChild(controller)
    controller.view.frame = bounds
    addSubview(controller.view)
    controller.didMove(toParent: host)
    picker = controller
  }

  private func close() {
    guard let controller = picker else { return }
    picker = nil
    controller.delegate = nil
    controller.willMove(toParent: nil)
    controller.view.removeFromSuperview()
    controller.removeFromParent()
  }

  private func hostController() -> UIViewController? {
    var responder: UIResponder? = next
    while let current = responder {
      if let controller = current as? UIViewController { return controller }
      responder = current.next
    }
    return window?.rootViewController
  }

  // Sent at every change, with the whole selection in the order it was made.
  public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    let items = results.compactMap { result -> [String: Any]? in
      guard let id = result.assetIdentifier else { return nil }
      return ["id": id, "video": GalleryStore.shared.keep(id, provider: result.itemProvider)]
    }
    onPick(["items": items])
  }
}
