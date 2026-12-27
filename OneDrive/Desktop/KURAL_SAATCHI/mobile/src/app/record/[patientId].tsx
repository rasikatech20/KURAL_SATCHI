import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';

import { File } from 'expo-file-system';

import { transcribeRecording } from '../../../lib/api';
import { uploadRecording, type Recording } from '../../../lib/recordingsStore';

function deleteLocalAudio(uri: string | null) {
  if (!uri || Platform.OS === 'web') return;
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cleanup so a missing file never blocks the user.
  }
}

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  tealDark: '#066A64',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
  errorBackground: '#FFF2F1',
  recordRed: '#C93B3B',
  warningBackground: '#FFF9E6',
  warningBorder: '#F0D57B',
  warningText: '#7D5C00',
};

type Phase = 'idle' | 'recording' | 'paused' | 'stopped' | 'uploading' | 'transcribing' | 'retry';

function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Mono 44.1kHz AAC gives cleaner speaker separation than stereo on a shared phone mic.
const RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
};

export default function RecordSessionScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { patientId } = useLocalSearchParams<{ patientId: string }>();
  const resolvedPatientId = Array.isArray(patientId) ? patientId[0] : patientId;

  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 250);

  const [permissionState, setPermissionState] = useState<'checking' | 'granted' | 'denied'>('checking');
  const [phase, setPhase] = useState<Phase>('idle');
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [savedDurationSeconds, setSavedDurationSeconds] = useState(0);
  const [uploadedRecording, setUploadedRecording] = useState<Recording | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [confirmSaveVisible, setConfirmSaveVisible] = useState(false);

  // Track whether leaving should trigger a confirmation dialog.
  const isActivelyRecording = phase === 'recording' || phase === 'paused';
  const allowLeaveRef = useRef(false);

  const elapsedSeconds =
    phase === 'idle'
      ? 0
      : phase === 'recording' || phase === 'paused'
        ? Math.floor((recorderState.durationMillis ?? 0) / 1000)
        : savedDurationSeconds;

  const checkPermission = useCallback(async (requestIfNeeded: boolean) => {
    setPermissionState('checking');
    try {
      const current = await getRecordingPermissionsAsync();
      if (current.granted) {
        setPermissionState('granted');
        return true;
      }
      if (!requestIfNeeded) {
        setPermissionState('denied');
        return false;
      }
      const next = await requestRecordingPermissionsAsync();
      setPermissionState(next.granted ? 'granted' : 'denied');
      return next.granted;
    } catch {
      setPermissionState('denied');
      return false;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const current = await getRecordingPermissionsAsync();
        if (current.granted) {
          if (active) setPermissionState('granted');
          return;
        }
        const next = await requestRecordingPermissionsAsync();
        if (active) setPermissionState(next.granted ? 'granted' : 'denied');
      } catch {
        if (active) setPermissionState('denied');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Confirm before leaving while a recording is in progress.
  useEffect(() => {
    const addListener = navigation.addListener as unknown as (
      type: 'beforeRemove',
      listener: (event: { preventDefault: () => void; data: { action: Parameters<typeof navigation.dispatch>[0] } }) => void,
    ) => () => void;

    const unsubscribe = addListener('beforeRemove', (event) => {
      if (!isActivelyRecording || allowLeaveRef.current) return;
      event.preventDefault();

      if (Platform.OS === 'web') {
        const leave = typeof window !== 'undefined' && window.confirm('Leave while recording? Your current recording will be lost.');
        if (leave) {
          allowLeaveRef.current = true;
          void recorder.stop().catch(() => {});
          navigation.dispatch(event.data.action);
        }
        return;
      }

      Alert.alert(
        'Recording in progress',
        'Leave this screen? Your current recording will be lost.',
        [
          { text: 'Keep recording', style: 'cancel' },
          {
            text: 'Leave',
            style: 'destructive',
            onPress: () => {
              allowLeaveRef.current = true;
              void recorder.stop().catch(() => {});
              navigation.dispatch(event.data.action);
            },
          },
        ],
      );
    });
    return unsubscribe;
  }, [isActivelyRecording, navigation, recorder]);

  const startRecording = async () => {
    setErrorMessage('');
    const granted = await checkPermission(true);
    if (!granted) return;

    try {
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecordedUri(null);
      setUploadedRecording(null);
      setSavedDurationSeconds(0);
      setPhase('recording');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not start recording.');
      setPhase('idle');
    }
  };

  const pauseOrResume = () => {
    setErrorMessage('');
    try {
      if (phase === 'recording') {
        recorder.pause();
        setPhase('paused');
      } else if (phase === 'paused') {
        recorder.record();
        setPhase('recording');
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not update recording state.');
    }
  };

  const stopRecording = async () => {
    setErrorMessage('');
    try {
      const duration = Math.max(1, Math.round((recorderState.durationMillis ?? 0) / 1000));
      await recorder.stop();
      const rawUri = recorder.uri;
      if (!rawUri) {
        console.error('[Recording stop error] recorder.uri is null after stop()', {
          platform: Platform.OS,
          duration,
        });
        setErrorMessage('Recording stopped, but no audio file was created. Please try again.');
        setPhase('idle');
        return;
      }
      const normalizedUri =
        Platform.OS === 'android' && !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawUri)
          ? `file://${rawUri}`
          : rawUri;

      setSavedDurationSeconds(duration);
      setRecordedUri(normalizedUri);
      setPhase('stopped');
      setConfirmSaveVisible(true);
    } catch (error) {
      console.error('[Recording stop error]', {
        platform: Platform.OS,
        uri: recorder.uri,
        message: error instanceof Error ? error.message : String(error),
      });
      setErrorMessage(error instanceof Error ? error.message : 'Could not stop recording.');
    }
  };

  const discardRecording = () => {
    deleteLocalAudio(recordedUri);
    setConfirmSaveVisible(false);
    setRecordedUri(null);
    setUploadedRecording(null);
    setSavedDurationSeconds(0);
    setErrorMessage('');
    setPhase('idle');
  };

  const runTranscription = async (recordingId: string) => {
    setPhase('transcribing');
    setErrorMessage('');
    try {
      await transcribeRecording(recordingId);
      allowLeaveRef.current = true;
      router.replace(`/transcript/${recordingId}` as never);
    } catch (error) {
      // Keep the uploaded recording so the doctor can retry without re-recording.
      setErrorMessage(error instanceof Error ? error.message : 'Transcription failed.');
      setPhase('retry');
    }
  };

  const saveRecording = async () => {
    if (!resolvedPatientId || !recordedUri) {
      setErrorMessage('Recording file is missing. Please try recording again.');
      setConfirmSaveVisible(false);
      setPhase('idle');
      return;
    }

    setConfirmSaveVisible(false);
    setErrorMessage('');
    setPhase('uploading');
    try {
      const saved = await uploadRecording(resolvedPatientId, recordedUri, savedDurationSeconds);
      deleteLocalAudio(recordedUri);
      setRecordedUri(null);
      setUploadedRecording(saved);
      await runTranscription(saved.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not upload recording.');
      setPhase('stopped');
      setConfirmSaveVisible(true);
    }
  };

  const retryTranscription = () => {
    if (!uploadedRecording) return;
    void runTranscription(uploadedRecording.id);
  };

  const isBusy = phase === 'uploading' || phase === 'transcribing';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Record Session', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed, isBusy && styles.disabled]}>
            <Text style={styles.backText}>{'\u2190'} Back</Text>
          </Pressable>

          <View style={styles.header}>
            <Text style={styles.eyebrow}>RECORD SESSION</Text>
            <Text style={styles.title}>Counselling audio</Text>
            <Text style={styles.subtitle}>Record clearly in a quiet room for the best speaker detection.</Text>
          </View>

          <View style={styles.consentBanner}>
            <Text style={styles.consentText}>
              Inform the caretaker that this conversation is being recorded.
            </Text>
          </View>

          {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}

          {permissionState === 'checking' ? (
            <View style={styles.card}>
              <ActivityIndicator color={COLORS.teal} />
              <Text style={styles.stateText}>Checking microphone permission...</Text>
            </View>
          ) : permissionState === 'denied' ? (
            <View style={styles.card}>
              <Text style={styles.deniedTitle}>Microphone permission denied</Text>
              <Text style={styles.stateText}>
                Kural Satchi needs microphone access to record the counselling session. Please allow microphone access in your device or browser settings and try again.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void checkPermission(true)}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                <Text style={styles.primaryButtonText}>Request permission again</Text>
              </Pressable>
            </View>
          ) : isBusy ? (
            <View style={styles.card}>
              <ActivityIndicator color={COLORS.teal} size="large" />
              <Text style={styles.busyTitle}>
                {phase === 'uploading' ? 'Uploading…' : 'Transcribing…'}
              </Text>
              <Text style={styles.stateText}>
                {phase === 'uploading'
                  ? 'Saving your audio securely.'
                  : 'Converting speech to text and identifying speakers. This may take up to a minute.'}
              </Text>
            </View>
          ) : phase === 'retry' && uploadedRecording ? (
            <View style={styles.card}>
              <Text style={styles.deniedTitle}>Recording saved, transcription failed</Text>
              <Text style={styles.stateText}>
                Your audio is safely uploaded. You can retry transcription now or later from the patient folder.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={retryTranscription}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                <Text style={styles.primaryButtonText}>Retry transcription</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  allowLeaveRef.current = true;
                  router.back();
                }}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
                <Text style={styles.secondaryButtonText}>Back to patient folder</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.recorderCard}>
              <Text style={styles.timer}>{formatTime(elapsedSeconds)}</Text>
              <Text style={styles.statusLabel}>
                {phase === 'idle'
                  ? 'Ready to record'
                  : phase === 'recording'
                    ? 'Recording...'
                    : phase === 'paused'
                      ? 'Paused'
                      : 'Recording stopped'}
              </Text>

              {phase === 'idle' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Start recording"
                  onPress={() => void startRecording()}
                  style={({ pressed }) => [styles.bigRecordButton, pressed && styles.pressed]}>
                  <View style={styles.recordInnerDot} />
                  <Text style={styles.bigRecordText}>Record</Text>
                </Pressable>
              ) : phase === 'recording' || phase === 'paused' ? (
                <View style={styles.controlsRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={pauseOrResume}
                    style={({ pressed }) => [styles.controlButton, pressed && styles.pressed]}>
                    <Text style={styles.controlButtonText}>
                      {phase === 'recording' ? 'Pause' : 'Resume'}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void stopRecording()}
                    style={({ pressed }) => [styles.stopButton, pressed && styles.pressed]}>
                    <Text style={styles.stopButtonText}>Stop</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setConfirmSaveVisible(true)}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                  <Text style={styles.primaryButtonText}>Save or discard recording</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <Modal
        visible={confirmSaveVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {}}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Save recording?</Text>
            <Text style={styles.modalText}>
              Duration: {formatTime(savedDurationSeconds)}. Saving will upload the audio and start transcription.
            </Text>
            {errorMessage ? <Text style={styles.modalError}>{errorMessage}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={discardRecording}
                style={({ pressed }) => [styles.discardButton, pressed && styles.pressed]}>
                <Text style={styles.discardButtonText}>Discard</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void saveRecording()}
                style={({ pressed }) => [styles.saveButton, pressed && styles.pressed]}>
                <Text style={styles.saveButtonText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 22, paddingBottom: 36 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 16 },
  backButton: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  header: { gap: 6 },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 28, fontWeight: '800' },
  subtitle: { color: COLORS.muted, fontSize: 15, lineHeight: 22 },
  consentBanner: {
    backgroundColor: COLORS.warningBackground,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 14,
    padding: 14,
  },
  consentText: { color: COLORS.warningText, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  errorBanner: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  recorderCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 22,
    padding: 28,
    alignItems: 'center',
    gap: 18,
  },
  timer: { color: COLORS.text, fontSize: 48, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statusLabel: { color: COLORS.muted, fontSize: 15, fontWeight: '700' },
  bigRecordButton: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: COLORS.recordRed,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
  },
  recordInnerDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
  },
  bigRecordText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  controlsRow: { flexDirection: 'row', gap: 12, width: '100%', marginTop: 8 },
  controlButton: {
    flex: 1,
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlButtonText: { color: COLORS.teal, fontSize: 16, fontWeight: '800' },
  stopButton: {
    flex: 1,
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: COLORS.recordRed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  busyTitle: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  deniedTitle: { color: COLORS.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  stateText: { color: COLORS.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  primaryButton: {
    width: '100%',
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  secondaryButton: {
    width: '100%',
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23,58,58,0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 22,
    gap: 12,
  },
  modalTitle: { color: COLORS.text, fontSize: 21, fontWeight: '800' },
  modalText: { color: COLORS.muted, fontSize: 15, lineHeight: 22 },
  modalError: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  discardButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardButtonText: { color: COLORS.error, fontSize: 15, fontWeight: '800' },
  saveButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.5 },
});
