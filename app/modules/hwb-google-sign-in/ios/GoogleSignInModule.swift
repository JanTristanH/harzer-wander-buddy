import ExpoModulesCore
import GoogleSignIn

public final class GoogleSignInModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HwbGoogleSignIn")

    AsyncFunction("signIn") { (webClientId: String, hashedNonce: String, promise: Promise) in
      guard let presenter = self.appContext?.utilities?.currentViewController(),
            let clientId = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String else {
        promise.reject("ERR_GOOGLE_UNAVAILABLE", "Google Sign-In is unavailable")
        return
      }
      let google = GIDSignIn.sharedInstance
      google.configuration = GIDConfiguration(clientID: clientId, serverClientID: webClientId)
      google.signIn(withPresenting: presenter, hint: nil, additionalScopes: nil, nonce: hashedNonce) { result, error in
        if let error = error as NSError?, error.domain == kGIDSignInErrorDomain,
           error.code == GIDSignInError.canceled.rawValue {
          promise.resolve(nil)
        } else if let token = result?.user.idToken?.tokenString {
          // Supabase owns the session. Do not retain a second login in Google's keychain.
          google.signOut()
          promise.resolve(token)
        } else {
          promise.reject("ERR_GOOGLE_SIGN_IN", "Google Sign-In failed")
        }
      }
    }.runOnQueue(.main)
  }
}

public final class GoogleSignInAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
    GIDSignIn.sharedInstance.handle(url)
  }
}
