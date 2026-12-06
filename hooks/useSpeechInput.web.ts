export function useSpeechInput() {
  return {
    isRecording: false,
    isModelReady: false,
    isModelLoading: false,
    downloadProgress: 0,
    error: null,
    committedText: '',
    liveText: '',
    startRecording: async () => {},
    stopRecording: () => {},
  };
}
