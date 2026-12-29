package expo.modules.transferdigest

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.sharedobjects.SharedObject
import expo.modules.kotlin.typedarray.Uint8Array
import java.security.MessageDigest

class TransferDigestModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TransferDigest")

    Class("Sha256", Sha256::class) {
      Constructor(::Sha256)

      Function("update") { hash: Sha256, bytes: Uint8Array ->
        hash.update(bytes)
      }

      Function("digest") { hash: Sha256 ->
        hash.digest()
      }
    }
  }
}

private class Sha256 : SharedObject() {
  private val hash = MessageDigest.getInstance("SHA-256")

  fun update(bytes: Uint8Array) {
    // Expo's buffer already starts at the view's byteOffset and spans only byteLength.
    if (bytes.byteLength > 0) hash.update(bytes.toDirectBuffer())
  }

  fun digest(): String = hash.digest().joinToString("") {
    (it.toInt() and 0xff).toString(16).padStart(2, '0')
  }
}
