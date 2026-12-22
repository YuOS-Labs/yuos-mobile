import CryptoKit
import Foundation
import Security
import UserNotifications

/// Replaces the server's placeholder text with the notification the computer
/// sealed to this phone. The relay server never sees the content.
final class NotificationService: UNNotificationServiceExtension {
  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    let content = request.content.mutableCopy() as! UNMutableNotificationContent
    let info = request.content.userInfo
    if let sealed = (info["enc"] as? String).flatMap(Data.init(base64URL:)),
       let key = Keychain.string("phone_key").flatMap(Data.init(base64URL:)),
       let plaintext = try? SealedPush.open(sealed, privateKey: key),
       let message = try? JSONDecoder().decode(PushMessage.self, from: plaintext) {
      content.title = message.title
      content.body = message.body
      if let deviceID = info["device_id"] as? String {
        content.threadIdentifier = deviceID
        content.subtitle = Keychain.computerName(deviceID) ?? ""
        // expo-notifications hands `body` to the app as the notification's data.
        content.userInfo["body"] = ["kind": message.kind ?? "", "device_id": deviceID]
      }
    }
    contentHandler(content)
  }
}

struct PushMessage: Decodable {
  let title: String
  let body: String
  let kind: String?
}

/// `0x01 || Noise_N_25519_ChaChaPoly_SHA256 message`, sealed to the phone's static key.
enum SealedPush {
  struct Invalid: Error {}

  static func open(_ envelope: Data, privateKey: Data) throws -> Data {
    let bytes = [UInt8](envelope)
    guard bytes.count >= 1 + 32 + 16, bytes[0] == 1 else { throw Invalid() }
    let ephemeral = Data(bytes[1..<33])
    let ciphertext = Data(bytes[33...])
    let local = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: privateKey)

    var h = Data("Noise_N_25519_ChaChaPoly_SHA256".utf8)
    h.append(Data(repeating: 0, count: 32 - h.count))
    let ck = h
    h = Data(SHA256.hash(data: h))
    h = Data(SHA256.hash(data: h + local.publicKey.rawRepresentation))
    h = Data(SHA256.hash(data: h + ephemeral))

    let shared = try local.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: ephemeral))
    let temp = SymmetricKey(data: Data(HMAC<SHA256>.authenticationCode(
      for: shared.withUnsafeBytes { Data($0) }, using: SymmetricKey(data: ck))))
    let chain = Data(HMAC<SHA256>.authenticationCode(for: Data([1]), using: temp))
    let key = Data(HMAC<SHA256>.authenticationCode(for: chain + Data([2]), using: temp))

    let box = try ChaChaPoly.SealedBox(combined: Data(repeating: 0, count: 12) + ciphertext)
    return try ChaChaPoly.open(box, using: SymmetricKey(data: key), authenticating: h)
  }
}

/// Reads what the app stored with expo-secure-store (`keychainService: 'yu.cloud'`).
enum Keychain {
  static func string(_ key: String) -> String? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "yu.cloud:no-auth",
      kSecAttrAccount as String: Data(key.utf8),
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var result: AnyObject?
    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
          let data = result as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }

  static func computerName(_ id: String) -> String? {
    struct Computer: Decodable { let id: String; let name: String }
    guard let data = string("computers")?.data(using: .utf8),
          let computers = try? JSONDecoder().decode([Computer].self, from: data) else { return nil }
    return computers.first { $0.id == id }?.name
  }
}

extension Data {
  init?(base64URL text: String) {
    var base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
    self.init(base64Encoded: base64)
  }
}
