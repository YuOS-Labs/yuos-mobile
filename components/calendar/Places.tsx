/** The calendars to show and hide, and the Workspaces to look at one by one. */
import { Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Icon } from '../ui/Icon';
import { Tap, Tick, pop } from '../ui/motion';
import { SectionLabel } from '../ui/quiet';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';
import { showError } from './Blocks';

export function Places({ workspace, onWorkspace }: { workspace: string; onWorkspace: (id: string) => void }) {
  const colors = useThemeColors();
  const lists = useCalendarStore((s) => s.lists);
  const workspaces = useCalendarStore((s) => s.workspaces);
  const setVisible = useCalendarStore((s) => s.setVisible);
  return (
    <>
      <SectionLabel first>Calendars</SectionLabel>
      {lists.map(({ id, name, color, visible }) => (
        <Tap
          key={id}
          scaleTo={0.98}
          onPress={() => setVisible(id, !visible).catch(showError)}
          className="min-h-[46px] flex-row items-center gap-3.5 px-gutter"
          accessibilityRole="checkbox"
          accessibilityState={{ checked: visible }}
        >
          <View className="h-[21px] w-[21px] items-center justify-center rounded-[7px]" style={{ borderWidth: 1.6, borderColor: color }}>
            {visible && (
              <Animated.View entering={pop()} style={{ position: 'absolute', inset: -1.6, borderRadius: 7, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
                <Tick size={17} color="#FFFFFF" delay={60} />
              </Animated.View>
            )}
          </View>
          <Text numberOfLines={1} className="flex-1 text-[16px] text-ink-primary dark:text-dark-ink-primary">{name}</Text>
        </Tap>
      ))}
      {workspaces.length > 0 && <SectionLabel>Workspaces</SectionLabel>}
      {workspaces.map(({ id, name }) => (
        <Tap
          key={id}
          scaleTo={0.98}
          onPress={() => onWorkspace(workspace === id ? '' : id)}
          className="min-h-[46px] flex-row items-center gap-3 px-gutter"
          accessibilityState={{ selected: workspace === id }}
        >
          <Icon name="stacks" size={22} color={workspace === id ? colors.ink.primary : colors.ink.tertiary} />
          <Text numberOfLines={1} className="flex-1 text-[16px] text-ink-primary dark:text-dark-ink-primary" style={{ fontWeight: workspace === id ? '600' : '400' }}>{name}</Text>
          {workspace === id && <Icon name="check" size={20} color={colors.ink.primary} />}
        </Tap>
      ))}
    </>
  );
}
