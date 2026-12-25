import { type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import ReAnimated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Icon, type IconName } from '../ui/Icon';
import { Appear, Collapse, Roll, Tap } from '../ui/motion';
import { YuMark } from '../ui/YuMark';

const SUGGESTIONS: { icon: IconName; text: string }[] = [
  { icon: 'event_available', text: "What's on my schedule today?" },
  { icon: 'check_circle', text: 'What are my pending to-dos?' },
  { icon: 'notifications', text: 'Remind me to stretch in an hour' },
  { icon: 'laptop', text: 'What is running on my computer?' },
];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** A chat before its first message. `space` keeps it clear of the composer. */
export function EmptyState({ onSuggestionPress, agentName, space }: {
  onSuggestionPress: (text: string) => void;
  /** The coding agent the chat will be with, when it isn't Yu. */
  agentName?: string;
  space: ReactNode;
}) {
  const colors = useThemeColors();
  const { progress } = useReanimatedKeyboardAnimation();
  const height = useSharedValue(0);
  // Whoever starts typing has a question already: the suggestions leave and the greeting takes their place.
  const top = useAnimatedStyle(() => ({ transform: [{ translateY: progress.value * height.value }] }));
  const suggestions = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.4], [1, 0], Extrapolation.CLAMP),
  }));
  return (
    <View className="w-full max-w-column flex-1 justify-end self-center">
      <ReAnimated.View style={[{ paddingHorizontal: 26, paddingBottom: 16 }, top]}>
        <YuMark size={52} draw delay={120} />
        <View className="mt-5">
          <Roll id={agentName ?? 'yu'}>
            <Text
              className="text-[34px] font-extrabold tracking-[-0.035em] text-ink-primary dark:text-dark-ink-primary"
              numberOfLines={1}
              accessibilityRole="header"
            >
              {agentName ?? greeting()}
            </Text>
          </Roll>
        </View>
      </ReAnimated.View>
      <ReAnimated.View
        style={suggestions}
        onLayout={(e) => {
          height.value = e.nativeEvent.layout.height;
        }}
      >
        <Collapse open={!agentName}>
          {SUGGESTIONS.map(({ icon, text }, index) => (
            <Appear key={text} index={index + 3}>
              <Tap
                onPress={() => onSuggestionPress(text)}
                accessibilityLabel={text}
                style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 26 }}
              >
                <Icon name={icon} size={21} color={colors.ink.tertiary} />
                <Text className="flex-1 text-row text-ink-secondary dark:text-dark-ink-secondary" numberOfLines={1}>
                  {text}
                </Text>
              </Tap>
            </Appear>
          ))}
        </Collapse>
      </ReAnimated.View>
      {space}
    </View>
  );
}
