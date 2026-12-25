import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Page } from '../../../components/layout/Page';
import { Icon } from '../../../components/ui/Icon';
import { Collapse, Tap, Turn } from '../../../components/ui/motion';
import { ListRow, RowGroup } from '../../../components/ui/quiet';
import { FAQ_ITEMS, SUPPORT_URL } from '../../../constants/help';
import { useThemeColors } from '../../../hooks/useThemeColors';

export default function HelpScreen() {
  return (
    <Page title="Help & Support" back="/(tabs)/settings">
      <RowGroup>
        {FAQ_ITEMS.map((item) => <Question key={item.question} {...item} />)}
      </RowGroup>
      <RowGroup index={FAQ_ITEMS.length} className="mt-7">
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
