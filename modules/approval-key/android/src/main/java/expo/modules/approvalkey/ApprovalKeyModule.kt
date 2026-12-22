package expo.modules.approvalkey

import android.content.pm.PackageManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec

private const val STORE = "AndroidKeyStore"
private const val BASE64_URL = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP

/** P-256 keys in the Android Keystore that need the user for every signature. */
class ApprovalKeyModule : Module() {
  private val context
    get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("ApprovalKey")

    // `face`, `fingerprint`, `passcode`, or null when the phone has no usable lock.
    Function("method") {
      val manager = BiometricManager.from(context)
      when {
        manager.canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS ->
          if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT)) "fingerprint" else "face"
        // Before Android 11 a screen lock cannot protect each single use of a key.
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
          manager.canAuthenticate(DEVICE_CREDENTIAL) == BiometricManager.BIOMETRIC_SUCCESS -> "passcode"
        else -> null
      }
    }

    Function("deviceName") { Build.MODEL }

    AsyncFunction("createKey") { tag: String, method: String ->
      val spec = KeyGenParameterSpec.Builder(tag, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256)
        .setUserAuthenticationRequired(true)
        .setInvalidatedByBiometricEnrollment(true)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        spec.setUserAuthenticationParameters(
          0,
          if (method == "passcode") KeyProperties.AUTH_DEVICE_CREDENTIAL else KeyProperties.AUTH_BIOMETRIC_STRONG
        )
      }
      val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE)
      generator.initialize(spec.build())
      val point = (generator.generateKeyPair().public as ECPublicKey).w
      val bytes = byteArrayOf(4) + fixed(point.affineX) + fixed(point.affineY)
      Base64.encodeToString(bytes, BASE64_URL)
    }

    AsyncFunction("sign") { tag: String, method: String, data: String, reason: String, promise: Promise ->
      val signature = Signature.getInstance("SHA256withECDSA")
      val key = KeyStore.getInstance(STORE).apply { load(null) }.getKey(tag, null) as? PrivateKey
      try {
        signature.initSign(requireNotNull(key))
      } catch (e: Exception) {
        if (e !is KeyPermanentlyInvalidatedException && e !is IllegalArgumentException) throw e
        promise.reject("KEY_INVALID", "This phone's approval key no longer works", e)
        return@AsyncFunction
      }

      val callback = object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          try {
            val signed = requireNotNull(result.cryptoObject?.signature)
            signed.update(Base64.decode(data, BASE64_URL))
            promise.resolve(Base64.encodeToString(signed.sign(), BASE64_URL))
          } catch (e: Exception) {
            promise.reject("AUTH_FAILED", e.message, e)
          }
        }

        override fun onAuthenticationError(code: Int, message: CharSequence) {
          val cancelled = code == BiometricPrompt.ERROR_USER_CANCELED ||
            code == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
            code == BiometricPrompt.ERROR_CANCELED
          promise.reject(if (cancelled) "CANCELLED" else "AUTH_FAILED", message.toString(), null)
        }
      }
      val info = BiometricPrompt.PromptInfo.Builder().setTitle(reason).apply {
        if (method == "passcode") {
          setAllowedAuthenticators(DEVICE_CREDENTIAL)
        } else {
          setAllowedAuthenticators(BIOMETRIC_STRONG)
          setNegativeButtonText(context.getString(android.R.string.cancel))
        }
      }.build()
      val activity = appContext.throwingActivity as FragmentActivity
      BiometricPrompt(activity, ContextCompat.getMainExecutor(context), callback)
        .authenticate(info, BiometricPrompt.CryptoObject(signature))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("deleteKey") { tag: String ->
      KeyStore.getInstance(STORE).apply { load(null) }.deleteEntry(tag)
    }
  }

  /** A coordinate as exactly 32 big-endian bytes. */
  private fun fixed(value: BigInteger): ByteArray {
    val bytes = value.toByteArray().takeLast(32).toByteArray()
    return ByteArray(32 - bytes.size) + bytes
  }
}
