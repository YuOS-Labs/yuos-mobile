# Encrypted iOS Push Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Yu OS notifications to the user's iPhone through APNs while encrypting their contents so only the phone can decrypt and show them.

**Architecture:** Register the phone's X25519 public key and APNs token with yuos-cloud. Yu OS seals notification JSON to that public key; the cloud service sends a generic mutable APNs notification. An iOS Notification Service Extension decrypts locally using a key shared through Keychain access groups and labels the sending computer.

**Tech Stack:** Expo config plugin, Swift Notification Service Extension, CryptoKit, APNs token-based authentication, X25519, HKDF-SHA256, ChaCha20-Poly1305.

---

## File map

- Create: `plugins/with-yuos-notification-service.js` to add the extension target, App Group and keychain sharing during Expo prebuild.
- Modify: `app.json`, `package.json`, `package-lock.json` for plugin/dependencies and push registration.
- Create: `services/pushRegistration.ts` for APNs permission/token registration.
- Create: `ios-notification-service/NotificationService.swift` as the Expo prebuild template source for the extension.
- Modify: `services/relay/noise.ts` or a focused `services/relay/pushCrypto.ts` for the matching sealed-message format.
- Yu OS and central API/APNs work is tracked in `Yu-OS/docs/superpowers/plans/2026-12-18-yu-cloud-connector.md` and `yuos-cloud/docs/superpowers/plans/2026-12-18-central-service.md`.

## Task 1: Define the push envelope and key access

**Files:**
- Create: `services/relay/pushCrypto.ts`
- Modify: `services/tokenStorage.ts`

- [ ] Use the phone's existing static X25519 key. Define envelope bytes as `version(1) || ephemeral_public_key(32) || nonce(12) || ciphertext_and_tag`; derive the 32-byte AEAD key with HKDF-SHA256 and info `yuos push v1`; encrypt UTF-8 JSON `{id,title,body}` using ChaCha20-Poly1305.
- [ ] Export `openPushEnvelope(envelope: Uint8Array, phonePrivateKey: Uint8Array): Promise<PushNotification>`. Reject unknown versions, short envelopes, invalid UTF-8/JSON, and missing string fields; return a typed error and retain only the generic APNs text on failure.
- [ ] Keep private-key material in iOS Keychain with a shared access group. Do not copy it to AsyncStorage or ordinary files.
- [ ] Verify against the Rust seal implementation from the Yu OS plan using a known fixed test vector (fixed ephemeral key and nonce); both implementations must recover identical JSON and reject a one-byte ciphertext mutation.

## Task 2: Add the Notification Service Extension config plugin

**Files:**
- Create: `plugins/with-yuos-notification-service.js`
- Create: `ios-notification-service/NotificationService.swift`
- Modify: `app.json`

- [ ] Make prebuild idempotently add a Notification Service Extension target, bundle ID `app.yuos.mobile.NotificationService`, App Group, shared Keychain access group, and required entitlements. Avoid hand-editing generated `ios/` files.
- [ ] In `NotificationService.swift`, read `enc` and `device_id`, retrieve the phone key from the shared Keychain, decrypt the envelope, look up device name in the shared App Group, and set `content.title`, `content.body`, and `content.subtitle`. On timeout or any decryption failure, deliver the original generic APNs content.
- [ ] Run `npx expo prebuild -p ios --no-install` twice. Expected: first run creates the extension target; second run makes no duplicate targets, entitlements, or build phases.

## Task 3: Register APNs and exercise delivery

**Files:**
- Create: `services/pushRegistration.ts`
- Modify: app startup/auth lifecycle and `app.json`

- [ ] Request notification permission after account sign-in, register with Expo's native device-token API, and call `PUT /v1/phones/me` with the phone public key, APNs token and environment. Refresh token registration after APNs token rotation; call `DELETE /v1/phones/me` on sign-out.
- [ ] Ensure notification payload sets `mutable-content: 1`, contains only generic visible text plus the encrypted envelope/device ID, and has no notification title/body before extension processing. The computer encrypts separately to each phone key it has authorized; a phone receives no content from a computer it has not paired with.
- [ ] Build a signed iOS device app with the Notification Service Extension and required entitlements. Verify on a physical iPhone with a valid APNs key: foreground/background delivery, correct computer subtitle, decrypted title/body, tap opens that computer, and generic fallback works after invalid ciphertext.
- [ ] Run `npm run typecheck`. Expected: exit 0. Archive only after the Apple Developer Program agreement is accepted and a provisioning profile with Push Notifications is available.

## Completion criteria

- The cloud server and APNs see only generic text and ciphertext.
- A physical iPhone displays the original notification only after local extension decryption.
- Notifications from each computer authorized with that phone are labelled and route to the correct selected computer.
- Invalid ciphertext and extension timeout still produce a harmless generic notification.
