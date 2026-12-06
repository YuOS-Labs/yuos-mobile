export const SUPPORT_URL = 'https://github.com/xiaoyu-work/Yu-OS/issues';

export const FAQ_ITEMS = [
  {
    question: 'How do I connect this phone to my computer?',
    answer:
      'On your computer, run `yu agent serve`. Enter its address (for example http://192.168.1.20:7878) and the pairing code from ~/.local/share/yuos/apps/desktop-shell/agent/web/serve.token, or scan the pairing QR code.',
  },
  {
    question: 'Why can’t the phone reach my computer?',
    answer:
      'Both devices must be on the same network. When the server listens on anything other than localhost it needs TLS — start it with --tls-cert and --tls-key and use an https:// address.',
  },
  {
    question: 'Where do my to-dos and events come from?',
    answer:
      'They live in the Calendar app on your computer. Changes you make here are saved there, and anything Yu adds for you shows up here too.',
  },
  {
    question: 'How do I set a reminder?',
    answer:
      'Ask Yu in chat — for example "remind me to call Sam tomorrow at 9am". Reminders are attached to to-dos and listed under Today › Reminders.',
  },
];
