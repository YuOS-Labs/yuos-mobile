import { type ReactNode } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Appear, Roll } from '../ui/motion';
import { YuMark } from '../ui/YuMark';
import { BarButton, TOP_BAR } from './Page';

/** A page that is one form under the logo, which moves while the form is `busy`. */
export function FormPage({ title, back, busy, footer, children }: {
  title: string;
  /** The page behind this one. */
  back?: Href;
  busy: boolean;
  /** At the foot of the page. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const router = useRouter();
  return (
    <View className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          width: '100%',
          maxWidth: 452,
          alignSelf: 'center',
          paddingHorizontal: 26,
          paddingTop: insets.top + Math.max(TOP_BAR + 8, height * 0.09),
          paddingBottom: insets.bottom + 12,
        }}
      >
        <YuMark size={52} draw thinking={busy} />
        <Appear index={2} style={{ marginTop: 22 }}>
          <Roll id={title}>
            <Text className="text-[34px] font-extrabold tracking-[-0.035em] text-ink-primary dark:text-dark-ink-primary" accessibilityRole="header">
              {title}
            </Text>
          </Roll>
        </Appear>
        <Appear index={4}>{children}</Appear>
        <View className="flex-1" style={{ minHeight: 24 }} />
        {footer}
      </KeyboardAwareScrollView>
      {back && (
        <View style={{ position: 'absolute', top: insets.top + (TOP_BAR - 42) / 2, left: 16 }}>
          <BarButton
            icon="chevron_left"
            label="Back"
            size={28}
            onPress={() => (router.canGoBack() ? router.back() : router.replace(back))}
          />
        </View>
      )}
    </View>
  );
}
