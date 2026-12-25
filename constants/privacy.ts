export const PRIVACY_SECTIONS = [
  {
    key: 'computer',
    title: 'Your data stays on your computer',
    description:
      'Chats, to-dos, events, notes and files live on your Yu computer, and this phone reads them from there. With a Yu account the connection is encrypted end to end, so the relay in between cannot read it. Your account only holds your email address, the names of your computers, and what is needed to reach them and this phone.',
  },
  {
    key: 'phone',
    title: 'What this phone stores',
    description:
      'Your sign-in, the keys to your computers, and your app preferences are kept in secure storage on this device.',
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
      'Hold a computer in your list of computers to remove it from your account. On a local network connection, Disconnect in Settings removes the pairing from this phone; to shut out every device, change the pairing code on the computer.',
  },
] as const;
