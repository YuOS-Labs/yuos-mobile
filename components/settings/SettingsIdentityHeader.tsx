import { Text, View } from 'react-native';
import { useThemeColors } from '../../hooks/useThemeColors';

interface SettingsIdentityHeaderProps {
  displayName: string;
  statusLabel: string;
  connected: boolean;
  align?: 'start' | 'center';
}

export function SettingsIdentityHeader({
  displayName,
  statusLabel,
  connected,
  align = 'start',
}: SettingsIdentityHeaderProps) {
  const colors = useThemeColors();
  const centered = align === 'center';

  return (
    <View
      testID="settings-identity-header"
      className={centered ? 'items-center gap-2' : 'gap-2'}
    >
      <View
        className={
          centered
            ? 'items-center gap-2'
            : 'flex-row items-center gap-2'
        }
      >
        <Text
          className={`font-bold text-ink-primary dark:text-dark-ink-primary ${
            centered ? 'text-xl text-center' : 'text-h3 flex-1'
          }`}
          numberOfLines={1}
        >
          {displayName}
        </Text>

        <View
          className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
          style={{
            backgroundColor: connected ? colors.primary[50] : colors.surface.sunken,
            borderWidth: 1,
            borderColor: connected ? colors.primary[200] : colors.border.subtle,
          }}
        >
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 999,
              backgroundColor: connected ? colors.primary[500] : colors.ink.muted,
            }}
          />
          <Text
            className={`text-[11px] font-semibold ${
              connected
                ? 'text-primary-600 dark:text-dark-primary-400'
                : 'text-ink-tertiary dark:text-dark-ink-tertiary'
            }`}
          >
            {connected ? 'Connected' : 'Disconnected'}
          </Text>
        </View>
      </View>
      {statusLabel ? (
        <Text
          className={`text-caption text-ink-tertiary dark:text-dark-ink-tertiary ${centered ? 'text-center' : ''}`}
          numberOfLines={1}
        >
          {statusLabel}
        </Text>
      ) : null}
    </View>
  );
}
