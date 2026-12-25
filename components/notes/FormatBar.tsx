/** The formatting bar above the keyboard, and the sheets it opens. */
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Icon, type IconName } from '../ui/Icon';
import { Hairline } from '../ui/quiet';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useGold } from './gold';
import { Sheet, SheetRow } from '../ui/Sheet';
import type { EditorCommand, EditorMessage, EditorState } from './editorMessages';

const STYLES: { name: EditorCommand; label: string; style?: object }[] = [
  { name: 'title', label: 'Title', style: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5 } },
  { name: 'heading', label: 'Heading', style: { fontSize: 20, fontWeight: '700' } },
  { name: 'subheading', label: 'Subheading', style: { fontSize: 17, fontWeight: '600' } },
  { name: 'body', label: 'Body' },
  { name: 'mono', label: 'Monospaced', style: { fontFamily: 'monospace', fontSize: 15 } },
  { name: 'quote', label: 'Block Quote' },
];
const MARKS: { name: 'bold' | 'italic' | 'underline' | 'strike'; text: string; label: string; style: object }[] = [
  { name: 'bold', text: 'B', label: 'Bold', style: { fontWeight: '800' } },
  { name: 'italic', text: 'I', label: 'Italic', style: { fontStyle: 'italic' } },
  { name: 'underline', text: 'U', label: 'Underline', style: { textDecorationLine: 'underline' } },
  { name: 'strike', text: 'S', label: 'Strikethrough', style: { textDecorationLine: 'line-through' } },
];

export function FormatBar({
  visible,
  state,
  send,
}: {
  /** The bar also stays while one of its sheets has taken the focus. */
  visible: boolean;
  state: EditorState;
  send: (message: EditorMessage) => void;
}) {
  const colors = useThemeColors();
  const gold = useGold();
  const [sheet, setSheet] = useState<'format' | 'table' | null>(null);
  if (!visible && !sheet) return null;

  const exec = (name: EditorCommand) => send({ type: 'exec', name });
  const choose = (name: EditorCommand) => {
    setSheet(null);
    exec(name);
  };
  const addPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, base64: true, exif: false });
    const asset = result.assets?.[0];
    if (asset?.base64) send({ type: 'image', value: `data:${asset.mimeType ?? 'image/jpeg'};base64,${asset.base64}` });
  };

  const button = (icon: IconName, label: string, onPress: () => void, options: { on?: boolean; disabled?: boolean } = {}) => (
    <Pressable
      onPress={onPress}
      disabled={options.disabled}
      className="h-11 w-11 items-center justify-center active:opacity-50"
      style={{ opacity: options.disabled ? 0.3 : 1 }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!options.on, disabled: !!options.disabled }}
    >
      <Icon name={icon} size={23} color={options.on ? gold.solid : colors.ink.secondary} />
    </Pressable>
  );

  return (
    <View className="border-t border-border-subtle bg-surface-page dark:border-dark-border-subtle dark:bg-dark-surface-page">
      <View className="flex-row items-center px-2">
        <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false}>
          <Pressable
            onPress={() => setSheet('format')}
            className="h-11 w-11 items-center justify-center active:opacity-50"
            accessibilityRole="button"
            accessibilityLabel="Format"
          >
            <Text className="text-[18px] font-medium text-ink-secondary dark:text-dark-ink-secondary">Aa</Text>
          </Pressable>
          {button('checklist', 'Checklist', () => exec('check'), { on: state.list === 'check' })}
          {button('table', 'Table', () => (state.table ? setSheet('table') : exec('table')), { on: state.table })}
          {button('image', 'Photo', addPhoto)}
          {state.list && button('format_indent_decrease', 'Outdent', () => exec('outdent'))}
          {state.list && button('format_indent_increase', 'Indent', () => exec('indent'))}
          {button('undo', 'Undo', () => exec('undo'), { disabled: !state.undo })}
          {button('redo', 'Redo', () => exec('redo'), { disabled: !state.redo })}
        </ScrollView>
        {button('keyboard_hide', 'Hide keyboard', () => send({ type: 'blur' }))}
      </View>

      <Sheet open={sheet === 'format'} onClose={() => setSheet(null)}>
        <View className="flex-row gap-2 px-gutter pb-2">
          {MARKS.map((mark) => {
            const on = state[mark.name];
            return (
              <Pressable
                key={mark.name}
                onPress={() => exec(mark.name)}
                className="h-11 flex-1 items-center justify-center rounded-xl bg-surface-muted active:opacity-60 dark:bg-dark-surface-muted"
                style={on ? { backgroundColor: gold.solid } : undefined}
                accessibilityRole="button"
                accessibilityLabel={mark.label}
                accessibilityState={{ selected: on }}
              >
                <Text style={[{ fontSize: 17, color: on ? '#fff' : colors.ink.primary }, mark.style]}>{mark.text}</Text>
              </Pressable>
            );
          })}
        </View>
        {STYLES.map(({ name, label, style }) => (
          <SheetRow
            key={name}
            label={label}
            textStyle={style}
            selected={!state.list && state.block === name}
            onPress={() => choose(name)}
          />
        ))}
        <Hairline />
        <SheetRow icon="format_list_bulleted" label="Bulleted List" selected={state.list === 'bullet'} onPress={() => choose('bullet')} />
        <SheetRow icon="format_list_numbered" label="Numbered List" selected={state.list === 'ordered'} onPress={() => choose('ordered')} />
      </Sheet>
      <Sheet open={sheet === 'table'} onClose={() => setSheet(null)}>
        <SheetRow label="Add Row" onPress={() => choose('rowAdd')} />
        <SheetRow label="Add Column" onPress={() => choose('columnAdd')} />
        <SheetRow label="Delete Row" onPress={() => choose('rowDelete')} />
        <SheetRow label="Delete Column" onPress={() => choose('columnDelete')} />
        <SheetRow label="Delete Table" destructive onPress={() => choose('tableDelete')} />
      </Sheet>
    </View>
  );
}
