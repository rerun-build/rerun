import ExpoModulesCore
import UIKit

public class CarPlayModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CarPlay")

    Events("connected", "disconnected", "button", "pick", "popped", "alertDone", "background")

    OnCreate {
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          CarScene.shared.module = self
        }
      }
    }

    Function("isConnected") { () -> Bool in
      CarScene.isConnected
    }

    Function("setStack") { (entries: [CarEntryRecord], states: [CarStateRecord]) in
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          CarScene.shared.setStack(entries, states: states)
        }
      }
    }

    Function("showAlert") { (alert: CarScreenRecord?) in
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          CarScene.shared.showAlert(alert)
        }
      }
    }

    AsyncFunction("setFace") { (agentId: String, viewTag: Int) -> Bool in
      guard let view = self.appContext?.findView(withTag: viewTag, ofType: UIView.self), view.bounds.width > 0 else {
        return false
      }
      // Drawn from the layer: the view sits out of sight, in a window the car may have started without a screen.
      let image = UIGraphicsImageRenderer(bounds: view.bounds).image { context in
        view.layer.render(in: context.cgContext)
      }
      MainActor.assumeIsolated {
        CarScene.shared.setFace(image, for: agentId)
      }
      return true
    }
    .runOnQueue(.main)
  }
}
