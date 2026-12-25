import { Text, View } from 'react-native';
import { Page } from '../../../components/layout/Page';
import { Icon } from '../../../components/ui/Icon';
import { Appear } from '../../../components/ui/motion';
import { PRIVACY_SECTIONS } from '../../../constants/privacy';
import { useThemeColors } from '../../../hooks/useThemeColors';

const ICONS = { computer: 'computer', phone: 'smartphone', ai: 'cloud', disconnect: 'link_off' } as const;

export default function PrivacyScreen() {
  const { ink } = useThemeColors();
  return (
    <Page title="Privacy & Data" back="/(tabs)/settings">
      {PRIVACY_SECTIONS.map(({ key, title, description }, i) => (
        <Appear key={key} index={i}>
          <View className="flex-row gap-4 px-gutter pb-7 pt-1">
            <Icon name={ICONS[key]} size={22} color={ink.secondary} />
            <View className="flex-1">
              <Text className="text-[17px] font-semibold leading-[22px] text-ink-primary dark:text-dark-ink-primary">{title}</Text>
              <Text className="mt-1.5 text-[15px] leading-[23px] text-ink-secondary dark:text-dark-ink-secondary">{description}</Text>
            </View>
          </View>
        </Appear>
      ))}
    </Page>
  );
}
