import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Page } from '../../../components/layout/Page';
import { Icon } from '../../../components/ui/Icon';
import { Collapse, Tap, Turn } from '../../../components/ui/motion';
import { ListRow, RowGroup } from '../../../components/ui/quiet';
import { FAQ_ITEMS, SUPPORT_URL } from '../../../constants/help';
import { useThemeColors } from '../../../hooks/useThemeColors';

// The first three shared answers describe the older browser pairing flow.
const phoneQuestions = [
  {
    question: 'How do I connect this phone to my computer?',
    answer: 'On the same network, run “yu cloud pair --lan” on your computer. In Computers, tap +, scan the QR code and confirm the addresses. For cloud access, sign in to Yu and scan the code from “yu cloud pair”.',
  },
  {
    question: 'Can I connect to my own server without an account?',
    answer: 'Yes. Start “yu agent serve” behind HTTPS. Run “yu cloud pair --code” as the same user with the same data directory. Enter the server address and the 12-character code within five minutes.',
  },
  {
    question: 'What if the address or authorization changes?',
    answer: 'In Settings, tap the computer name, then the info button. Choose Change or add address to verify a new LAN or HTTPS address. If your phone lost access or the computer key changed, generate a fresh code and pair again.',
  },
  ...FAQ_ITEMS.slice(3),
];

export default function HelpScreen() {
  return (
    <Page title="Help & Support" back="/(tabs)/settings">
      <RowGroup>
        {phoneQuestions.map((item) => <Question key={item.question} {...item} />)}
      </RowGroup>
      <RowGroup index={phoneQuestions.length} className="mt-7">
        <ListRow icon="add_comment" title="Report an issue on GitHub" onPress={() => Linking.openURL(SUPPORT_URL)} />
      </RowGroup>
    </Page>
  );
}

function Question({ question, answer }: { question: string; answer: string }) {
  const { ink } = useThemeColors();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Tap
        onPress={() => setOpen(!open)}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="min-h-[58px] flex-row items-center gap-4 px-gutter py-4"
      >
        <Text className="flex-1 text-[16px] leading-[22px] text-ink-primary dark:text-dark-ink-primary">{question}</Text>
        <Turn on={open} turn={180}>
          <Icon name="expand_more" size={20} color={ink.muted} />
        </Turn>
      </Tap>
      <Collapse open={open}>
        <Text selectable className="px-gutter pb-5 text-[15px] leading-[23px] text-ink-secondary dark:text-dark-ink-secondary">{answer}</Text>
      </Collapse>
    </View>
  );
}
