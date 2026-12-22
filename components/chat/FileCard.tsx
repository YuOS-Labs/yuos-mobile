import { View, Text, Pressable } from 'react-native';
import { Icon } from '../ui/Icon';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useTransferStore } from '../../services/transfers';

/** A file on the computer; tapping it downloads it and opens the share sheet. */
export function FileCard({ name, path }: { name: string; path: string }) {
  const colors = useThemeColors();
  const download = useTransferStore((s) => s.downloads[path]);
  const open = useTransferStore((s) => s.open);
  const busy = !!download && !download.done && !download.error;

  return (
    <Pressable
      onPress={() => open(path)}
      disabled={busy}
      className="flex-row items-center rounded border border-border-subtle dark:border-dark-border px-3 py-2.5 active:opacity-60"
      style={{ gap: 10 }}
      accessibilityRole="button"
      accessibilityLabel={name}
    >
      <Icon name="description" size={20} color={colors.ink.tertiary} />
      <Text
        numberOfLines={1}
        ellipsizeMode="middle"
        className="text-body text-ink-primary dark:text-dark-ink-primary"
        style={{ flexShrink: 1 }}
      >
        {name}
      </Text>
      <View style={{ minWidth: 20, alignItems: 'flex-end' }}>
        {busy ? (
          <Text className="text-caption tabular-nums text-ink-tertiary dark:text-dark-ink-tertiary">
            {Math.round(download.progress * 100)}%
          </Text>
        ) : (
          <Icon
            name={download?.error ? 'refresh' : download?.done ? 'check' : 'download'}
            size={20}
            color={download?.error ? colors.status.error : colors.ink.tertiary}
          />
        )}
      </View>
    </Pressable>
  );
}
