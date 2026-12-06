export const PRIVACY_SECTIONS = [
  {
    key: 'computer',
    title: 'Your data stays on your computer',
    description:
      'Chats, to-dos, calendar events, and reminders live on your Yu computer. This app talks only to the computer you paired it with — there is no Yu cloud account.',
  },
  {
    key: 'phone',
    title: 'What this phone stores',
    description:
      'The computer address, pairing code, and a short-lived access token are kept in secure storage on this device, along with your app preferences.',
  },
  {
    key: 'ai',
    title: 'AI providers',
    description:
      'When you chat, your computer may send the conversation to the AI provider configured on it. Check your Yu settings on the computer to see which provider is used.',
  },
  {
    key: 'disconnect',
    title: 'Removing access',
    description:
      'Disconnect in Settings to remove the pairing from this phone. To revoke access for every device, change the pairing code on your computer.',
  },
] as const;
