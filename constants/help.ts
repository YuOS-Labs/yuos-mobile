export const SUPPORT_URL = 'https://github.com/xiaoyu-work/Yu-OS/issues';

export const FAQ_ITEMS = [
  {
    question: 'How do I connect this phone to my computer?',
    answer:
      'Sign in to Yu on this phone. On your computer, open the Agent app, choose Connect phone in the sidebar and create a code; without the Agent app, run “yu cloud pair”. Then tap + in your list of computers and scan it.',
  },
  {
    question: 'Why can’t the phone reach my computer?',
    answer:
      'The computer has to be switched on and online. On the same network the phone connects to it directly, from anywhere else through the Yu relay. If the computer does not know this phone yet, open Connect phone there and scan its code.',
  },
  {
    question: 'Can I connect without an account?',
    answer:
      'Yes, while both devices are on the same network. On your computer, run “yu agent serve”. On the sign-in screen, choose Connect on local network and enter the address (for example http://192.168.1.20:7878) and the pairing code from ~/.local/share/yuos/apps/desktop-shell/agent/web/serve.token. A server that listens on anything other than localhost needs TLS: start it with --tls-cert and --tls-key and use its https:// address.',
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
