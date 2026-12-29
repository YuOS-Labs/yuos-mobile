import CryptoKit
import ExpoModulesCore
import Foundation

public final class TransferDigestModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TransferDigest")

    Class("Sha256", Sha256.self) {
      Constructor { Sha256() }

      Function("update") { (hash: Sha256, bytes: Uint8Array) in
        hash.update(bytes)
      }

      Function("digest") { (hash: Sha256) in
        hash.digest()
      }
    }
  }
}

private final class Sha256: SharedObject {
  private var hash = SHA256()

  func update(_ bytes: Uint8Array) {
    let count = bytes.byteLength
    guard count > 0 else { return }
    // Expo's rawPointer already includes byteOffset. Borrow the view for this call only.
    withExtendedLifetime(bytes) {
      hash.update(bufferPointer: UnsafeRawBufferPointer(start: bytes.rawPointer, count: count))
    }
  }

  func digest() -> String {
    hash.finalize().map { String(format: "%02x", $0) }.joined()
  }
}
