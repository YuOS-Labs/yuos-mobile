# Yu Mobile

Phone companion for your own Yu OS computer. The app pairs directly with the
Yu agent web server running on the computer (`yu agent serve`) and gives you:

- Chat with the Yu agent (streamed replies, image attachments, new chat)
- Agent tasks running on the computer
- To-dos, calendar events and task reminders from the computer's Calendar app
- In-app notifications from the computer
- Settings: appearance, notifications, privacy, app lock, permissions, help

There is no cloud backend: all data stays on your computer.

## Tech Stack

Expo SDK 54 · React Native 0.81 · Expo Router · NativeWind · Zustand · TypeScript

## Getting Started

```bash
npm install --cache /tmp/npm-cache
npx expo start --web      # web browser
npm run ios               # iOS simulator (dev client)
npm run android           # Android emulator (dev client)
```

Type check: `npx tsc --noEmit`.

## Pairing With Your Computer

1. On the computer, start the agent web server: `yu agent serve`
   (listens on `127.0.0.1:7878` by default). To reach it from a phone on the
   network, bind to a non-loopback address; that requires TLS:
   `yu agent serve --bind 0.0.0.0 --port 7878 --tls-cert cert.pem --tls-key key.pem`.
2. The pairing code is the bootstrap secret in
   `~/.local/share/yuos/apps/desktop-shell/agent/web/serve.token`.
3. In the app, enter the computer address (e.g. `https://192.168.1.20:7878`)
   and the pairing code, or scan a QR code containing
   `{"url": "...", "code": "..."}` or `yuos://pair?url=...&code=...`.

The app exchanges the pairing code for short-lived bearer tokens
(`POST /api/auth/token`) and refreshes them automatically. Credentials are kept
in secure storage; "Disconnect" in Settings removes them.

## Project Structure

```
app/            Expo Router pages: (auth)/login (pairing), (tabs) chat, today, settings
components/     UI components
hooks/          React hooks (useChat, today data, app lock)
services/       Yu client (api.ts, chat.ts, todoApi.ts, calendarApi.ts, tokenStorage)
stores/         Zustand stores
lib/, types/    Utilities and types
```

`*.web.tsx` files are web-specific variants of the native `*.tsx` screens.
