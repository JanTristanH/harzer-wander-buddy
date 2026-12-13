const { withAppDelegate } = require('@expo/config-plugins');

// Expo SDK 54 still creates its window in AppDelegate. SDK 27 requires a
// scene-owned window; keep this change in prebuild rather than generated ios/.
module.exports = function withIosSceneLifecycle(config) {
  return withAppDelegate(config, (config) => {
    if (config.modResults.language !== 'swift') {
      throw new Error('The iOS scene lifecycle plugin requires a Swift AppDelegate.');
    }

    const marker = '// HWB scene lifecycle';
    const existingScene = config.modResults.contents.includes(marker);
    if (existingScene && config.modResults.contents.includes('finishDebugLaunch')) return config;

    const legacyWindow = /#if os\(iOS\) \|\| os\(tvOS\)\s+window = UIWindow\(frame: UIScreen\.main\.bounds\)[\s\S]*?#endif/;
    if (!legacyWindow.test(config.modResults.contents) &&
        !config.modResults.contents.includes('// The scene delegate creates the window')) {
      throw new Error('Expo AppDelegate startup changed; review the iOS scene lifecycle plugin.');
    }

    config.modResults.contents = config.modResults.contents.replace(
      legacyWindow,
      '// The scene delegate creates the window after Expo has initialized.'
    );
    // The SDK 54 debug launcher requires both the scene window and a prepared
    // React root before Expo delivers didFinishLaunching to its subscribers.
    const finish = 'return super.application(application, didFinishLaunchingWithOptions: launchOptions)\n  }';
    if (!config.modResults.contents.includes(finish)) {
      throw new Error('Review Expo launch callback before applying the scene lifecycle plugin.');
    }
    config.modResults.contents = config.modResults.contents.replace(finish, `#if DEBUG
    finishDebugLaunch = { [weak self] in
      self?.notifyExpoOfLaunch(application, options: launchOptions)
    }
    return true
    #else
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
    #endif
  }

  #if DEBUG
  var finishDebugLaunch: (() -> Void)?
  private func notifyExpoOfLaunch(_ application: UIApplication, options: [UIApplication.LaunchOptionsKey: Any]?) {
    _ = super.application(application, didFinishLaunchingWithOptions: options)
  }
  #endif`);
    if (!existingScene) config.modResults.contents += `

${marker}
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
      let appDelegate = UIApplication.shared.delegate as? AppDelegate,
      let factory = appDelegate.reactNativeFactory else { return }

    var launchOptions: [UIApplication.LaunchOptionsKey: Any] = [:]
    if let context = connectionOptions.urlContexts.first {
      launchOptions[.url] = context.url
      launchOptions[.sourceApplication] = context.options.sourceApplication
    }
    if let activity = connectionOptions.userActivities.first {
      launchOptions[.userActivityDictionary] = ["UIApplicationLaunchOptionsUserActivityKey": activity]
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    // Expo's updates and splash-screen integrations also access this window.
    appDelegate.window = window
    factory.startReactNative(withModuleName: "main", in: window, launchOptions: launchOptions)
  }

  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else { return }
    for context in contexts {
      var options: [UIApplication.OpenURLOptionsKey: Any] = [
        .openInPlace: context.options.openInPlace
      ]
      if let source = context.options.sourceApplication { options[.sourceApplication] = source }
      if let annotation = context.options.annotation { options[.annotation] = annotation }
      _ = appDelegate.application(UIApplication.shared, open: context.url, options: options)
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else { return }
    _ = appDelegate.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }

  func sceneDidBecomeActive(_ scene: UIScene) {
    (UIApplication.shared.delegate as? AppDelegate)?.applicationDidBecomeActive(UIApplication.shared)
  }

  func sceneWillResignActive(_ scene: UIScene) {
    (UIApplication.shared.delegate as? AppDelegate)?.applicationWillResignActive(UIApplication.shared)
  }

  func sceneWillEnterForeground(_ scene: UIScene) {
    (UIApplication.shared.delegate as? AppDelegate)?.applicationWillEnterForeground(UIApplication.shared)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    (UIApplication.shared.delegate as? AppDelegate)?.applicationDidEnterBackground(UIApplication.shared)
  }
}
`;
    const start = 'factory.startReactNative(withModuleName: "main", in: window, launchOptions: launchOptions)';
    if (!config.modResults.contents.includes(start)) {
      throw new Error('Review React root creation before applying the scene lifecycle plugin.');
    }
    config.modResults.contents = config.modResults.contents.replace(start, `${start}
    #if DEBUG
    appDelegate.finishDebugLaunch?()
    appDelegate.finishDebugLaunch = nil
    #endif`);
    return config;
  });
};
