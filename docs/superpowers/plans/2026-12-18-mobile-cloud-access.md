# Yu Mobile Cloud Access Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a Yu Mobile user create/sign into an account, bind and select multiple Yu OS computers, and use the existing app features over the encrypted relay while retaining LAN pairing.

**Architecture:** Add account/device credentials alongside (not instead of) the current LAN pairing credentials. Route requests from `services/api.ts` through a per-device Noise relay transport when cloud mode is selected; keep screen APIs and direct-LAN behavior intact. Store per-device keys and caches separately.

**Tech Stack:** Expo SDK 54, React Native, TypeScript, Expo SecureStore, `@noble` crypto packages, WebSocket, existing Zustand stores and Expo Router.

---

## File map

- Modify `services/api.ts`: choose LAN fetch vs selected-device relay.
- Modify `services/tokenStorage.ts`; create `services/cloudAuth.ts`, `services/cloudDevices.ts`, `services/relay/noise.ts`, `services/relay/transport.ts`: secure credentials, REST APIs and encrypted request multiplexing.
- Modify `app/(auth)/login.tsx` and `app/(auth)/_layout.tsx`; create account sign-in/up screens or modes.
- Create computer management screen under `app/(tabs)/settings/`; connect to the existing settings navigation.
- Modify `stores/chatStore.ts` and relevant Today/task stores so cached entities and selected state are device-scoped.
- Add `@noble/curves`, `@noble/ciphers`, `@noble/hashes`, and React Native secure-random support to `package.json` only if not already present.

## Task 1: Add account sessions without breaking LAN pairing

**Files:**
- Create: `services/cloudAuth.ts`
- Modify: `services/tokenStorage.ts`
- Modify: `app/(auth)/login.tsx`, `app/(auth)/_layout.tsx`

- [ ] Add secure storage keys and typed functions for account access token, account identity and current connection mode. Keep existing `Pairing` storage and `removePairing()` behavior unchanged.
- [ ] Implement `signUp(server, email, password)`, `signIn(server, email, password)`, `signOut(server)`, and `deleteAccount(server)` using the central service's `/v1` API. On sign-out, first call `DELETE /v1/phones/me` with this phone public key to stop push delivery. Do not log passwords or tokens.
- [ ] Add sign-in/sign-up UI modes and loading/error states consistent with the existing login screen. After login, route to computer setup; preserve the existing address/code form for LAN pairing.
- [ ] Run `npm run typecheck`. Expected: exit 0.

## Task 2: Add account-scoped computer management

**Files:**
- Create: `services/cloudDevices.ts`
- Create: `app/(tabs)/settings/computers.tsx`
- Modify: `app/(tabs)/settings/_layout.tsx` and the settings navigation entry point

- [ ] Define `CloudDevice { id: string; name: string; online: boolean; pcPublicKey: string }` and implement list, QR claim, and unbind API calls. Keep the central server URL configurable by app build configuration rather than embedding the temporary IP in screen code.
- [ ] Request camera permission and parse only the documented `yuos://bind?s=&p=&k=&t=` payload. Decode `t` as 32 bytes and compute HMAC-SHA256 with `SHA256(t)` as key over UTF-8 bytes `yuos pairing claim v1\0${pairing_id}${account_id}` for the `/claim` proof. After claim, persist the device ID and exact QR public key before starting the Noise handshake. A phone must scan an authorization QR on each computer it will use.
- [ ] Add a Computers settings screen with add, select/current, online/offline, authorize-phone-needed and unbind actions. Permit any number of devices; selecting one device changes only the active device and must not overwrite LAN credentials. Keep a local set of device IDs successfully authorized with this phone key; an unrecognized device must prompt the user to scan its on-screen authorization QR.
- [ ] Run `npm run typecheck`. Expected: exit 0.

## Task 3: Implement interoperable client Noise and relay

**Files:**
- Create: `services/relay/noise.ts`
- Create: `services/relay/transport.ts`
- Modify: `package.json`, `package-lock.json`

- [ ] Implement the phone-initiated `Noise_IK_25519_ChaChaPoly_SHA256` handshake against the computer public key stored from QR. Generate the phone static key with platform CSPRNG and store it in SecureStore; never use `Math.random`.
- [ ] Implement phone WebSocket auth, request IDs, request/response head/body/end, abort/cancel, 60 KiB plaintext frame cap, reconnect and clean close. Translate close reason `phone_authorization_required` into a prompt to scan the selected computer's QR; validate response framing and reject malformed frames before passing data to callers.
- [ ] Verify interop by running the JS initiator against the `snow` responder vector from the Yu OS plan. Confirm the shared key and encrypted/decrypted payload match; invalid computer key and malformed ciphertext fail closed.
- [ ] Run `npm run typecheck`. Expected: exit 0.

## Task 4: Route existing app requests and scope local state per computer

**Files:**
- Modify: `services/api.ts`
- Modify: `stores/chatStore.ts`
- Modify: relevant Today/task stores identified by `rg \"create\\(\" stores`
- Modify: `app/(tabs)/index.tsx` and Today/settings entry points only where current-device changes must trigger refresh

- [ ] Add a connection adapter: cloud-selected requests use `RelayTransport`; existing LAN pairing uses the current token-refresh/fetch path. Keep exported API method signatures unchanged so feature screens do not gain transport logic.
- [ ] Namespace persisted chat session IDs, pending task IDs, remote sync state and cached Today data by cloud device ID. Keep LAN state under its existing pairing identity.
- [ ] On device switch, abort in-flight requests, clear only ephemeral selected-device state, load that device's cached data, then reconcile with that device's server. Do not delete another device's cache.
- [ ] Run `npm run typecheck`; launch the app and manually verify LAN login still works, then cloud sign-in → pair two computers → switch → chat streaming → task/Today refresh → unbind.

## Completion criteria

- Existing LAN pairing still works unchanged.
- A user can sign in once, bind multiple computers, select one, and switch without mixing data or session IDs.
- All cloud API traffic is end-to-end encrypted over the relay; account/device credentials remain in secure storage.
