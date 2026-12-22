package de.nordpfadsolutions.googlesignin

import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GoogleSignInModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HwbGoogleSignIn")

    AsyncFunction("signIn") Coroutine { webClientId: String, hashedNonce: String ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val option = GetSignInWithGoogleOption.Builder(webClientId)
        .setNonce(hashedNonce)
        .build()
      val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
      try {
        val credential = CredentialManager.create(activity).getCredential(activity, request).credential
        check(credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
        GoogleIdTokenCredential.createFrom(credential.data).idToken
      } catch (error: GetCredentialCancellationException) {
        // Play Services also reports failed reauthentication as status 16 (cancelled).
        if (error.message?.contains("Account reauth failed", ignoreCase = true) == true) throw error
        null
      }
    }
  }
}
