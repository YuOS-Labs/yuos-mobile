# Yu Mobile

Phone companion for your own Yu OS computer. Pair over the local network,
connect to an HTTPS server you run, or link a Yu cloud account. The app offers:

- Chat with the Yu agent (streamed replies, image attachments, new chat)
- Chat with a coding agent installed on the computer (Copilot, Claude Code,
  Codex, ...) and answer what it asks permission for
- Workspaces: start a chat in one, and manage its chats, files, memory and
  instructions
- Files both ways: send files from the phone to the computer's Downloads, and
  download files the agent links from the computer (resumable, 1 MiB chunks)
- Agent tasks running on the computer
- Approvals: allow or deny what the agent asks for, signed with Face ID or a
  fingerprint by a key that never leaves the phone
- To-dos, calendar events and task reminders from the computer's Calendar app
- Notes from the computer's Notes app, with their folders and workspaces
- In-app notifications from the computer
- Settings: appearance, notifications, privacy, app lock, permissions, help

On a tablet a rail on the left edge lists every page, including the ones a phone
keeps under Today, and lists stay open beside the page they lead to. The layout
follows the window width (`hooks/useWide.ts`), so a narrow split view gets the
phone layout.

Cloud accounts and relay connections are optional. The phone recognizes each
computer by its public key across all connection methods. It tries saved LAN
addresses first, then the HTTPS server, then the relay. A cloud-only computer
can also switch from the relay to a direct connection on the same network.

## Tech Stack

Expo SDK 54 · React Native 0.81 · Expo Router · NativeWind · Zustand · TypeScript

## Getting Started

```bash
npm install --cache /tmp/npm-cache
# Optional, for Yu cloud accounts and relay access
export YUOS_CLOUD_SERVER=https://your-cloud-server.example.com
npx expo start
npx expo start --web      # web browser
npm run ios               # iOS simulator (dev client)
npm run android           # Android emulator (dev client)
```

Run `npm run typecheck` to check TypeScript.

Rebuild the native app or development client after pulling the pairing changes.
Android needs the bundled PhonePairing socket module. Reloading JavaScript or
opening the project in Expo Go does not install it.

Set `YUOS_CLOUD_SERVER` at build time to an absolute HTTPS URL with a host.
Custom ports and path prefixes are supported, for example
`https://cloud.example.test:8443/yu`. The build removes trailing slashes
and rejects malformed URLs and HTTP URLs, including HTTP on localhost.
Leave the variable unset or blank to build without cloud features.

Official release automation can pass the URL to the Expo build step as a
GitHub Actions secret named `YUOS_CLOUD_SERVER`, together with the Apple
team ID used for the shared keychain:

```yaml
env:
  YUOS_CLOUD_SERVER: ${{ secrets.YUOS_CLOUD_SERVER }}
  APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
```

For local builds, put the same variables in `.env.local` (not committed); Expo
loads it automatically.

Both direct pairing methods work without `YUOS_CLOUD_SERVER`. This variable
configures the optional cloud service. Enter your own computer's HTTPS address
in the app.

## Pairing With Your Computer

Update Yu OS on the computer first. The native app removes the previous
server-token pairing on startup. If prompted, pair again using one of the
methods below. Open **Scan QR code or enter server address** on the sign-in
page, **Connect computer** on an empty list, or **+** in **Computers**.

### Same local network

Run `yu cloud pair --lan` on the computer or choose local pairing in
**Connect phone**. Tap **Scan QR code** on the phone, check the addresses,
and confirm within five minutes. Allow the phone to reach the computer on
TCP port 47913. This works without an account or HTTPS certificate.

### Self-hosted HTTPS server

1. Run `yu agent serve`. The default listener is `127.0.0.1:7878`. Put it behind
   an HTTPS reverse proxy or configure TLS on the server itself. Use a certificate
   trusted by the phone for the hostname you enter.
2. In a second terminal, use the same OS user and `YUOS_USER_DATA_DIR` as the
   server. Run `yu cloud pair --code`. To also display a QR code, use
   `yu cloud pair --code --url https://yu.example.com/yu` with your public URL.
3. Enter the HTTPS address and the 12-character, single-use code in the app,
   or scan the code. Check the address and confirm. The code expires after
   five minutes. Keep the server running for future connections.

For a reverse proxy, strip the optional path prefix (such as `/yu`), forward
`/api/phone-pairing` and support HTTP/1.1 WebSocket upgrades at
`/api/phone-link`. Disable caching, redirects and additional sign-in for these
paths. Set the idle timeout above 30 seconds.

### Cloud access and computer settings

Sign in to Yu, run `yu cloud pair` or `yu cloud authorize-phone` on the
computer, then scan and confirm the pairing ID. Only a cloud binding enables
remote push notifications. Direct connections still work after sign-out.

In **Settings**, tap the computer name to open **Computers**. Tap a row to
connect or the info button to edit an address, forget both direct addresses
on this phone, or remove the cloud binding separately. A new address must
match the saved computer key. To revoke direct access on the computer, also
run `yu cloud remove-phone <fingerprint> --via direct` there. Other cloud
bindings are listed under the matching computer or, for unsaved computers,
under **Account**. Scan a fresh code to use one.

### Browser

The web app uses the server address and the token from
`~/.local/share/yuos/apps/desktop-shell/agent/web/serve.token`.
Only the browser exchanges this token at `POST /api/auth/token`. The tokens
stay in page memory. Reloading the page or choosing **Disconnect** ends access.

## Project Structure

```
app/            Expo Router pages: (auth)/login (pairing), (tabs) chat, today, settings
components/     UI components (layout/ has the tab bar and the tablet panes)
hooks/          React hooks (useChat, today data, app lock)
services/       Yu client (api.ts, chat.ts, calendarApi.ts, tokenStorage)
stores/         Zustand stores
lib/, types/    Utilities and types
```

`components/notes/editorPage.ts` is the computer's note editor, built in
`yuos-app` (see `products/notes/MODULE.md` there).

`*.web.tsx` files are web-specific variants of the native `*.tsx` screens.
