import CryptoKit
import Foundation
import Security
import UserNotifications

/// Replaces the server's placeholder text with the notification a paired computer
/// sealed to this phone. The relay server never sees the content, and nothing it
/// sends in clear is shown: whatever cannot be verified becomes a generic hint.
final class NotificationService: UNNotificationServiceExtension {
  private let lock = NSLock()
  private var delivery: Delivery?

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    let delivery = Delivery(fallback: request.content.generic(), handler: contentHandler)
    lock.lock()
    self.delivery = delivery
    lock.unlock()

    // Off the calling queue, so that iOS can still report that time is up.
    DispatchQueue.global(qos: .userInitiated).async {
      delivery.finish(Self.content(for: request, delivery: delivery))
    }
  }

  override func serviceExtensionTimeWillExpire() {
    lock.lock()
    let delivery = self.delivery
    lock.unlock()
    delivery?.expire()
  }

  private static func content(for request: UNNotificationRequest, delivery: Delivery) -> UNNotificationContent {
    let content = request.content.generic()
    guard let encoded = request.content.userInfo["enc"] as? String,
          encoded.utf8.count <= SealedPush.maxEncodedLength,
          let envelope = Data(base64URL: encoded),
          let key = Keychain.string("phone_key").flatMap(Data.init(base64URL:)),
          let opened = try? SealedPush.open(envelope, privateKey: key),
          let computer = Computer.sender(opened.sender),
          let message = PushMessage(json: opened.plaintext),
          message.isCurrent(at: Date().timeIntervalSince1970),
          // Once the hint is out, registering would only use up the message.
          delivery.isPending else { return content }

    switch SeenMessages.register(message, from: opened.sender) {
    case .failed:
      return content
    case .duplicate:
      content.sound = nil
      return content
    case .registered:
      break
    }
    // Another process may have cleaned up an earlier record of this message if
    // it expired while this one was working.
    guard message.isCurrent(at: Date().timeIntervalSince1970) else { return content }

    // iOS shows the original content when no text is left, so keep the hint then.
    if !message.title.isEmpty || !message.body.isEmpty {
      content.title = message.title
      content.body = message.body
    }
    content.subtitle = computer.name
    content.threadIdentifier = computer.id
    // expo-notifications hands `body` to the app as the notification's data.
    content.userInfo = ["body": [
      "kind": message.kind,
      "device_id": computer.id,
      "notification_id": message.notificationID,
    ]]
    return content
  }
}

/// Calls the content handler exactly once, whichever of the result and the timeout comes first.
private final class Delivery {
  private let lock = NSLock()
  private let fallback: UNNotificationContent
  private var handler: ((UNNotificationContent) -> Void)?

  init(fallback: UNNotificationContent, handler: @escaping (UNNotificationContent) -> Void) {
    self.fallback = fallback
    self.handler = handler
  }

  var isPending: Bool {
    lock.lock()
    defer { lock.unlock() }
    return handler != nil
  }

  func finish(_ content: UNNotificationContent) {
    lock.lock()
    let handler = self.handler
    self.handler = nil
    lock.unlock()
    handler?(content)
  }

  func expire() {
    finish(fallback)
  }
}

private extension UNNotificationContent {
  /// A copy with none of the text, grouping, actions or data that came with the push.
  func generic() -> UNMutableNotificationContent {
    let content = mutableCopy() as? UNMutableNotificationContent ?? UNMutableNotificationContent()
    content.title = ""
    content.subtitle = ""
    content.body = "打开 Yu 查看"
    content.threadIdentifier = ""
    content.categoryIdentifier = ""
    content.targetContentIdentifier = nil
    content.userInfo = [:]
    return content
  }
}

/// The JSON a computer seals. Only a complete and well-formed message can be created.
struct PushMessage {
  static let lifetime: Int64 = 86400
  static let maxClockSkew: Double = 300
  /// Unix seconds up to here are exact as `Double`, and adding a lifetime cannot overflow.
  static let maxTime: Int64 = 1 << 52

  let messageID: String
  let notificationID: String
  let kind: String
  let sentAt: Int64
  let expiresAt: Int64
  let title: String
  let body: String

  private struct Fields: Decodable {
    let message_id: String
    let notification_id: String
    let kind: String
    let title: String
    let body: String
  }

  init?(json: Data) {
    // JSONDecoder also accepts UTF-16 and UTF-32. Both put zero bytes into JSON, UTF-8 never does.
    guard !json.contains(0), String(data: json, encoding: .utf8) != nil,
          let fields = try? JSONDecoder().decode(Fields.self, from: json),
          let integers = Self.integers(in: [UInt8](json)),
          integers["v"] == 2, let sent = integers["sent_at"], let expires = integers["expires_at"],
          fields.message_id.utf8.count == 32,
          fields.message_id.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }),
          (1...128).contains(fields.notification_id.utf8.count),
          fields.kind.utf8.count <= 64,
          fields.title.utf8.count <= 200,
          fields.body.utf8.count <= 1500,
          (0...Self.maxTime).contains(sent),
          expires == sent + Self.lifetime else { return nil }
    messageID = fields.message_id
    notificationID = fields.notification_id
    kind = fields.kind
    sentAt = sent
    expiresAt = expires
    title = fields.title
    body = fields.body
  }

  /// The object's own members that are written as integers. JSONDecoder cannot tell: it also
  /// reads `2.0`, or a fraction too small for a Double, as an integer. Expects JSON that it
  /// has accepted. Nil if a name occurs twice, as the value is then ambiguous.
  private static func integers(in json: [UInt8]) -> [String: Int64]? {
    var found: [String: Int64] = [:]
    var names = Set<String>()
    var name: String?
    var depth = 0
    var index = 0
    while index < json.count {
      let start = index
      index += 1
      switch json[start] {
      case UInt8(ascii: "\""):
        while index < json.count, json[index] != UInt8(ascii: "\"") {
          index += json[index] == UInt8(ascii: "\\") ? 2 : 1
        }
        guard index < json.count else { return nil }
        index += 1
        // The first string of a member is its name, which may contain escapes.
        guard depth == 1, name == nil else { continue }
        let array = Data("[".utf8) + Data(json[start..<index]) + Data("]".utf8)
        guard let decoded = try? JSONDecoder().decode([String].self, from: array).first,
              names.insert(decoded).inserted else { return nil }
        name = decoded
      case UInt8(ascii: "{"), UInt8(ascii: "["):
        depth += 1
      case UInt8(ascii: "}"), UInt8(ascii: "]"):
        depth -= 1
      case UInt8(ascii: ","):
        if depth == 1 { name = nil }
      case UInt8(ascii: "-"), UInt8(ascii: "0")...UInt8(ascii: "9"):
        while index < json.count, "0123456789+-.eE".utf8.contains(json[index]) { index += 1 }
        if depth == 1, let name = name {
          found[name] = Int64(String(decoding: json[start..<index], as: UTF8.self))
        }
      default:
        break
      }
    }
    return found
  }

  func isCurrent(at now: Double) -> Bool {
    now.isFinite && Double(sentAt) <= now + Self.maxClockSkew && now < Double(expiresAt)
  }
}

/// `0x02 || Noise_X_25519_ChaChaPoly_SHA256 message`, sealed to the phone's static key.
/// The message also carries and authenticates the static key of the computer that sent it.
enum SealedPush {
  struct Invalid: Error {}

  /// Version, ephemeral key, sealed static key and the tag of the body.
  static let overhead = 1 + 32 + 48 + 16
  static let maxPlaintextLength = 2200
  /// 2297 bytes in base64url.
  static let maxEncodedLength = 3063

  static func open(_ envelope: Data, privateKey: Data) throws -> (sender: Data, plaintext: Data) {
    let bytes = [UInt8](envelope)
    guard bytes.count >= overhead, bytes.count <= overhead + maxPlaintextLength, bytes[0] == 2 else {
      throw Invalid()
    }
    let ephemeral = Data(bytes[1..<33])
    let sealedSender = Data(bytes[33..<81])
    let sealedBody = Data(bytes[81...])
    let local = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: privateKey)

    var name = Data("Noise_X_25519_ChaChaPoly_SHA256".utf8)
    name.append(Data(repeating: 0, count: 32 - name.count))
    var chain = name
    var hash = name
    func mixHash(_ data: Data) {
      hash = Data(SHA256.hash(data: hash + data))
    }
    /// Mixes in a shared secret and returns the key for the next, single, ciphertext.
    func mixKey(_ publicKey: Data) throws -> SymmetricKey {
      let shared = try local.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: publicKey))
      // Noise's HKDF with two outputs is RFC 5869 with an empty info.
      let output = shared.hkdfDerivedSymmetricKey(
        using: SHA256.self, salt: chain, sharedInfo: Data(), outputByteCount: 64
      ).withUnsafeBytes { Data($0) }
      chain = Data(output.prefix(32))
      return SymmetricKey(data: Data(output.suffix(32)))
    }
    func decrypt(_ ciphertext: Data, using key: SymmetricKey) throws -> Data {
      // Each key opens one ciphertext, so the nonce is always zero.
      let box = try ChaChaPoly.SealedBox(combined: Data(repeating: 0, count: 12) + ciphertext)
      let plaintext = try ChaChaPoly.open(box, using: key, authenticating: hash)
      mixHash(ciphertext)
      return plaintext
    }

    mixHash(Data("yuos-push-v2".utf8))
    mixHash(local.publicKey.rawRepresentation)
    mixHash(ephemeral)
    let sender = try decrypt(sealedSender, using: mixKey(ephemeral))
    let plaintext = try decrypt(sealedBody, using: mixKey(sender))
    return (sender, plaintext)
  }
}

/// A paired computer, as the app lists it for this extension.
struct Computer: Decodable {
  let id: String
  let name: String
  let pc_public_key: String

  /// The one computer with this authenticated key. Nil if the list leaves any doubt.
  static func sender(_ publicKey: Data) -> Computer? {
    guard let data = Keychain.string("computers")?.data(using: .utf8),
          let computers = try? JSONDecoder().decode([Computer].self, from: data) else { return nil }
    let matches = computers.filter { Data(base64URL: $0.pc_public_key) == publicKey }
    guard matches.count == 1, let computer = matches.first, !computer.id.isEmpty,
          computers.filter({ $0.id == computer.id }).count == 1 else { return nil }
    return computer
  }
}

/// One keychain item per message that was shown, kept until the message expires.
/// It holds no content. The item goes to the extension's only access group, which
/// is the notification group from its entitlements.
enum SeenMessages {
  enum Result { case registered, duplicate, failed }

  static let service = "yu.push.seen"
  static let capacity = 512

  static func register(_ message: PushMessage, from sender: Data) -> Result {
    let account = SHA256.hash(data: sender + Data(message.messageID.utf8))
      .map { String(format: "%02x", $0) }.joined()
    guard let kept = removeExpired() else { return .failed }
    // Nothing is added when full, so only the list can tell that this one was shown before.
    guard kept.count < capacity else { return kept.contains(account) ? .duplicate : .failed }

    let expiry = Data(String(message.expiresAt).utf8)
    // Adding is the check: of several deliveries at once, the keychain accepts one.
    let item: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
      kSecValueData as String: expiry,
      // The same again, where one query can read it for all records.
      kSecAttrGeneric as String: expiry,
    ]
    switch SecItemAdd(item as CFDictionary, nil) {
    case errSecSuccess: return .registered
    case errSecDuplicateItem: return .duplicate
    default: return .failed
    }
  }

  /// Deletes the expired records and returns the accounts of the others. Nil if they cannot be read.
  /// The keychain does not return the data of several passwords at once, only their attributes.
  private static func removeExpired() -> Set<String>? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecReturnAttributes as String: true,
      kSecMatchLimit as String: kSecMatchLimitAll,
    ]
    var result: AnyObject?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { return [] }
    guard status == errSecSuccess, let items = result as? [[String: Any]] else { return nil }

    let now = Date().timeIntervalSince1970
    var kept = Set<String>()
    for item in items {
      guard let account = item[kSecAttrAccount as String] as? String else { return nil }
      // A record without a readable time is not known to have expired, so it stays.
      if let data = item[kSecAttrGeneric as String] as? Data,
         let expiresAt = String(data: data, encoding: .utf8).flatMap(Int64.init),
         now >= Double(expiresAt), remove(account) {
        continue
      }
      kept.insert(account)
    }
    return kept
  }

  private static func remove(_ account: String) -> Bool {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]
    let status = SecItemDelete(query as CFDictionary)
    return status == errSecSuccess || status == errSecItemNotFound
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
}

extension Data {
  /// Accepts only the one unpadded base64url spelling of the bytes.
  init?(base64URL text: String) {
    var base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
    guard let data = Data(base64Encoded: base64) else { return nil }
    let canonical = data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    guard canonical == text else { return nil }
    self = data
  }
}
