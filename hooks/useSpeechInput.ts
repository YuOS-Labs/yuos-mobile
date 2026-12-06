import { useRef, useState, useCallback } from 'react';
import { Platform } from 'react-native';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';

interface UseSpeechInputOptions {
  language?: string;
}

// Normalize the raw volume (-2 to 10) into 0–1
function normalizeVolume(raw: number): number {
  'worklet';
  return Math.max(0, Math.min(1, (raw + 2) / 12));
}

const SPEECH_ERROR_MESSAGES: Record<string, string> = {
  'audio-capture': 'Microphone is in use by another app. Please close it and try again.',
  'not-allowed': 'Microphone permission not granted. Please enable it in Settings.',
  'network': 'Network error. Please check your connection and try again.',
  'aborted': 'Voice input cancelled.',
  'service-not-allowed': 'Speech recognition service is unavailable.',
  'language-not-supported': 'This language is not supported for voice input.',
};

export function useSpeechInput(options: UseSpeechInputOptions = {}) {
  const { language } = options;
  const [isRecording, setIsRecording] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveText, setLiveText] = useState('');
  const [volume, setVolume] = useState(0);

  const resolveRef = useRef<((text: string) => void) | null>(null);
  const finalTextRef = useRef('');
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showError = useCallback((msg: string) => {
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    setError(msg);
    errorTimerRef.current = setTimeout(() => setError(null), 5000);
  }, []);

  // ---------------------------------------------------------------------------
  // System STT event handlers
  // ---------------------------------------------------------------------------
  useSpeechRecognitionEvent('result', (event) => {
    if (!isRecording) return;
    const transcript = event.results[0]?.transcript ?? '';
    if (event.isFinal) {
      finalTextRef.current = transcript;
      setLiveText(transcript);
    } else {
      setLiveText(transcript);
    }
  });

  useSpeechRecognitionEvent('volumechange', (event) => {
    if (!isRecording) return;
    setVolume(normalizeVolume(event.value));
  });

  useSpeechRecognitionEvent('end', () => {
    if (!isRecording && !isStopping) return;
    setIsRecording(false);
    setIsStopping(false);
    setVolume(0);
    if (resolveRef.current) {
      resolveRef.current(finalTextRef.current);
      resolveRef.current = null;
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (!isRecording && !isStopping) return;
    console.log('[Speech] Error:', event.error, event.message);
    if (event.error !== 'no-speech' && event.error !== 'aborted') {
      showError(SPEECH_ERROR_MESSAGES[event.error] || event.message || 'Voice input failed. Please try again.');
    }
    setIsRecording(false);
    setIsStopping(false);
    setVolume(0);
    if (resolveRef.current) {
      resolveRef.current('');
      resolveRef.current = null;
    }
  });

  // ---------------------------------------------------------------------------
  // Start recording
  // ---------------------------------------------------------------------------
  const startRecording = useCallback(async () => {
    if (isRecording || isStopping) return;

    setError(null);
    setLiveText('');
    setVolume(0);
    finalTextRef.current = '';

    const { granted } = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!granted) {
      showError('Speech recognition permission denied');
      return;
    }

    // Default to zh-CN which supports mixed Chinese/English on iOS
    const lang = (!language || language === 'auto')
      ? 'zh-CN'
      : language;

    const startOpts = {
      lang,
      interimResults: true,
      maxAlternatives: 1,
      continuous: true,
      requiresOnDeviceRecognition: false,
      iosTaskHint: 'dictation' as const,
      volumeChangeEventOptions: {
        enabled: true,
        intervalMillis: 80,
      },
    };

    if (Platform.OS === 'ios') {
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }

    ExpoSpeechRecognitionModule.start(startOpts);
    setIsRecording(true);
  }, [isRecording, isStopping, language]);

  // ---------------------------------------------------------------------------
  // Stop recording
  // ---------------------------------------------------------------------------
  const stopRecording = useCallback(async (): Promise<string> => {
    if (!isRecording) return '';

    setIsStopping(true);

    return new Promise<string>((resolve) => {
      resolveRef.current = resolve;
      ExpoSpeechRecognitionModule.stop();
    });
  }, [isRecording]);

  return {
    isAvailable: true as const,
    isRecording,
    isStopping,
    isModelReady: true,
    isModelLoading: false,
    error,
    liveText,
    volume,
    startRecording,
    stopRecording,
  };
}
