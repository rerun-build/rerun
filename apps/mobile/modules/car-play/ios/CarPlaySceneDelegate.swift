import CarPlay
import Expo
import React
import UIKit

@objc(RerunCarPlaySceneDelegate)
final class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didConnect interfaceController: CPInterfaceController
  ) {
    startReactNativeWithoutThePhone()
    CarScene.shared.connect(interfaceController)
  }

  func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didDisconnectInterfaceController interfaceController: CPInterfaceController
  ) {
    CarScene.shared.disconnect()
  }

  // Another app of the car came to the front (Maps, the radio): the call's screen is gone, so is its microphone.
  func sceneDidEnterBackground(_ scene: UIScene) {
    CarScene.shared.leftTheFront()
  }

  // The car launched the app, the phone still locked in a pocket: no phone scene connects, so React Native
  // starts in a window without one, which PhoneSceneDelegate takes once the phone is opened.
  private func startReactNativeWithoutThePhone() {
    guard let provider = UIApplication.shared.delegate as? ExpoReactNativeFactoryProvider,
      provider.window == nil,
      let factory = provider.reactNativeFactory
    else { return }
    let window = UIWindow(frame: UIScreen.main.bounds)
    provider.window = window
    factory.startReactNative(withModuleName: provider.reactNativeFactoryModuleName, in: window, launchOptions: nil)
  }
}

@objc(RerunPhoneSceneDelegate)
final class PhoneSceneDelegate: ExpoAppSceneDelegate {
  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
      let provider = UIApplication.shared.delegate as? ExpoReactNativeFactoryProvider,
      let running = provider.window
    else {
      super.scene(scene, willConnectTo: session, options: connectionOptions)
      return
    }
    // React Native already runs, started by the car: its window moves onto the phone, never a second one.
    running.windowScene = windowScene
    window = running
    running.makeKeyAndVisible()
    self.scene(scene, openURLContexts: connectionOptions.urlContexts)
    connectionOptions.userActivities.forEach { self.scene(scene, continue: $0) }
    if let shortcutItem = connectionOptions.shortcutItem {
      self.windowScene(windowScene, performActionFor: shortcutItem) { _ in }
    }
  }
}
