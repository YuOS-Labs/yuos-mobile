import ExpoModulesCore
import LocalAuthentication
import Security

/// P-256 keys that live in the Secure Enclave and need Face ID, Touch ID or
/// the passcode for every signature.
public final class ApprovalKeyModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ApprovalKey")

    /// `face`, `fingerprint`, `passcode`, or null when the phone has no lock.
    Function("method") { () -> String? in
      let context = LAContext()
      if context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) {
        return context.biometryType == .touchID ? "fingerprint" : "face"
      }
      return context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) ? "passcode" : nil
    }

    Function("deviceName") { UIDevice.current.name }

    AsyncFunction("createKey") { (tag: String, method: String) -> String in
      let attributes: [String: Any] = [
        kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
        kSecAttrKeySizeInBits as String: 256,
        kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
        kSecPrivateKeyAttrs as String: [
          kSecAttrIsPermanent as String: true,
          kSecAttrApplicationTag as String: Data(tag.utf8),
          kSecAttrAccessControl as String: try accessControl(method),
        ] as [String: Any],
      ]
      var error: Unmanaged<CFError>?
      guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error),
            let publicKey = SecKeyCopyPublicKey(key),
            let point = SecKeyCopyExternalRepresentation(publicKey, &error) as Data? else {
        throw KeyException(error?.takeRetainedValue().localizedDescription ?? "Could not create a key")
      }
      return point.base64URL
    }

    AsyncFunction("sign") { (tag: String, method: String, data: String, reason: String, promise: Promise) in
      guard let message = Data(base64URL: data) else { throw KeyException("Invalid data") }
      let access = try accessControl(method)
      let context = LAContext()
      context.localizedFallbackTitle = ""
      context.evaluateAccessControl(access, operation: .useKeySign, localizedReason: reason) { ok, error in
        guard ok else {
          let code = (error as? LAError)?.code
          let cancelled = code == .userCancel || code == .appCancel || code == .systemCancel || code == .userFallback
          promise.reject(cancelled ? "CANCELLED" : "AUTH_FAILED", error?.localizedDescription ?? "Not authenticated")
          return
        }
        let query: [String: Any] = [
          kSecClass as String: kSecClassKey,
          kSecAttrApplicationTag as String: Data(tag.utf8),
          kSecReturnRef as String: true,
          kSecUseAuthenticationContext as String: context,
        ]
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        // KEY_INVALID turns approvals off, so report it only when the key is
        // known to be missing. Other failures may be temporary.
        if status == errSecItemNotFound {
          promise.reject("KEY_INVALID", "This phone's approval key no longer works")
          return
        }
        // Swift can't conditionally cast to a Core Foundation type, so check
        // the type ID before the forced cast.
        guard status == errSecSuccess, let item, CFGetTypeID(item) == SecKeyGetTypeID() else {
          promise.reject("AUTH_FAILED", "Could not read this phone's approval key")
          return
        }
        guard let signature = SecKeyCreateSignature(
          item as! SecKey, .ecdsaSignatureMessageX962SHA256, message as CFData, nil) as Data? else {
          promise.reject("AUTH_FAILED", "Could not sign with this phone's approval key")
          return
        }
        promise.resolve(signature.base64URL)
      }
    }

    AsyncFunction("deleteKey") { (tag: String) in
      SecItemDelete([
        kSecClass as String: kSecClassKey,
        kSecAttrApplicationTag as String: Data(tag.utf8),
      ] as CFDictionary)
    }
  }
}

private func accessControl(_ method: String) throws -> SecAccessControl {
  let unlock: SecAccessControlCreateFlags = method == "passcode" ? .devicePasscode : .biometryCurrentSet
  guard let access = SecAccessControlCreateWithFlags(
    nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, [.privateKeyUsage, unlock], nil) else {
    throw KeyException("Could not protect the key")
  }
  return access
}

final class KeyException: GenericException<String> {
  override var reason: String { param }
}

private extension Data {
  var base64URL: String {
    base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }

  init?(base64URL text: String) {
    var base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
    self.init(base64Encoded: base64)
  }
}
