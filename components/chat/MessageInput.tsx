import { useState, useCallback, useEffect, useRef, forwardRef, useImperativeHandle, memo } from 'react';
import {
  View,
  Text,
  TextInput as RNTextInput,
  Pressable,
  ScrollView,
  Platform,
  Animated,
} from 'react-native';
import { Image } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import { Icon, type IconName } from '../ui/Icon';
import * as Haptics from 'expo-haptics';
import { cn, makeId } from '../../lib/utils';
import { fileLink } from '../../lib/fileLinks';
import { uploadFile } from '../../services/transfers';
import { useToastStore } from '../../stores/toastStore';
import { useSpeechInput } from '../../hooks/useSpeechInput';
import { useImagePicker, type ImageAttachment } from '../../hooks/useImagePicker';
import { useSettingsStore } from '../../stores/settingsStore';
import { useThemeColors } from '../../hooks/useThemeColors';
import { INPUT_MAX_LENGTH, CHAR_COUNT_VISIBLE_THRESHOLD } from '../../constants/chat';
import { AttachmentSheet } from './AttachmentSheet';

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** A file being sent to the computer; `path` is where it landed there. */
interface Upload {
  id: string;
  name: string;
  uri: string;
  progress: number;
  path?: string;
  error?: boolean;
  controller: AbortController;
}

interface Props {
  onSend: (text: string, attachments?: ImageAttachment[]) => void;
  disabled?: boolean;
  isStreaming?: boolean;
  onStopStreaming?: () => void;
  placeholder?: string;
}

// Memoised: the chat screen re-renders on every streaming chunk (~20x/sec).
// Without this the whole input subtree — speech recognition and image picker
// hooks included — re-rendered alongside it.
export const MessageInput = memo(
  forwardRef<RNTextInput, Props>(function MessageInput(
    { onSend, disabled, isStreaming, onStopStreaming, placeholder = 'Message Yu' },
    ref,
  ) {
  const colors = useThemeColors();
  const speechLanguage = useSettingsStore((s) => s.speechLanguage);
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<RNTextInput>(null);
  const {
    attachments,
    pickImages,
    takePhoto,
    pickFromLibrary,
    toggleAsset,
    removeAttachment,
    clearAttachments,
    hasAttachments,
    converting,
    remaining,
  } = useImagePicker();
  const [sheetVisible, setSheetVisible] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);

  const patchUpload = useCallback((id: string, patch: Partial<Upload>) => {
    setUploads((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)));
  }, []);

  const startUpload = useCallback((upload: Upload) => {
    uploadFile(upload.uri, upload.name, (progress) => patchUpload(upload.id, { progress }), upload.controller.signal)
      .then((path) => patchUpload(upload.id, { path, progress: 1 }))
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        patchUpload(upload.id, { error: true });
        useToastStore.getState().show(err instanceof Error ? err.message : String(err), 'error');
      });
  }, [patchUpload]);

  const pickFiles = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (result.canceled) return;
    const added = result.assets.map((asset) => ({
      id: makeId(),
      name: asset.name,
      uri: asset.uri,
      progress: 0,
      controller: new AbortController(),
    }));
    setUploads((prev) => [...prev, ...added]);
    added.forEach(startUpload);
  }, [startUpload]);

  const retryUpload = (upload: Upload) => {
    const next = { ...upload, progress: 0, error: false, controller: new AbortController() };
    setUploads((prev) => prev.map((u) => (u.id === upload.id ? next : u)));
    startUpload(next);
  };

  const removeUpload = (upload: Upload) => {
    upload.controller.abort();
    setUploads((prev) => prev.filter((u) => u.id !== upload.id));
  };

  /** The message text with a link line for each file sent to the computer. */
  const compose = (body: string) =>
    [body, uploads.map((u) => fileLink(u.name, u.path!)).join('\n')].filter(Boolean).join('\n\n');

  // Recording timer
  const [recordingElapsed, setRecordingElapsed] = useState(0);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // STT transcription highlight (flash border after insert)
  const borderFlashAnim = useRef(new Animated.Value(0)).current;

  useImperativeHandle(ref, () => inputRef.current as RNTextInput, []);

  // C1: Listen for prompt insertion events from WebSidebar (web only)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handler = (e: Event) => {
      const prompt = (e as CustomEvent<string>).detail;
      if (prompt) {
        setText(prompt);
        inputRef.current?.focus();
      }
    };
    window.addEventListener('yu:insert-prompt', handler);
    return () => window.removeEventListener('yu:insert-prompt', handler);
  }, []);

  const {
    isAvailable: speechAvailable,
    isRecording,
    isStopping,
    isModelReady,
    isModelLoading,
    error: sttError,
    liveText,
    volume: speechVolume,
    startRecording,
    stopRecording,
  } = useSpeechInput({ language: speechLanguage });

  // Recording elapsed timer
  useEffect(() => {
    if (isRecording) {
      setRecordingElapsed(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingElapsed((prev) => prev + 1);
      }, 1000);
    } else {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setRecordingElapsed(0);
    }
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    };
  }, [isRecording]);

  const hasContent = text.trim().length > 0 || hasAttachments || uploads.length > 0;
  const ready = !converting && uploads.every((u) => u.path);
  const canSend = hasContent && ready && !disabled && !isRecording && !isStopping;

  const handleSend = () => {
    if (!canSend) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onSend(compose(text.trim()), hasAttachments ? attachments : undefined);
    setText('');
    clearAttachments();
    setUploads([]);
    setSheetVisible(false);
  };

  const micBusy = useRef(false);
  const handleMicPress = useCallback(async () => {
    if (micBusy.current) return;
    micBusy.current = true;

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      if (isRecording) {
        const transcription = await stopRecording();
        if (transcription) {
          setText((prev) => {
            const trimmedPrev = prev.trimEnd();
            if (!trimmedPrev) return transcription;
            return trimmedPrev + ' ' + transcription;
          });
          // Flash border to hint that text was inserted and is editable
          Animated.sequence([
            Animated.timing(borderFlashAnim, { toValue: 1, duration: 200, useNativeDriver: false }),
            Animated.timing(borderFlashAnim, { toValue: 0, duration: 400, useNativeDriver: false }),
          ]).start();
        }
      } else {
        await startRecording();
      }
    } finally {
      micBusy.current = false;
    }
  }, [isRecording, startRecording, stopRecording]);

  const canSendRecording = isRecording && !isStopping;
  const micDisabled = disabled || isStopping;

  // Volume-driven waveform: keep a rolling history of volume levels
  const NUM_BARS = 24;
  /** Bars render at full height and are scaled down, so scaleY can drive them natively. */
  const BAR_MAX_HEIGHT = 24;
  const BAR_MIN_HEIGHT = 4;
  const volumeHistoryRef = useRef<number[]>(Array(NUM_BARS).fill(0.05));
  const waveAnims = useRef(
    Array.from({ length: NUM_BARS }, () => new Animated.Value(0.05))
  ).current;

  useEffect(() => {
    if (!isRecording) {
      // Reset bars when not recording
      volumeHistoryRef.current = Array(NUM_BARS).fill(0.05);
      waveAnims.forEach((a) => Animated.timing(a, { toValue: 0.05, duration: 150, useNativeDriver: true }).start());
      return;
    }
    // Push new volume into history and animate bars
    const history = volumeHistoryRef.current;
    history.push(speechVolume);
    if (history.length > NUM_BARS) history.shift();

    history.forEach((v, i) => {
      const target = Math.max(0.05, v);
      Animated.timing(waveAnims[i], {
        toValue: target,
        duration: 80,
        // Drives scaleY rather than height so all 24 bars animate on the UI
        // thread; height is a layout property and cannot be natively driven,
        // which meant every volume sample scheduled 24 JS-thread animations
        // while the mic was open.
        useNativeDriver: true,
      }).start();
    });
  }, [isRecording, speechVolume]);

  // Stop recording and send the transcription
  const handleStopAndSend = useCallback(async () => {
    if (!isRecording || isStopping) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const transcription = await stopRecording();
    if (transcription) {
      const combined = text.trim() ? text.trim() + ' ' + transcription : transcription;
      if (!ready) {
        setText(combined);
        return;
      }
      onSend(compose(combined), hasAttachments ? attachments : undefined);
      setText('');
      clearAttachments();
      setUploads([]);
    }
  }, [isRecording, isStopping, stopRecording, text, onSend, hasAttachments, attachments, clearAttachments, ready, compose]);

  return (
    <View>
      {/* Live transcription preview */}
      {isRecording && liveText ? (
        <View className="mx-3 mb-1 rounded-xl bg-primary-50 dark:bg-dark-surface-muted px-4 py-2">
          <Text className="text-small text-ink-tertiary dark:text-dark-ink-secondary">{liveText}</Text>
        </View>
      ) : null}

      {/* Processing indicator when stopping */}
      {isStopping && (
        <View className="mx-3 mb-1 rounded-xl bg-primary-50 dark:bg-dark-surface-muted px-4 py-2">
          <Text className="text-small text-ink-tertiary dark:text-dark-ink-secondary">
            Processing...
          </Text>
        </View>
      )}

      {/* Model loading indicator */}
      {isModelLoading && (
        <View className="mx-3 mb-1 rounded-xl bg-primary-50 dark:bg-dark-surface-muted px-4 py-2">
          <Text className="text-small text-ink-tertiary dark:text-dark-ink-secondary">
            Loading speech model...
          </Text>
        </View>
      )}

      {/* STT error indicator */}
      {sttError && !isRecording && !isModelLoading && (
        <View className="mx-3 mb-1 rounded-xl bg-status-error-bg dark:bg-dark-status-error-bg px-4 py-2">
          <Text className="text-small text-status-error dark:text-dark-status-error">{sttError}</Text>
        </View>
      )}

      {/* Image and file attachment previews */}
      {(hasAttachments || uploads.length > 0) && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="mx-3 mb-1"
          contentContainerStyle={{ gap: 8 }}
        >
          {attachments.map((attachment) => (
            <View key={attachment.uri} className="relative">
              {/* expo-image takes no className: size it with style. */}
              <Image
                source={{ uri: attachment.uri }}
                style={{ width: 64, height: 64, borderRadius: 8 }}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={attachment.uri}
                transition={150}
                accessibilityLabel="Attached image"
              />
              <Pressable
                onPress={() => removeAttachment(attachment.uri)}
                className="absolute -right-1.5 -top-1.5 h-5 w-5 items-center justify-center rounded-full bg-ink-primary dark:bg-dark-ink-primary"
                accessibilityRole="button"
                accessibilityLabel="Remove image"
                // The dot is 20pt to sit neatly on the thumbnail corner; the
                // slop brings the actual touch target up to ~44pt.
                hitSlop={12}
              >
                <Icon name="close" size={12} color={colors.ink.inverse} />
              </Pressable>
            </View>
          ))}
          {uploads.map((upload) => (
            <Pressable
              key={upload.id}
              onPress={upload.error ? () => retryUpload(upload) : undefined}
              className="relative h-16 flex-row items-center rounded-lg bg-surface-muted dark:bg-dark-surface-muted px-3"
              style={{ gap: 8, maxWidth: 200 }}
              accessibilityLabel={upload.name}
            >
              <Icon
                name={upload.error ? 'refresh' : 'description'}
                size={20}
                color={upload.error ? colors.status.error : colors.ink.tertiary}
              />
              <View style={{ flexShrink: 1 }}>
                <Text numberOfLines={1} ellipsizeMode="middle" className="text-small text-ink-primary dark:text-dark-ink-primary">
                  {upload.name}
                </Text>
                {!upload.path && !upload.error && (
                  <Text className="text-caption tabular-nums text-ink-tertiary dark:text-dark-ink-tertiary">
                    {Math.round(upload.progress * 100)}%
                  </Text>
                )}
              </View>
              <Pressable
                onPress={() => removeUpload(upload)}
                className="absolute -right-1.5 -top-1.5 h-5 w-5 items-center justify-center rounded-full bg-ink-primary dark:bg-dark-ink-primary"
                accessibilityRole="button"
                accessibilityLabel="Remove file"
                hitSlop={12}
              >
                <Icon name="close" size={12} color={colors.ink.inverse} />
              </Pressable>
            </Pressable>
          ))}
        </ScrollView>
      )}

      <View
        className="px-overlay-gutter"
        style={{ paddingTop: 8, paddingBottom: 13 }}
      >
        {/*
          One rule under the whole row — not a box around the input.
          The row spans the full width so the [+] and the trailing key sit at
          the same 16px inset as the floating tab pill below, which is what
          keeps the two overlay layers reading as one system. A bordered
          capsule here would be the only remaining box in the UI.
        */}
        <Animated.View
          className="flex-row items-center"
          style={{
            gap: 4,
            minHeight: 42,
            borderBottomWidth: 1,
            borderBottomColor: borderFlashAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [colors.glass.rule, colors.primary[500]],
            }),
          }}
        >
          {isRecording ? (
            /* ── Recording mode: [Stop] [Timer] [Waveform] [Send] ── */
            <>
              {/* Stop recording button */}
              <Pressable
                onPress={handleMicPress}
                disabled={isStopping}
                style={{ height: 32, width: 32, alignItems: 'center', justifyContent: 'center', marginLeft: 2 }}
                className="rounded-full bg-surface-muted dark:bg-dark-surface-muted"
                accessibilityRole="button"
                accessibilityLabel="Stop recording"
              >
                <View style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: colors.ink.secondary }} />
              </Pressable>

              {/* Recording elapsed timer */}
              <Text
                style={{ marginLeft: 8, minWidth: 36 }}
                className="text-caption tabular-nums text-ink-tertiary dark:text-dark-ink-tertiary"
              >
                {formatElapsed(recordingElapsed)}
              </Text>

              {/* Waveform visualization */}
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 28, marginHorizontal: 12, gap: 2 }}>
                {waveAnims.map((anim, i) => (
                  <Animated.View
                    key={i}
                    style={{
                      width: 2.5,
                      borderRadius: 1.5,
                      backgroundColor: '#999',
                      height: BAR_MAX_HEIGHT,
                      transform: [
                        {
                          scaleY: anim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [BAR_MIN_HEIGHT / BAR_MAX_HEIGHT, 1],
                          }),
                        },
                      ],
                    }}
                  />
                ))}
              </View>

              {/* Send transcription button */}
              <Pressable
                onPress={handleStopAndSend}
                disabled={isStopping}
                style={{ height: 32, width: 32, alignItems: 'center', justifyContent: 'center', marginRight: 2 }}
                className="rounded-full bg-ink-primary dark:bg-dark-ink-primary active:opacity-80"
                accessibilityRole="button"
                accessibilityLabel="Send voice message"
              >
                <Icon
                  name="arrow_upward"
                  size={18}
                  color={colors.ink.inverse}
                  accessible={false}
                />
              </Pressable>
            </>
          ) : (
            /* ── Normal mode: [+] [Input] [Voice|Send] ── */
            <>
              {/* Photo picker */}
              <Pressable
                onPress={() => {
                  if (Platform.OS === 'web') {
                    pickImages();
                  } else {
                    setSheetVisible((v) => !v);
                  }
                }}
                disabled={disabled}
                style={{ height: 38, width: 38, alignItems: 'center', justifyContent: 'center' }}
                className={cn('active:opacity-50', disabled && 'opacity-40')}
                accessibilityRole="button"
                accessibilityLabel="Attach"
              >
                <Icon
                  name="add"
                  size={22}
                  color={hasAttachments || uploads.length > 0 ? colors.primary[500] : colors.ink.secondary}
                  accessible={false}
                />
              </Pressable>

              {/* Text input */}
              <RNTextInput
                ref={inputRef}
                value={text}
                onChangeText={(val) => { if (val.length <= INPUT_MAX_LENGTH) setText(val); }}
                placeholder={placeholder}
                placeholderTextColor={colors.ink.muted}
                selectionColor={colors.primary[500]}
                className="flex-1 text-ink-primary dark:text-dark-ink-primary"
                style={[
                  { fontSize: 15.5, lineHeight: 20, paddingHorizontal: 6, paddingVertical: 6, maxHeight: 120 },
                  Platform.OS === 'android' ? { textAlignVertical: 'center' } : undefined,
                ]}
                multiline
                maxLength={INPUT_MAX_LENGTH}
                editable={!disabled}
                onSubmitEditing={handleSend}
                blurOnSubmit={false}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                accessibilityLabel="Message input"
              />

              {/*
                Mic and send occupy the same slot: the mic is the resting
                affordance and becomes send the moment there is something to
                send. Rendering both at once (one of them permanently dimmed)
                cost ~48px of a 393px screen and made the field feel cramped.
              */}
              {hasContent ? (
                <Pressable
                  onPress={handleSend}
                  disabled={!canSend}
                  style={{ height: 38, width: 38, alignItems: 'center', justifyContent: 'center' }}
                  className={cn(
                    'items-center justify-center rounded-full bg-ink-primary dark:bg-dark-ink-primary active:opacity-80',
                    !canSend && 'opacity-30',
                  )}
                  accessibilityRole="button"
                  accessibilityLabel="Send message"
                >
                  <Icon
                    name="arrow_upward"
                    size={19}
                    color={colors.ink.inverse}
                    accessible={false}
                  />
                </Pressable>
              ) : speechAvailable ? (
                <Pressable
                  onPress={handleMicPress}
                  disabled={micDisabled}
                  style={{ height: 38, width: 38, alignItems: 'center', justifyContent: 'center' }}
                  className={cn('active:opacity-50', micDisabled && 'opacity-40')}
                  accessibilityRole="button"
                  accessibilityLabel="Voice dictation"
                >
                  <Icon
                    name="mic"
                    size={21}
                    color={colors.ink.secondary}
                    accessible={false}
                  />
                </Pressable>
              ) : (
                <Pressable
                  onPress={handleSend}
                  disabled
                  style={{ height: 38, width: 38, alignItems: 'center', justifyContent: 'center' }}
                  className="items-center justify-center rounded-full bg-ink-primary dark:bg-dark-ink-primary opacity-30"
                  accessibilityRole="button"
                  accessibilityLabel="Send message"
                >
                  <Icon
                    name="arrow_upward"
                    size={19}
                    color={colors.ink.inverse}
                    accessible={false}
                  />
                </Pressable>
              )}
            </>
          )}
        </Animated.View>

        {/* Recording hint text */}
        {isRecording && (
          <Text className="text-center text-caption text-ink-muted dark:text-dark-ink-muted mt-1">
            Tap stop to insert text, or send directly →
          </Text>
        )}
      </View>
      {text.length >= CHAR_COUNT_VISIBLE_THRESHOLD && (
        <View className="px-5 pb-0.5">
          <Text className={cn(
            'text-caption-sm text-right tabular-nums',
            text.length >= INPUT_MAX_LENGTH
              ? 'text-status-error dark:text-dark-status-error'
              : 'text-ink-muted dark:text-dark-ink-muted',
          )}>
            {text.length}/{INPUT_MAX_LENGTH}
          </Text>
        </View>
      )}

      {/* Attachment sheet */}
      <AttachmentSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        onTakePhoto={takePhoto}
        onPickFromLibrary={pickFromLibrary}
        onPickFiles={pickFiles}
        onToggleAsset={toggleAsset}
        selectedAssets={attachments.flatMap((a) => (a.assetId ? [a.assetId] : []))}
        maxSelectable={remaining}
      />
    </View>
  );
  }),
);
