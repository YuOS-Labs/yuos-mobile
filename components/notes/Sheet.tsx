/** A bottom sheet of rows, for a note's actions, formats and Workspaces. */
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../ui/Icon';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useGold } from './gold';

export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView className="flex-1 justify-end" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable className="absolute inset-0" onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View
          className="max-h-[70%] w-full max-w-settings-max-width self-center rounded-t-3xl bg-surface-raised pt-2 dark:bg-dark-surface-raised"
          style={{
            paddingBottom: insets.bottom + 10,
            shadowColor: '#000',
            shadowOpacity: 0.18,
            shadowRadius: 28,
            shadowOffset: { width: 0, height: -4 },
            elevation: 24,
          }}
        >
          <View className="mb-2 h-1 w-9 self-center rounded-full bg-border-strong dark:bg-dark-border-strong" />
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SheetRow({
  icon,
  label,
  onPress,
  selected,
  destructive,
  textStyle,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  selected?: boolean;
  destructive?: boolean;
  textStyle?: object;
}) {
  const colors = useThemeColors();
  const gold = useGold();
  return (
    <Pressable
      onPress={onPress}
      className="min-h-[48px] flex-row items-center gap-3 px-gutter py-2 active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
    >
      {icon && <Icon name={icon} size={22} color={destructive ? colors.status.error : colors.ink.secondary} />}
      <Text
        className={`flex-1 text-[16px] ${destructive ? 'text-status-error' : 'text-ink-primary dark:text-dark-ink-primary'}`}
        style={textStyle}
        numberOfLines={1}
      >
        {label}
      </Text>
      {selected && <Icon name="check" size={20} color={gold.solid} />}
    </Pressable>
  );
}

/** A row that takes a name and submits it. */
export function SheetField({
  icon,
  placeholder,
  initial = '',
  autoFocus,
  onSubmit,
}: {
  icon: IconName;
  placeholder: string;
  initial?: string;
  autoFocus?: boolean;
  onSubmit: (value: string) => void;
}) {
  const colors = useThemeColors();
  const [value, setValue] = useState(initial);
  return (
    <View className="min-h-[48px] flex-row items-center gap-3 px-gutter">
      <Icon name={icon} size={22} color={colors.ink.secondary} />
      <TextInput
        value={value}
        onChangeText={setValue}
        placeholder={placeholder}
        placeholderTextColor={colors.ink.muted}
        autoFocus={autoFocus}
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={() => {
          if (!value.trim()) return;
          setValue('');
          onSubmit(value.trim());
        }}
        className="flex-1 py-3 text-[16px] text-ink-primary dark:text-dark-ink-primary"
        accessibilityLabel={placeholder}
      />
    </View>
  );
}
