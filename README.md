# Yu Mobile

Phone companion for your own Yu OS computer. The app pairs directly with the
Yu agent web server running on the computer (`yu agent serve`) and gives you:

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

Cloud accounts and encrypted relay connections are optional. To enable them,
build with the URL of a YuOS Cloud server in `YUOS_CLOUD_SERVER`. Without it,
local computer pairing still works, while account and relay features are
unavailable. When the phone is on the same Wi-Fi as a cloud computer, the app
connects to it directly (TCP 47913) over the same encrypted channel instead of
going through the relay.

## Tech Stack

Expo SDK 54 · React Native 0.81 · Expo Router · NativeWind · Zustand · TypeScript

## Getting Started

```bash
npm install --cache /tmp/npm-cache
export YUOS_CLOUD_SERVER=https://your-cloud-server.example.com
npx expo start
npx expo start --web      # web browser
npm run ios               # iOS simulator (dev client)
npm run android           # Android emulator (dev client)
```

Type check: `npx tsc --noEmit`.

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

Builds without `YUOS_CLOUD_SERVER` connect directly to `yu agent serve`, either
on the local network or on a server you run (see below). The official server
URL is not stored in this source repository, but it is included in the released
app binary so the app can connect to it.

## Pairing With Your Computer

1. On the computer, start the agent web server: `yu agent serve`
   (listens on `127.0.0.1:7878` by default). To reach it from a phone on the
   network, bind to a non-loopback address; that requires TLS:
   `yu agent serve --bind 0.0.0.0 --port 7878 --tls-cert cert.pem --tls-key key.pem`.
   You provide the certificate, and the phone must trust it: use a publicly
   trusted certificate for a domain you control, or install and trust your own
   certificate authority on the phone.
2. The pairing code is the bootstrap secret in
   `~/.local/share/yuos/apps/desktop-shell/agent/web/serve.token`.
3. In the app, choose "Connect on local network", enter the computer address
   (e.g. `https://192.168.1.20:7878` or `https://yu.example.com:7878`) and the
   pairing code, or scan a QR code containing
   `{"url": "...", "code": "..."}` or `yuos://pair?url=...&code=...`.

The app exchanges the pairing code for short-lived bearer tokens
(`POST /api/auth/token`) and refreshes them automatically. Credentials are kept
in secure storage; "Disconnect" in Settings removes them.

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
