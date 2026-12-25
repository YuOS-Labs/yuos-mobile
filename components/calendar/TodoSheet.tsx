/** One task. What is changed is saved right away, its words when the sheet closes. */
import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { Tap } from '../ui/motion';
import { Hairline, IconButton } from '../ui/quiet';
import { Sheet, SheetField, SheetRow, useKept } from '../ui/Sheet';
import { at, dayOf, formatTime, isoDay, minutesOf, nearDay, parseDay, today } from '../../lib/calendar/dates';
import { COLORS } from '../../lib/calendar/items';
import { createWorkspace, type Todo } from '../../services/calendarApi';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';
import { Check, Dot, showError } from './Blocks';
import { Reminders, sayReminders } from './Reminders';
import { usePicker } from './When';

function Chip({ icon, label, on, onPress, onClear }: { icon: IconName; label: string; on: boolean; onPress: () => void; onClear?: () => void }) {
  const colors = useThemeColors();
  const color = on ? colors.ink.inverse : colors.ink.secondary;
  return (
    <Tap
      onPress={onPress}
      className="h-9 flex-row items-center gap-1.5 rounded-full px-3"
      style={{ backgroundColor: on ? colors.glass.solid : colors.surface.muted }}
     
      accessibilityState={{ selected: on }}
    >
      <Icon name={icon} size={17} color={color} />
      <Text className="text-[14px] font-medium" style={{ color }}>{label}</Text>
      {on && onClear && (
        <Tap onPress={onClear} hitSlop={10} accessibilityLabel="Clear"><Icon name="close" size={16} color={color} /></Tap>
      )}
    </Tap>
  );
}

export function TodoSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const colors = useThemeColors();
  const { todos, lists, workspaces, settings, saveTodo, deleteTodo, link } = useCalendarStore();
  const { pick, picker, close: closePicker } = usePicker();
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [panel, setPanel] = useState<'' | 'list' | 'reminder' | 'workspace'>('');
  const found = todos.find((one) => one.id === id);
  const todo = useKept(found ?? null);

  useEffect(() => {
    if (!found) return;
    setTitle(found.title);
    setNotes(found.notes ?? '');
    setPanel('');
    closePicker();
  }, [found?.id]);

  if (!todo) return null;

  const list = lists.find((one) => one.id === todo.list);
  const color = list?.color ?? COLORS[10];
  const save = (change: Partial<Todo>) => saveTodo(change, todo.id).catch(showError);
  const close = () => {
    const change = { ...(title.trim() && title !== todo.title && { title }), ...(notes !== todo.notes && { notes }) };
    if (Object.keys(change).length) save(change);
    onClose();
  };
  const timed = !!todo.due && todo.due.length > 10;
  const due = !todo.due ? null : timed ? new Date(todo.due) : at(parseDay(todo.due));
  const put = (day: Date, time?: Date) => save({
    due: time ? at(dayOf(day), minutesOf(time)).toISOString().replace('.000', '') : isoDay(dayOf(day)),
    // Whole days are announced at nine the day before.
    ...(timed !== !!time && todo.reminders.length && { reminders: time ? settings.reminders : [900] }),
  });
  const own = workspaces.filter((one) => one.tasks.includes(todo.id));
  const steps = todos.filter((one) => one.parent === todo.id);

  return (
    <Sheet open={!!found} onClose={close}>
      {panel === '' && (
        <>
          <View className="flex-row gap-3.5 px-gutter pb-1 pt-3">
            <View className="mt-1"><Check id={todo.id} done={todo.completed} color={color} size={24} /></View>
            <TextInput
              value={title}
              onChangeText={(text) => setTitle(text.replace(/\n/g, ' '))}
              multiline
              submitBehavior="blurAndSubmit"
              returnKeyType="done"
              className="flex-1 p-0 text-[21px] font-bold leading-[28px] tracking-[-0.025em] text-ink-primary dark:text-dark-ink-primary"
              accessibilityLabel="Title"
            />
          </View>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholder="Notes"
            placeholderTextColor={colors.ink.muted}
            className="ml-[38px] px-gutter py-1 text-[15.5px] leading-[22px] text-ink-secondary dark:text-dark-ink-secondary"
            accessibilityLabel="Notes"
          />
          <View className="flex-row flex-wrap gap-2 px-gutter py-3">
            <Chip icon="light_mode" label="Today" on={todo.today} onPress={() => save({ today: !todo.today })} />
            <Chip
              icon="calendar_today"
              label={due ? nearDay(dayOf(due)) : 'Date'}
              on={!!due}
              onPress={() => pick('date', 'date', due ?? at(today()), (day) => put(day, timed ? due! : undefined))}
              onClear={() => { closePicker(); save({ due: null, reminders: [] }); }}
            />
            {due && (
              <Chip
                icon="schedule"
                label={timed ? formatTime(due) : 'Time'}
                on={timed}
                onPress={() => pick('time', 'time', timed ? due : at(dayOf(due), 540), (time) => put(due, time))}
                onClear={() => { closePicker(); put(due); }}
              />
            )}
            <Chip icon="push_pin" label="Important" on={todo.priority === 'high'} onPress={() => save({ priority: todo.priority === 'high' ? 'normal' : 'high' })} />
          </View>
          {picker}
          {!todo.parent && (
            <>
              <Hairline />
              {steps.map((step) => (
                <View key={step.id} className="min-h-[44px] flex-row items-center gap-3.5 pl-gutter pr-4">
                  <Check id={step.id} done={step.completed} color={color} size={20} />
                  <Text numberOfLines={1} className="flex-1 text-[15.5px] text-ink-primary dark:text-dark-ink-primary" style={{ textDecorationLine: step.completed ? 'line-through' : 'none', opacity: step.completed ? 0.5 : 1 }}>
                    {step.title}
                  </Text>
                  <IconButton icon="close" size={17} label="Delete" onPress={() => deleteTodo(step.id).catch(showError)} />
                </View>
              ))}
              <SheetField icon="add" placeholder="Step" onSubmit={(step) => saveTodo({ title: step, parent: todo.id }).catch(showError)} />
            </>
          )}
          <Hairline />
          {due && <SheetRow icon="notifications" label={sayReminders(todo.reminders, !timed)} onPress={() => setPanel('reminder')} />}
          {lists.length > 1 && <SheetRow leading={<Dot color={color} />} label={list?.name ?? ''} onPress={() => setPanel('list')} />}
          <SheetRow icon="stacks" label={own.map((one) => one.name).join(' · ') || 'Workspace'} onPress={() => setPanel('workspace')} />
          <SheetRow icon="delete" label="Delete" destructive onPress={() => { onClose(); deleteTodo(todo.id).catch(showError); }} />
        </>
      )}
      {panel !== '' && <SheetRow icon="arrow_back" label={todo.title} onPress={() => setPanel('')} textStyle={{ fontWeight: '600' }} />}
      {panel === 'reminder' && <Reminders chosen={todo.reminders} whole={!timed} onChange={(reminders) => save({ reminders })} />}
      {panel === 'list' && lists.filter((one) => one.writable).map((one) => (
        <SheetRow key={one.id} leading={<Dot color={one.color} />} label={one.name} selected={one.id === todo.list} onPress={() => { save({ list: one.id }); setPanel(''); }} />
      ))}
      {panel === 'workspace' && (
        <>
          {workspaces.map((one) => {
            const linked = one.tasks.includes(todo.id);
            return <SheetRow key={one.id} icon="stacks" label={one.name} selected={linked} onPress={() => link(todo.id, true, one.id, !linked).catch(showError)} />;
          })}
          <SheetField icon="add" placeholder="New Workspace" onSubmit={(name) => createWorkspace(name).then(({ workspace }) => link(todo.id, true, workspace.id, true)).catch(showError)} />
        </>
      )}
    </Sheet>
  );
}
