/**
 * Event Editor — Full-screen create/edit form for calendar events.
 *
 * Params (via useLocalSearchParams):
 *   - eventId?: string — edit existing event
 *   - date?: string    — pre-fill start date (YYYY-MM-DD)
 */
import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Pressable,
  Switch,
  Alert,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router, useLocalSearchParams } from 'expo-router';
import { useColorScheme } from 'nativewind';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useCalendarStore } from '../../../stores/calendarStore';
import type { CalendarEvent } from '../../../services/calendarApi';

// ── DateTimePicker (optional dependency) ─────────────────────────────────

let NativeDateTimePicker: React.ComponentType<any> | null = null;
try {
  NativeDateTimePicker =
    require('@react-native-community/datetimepicker').default;
} catch {
  // Package not installed — we'll use the fallback picker
}

// ── Constants ────────────────────────────────────────────────────────────

// ── Date/Time Helpers ────────────────────────────────────────────────────

function formatDate(d: Date): string {
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Build a default start time: next rounded half-hour from now. */
function defaultStartTime(dateStr?: string, hour?: number): Date {
  const now = new Date();
  if (dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    now.setFullYear(y, m - 1, d);
  }
  if (typeof hour === 'number' && Number.isFinite(hour) && hour >= 0 && hour < 24) {
    now.setHours(Math.floor(hour), 0, 0, 0);
    return now;
  }
  // Round up to next 30 minutes
  const minutes = now.getMinutes();
  const roundedMinutes = minutes < 30 ? 30 : 0;
  now.setMinutes(roundedMinutes, 0, 0);
  if (roundedMinutes === 0) now.setHours(now.getHours() + 1);
  return now;
}

/** Return a date one hour after the given date. */
function oneHourAfter(d: Date): Date {
  const next = new Date(d);
  next.setHours(next.getHours() + 1);
  return next;
}

/** Set the date portion of `target` to match `source`, keeping time. */
function setDateKeepTime(target: Date, source: Date): Date {
  const out = new Date(target);
  out.setFullYear(source.getFullYear(), source.getMonth(), source.getDate());
  return out;
}

/** Set the time portion of `target` to match `source`, keeping date. */
function setTimeKeepDate(target: Date, source: Date): Date {
  const out = new Date(target);
  out.setHours(source.getHours(), source.getMinutes(), 0, 0);
  return out;
}

/**
 * Snap an all-day event to canonical day boundaries:
 *   - start → 00:00:00 local on its calendar day
 *   - end   → 00:00:00 local on the day AFTER its calendar day (exclusive
 *     end, iCal convention).
 *
 * Done on save so leftover non-midnight times never shift the covered days.
 */
function normalizeAllDayRange(start: Date, end: Date): { start: Date; end: Date } {
  const s = new Date(start);
  s.setHours(0, 0, 0, 0);
  const e = new Date(end);
  e.setHours(0, 0, 0, 0);
  // Ensure end is at least one day after start.
  if (e <= s) {
    e.setTime(s.getTime() + 24 * 60 * 60 * 1000);
  } else {
    // Round up to the next midnight if end was the same day as a non-midnight value.
    if (end.getHours() !== 0 || end.getMinutes() !== 0 || end.getSeconds() !== 0) {
      e.setTime(e.getTime() + 24 * 60 * 60 * 1000);
    }
  }
  return { start: s, end: e };
}

// ── Reusable Sub-components ──────────────────────────────────────────────

/** Section divider line */
function Divider() {
  return (
    <View className="mx-4 border-b border-border-subtle dark:border-dark-border-subtle" />
  );
}

/** A row in the form with an icon and content. */
function FormRow({
  icon,
  iconColor,
  children,
}: {
  icon?: IconName;
  iconColor?: string;
  children: React.ReactNode;
}) {
  const colors = useThemeColors();
  return (
    <View className="flex-row items-center px-4 py-3 min-h-[52px]">
      {icon ? (
        <Icon
          name={icon}
          size={22}
          color={iconColor ?? colors.ink.tertiary}
          style={{ width: 32 }}
        />
      ) : (
        <View style={{ width: 32 }} />
      )}
      <View className="flex-1">{children}</View>
    </View>
  );
}

// ── Inline Date+Time Row ─────────────────────────────────────────────────

/**
 * One-line "Starts / Ends" row with date and time pills sitting next to
 * the label. Tapping a pill toggles a shared inline picker below.
 *
 * Single-row layout means the row icon stays vertically centered with the
 * label (instead of drifting because of a tall stacked content block).
 */
function DateTimeInlineRow({
  icon,
  label,
  value,
  allDay,
  onChange,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  value: Date;
  allDay: boolean;
  onChange: (mode: 'date' | 'time', d: Date) => void;
  disabled?: boolean;
}) {
  const colors = useThemeColors();
  const { colorScheme } = useColorScheme();
  const [activeMode, setActiveMode] = useState<'date' | 'time' | null>(null);

  // Close picker if All Day is turned on while the time picker is open,
  // or if the row becomes disabled.
  useEffect(() => {
    if ((allDay && activeMode === 'time') || (disabled && activeMode)) {
      setActiveMode(null);
    }
  }, [allDay, activeMode, disabled]);

  const togglePill = useCallback(
    (mode: 'date' | 'time') => {
      if (disabled) return;
      setActiveMode((prev) => (prev === mode ? null : mode));
    },
    [disabled],
  );

  const handleNativeChange = useCallback(
    (_event: any, selected?: Date) => {
      if (Platform.OS === 'android') setActiveMode(null);
      if (selected && activeMode) onChange(activeMode, selected);
    },
    [onChange, activeMode],
  );

  const Pill = ({
    mode,
    text,
  }: {
    mode: 'date' | 'time';
    text: string;
  }) => {
    const isActive = activeMode === mode;
    return (
      <Pressable
        onPress={() => togglePill(mode)}
        hitSlop={6}
        className="px-2.5 py-1 rounded-md"
        style={{
          backgroundColor: isActive
            ? colors.primary[500] + '1F'
            : 'transparent',
        }}
      >
        <Text
          className="text-base"
          style={{
            color: isActive ? colors.primary[500] : colors.ink.primary,
            fontWeight: isActive ? '600' : '400',
          }}
        >
          {text}
        </Text>
      </Pressable>
    );
  };

  return (
    <View>
      <FormRow icon={icon}>
        <View className="flex-row items-center justify-between">
          <Text className="text-base text-ink-primary dark:text-dark-ink-primary">
            {label}
          </Text>
          <View className="flex-row items-center" style={{ gap: 4 }}>
            <Pill mode="date" text={formatDate(value)} />
            {!allDay && <Pill mode="time" text={formatTime(value)} />}
          </View>
        </View>
      </FormRow>

      {activeMode && NativeDateTimePicker && (
        <View className="px-4 pb-2">
          <NativeDateTimePicker
            value={value}
            mode={activeMode}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={handleNativeChange}
            themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
          />
        </View>
      )}

      {activeMode && !NativeDateTimePicker && (
        <FallbackDateTimePicker
          value={value}
          mode={activeMode}
          onChange={(d) => {
            onChange(activeMode, d);
            setActiveMode(null);
          }}
          onClose={() => setActiveMode(null)}
        />
      )}
    </View>
  );
}

// ── Fallback Date/Time Picker ────────────────────────────────────────────

/** Simple stepper-based fallback when @react-native-community/datetimepicker is unavailable. */
function FallbackDateTimePicker({
  value,
  mode,
  onChange,
  onClose,
}: {
  value: Date;
  mode: 'date' | 'time';
  onChange: (d: Date) => void;
  onClose: () => void;
}) {
  const colors = useThemeColors();
  const [temp, setTemp] = useState(new Date(value));

  const adjustDate = (field: 'date' | 'month' | 'year' | 'hour' | 'minute', delta: number) => {
    const next = new Date(temp);
    switch (field) {
      case 'date':
        next.setDate(next.getDate() + delta);
        break;
      case 'month':
        next.setMonth(next.getMonth() + delta);
        break;
      case 'year':
        next.setFullYear(next.getFullYear() + delta);
        break;
      case 'hour':
        next.setHours(next.getHours() + delta);
        break;
      case 'minute':
        next.setMinutes(next.getMinutes() + delta);
        break;
    }
    setTemp(next);
  };

  const Stepper = ({ label, value: val, onUp, onDown }: {
    label: string;
    value: string;
    onUp: () => void;
    onDown: () => void;
  }) => (
    <View className="items-center mx-2">
      <Text className="text-xs text-ink-muted dark:text-dark-ink-muted mb-1">{label}</Text>
      <Pressable onPress={onUp} hitSlop={6} className="p-1">
        <Icon name="keyboard_arrow_up" size={24} color={colors.ink.secondary} />
      </Pressable>
      <Text className="text-lg font-semibold text-ink-primary dark:text-dark-ink-primary my-0.5">
        {val}
      </Text>
      <Pressable onPress={onDown} hitSlop={6} className="p-1">
        <Icon name="keyboard_arrow_down" size={24} color={colors.ink.secondary} />
      </Pressable>
    </View>
  );

  return (
    <View className="bg-surface-sunken dark:bg-dark-surface-sunken rounded-xl p-3 mt-1 mb-1">
      <View className="flex-row justify-center">
        {mode === 'date' ? (
          <>
            <Stepper
              label="Month"
              value={String(temp.getMonth() + 1).padStart(2, '0')}
              onUp={() => adjustDate('month', 1)}
              onDown={() => adjustDate('month', -1)}
            />
            <Stepper
              label="Day"
              value={String(temp.getDate()).padStart(2, '0')}
              onUp={() => adjustDate('date', 1)}
              onDown={() => adjustDate('date', -1)}
            />
            <Stepper
              label="Year"
              value={String(temp.getFullYear())}
              onUp={() => adjustDate('year', 1)}
              onDown={() => adjustDate('year', -1)}
            />
          </>
        ) : (
          <>
            <Stepper
              label="Hour"
              value={String(temp.getHours()).padStart(2, '0')}
              onUp={() => adjustDate('hour', 1)}
              onDown={() => adjustDate('hour', -1)}
            />
            <Text className="text-lg font-bold text-ink-primary dark:text-dark-ink-primary self-center mt-4">:</Text>
            <Stepper
              label="Minute"
              value={String(temp.getMinutes()).padStart(2, '0')}
              onUp={() => adjustDate('minute', 5)}
              onDown={() => adjustDate('minute', -5)}
            />
          </>
        )}
      </View>
      <View className="flex-row justify-end mt-2 gap-3">
        <Pressable onPress={onClose} className="px-3 py-1.5">
          <Text className="text-sm text-ink-tertiary dark:text-dark-ink-tertiary">Cancel</Text>
        </Pressable>
        <Pressable
          onPress={() => onChange(temp)}
          className="px-3 py-1.5 rounded-lg"
          style={{ backgroundColor: colors.primary[500] }}
        >
          <Text className="text-sm font-medium text-white">Done</Text>
        </Pressable>
      </View>
    </View>
  );
}

// ── Main Component ───────────────────────────────────────────────────────

export default function EventEditorScreen() {
  const colors = useThemeColors();
  const params = useLocalSearchParams<{
    eventId?: string;
    date?: string;
    hour?: string;
  }>();
  const events = useCalendarStore((s) => s.events);
  const createEvent = useCalendarStore((s) => s.createEvent);
  const updateEvent = useCalendarStore((s) => s.updateEvent);
  const deleteEvent = useCalendarStore((s) => s.deleteEvent);

  // ── Resolve existing event ──
  const existingEvent: CalendarEvent | undefined = useMemo(
    () => (params.eventId ? events.find((e) => e.id === params.eventId) : undefined),
    [params.eventId, events],
  );
  const isEditing = !!existingEvent;

  // If an eventId was passed but not found in the store (stale link, deleted
  // remotely, etc.) — surface a clear "not found" state instead of silently
  // turning into a New Event form, which would mislead the user.
  const isStaleEventId = !!params.eventId && !existingEvent;

  // ── Form state ──
  const initialHour = params.hour !== undefined ? Number(params.hour) : undefined;
  const [title, setTitle] = useState('');
  const [allDay, setAllDay] = useState(false);
  const [startDate, setStartDate] = useState<Date>(() =>
    defaultStartTime(params.date, initialHour),
  );
  const [endDate, setEndDate] = useState<Date>(() =>
    oneHourAfter(defaultStartTime(params.date, initialHour)),
  );
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // ── Pre-fill from existing event ──
  useEffect(() => {
    if (!existingEvent) return;
    setTitle(existingEvent.title);
    setAllDay(existingEvent.all_day);
    setStartDate(new Date(existingEvent.start_at));
    setEndDate(new Date(existingEvent.end_at));
    setLocation(existingEvent.location ?? '');
    setDescription(existingEvent.description ?? '');
  }, [existingEvent]);

  // ── Derived ──
  const canSave = title.trim().length > 0 && !isSaving;

  // ── Ensure end >= start ──
  const handleStartDateChange = useCallback(
    (d: Date) => {
      setStartDate(d);
      if (d >= endDate) setEndDate(oneHourAfter(d));
    },
    [endDate],
  );

  const handleStartTimeChange = useCallback(
    (d: Date) => {
      const next = setTimeKeepDate(startDate, d);
      setStartDate(next);
      if (next >= endDate) setEndDate(oneHourAfter(next));
    },
    [startDate, endDate],
  );

  const handleEndDateChange = useCallback(
    (d: Date) => {
      const next = setDateKeepTime(endDate, d);
      if (next <= startDate) return; // Don't allow end before start
      setEndDate(next);
    },
    [endDate, startDate],
  );

  const handleEndTimeChange = useCallback(
    (d: Date) => {
      const next = setTimeKeepDate(endDate, d);
      if (next <= startDate) return;
      setEndDate(next);
    },
    [endDate, startDate],
  );

  // ── Save ──
  const handleSave = useCallback(async () => {
    if (!canSave) return;

    setIsSaving(true);

    const { start: effStart, end: effEnd } = allDay
      ? normalizeAllDayRange(startDate, endDate)
      : { start: startDate, end: endDate };

    const payload = {
      title: title.trim(),
      start_at: effStart.toISOString(),
      end_at: effEnd.toISOString(),
      all_day: allDay,
      description: description.trim() || undefined,
      location: location.trim() || undefined,
    };

    try {
      if (isEditing && existingEvent) {
        await updateEvent(existingEvent.id, payload);
      } else {
        await createEvent(payload);
      }
      router.back();
    } catch (e: any) {
      Alert.alert(
        isEditing ? 'Could not update event' : 'Could not create event',
        e?.message ||
          `Something went wrong. Please check the connection to your computer and try again.`,
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    canSave,
    title,
    startDate,
    endDate,
    allDay,
    description,
    location,
    isEditing,
    existingEvent,
    createEvent,
    updateEvent,
  ]);

  // ── Delete ──
  const handleDelete = useCallback(() => {
    if (!existingEvent) return;

    Alert.alert(
      'Delete Event',
      `Are you sure you want to delete "${existingEvent.title}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteEvent(existingEvent.id);
              router.back();
            } catch (e: any) {
              Alert.alert(
                'Could not delete event',
                e?.message ||
                  'Something went wrong. Please check the connection to your computer and try again.',
              );
            }
          },
        },
      ],
    );
  }, [existingEvent, deleteEvent]);

  // ── Render ─────────────────────────────────────────────────────────────

  // Stale eventId: came from a deep link or list that no longer references a
  // known event (e.g., deleted from another device, or list hasn't refreshed).
  // Show a clear "not found" state — never silently fall back to create mode.
  if (isStaleEventId) {
    return (
      <SafeAreaView
        className="flex-1 bg-surface-page dark:bg-dark-surface-page"
        edges={['top', 'bottom']}
      >
        <View className="flex-row items-center justify-between px-4 py-2 border-b border-border-subtle dark:border-dark-border-subtle">
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            className="py-2 pr-4"
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Text
              className="text-base"
              style={{ color: colors.primary[500] }}
            >
              Back
            </Text>
          </Pressable>
          <Text className="text-base font-semibold text-ink-primary dark:text-dark-ink-primary">
            Event
          </Text>
          <View style={{ width: 60 }} />
        </View>
        <View className="flex-1 items-center justify-center px-8">
          <Icon
            name="event_busy"
            size={48}
            color={colors.ink.muted}
          />
          <Text
            className="mt-4 text-center text-ink-primary dark:text-dark-ink-primary"
            style={{ fontSize: 16, fontWeight: '600' }}
          >
            Event not found
          </Text>
          <Text
            className="mt-2 text-center text-ink-muted dark:text-dark-ink-muted"
            style={{ fontSize: 13 }}
          >
            This event may have been deleted on your computer.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      className="flex-1 bg-surface-page dark:bg-dark-surface-page"
      edges={['top', 'bottom']}
    >
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* ── Header ── */}
        <View className="flex-row items-center justify-between px-4 py-2 border-b border-border-subtle dark:border-dark-border-subtle">
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            className="py-2 pr-4"
            accessibilityRole="button"
            accessibilityLabel="Cancel"
          >
            <Text
              className="text-base"
              style={{ color: colors.primary[500] }}
            >
              Cancel
            </Text>
          </Pressable>

          <Text className="text-base font-semibold text-ink-primary dark:text-dark-ink-primary">
            {isEditing ? 'Edit Event' : 'New Event'}
          </Text>

          <Pressable
            onPress={handleSave}
            disabled={!canSave}
            hitSlop={8}
            className="py-2 pl-4"
            accessibilityRole="button"
            accessibilityLabel="Save event"
          >
            <Text
              className="text-base font-semibold"
              style={{
                color: canSave
                  ? colors.primary[500]
                  : colors.ink.muted,
              }}
            >
              {isSaving ? 'Saving…' : 'Save'}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="w-full max-w-settings-max-width self-center pb-10"
        >
          {/* ── Title ── */}
          <View className="px-4 pt-4 pb-2">
            <TextInput
              className="text-2xl font-bold text-ink-primary dark:text-dark-ink-primary"
              placeholder="Add title"
              placeholderTextColor={colors.ink.muted}
              value={title}
              onChangeText={setTitle}
              autoFocus={!isEditing}
              autoCapitalize="sentences"
              returnKeyType="next"
              maxLength={200}
            />
          </View>

          <Divider />

          {/* ── All Day ── */}
          <FormRow icon="schedule">
            <View className="flex-row items-center justify-between">
              <Text className="text-base text-ink-primary dark:text-dark-ink-primary">
                All Day
              </Text>
              <Switch
                value={allDay}
                onValueChange={setAllDay}
                trackColor={{
                  false: colors.border.default,
                  true: colors.primary[400],
                }}
                thumbColor="#FFFFFF"
              />
            </View>
          </FormRow>

          {/* ── Start ── */}
          <DateTimeInlineRow
            icon="play_arrow"
            label="Starts"
            value={startDate}
            allDay={allDay}
            onChange={(mode, d) => {
              if (mode === 'date') handleStartDateChange(d);
              else handleStartTimeChange(d);
            }}
          />

          {/* ── End ── */}
          <DateTimeInlineRow
            icon="stop"
            label="Ends"
            value={endDate}
            allDay={allDay}
            onChange={(mode, d) => {
              if (mode === 'date') handleEndDateChange(d);
              else handleEndTimeChange(d);
            }}
          />

          <Divider />

          {/* ── Location ── */}
          <FormRow icon="location_on">
            <TextInput
              className="text-base text-ink-primary dark:text-dark-ink-primary"
              placeholder="Add location"
              placeholderTextColor={colors.ink.muted}
              value={location}
              onChangeText={setLocation}
              autoCapitalize="words"
              autoComplete="street-address"
              returnKeyType="next"
              maxLength={200}
            />
          </FormRow>

          <Divider />

          {/* ── Description ── */}
          <FormRow icon="notes">
            <TextInput
              className="text-base text-ink-primary dark:text-dark-ink-primary"
              placeholder="Add notes"
              placeholderTextColor={colors.ink.muted}
              value={description}
              onChangeText={setDescription}
              multiline
              autoCapitalize="sentences"
              textAlignVertical="top"
              maxLength={2000}
              scrollEnabled
              style={{ maxHeight: 72, paddingTop: 0, paddingBottom: 0 }}
            />
          </FormRow>

          <Divider />

          {/* ── Delete button (editing only) ── */}
          {isEditing && (
            <View className="mt-6 mx-4">
              <Pressable
                onPress={handleDelete}
                className="flex-row items-center justify-center py-3.5 rounded-xl bg-status-errorBg dark:bg-dark-status-errorBg"
                accessibilityRole="button"
                accessibilityLabel="Delete event"
              >
                <Icon
                  name="delete"
                  size={20}
                  color={colors.status.error}
                  style={{ marginRight: 6 }}
                />
                <Text
                  className="text-base font-medium"
                  style={{ color: colors.status.error }}
                >
                  Delete Event
                </Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

    </SafeAreaView>
  );
}
