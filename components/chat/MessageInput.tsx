import { memo, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import ReAnimated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import { DURATION, EASING, SPRING } from '../../constants/motion';
import { INPUT_MAX_LENGTH, CHAR_COUNT_VISIBLE_THRESHOLD } from '../../constants/chat';
import { useImagePicker, type ImageAttachment } from '../../hooks/useImagePicker';
import { useSpeechInput } from '../../hooks/useSpeechInput';
import { useThemeColors } from '../../hooks/useThemeColors';
import { withAlpha } from '../../lib/color';
import { fileLink } from '../../lib/fileLinks';
import { makeId } from '../../lib/utils';
import { uploadFile } from '../../services/transfers';
import { useSettingsStore } from '../../stores/settingsStore';
import { useToastStore } from '../../stores/toastStore';
import { Beam } from '../ui/Beam';
import { Glass } from '../ui/Glass';
import { Icon, type IconName } from '../ui/Icon';
import { Grow, Ring, Roll, Shiny, Swap, Tap, Tick, pop, shrink } from '../ui/motion';
import { AttachmentSheet } from './AttachmentSheet';
import { Waveform } from './Waveform';

const RADIUS = 27;
const PAD = 7;
const KEY = 40;
const THUMB = 64;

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
  isStreaming: boolean;
  onStopStreaming: () => void;
  placeholder: string;
}

const formatElapsed = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** The arrow leaves with the message. */
const launch = () => {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }] },
    animations: {
      opacity: withTiming(0, { duration: DURATION.base, easing: EASING.accelerate }),
      transform: [{ translateY: withTiming(-KEY * 0.8, { duration: DURATION.base, easing: EASING.accelerate }) }],
    },
  };
};

const KEYS = {
  send: { icon: 'arrow_upward', label: 'Send message' },
  stop: { icon: 'stop.fill', label: 'Stop' },
  mic: { icon: 'mic', label: 'Voice dictation' },
} as const;

/** The one key at the end of the field: talk, send, or stop, whichever makes sense now. */
function ActionKey({ action, disabled, onPress }: { action: keyof typeof KEYS; disabled: boolean; onPress: () => void }) {
  const colors = useThemeColors();
  const filled = action !== 'mic';
  const fill = useSharedValue(filled ? 1 : 0);
  const strength = useSharedValue(disabled ? 0.3 : 1);
  useEffect(() => {
    fill.value = filled ? withSpring(1, SPRING.pop) : withTiming(0, { duration: DURATION.base, easing: EASING.standard });
  }, [filled, fill]);
  useEffect(() => {
    strength.value = withTiming(disabled ? 0.3 : 1, { duration: DURATION.fast });
  }, [disabled, strength]);
  const disc = useAnimatedStyle(() => ({ opacity: Math.min(1, fill.value * 2), transform: [{ scale: fill.value }] }));
  const key = useAnimatedStyle(() => ({ opacity: strength.value }));
  return (
    <Tap onPress={onPress} disabled={disabled} scaleTo={0.86} hitSlop={6} accessibilityLabel={KEYS[action].label}>
      <ReAnimated.View style={[{ width: KEY, height: KEY, borderRadius: KEY / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, key]}>
        <ReAnimated.View style={[StyleSheet.absoluteFill, { borderRadius: KEY / 2, backgroundColor: colors.glass.solid }, disc]} />
        <Swap id={action} exiting={action === 'send' ? launch : undefined}>
          <Icon name={KEYS[action].icon} size={22} color={filled ? colors.ink.inverse : colors.ink.secondary} />
        </Swap>
      </ReAnimated.View>
    </Tap>
  );
}

function RemoveKey({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Tap
      onPress={onPress}
      scaleTo={0.8}
      hitSlop={12}
      accessibilityLabel={label}
      style={{
        position: 'absolute',
        top: 5,
        right: 5,
        width: 20,
        height: 20,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(16, 17, 20, 0.62)',
      }}
    >
      <Icon name="close" size={13} color="#FFFFFF" />
    </Tap>
  );
}

function UploadChip({ upload, onRetry, onRemove }: { upload: Upload; onRetry: () => void; onRemove: () => void }) {
  const colors = useThemeColors();
  return (
    <Tap
      onPress={onRetry}
      disabled={!upload.error}
      scaleTo={0.97}
      accessibilityLabel={upload.name}
      style={{
        height: THUMB,
        maxWidth: 210,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingLeft: 13,
        paddingRight: 32,
        borderRadius: 16,
        borderCurve: 'continuous',
        backgroundColor: withAlpha(colors.ink.primary, 0.05),
      }}
    >
      <Swap id={upload.error ? 'error' : upload.path ? 'done' : 'going'}>
        {upload.error ? (
          <Icon name="refresh" size={22} color={colors.status.error} />
        ) : upload.path ? (
          <Tick size={22} color={colors.primary[500]} />
        ) : (
          <Ring progress={upload.progress} size={22} color={colors.primary[500]} />
        )}
      </Swap>
      <Text numberOfLines={1} ellipsizeMode="middle" className="shrink text-[14px] font-medium text-ink-primary dark:text-dark-ink-primary">
        {upload.name}
      </Text>
      <RemoveKey label="Remove file" onPress={onRemove} />
    </Tap>
  );
}

// Memoised: the chat screen re-renders on every streaming chunk (~20x/sec).
export const MessageInput = memo(function MessageInput({ onSend, isStreaming, onStopStreaming, placeholder }: Props) {
  const colors = useThemeColors();
  const speechLanguage = useSettingsStore((s) => s.speechLanguage);
  const [text, setText] = useState('');
  const {
    attachments,
    takePhoto,
    pickFromLibrary,
    toggleAsset,
    removeAttachment,
    clearAttachments,
    hasAttachments,
    converting,
    remaining,
  } = useImagePicker();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);

  const patchUpload = (id: string, patch: Partial<Upload>) =>
    setUploads((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)));

  const startUpload = (upload: Upload) => {
    uploadFile(upload.uri, upload.name, (progress) => patchUpload(upload.id, { progress }), upload.controller.signal)
      .then((path) => patchUpload(upload.id, { path, progress: 1 }))
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        patchUpload(upload.id, { error: true });
        useToastStore.getState().show(err instanceof Error ? err.message : String(err), 'error');
      });
  };

  const pickFiles = async () => {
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
  };

  const retryUpload = (upload: Upload) => {
    const next = { ...upload, progress: 0, error: false, controller: new AbortController() };
    setUploads((prev) => prev.map((u) => (u.id === upload.id ? next : u)));
    startUpload(next);
  };

  const removeUpload = (upload: Upload) => {
    upload.controller.abort();
    setUploads((prev) => prev.filter((u) => u.id !== upload.id));
  };

  const speech = useSpeechInput({ language: speechLanguage });
  const { isRecording, isStopping } = speech;
  const voice = isStopping ? 'stopping' : isRecording ? 'recording' : null;

  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!isRecording) return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed((prev) => prev + 1), 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  const hasContent = text.trim().length > 0 || hasAttachments || uploads.length > 0;
  const ready = !converting && uploads.every((u) => u.path);

  /** Sends the text with a link line for each file on the computer. */
  const send = (body: string) => {
    const links = uploads.map((u) => fileLink(u.name, u.path!)).join('\n');
    onSend([body, links].filter(Boolean).join('\n\n'), hasAttachments ? attachments : undefined);
    setText('');
    clearAttachments();
    setUploads([]);
  };

  const micBusy = useRef(false);
  /** Starts dictation, or ends it with what was said after what is already written. */
  const dictate = async (then: (text: string) => void) => {
    if (micBusy.current) return;
    micBusy.current = true;
    try {
      if (!isRecording) {
        await speech.startRecording();
        return;
      }
      const said = await speech.stopRecording();
      if (said) then([text.trim(), said].filter(Boolean).join(' '));
    } finally {
      micBusy.current = false;
    }
  };

  const action = voice || hasContent ? 'send' : isStreaming ? 'stop' : 'mic';
  const act = {
    send: () => (voice ? void dictate(ready ? send : setText) : send(text.trim())),
    stop: onStopStreaming,
    mic: () => void dictate(setText),
  }[action];
  const disabled = action === 'send' && (voice ? isStopping : !ready);

  const typing = useSharedValue(1);
  useEffect(() => {
    typing.value = withTiming(voice ? 0 : 1, { duration: DURATION.base });
  }, [voice, typing]);
  const field = useAnimatedStyle(() => ({ opacity: typing.value }));

  const side = (icon: IconName, label: string, onPress: () => void) => (
    <Tap
      onPress={onPress}
      disabled={isStopping}
      scaleTo={0.86}
      hitSlop={6}
      accessibilityLabel={label}
      style={{ width: KEY, height: KEY, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={24} color={colors.ink.secondary} />
    </Tap>
  );

  return (
    <View className="px-overlay-gutter">
      <Glass radius={RADIUS}>
        <Grow initial={KEY + PAD * 2}>
          {speech.error && !voice ? (
            <ReAnimated.Text entering={FadeIn} style={{ paddingHorizontal: 18, paddingTop: 13, fontSize: 14, lineHeight: 19, color: colors.status.error }}>
              {speech.error}
            </ReAnimated.Text>
          ) : null}
          {isRecording && speech.liveText ? (
            <ReAnimated.Text entering={FadeIn} style={{ paddingHorizontal: 18, paddingTop: 13, fontSize: 16, lineHeight: 22, color: colors.ink.primary }}>
              {speech.liveText}
            </ReAnimated.Text>
          ) : null}

          {(hasAttachments || uploads.length > 0) && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 8, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 3 }}
            >
              {attachments.map((attachment) => (
                <ReAnimated.View
                  // A library photo keeps its place while it is converted.
                  key={attachment.assetId ?? attachment.uri}
                  entering={pop()}
                  exiting={shrink}
                  layout={LinearTransition.duration(DURATION.base)}
                >
                  <Image
                    source={{ uri: attachment.uri }}
                    style={{ width: THUMB, height: THUMB, borderRadius: 16 }}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    accessibilityLabel="Attached image"
                  />
                  <RemoveKey label="Remove image" onPress={() => removeAttachment(attachment.uri)} />
                </ReAnimated.View>
              ))}
              {uploads.map((upload) => (
                <ReAnimated.View key={upload.id} entering={pop()} exiting={shrink} layout={LinearTransition.duration(DURATION.base)}>
                  <UploadChip upload={upload} onRetry={() => retryUpload(upload)} onRemove={() => removeUpload(upload)} />
                </ReAnimated.View>
              ))}
            </ScrollView>
          )}

          {text.length >= CHAR_COUNT_VISIBLE_THRESHOLD && (
            <Text
              className={`pr-[18px] pt-2 text-right text-caption tabular-nums ${
                text.length >= INPUT_MAX_LENGTH ? 'text-status-error dark:text-dark-status-error' : 'text-ink-muted dark:text-dark-ink-muted'
              }`}
            >
              {text.length}/{INPUT_MAX_LENGTH}
            </Text>
          )}

          <View style={{ flexDirection: 'row', alignItems: 'flex-end', padding: PAD }}>
            <Swap id={voice ? 'stop' : 'add'}>
              {voice
                ? side('stop.fill', 'Stop recording', () => void dictate(setText))
                : side('add', 'Attach', () => setSheetOpen(true))}
            </Swap>
            <View style={{ flex: 1, minHeight: KEY }}>
              <ReAnimated.View style={field} pointerEvents={voice ? 'none' : 'auto'}>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  selectionColor={colors.primary[500]}
                  className="text-ink-primary dark:text-dark-ink-primary"
                  style={{ fontSize: 16, lineHeight: 21, paddingLeft: 4, paddingRight: 8, paddingTop: 9, paddingBottom: 10, maxHeight: 132 }}
                  multiline
                  maxLength={INPUT_MAX_LENGTH}
                  accessibilityLabel="Message input"
                />
                {!text && (
                  <View pointerEvents="none" style={{ position: 'absolute', left: 4, right: 8, top: 0, height: KEY, justifyContent: 'center' }}>
                    <Roll id={placeholder}>
                      <Text numberOfLines={1} style={{ fontSize: 16, color: colors.ink.muted }}>{placeholder}</Text>
                    </Roll>
                  </View>
                )}
              </ReAnimated.View>
              {voice && (
                <ReAnimated.View
                  key={voice}
                  entering={FadeIn.duration(DURATION.base)}
                  exiting={FadeOut.duration(DURATION.fast)}
                  style={{ position: 'absolute', left: 4, right: 10, bottom: 0, height: KEY, flexDirection: 'row', alignItems: 'center', gap: 12 }}
                >
                  {voice === 'recording' ? (
                    <>
                      <Text className="text-[14px] font-medium tabular-nums text-ink-primary dark:text-dark-ink-primary">{formatElapsed(elapsed)}</Text>
                      <Waveform volume={speech.volume} />
                    </>
                  ) : (
                    <Shiny style={{ fontSize: 16 }}>Transcribing</Shiny>
                  )}
                </ReAnimated.View>
              )}
            </View>
            <ActionKey action={action} disabled={disabled} onPress={act} />
          </View>
        </Grow>
      </Glass>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { left: 16, right: 16 }]}>
        <Beam on={isStreaming} radius={RADIUS} />
      </View>

      <AttachmentSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onTakePhoto={takePhoto}
        onPickFromLibrary={pickFromLibrary}
        onPickFiles={pickFiles}
        onToggleAsset={toggleAsset}
        selectedAssets={attachments.flatMap((a) => (a.assetId ? [a.assetId] : []))}
        maxSelectable={remaining}
      />
    </View>
  );
});
