import { Text, View } from 'react-native';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useTransferStore } from '../../services/transfers';
import { Icon } from '../ui/Icon';
import { Ring, Swap, Tap, Tick } from '../ui/motion';

/** A file on the computer; tapping it downloads it and opens the share sheet. */
export function FileCard({ name, path }: { name: string; path: string }) {
  const colors = useThemeColors();
  const download = useTransferStore((s) => s.downloads[path]);
  const open = useTransferStore((s) => s.open);
  const state = !download ? 'new' : download.error ? 'failed' : download.done ? 'done' : 'busy';

  return (
    <Tap
      onPress={() => open(path)}
      disabled={state === 'busy'}
      scaleTo={0.97}
      className="h-12 max-w-full flex-row self-start items-center gap-2.5 rounded-2xl bg-surface-sunken px-3.5 dark:bg-dark-surface-muted"
      accessibilityLabel={name}
      accessibilityState={{ busy: state === 'busy' }}
    >
      <Icon name="description" size={20} color={colors.ink.tertiary} />
      <Text numberOfLines={1} ellipsizeMode="middle" className="shrink text-[15px] text-ink-primary dark:text-dark-ink-primary">
        {name}
      </Text>
      <View style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}>
        <Swap id={state}>
          {state === 'busy' ? (
            <Ring progress={download.progress} size={18} width={2.2} color={colors.primary[500]} />
          ) : state === 'done' ? (
            <Tick size={20} color={colors.primary[500]} />
          ) : (
            <Icon name={state === 'failed' ? 'refresh' : 'download'} size={20} color={state === 'failed' ? colors.status.error : colors.ink.tertiary} />
          )}
        </Swap>
      </View>
    </Tap>
  );
}
