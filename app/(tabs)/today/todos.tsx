/**
 * todos.tsx — Native todo list page with lists, priorities, and due dates.
 *
 * Uses useTodoStore for all CRUD with optimistic UI and rollback.
 * Sub-components are co-located here as they are page-specific.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Alert,
  LayoutAnimation,
  Platform,
  UIManager,
  Modal,
  KeyboardAvoidingView,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { useTodoStore } from '../../../stores/todoStore';
import type { Todo, TodoList } from '../../../services/todoApi';
import { BlurBackdrop } from '../../../components/ui/BlurBackdrop';

// Enable LayoutAnimation on Android
if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// ─── Constants ──────────────────────────────────────────────────────────────

const PRIORITY_COLORS: Record<number, string> = {
  0: 'transparent', // normal
  1: '#3B82F6',     // low — blue
  3: '#EF4444',     // high — red
};

const PRIORITY_OPTIONS = [
  { value: 1, label: 'Low',    color: '#3B82F6' },
  { value: 0, label: 'Normal', color: '#9CA3AF' },
  { value: 3, label: 'High',   color: '#EF4444' },
] as const;


// ─── Helpers ────────────────────────────────────────────────────────────────

function startOfDay(d: Date): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getDueBadge(dueDateStr: string): { label: string; color: string } {
  const today = startOfDay(new Date());
  const due = startOfDay(new Date(dueDateStr));

  if (due < today) return { label: 'Overdue', color: '#EF4444' };
  if (isSameDay(due, today)) return { label: 'Today', color: '#3B82F6' };

  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (isSameDay(due, tomorrow)) return { label: 'Tomorrow', color: '#059669' };

  return {
    label: due.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    color: '#6B7280',
  };
}

function formatDateForInput(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return '';
  }
}

function isValidDateString(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s);
  return !isNaN(d.getTime());
}

function animateLayout() {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

// ─── List Tab ───────────────────────────────────────────────────────────────

function ListTab({
  label,
  dotColor,
  isSelected,
  onPress,
  onLongPress,
}: {
  label: string;
  dotColor?: string;
  isSelected: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const colors = useThemeColors();

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      className="mr-2 active:opacity-70"
      accessibilityRole="tab"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={label}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderRadius: 20,
          backgroundColor: isSelected ? colors.primary[500] + '18' : 'transparent',
          borderWidth: 1,
          borderColor: isSelected ? colors.primary[500] + '40' : colors.border.subtle,
        }}
      >
        {dotColor && (
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: dotColor,
              marginRight: 6,
            }}
          />
        )}
        <Text
          style={{
            fontSize: 13,
            fontWeight: isSelected ? '700' : '500',
            color: isSelected ? colors.primary[500] : colors.ink.secondary,
          }}
          numberOfLines={1}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

// ─── Todo Item ──────────────────────────────────────────────────────────────

function TodoItem({
  todo,
  onToggle,
  onPress,
  onDelete,
}: {
  todo: Todo;
  onToggle: (id: string) => void;
  onPress: (todo: Todo) => void;
  onDelete: (id: string) => void;
}) {
  const colors = useThemeColors();
  const priorityColor = PRIORITY_COLORS[todo.priority] ?? 'transparent';
  const isCompleted = todo.is_completed;

  const handleLongPress = useCallback(() => {
    Alert.alert('Delete Todo', `Delete "${todo.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => onDelete(todo.id),
      },
    ]);
  }, [todo.id, todo.title, onDelete]);

  return (
    <Pressable
      onPress={() => onPress(todo)}
      onLongPress={handleLongPress}
      className="mx-4 mb-2 rounded-xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised overflow-hidden active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
      style={isCompleted ? { opacity: 0.5 } : undefined}
    >
      <View className="flex-row items-center">
        {/* Priority left border */}
        <View
          style={{
            width: 4,
            alignSelf: 'stretch',
            backgroundColor: priorityColor,
            borderTopLeftRadius: 12,
            borderBottomLeftRadius: 12,
          }}
        />

        <View className="flex-1 flex-row items-center p-3.5">
          {/* Checkbox */}
          <Pressable
            onPress={() => onToggle(todo.id)}
            hitSlop={10}
            className="mr-3"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isCompleted }}
            accessibilityLabel={`Mark "${todo.title}" as ${isCompleted ? 'incomplete' : 'complete'}`}
          >
            <View
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                borderWidth: 2,
                borderColor: isCompleted ? colors.primary[500] : colors.ink.muted,
                backgroundColor: isCompleted ? colors.primary[600] : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {isCompleted && (
                <Icon name="check" size={16} color="#FFFFFF" />
              )}
            </View>
          </Pressable>

          {/* Content */}
          <View className="flex-1">
            <Text
              className="text-body-medium text-ink-primary dark:text-dark-ink-primary"
              numberOfLines={2}
              style={isCompleted ? { textDecorationLine: 'line-through' } : undefined}
            >
              {todo.title}
            </Text>

            {/* Meta row: due badge */}
            {todo.due_date && !isCompleted && (
              <View className="flex-row items-center mt-1.5">
                <DueDateBadge dateStr={todo.due_date} />
              </View>
            )}
          </View>
        </View>
      </View>
    </Pressable>
  );
}

// ─── Due Date Badge ─────────────────────────────────────────────────────────

function DueDateBadge({ dateStr }: { dateStr: string }) {
  const badge = getDueBadge(dateStr);
  return (
    <View
      style={{
        backgroundColor: badge.color + '18',
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 1,
      }}
    >
      <Text style={{ color: badge.color, fontSize: 11, fontWeight: '600' }}>
        {badge.label}
      </Text>
    </View>
  );
}

// ─── Section Header ─────────────────────────────────────────────────────────

function SectionHeader({
  title,
  count,
  isCollapsible,
  isCollapsed,
  onToggle,
}: {
  title: string;
  count: number;
  isCollapsible?: boolean;
  isCollapsed?: boolean;
  onToggle?: () => void;
}) {
  const colors = useThemeColors();
  const isMuted = title === 'Completed';

  return (
    <Pressable
      onPress={isCollapsible ? onToggle : undefined}
      disabled={!isCollapsible}
      className="flex-row items-center px-4 pt-4 pb-2"
    >
      <Text
        style={{
          fontSize: 12,
          fontWeight: '700',
          letterSpacing: 0.5,
          textTransform: 'uppercase',
          color: isMuted ? colors.ink.muted : colors.ink.tertiary,
        }}
      >
        {title} · {count}
      </Text>
      {isCollapsible && (
        <Icon
          name={isCollapsed ? 'expand_more' : 'expand_less'}
          size={18}
          color={colors.ink.muted}
          style={{ marginLeft: 4 }}
        />
      )}
    </Pressable>
  );
}

// ─── Empty State ────────────────────────────────────────────────────────────

function EmptyState({ hasLists }: { hasLists: boolean }) {
  const colors = useThemeColors();
  return (
    <View className="flex-1 items-center justify-center px-10">
      <View
        style={{
          width: 80,
          height: 80,
          borderRadius: 24,
          backgroundColor: colors.primary[500] + '12',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 20,
        }}
      >
        <Icon name="check_circle" size={40} color={colors.primary[500]} />
      </View>
      <Text
        className="text-ink-primary dark:text-dark-ink-primary text-center"
        style={{ fontSize: 20, fontWeight: '700', marginBottom: 8 }}
      >
        {hasLists ? 'All done! 🎉' : 'No tasks yet'}
      </Text>
      <Text
        className="text-ink-muted dark:text-dark-ink-muted text-center"
        style={{ fontSize: 14, lineHeight: 20 }}
      >
        {hasLists
          ? "You've completed everything. Take a break!"
          : 'Tap the + button to add your first to-do.'}
      </Text>
    </View>
  );
}

// ─── Quick Add Bar ──────────────────────────────────────────────────────────

function QuickAddBar({
  inputRef,
  value,
  onChangeText,
  onSubmit,
  disabled,
}: {
  inputRef: React.RefObject<TextInput | null>;
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  disabled: boolean;
}) {
  const colors = useThemeColors();

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <View
        className="border-t border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised"
      >
        <View
          className="w-full max-w-column self-center"
          style={{ paddingHorizontal: 16, paddingVertical: 10, paddingBottom: 28 }}
        >
          <View
            className="flex-row items-center rounded-xl bg-surface-sunken dark:bg-dark-surface-sunken"
            style={{
              borderWidth: 1,
              borderColor: colors.ink.muted + '20',
              borderRadius: 14,
            }}
          >
            <TextInput
              ref={inputRef}
              className="flex-1 text-ink-primary dark:text-dark-ink-primary"
              style={{
                paddingHorizontal: 14,
                paddingVertical: 12,
                fontSize: 15,
              }}
              placeholder="Add a to-do…"
              placeholderTextColor={colors.ink.muted}
              value={value}
              onChangeText={onChangeText}
              onSubmitEditing={onSubmit}
              returnKeyType="done"
              blurOnSubmit={false}
            />
            <Pressable
              onPress={onSubmit}
              disabled={disabled}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: disabled ? colors.ink.muted + '30' : colors.primary[500],
                alignItems: 'center',
                justifyContent: 'center',
                marginRight: 4,
              }}
              accessibilityRole="button"
              accessibilityLabel="Add to-do"
            >
              <Icon
                name="arrow_upward"
                size={20}
                color={disabled ? colors.ink.muted : '#FFFFFF'}
              />
            </Pressable>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

// ─── Edit Modal ─────────────────────────────────────────────────────────────

function EditTodoModal({
  visible,
  todo,
  lists,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  todo: Todo | null;
  lists: TodoList[];
  onClose: () => void;
  onSave: (id: string, data: {
    title: string;
    notes: string | null;
    due_date: string | null;
    priority: number;
    list_id: string | null;
  }) => void;
  onDelete: (id: string) => void;
}) {
  const colors = useThemeColors();
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState(0);
  const [listId, setListId] = useState<string | null>(null);

  // Sync form state when todo changes
  useEffect(() => {
    if (todo) {
      setTitle(todo.title);
      setNotes(todo.notes ?? '');
      setDueDate(formatDateForInput(todo.due_date));
      setPriority(todo.priority);
      setListId(todo.list_id ?? null);
    }
  }, [todo]);

  const handleSave = useCallback(() => {
    if (!todo) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      Alert.alert('Missing Title', 'Please enter a title for this to-do.');
      return;
    }
    if (dueDate && !isValidDateString(dueDate)) {
      Alert.alert('Invalid Date', 'Please enter a valid date in YYYY-MM-DD format.');
      return;
    }
    onSave(todo.id, {
      title: trimmedTitle,
      notes: notes.trim() || null,
      due_date: dueDate || null,
      priority,
      list_id: listId,
    });
    onClose();
  }, [todo, title, notes, dueDate, priority, listId, onSave, onClose]);

  const handleDelete = useCallback(() => {
    if (!todo) return;
    Alert.alert('Delete Todo', `Delete "${todo.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          onDelete(todo.id);
          onClose();
        },
      },
    ]);
  }, [todo, onDelete, onClose]);

  if (!todo) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        className="flex-1 justify-end"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          className="absolute inset-0"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close editor"
        >
          <BlurBackdrop />
        </Pressable>
        <View className="w-full max-w-settings-max-width self-center rounded-t-2xl bg-surface-raised dark:bg-dark-surface-raised">
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={{ maxHeight: 520 }}
          >
            {/* Handle bar */}
            <View className="items-center pt-3 pb-2">
              <View
                style={{
                  width: 36,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: colors.ink.faint,
                }}
              />
            </View>

            <View style={{ paddingHorizontal: 20, paddingBottom: 36 }}>
              {/* Title */}
              <Text
                className="text-ink-tertiary dark:text-dark-ink-tertiary"
                style={{ fontSize: 12, fontWeight: '600', marginBottom: 6, marginLeft: 2 }}
              >
                TITLE
              </Text>
              <TextInput
                className="rounded-xl bg-surface-sunken dark:bg-dark-surface-sunken text-ink-primary dark:text-dark-ink-primary"
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  fontSize: 15,
                  borderWidth: 1,
                  borderColor: colors.ink.muted + '20',
                  borderRadius: 14,
                  marginBottom: 16,
                }}
                value={title}
                onChangeText={setTitle}
                placeholder="Todo title"
                placeholderTextColor={colors.ink.muted}
                autoFocus
              />

              {/* Notes */}
              <Text
                className="text-ink-tertiary dark:text-dark-ink-tertiary"
                style={{ fontSize: 12, fontWeight: '600', marginBottom: 6, marginLeft: 2 }}
              >
                NOTES
              </Text>
              <TextInput
                className="rounded-xl bg-surface-sunken dark:bg-dark-surface-sunken text-ink-primary dark:text-dark-ink-primary"
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  fontSize: 15,
                  borderWidth: 1,
                  borderColor: colors.ink.muted + '20',
                  borderRadius: 14,
                  minHeight: 72,
                  textAlignVertical: 'top',
                  marginBottom: 16,
                }}
                value={notes}
                onChangeText={setNotes}
                placeholder="Add notes…"
                placeholderTextColor={colors.ink.muted}
                multiline
              />

              {/* Due Date */}
              <Text
                className="text-ink-tertiary dark:text-dark-ink-tertiary"
                style={{ fontSize: 12, fontWeight: '600', marginBottom: 6, marginLeft: 2 }}
              >
                DUE DATE
              </Text>
              <TextInput
                className="rounded-xl bg-surface-sunken dark:bg-dark-surface-sunken text-ink-primary dark:text-dark-ink-primary"
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  fontSize: 15,
                  borderWidth: 1,
                  borderColor: colors.ink.muted + '20',
                  borderRadius: 14,
                  marginBottom: 16,
                }}
                value={dueDate}
                onChangeText={setDueDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.ink.muted}
                keyboardType="numbers-and-punctuation"
              />

              {/* Priority */}
              <Text
                className="text-ink-tertiary dark:text-dark-ink-tertiary"
                style={{ fontSize: 12, fontWeight: '600', marginBottom: 8, marginLeft: 2 }}
              >
                PRIORITY
              </Text>
              <View className="flex-row mb-4" style={{ gap: 8 }}>
                {PRIORITY_OPTIONS.map((p) => {
                  const selected = priority === p.value;
                  return (
                    <Pressable
                      key={p.value}
                      onPress={() => setPriority(p.value)}
                      style={{
                        flex: 1,
                        paddingVertical: 8,
                        borderRadius: 10,
                        borderWidth: 2,
                        borderColor: selected ? p.color : colors.ink.muted + '20',
                        backgroundColor: selected ? p.color + '18' : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Priority ${p.label}`}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: selected ? p.color : colors.ink.muted,
                        }}
                      >
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* List Picker */}
              <Text
                className="text-ink-tertiary dark:text-dark-ink-tertiary"
                style={{ fontSize: 12, fontWeight: '600', marginBottom: 8, marginLeft: 2 }}
              >
                LIST
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 20 }}
              >
                <Pressable
                  onPress={() => setListId(null)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 16,
                    borderWidth: 1.5,
                    borderColor: listId === null ? colors.primary[500] : colors.ink.muted + '30',
                    backgroundColor: listId === null ? colors.primary[500] + '18' : 'transparent',
                    marginRight: 8,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: listId === null ? '700' : '500',
                      color: listId === null ? colors.primary[500] : colors.ink.secondary,
                    }}
                  >
                    None
                  </Text>
                </Pressable>
                {lists.map((list) => {
                  const selected = listId === list.id;
                  return (
                    <Pressable
                      key={list.id}
                      onPress={() => setListId(list.id)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingHorizontal: 12,
                        paddingVertical: 7,
                        borderRadius: 16,
                        borderWidth: 1.5,
                        borderColor: selected ? colors.primary[500] : colors.ink.muted + '30',
                        backgroundColor: selected ? colors.primary[500] + '18' : 'transparent',
                        marginRight: 8,
                      }}
                    >
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: list.color,
                          marginRight: 6,
                        }}
                      />
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: selected ? '700' : '500',
                          color: selected ? colors.primary[500] : colors.ink.secondary,
                        }}
                      >
                        {list.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Action Buttons */}
              <View className="flex-row items-center" style={{ gap: 10 }}>
                <Pressable
                  onPress={handleDelete}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 11,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.status.error + '40',
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Delete to-do"
                >
                  <Icon name="delete" size={20} color={colors.status.error} />
                </Pressable>

                <Pressable
                  onPress={onClose}
                  style={{
                    flex: 1,
                    paddingVertical: 11,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.ink.muted + '30',
                    alignItems: 'center',
                  }}
                >
                  <Text
                    className="text-ink-secondary dark:text-dark-ink-secondary"
                    style={{ fontSize: 14, fontWeight: '600' }}
                  >
                    Cancel
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleSave}
                  disabled={!title.trim()}
                  style={{
                    flex: 1.5,
                    paddingVertical: 11,
                    borderRadius: 12,
                    backgroundColor: colors.primary[500],
                    opacity: title.trim() ? 1 : 0.5,
                    alignItems: 'center',
                    shadowColor: colors.primary[500],
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.12,
                    shadowRadius: 8,
                    elevation: 3,
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#FFFFFF' }}>
                    Save
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Section List Data ──────────────────────────────────────────────────────

interface SectionItem {
  type: 'section-header';
  key: string;
  title: string;
  count: number;
  isCollapsible?: boolean;
  isCollapsed?: boolean;
}

interface TodoItem_ {
  type: 'todo';
  key: string;
  todo: Todo;
}

type ListItem = SectionItem | TodoItem_;

// ─── Main Screen ────────────────────────────────────────────────────────────

export default function TodosScreen() {
  const wide = useWide();
  const colors = useThemeColors();
  const quickAddRef = useRef<TextInput>(null);

  // Store
  const todos = useTodoStore((s) => s.todos);
  const lists = useTodoStore((s) => s.lists);
  const selectedListId = useTodoStore((s) => s.selectedListId);
  const isLoading = useTodoStore((s) => s.isLoading);
  const error = useTodoStore((s) => s.error);
  const setSelectedList = useTodoStore((s) => s.setSelectedList);
  const fetchTodos = useTodoStore((s) => s.fetchTodos);
  const createTodo = useTodoStore((s) => s.createTodo);
  const toggleTodo = useTodoStore((s) => s.toggleTodo);
  const deleteTodo = useTodoStore((s) => s.deleteTodo);
  const updateTodo = useTodoStore((s) => s.updateTodo);
  const todosForList = useTodoStore((s) => s.todosForList);

  // Local state
  const [refreshing, setRefreshing] = useState(false);
  const [quickAddText, setQuickAddText] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [editingTodo, setEditingTodo] = useState<Todo | null>(null);

  // ── Data loading ──
  useEffect(() => {
    fetchTodos();
  }, [fetchTodos]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchTodos();
    setRefreshing(false);
  }, [fetchTodos]);

  // ── Filtered todos ──
  const filteredTodos = useMemo(
    () => todosForList(selectedListId),
    [todosForList, selectedListId, todos], // todos dependency ensures re-compute on changes
  );

  const pendingTodos = useMemo(
    () => filteredTodos
      .filter((t) => !t.is_completed)
      .sort((a, b) => {
        // High priority first, then by due date
        if (b.priority !== a.priority) return b.priority - a.priority;
        return (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999');
      }),
    [filteredTodos],
  );

  const completedTodos = useMemo(
    () => filteredTodos.filter((t) => t.is_completed),
    [filteredTodos],
  );

  // ── Build flat list data ──
  const listData = useMemo<ListItem[]>(() => {
    const items: ListItem[] = [];

    if (pendingTodos.length > 0) {
      items.push({
        type: 'section-header',
        key: 'header-pending',
        title: 'Pending',
        count: pendingTodos.length,
      });
      for (const todo of pendingTodos) {
        items.push({ type: 'todo', key: todo.id, todo });
      }
    }

    if (completedTodos.length > 0) {
      items.push({
        type: 'section-header',
        key: 'header-completed',
        title: 'Completed',
        count: completedTodos.length,
        isCollapsible: true,
        isCollapsed: !showCompleted,
      });
      if (showCompleted) {
        for (const todo of completedTodos) {
          items.push({ type: 'todo', key: todo.id, todo });
        }
      }
    }

    return items;
  }, [pendingTodos, completedTodos, showCompleted]);

  // ── Handlers ──

  const handleToggle = useCallback(
    (id: string) => {
      animateLayout();
      toggleTodo(id);
    },
    [toggleTodo],
  );

  const handleDelete = useCallback(
    (id: string) => {
      animateLayout();
      deleteTodo(id);
    },
    [deleteTodo],
  );

  const handleQuickAdd = useCallback(async () => {
    const trimmed = quickAddText.trim();
    if (!trimmed) return;
    setQuickAddText('');
    animateLayout();
    await createTodo({
      title: trimmed,
      list_id: selectedListId ?? undefined,
    });
  }, [quickAddText, selectedListId, createTodo]);

  const handleAddButtonPress = useCallback(() => {
    quickAddRef.current?.focus();
  }, []);

  const handleEditSave = useCallback(
    (id: string, data: {
      title: string;
      notes: string | null;
      due_date: string | null;
      priority: number;
      list_id: string | null;
    }) => {
      animateLayout();
      updateTodo(id, data);
    },
    [updateTodo],
  );

  const handleToggleCompleted = useCallback(() => {
    animateLayout();
    setShowCompleted((prev) => !prev);
  }, []);

  // ── Render items ──

  const renderItem = useCallback(
    ({ item }: { item: ListItem }) => {
      if (item.type === 'section-header') {
        return (
          <SectionHeader
            title={item.title}
            count={item.count}
            isCollapsible={item.isCollapsible}
            isCollapsed={item.isCollapsed}
            onToggle={handleToggleCompleted}
          />
        );
      }

      return (
        <TodoItem
          todo={item.todo}
          onToggle={handleToggle}
          onPress={setEditingTodo}
          onDelete={handleDelete}
        />
      );
    },
    [handleToggle, handleDelete, handleToggleCompleted],
  );

  const keyExtractor = useCallback((item: ListItem) => item.key, []);

  const hasAnyTodos = todos.length > 0;
  const hasVisibleTodos = filteredTodos.length > 0;

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page" edges={['top']}>
      {/* ── Header ── */}
      <View className="w-full max-w-column self-center flex-row items-center gap-3 px-4 py-3">
        {!wide && (
          <Pressable
            onPress={() => router.back()}
            className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon name="arrow_back" size={24} color={colors.ink.primary} />
          </Pressable>
        )}
        <View className="flex-1">
          <Text className="text-xl font-bold text-ink-primary dark:text-dark-ink-primary">
            To-Do
          </Text>
          <Text className="text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
            {pendingTodos.length} remaining
          </Text>
        </View>
        <Pressable
          onPress={handleAddButtonPress}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: colors.primary[500],
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: colors.primary[500],
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.14,
            shadowRadius: 8,
            elevation: 4,
          }}
          accessibilityRole="button"
          accessibilityLabel="Add to-do"
        >
          <Icon name="add" size={24} color="#FFFFFF" />
        </Pressable>
      </View>

      {/* ── List Tabs ── */}
      <View className="w-full max-w-column self-center" style={{ paddingBottom: 8 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 4 }}
          keyboardShouldPersistTaps="handled"
        >
          <ListTab
            label="All"
            isSelected={selectedListId === null}
            onPress={() => setSelectedList(null)}
          />
          {lists.map((list) => (
            <ListTab
              key={list.id}
              label={list.name}
              dotColor={list.color}
              isSelected={selectedListId === list.id}
              onPress={() => setSelectedList(list.id)}
            />
          ))}
        </ScrollView>
      </View>

      {/* ── Content ── */}
      {isLoading && !refreshing ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.ink.tertiary} />
        </View>
      ) : error && !hasAnyTodos ? (
        <View className="flex-1 items-center justify-center px-10">
          <Icon name="cloud_off" size={48} color={colors.ink.muted} />
          <Text
            className="text-ink-secondary dark:text-dark-ink-secondary text-center mt-4"
            style={{ fontSize: 16, fontWeight: '600' }}
          >
            Something went wrong
          </Text>
          <Text
            className="text-ink-muted dark:text-dark-ink-muted text-center mt-1"
            style={{ fontSize: 14 }}
          >
            {error}
          </Text>
          <Pressable
            onPress={handleRefresh}
            style={{
              marginTop: 16,
              paddingHorizontal: 20,
              paddingVertical: 10,
              borderRadius: 12,
              backgroundColor: colors.primary[500],
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: '600', color: '#FFFFFF' }}>
              Retry
            </Text>
          </Pressable>
        </View>
      ) : !hasVisibleTodos ? (
        <EmptyState hasLists={hasAnyTodos} />
      ) : (
        <FlatList
          data={listData}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.ink.tertiary}
            />
          }
          contentContainerClassName="w-full max-w-column self-center pb-4"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews
        />
      )}

      {/* ── Quick Add Bar ── */}
      <QuickAddBar
        inputRef={quickAddRef}
        value={quickAddText}
        onChangeText={setQuickAddText}
        onSubmit={handleQuickAdd}
        disabled={!quickAddText.trim()}
      />

      {/* ── Edit Modal ── */}
      <EditTodoModal
        visible={editingTodo !== null}
        todo={editingTodo}
        lists={lists}
        onClose={() => setEditingTodo(null)}
        onSave={handleEditSave}
        onDelete={handleDelete}
      />

    </SafeAreaView>
  );
}
