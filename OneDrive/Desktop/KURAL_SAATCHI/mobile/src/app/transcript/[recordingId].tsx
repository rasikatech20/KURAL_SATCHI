import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  buildSpeakerMap,
  getLatestSpeakerMap,
  getTranscriptByRecording,
  saveSpeakerMap,
  type SpeakerAssignment,
  type SpeakerMap,
  type SpeakerRole,
  type Transcript,
} from '../../../lib/transcriptsStore';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
  errorBackground: '#FFF2F1',
  warningBackground: '#FFF9E6',
  warningBorder: '#F0D57B',
  warningText: '#7D5C00',
  caretakerBubble: '#EEF2F1',
  otherBubble: '#F4F6F5',
};

// Slightly different teal shades so multiple doctors are easy to tell apart.
const DOCTOR_SHADES = ['#087F78', '#0D6A7B', '#14876C', '#0A5E63'];

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function TranscriptScreen() {
  const router = useRouter();
  const { recordingId } = useLocalSearchParams<{ recordingId: string }>();
  const resolvedRecordingId = Array.isArray(recordingId) ? recordingId[0] : recordingId;

  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [assignment, setAssignment] = useState<SpeakerAssignment | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  // Speaker picker modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftRoles, setDraftRoles] = useState<Record<number, SpeakerRole>>({});
  const [draftLeadDoctor, setDraftLeadDoctor] = useState<number | null>(null);
  const [pickerError, setPickerError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    if (!resolvedRecordingId) {
      setTranscript(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage('');
    try {
      const loaded = await getTranscriptByRecording(resolvedRecordingId);
      setTranscript(loaded);
      if (loaded) {
        const latest = await getLatestSpeakerMap(loaded.id);
        setAssignment(latest);
      } else {
        setAssignment(null);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to load transcript.');
    } finally {
      setIsLoading(false);
    }
  }, [resolvedRecordingId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const segments = useMemo(() => transcript?.segments ?? [], [transcript]);
  const speakerMap: SpeakerMap = useMemo(
    () => assignment?.speakerMap ?? { labels: {}, types: {} },
    [assignment],
  );

  // Unique speakers in order of first appearance, plus their first line as a preview sample.
  const speakerSamples = useMemo(() => {
    const map = new Map<number, string>();
    for (const seg of segments) {
      if (!map.has(seg.speaker)) {
        map.set(seg.speaker, seg.text);
      }
    }
    return Array.from(map.entries()).map(([speaker, sample]) => ({ speaker, sample }));
  }, [segments]);

  const hasLabels = Object.keys(speakerMap.labels ?? {}).length > 0;
  const needsCheck = !hasLabels || (assignment?.confidence ?? 0) < 0.7;
  const onlyOneSpeaker = speakerSamples.length === 1;

  // Map each doctor speaker number to a consistent shade index.
  const doctorShadeIndex = useMemo(() => {
    const indices: Record<string, number> = {};
    let count = 0;
    for (const [spk, role] of Object.entries(speakerMap.types ?? {})) {
      if (role === 'doctor') {
        const label = speakerMap.labels?.[spk] ?? '';
        const match = label.match(/\d+$/);
        indices[spk] = match ? Math.max(0, Number(match[0]) - 1) : count;
        count += 1;
      }
    }
    return indices;
  }, [speakerMap]);

  const openPicker = () => {
    const initialRoles: Record<number, SpeakerRole> = {};
    let lead: number | null = null;
    for (const { speaker } of speakerSamples) {
      const key = String(speaker);
      const role = speakerMap.types?.[key] ?? 'other';
      initialRoles[speaker] = role;
      const label = speakerMap.labels?.[key] ?? '';
      if (role === 'doctor' && (label === 'Doctor' || label === 'Doctor 1')) {
        lead = speaker;
      }
    }
    // If no lead was found but there is at least one doctor, pick the first doctor.
    if (lead === null) {
      const firstDoc = speakerSamples.find(({ speaker }) => initialRoles[speaker] === 'doctor');
      lead = firstDoc ? firstDoc.speaker : null;
    }
    setDraftRoles(initialRoles);
    setDraftLeadDoctor(lead);
    setPickerError('');
    setPickerOpen(true);
  };

  const setSpeakerRole = (speaker: number, role: SpeakerRole) => {
    setDraftRoles((prev) => {
      const next = { ...prev, [speaker]: role };
      if (role === 'doctor' && draftLeadDoctor === null) {
        setDraftLeadDoctor(speaker);
      } else if (role !== 'doctor' && draftLeadDoctor === speaker) {
        const anotherDoc = speakerSamples.find((s) => s.speaker !== speaker && next[s.speaker] === 'doctor');
        setDraftLeadDoctor(anotherDoc ? anotherDoc.speaker : null);
      }
      return next;
    });
    setPickerError('');
  };

  const draftDoctors = speakerSamples.filter(({ speaker }) => draftRoles[speaker] === 'doctor');

  const handleSaveSpeakers = async () => {
    if (!transcript) return;
    const { speakerMap: nextMap, isValid } = buildSpeakerMap(draftRoles, draftLeadDoctor, segments);
    if (!isValid) {
      setPickerError('At least one speaker must be marked as a Doctor.');
      return;
    }
    setIsSaving(true);
    setPickerError('');
    try {
      const saved = await saveSpeakerMap(transcript.id, nextMap);
      setAssignment(saved);
      setPickerOpen(false);
    } catch (error) {
      setPickerError(error instanceof Error ? error.message : 'Could not save speaker labels.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Transcript', headerShown: false }} />
      {isLoading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.teal} />
          <Text style={styles.loadingText}>Loading transcript...</Text>
        </View>
      ) : !transcript ? (
        <View style={styles.centerState}>
          <Text style={styles.emptyTitle}>
            {errorMessage ? 'Could not load transcript.' : 'No transcript found for this recording.'}
          </Text>
          {errorMessage ? <Text style={styles.emptyText}>{errorMessage}</Text> : null}
          <Pressable onPress={() => router.back()} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Go back</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.content}>
            <View style={styles.topBar}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.back()}
                style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
                <Text style={styles.backText}>{'\u2190'} Back</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={openPicker}
                style={({ pressed }) => [styles.changeSpeakersButton, pressed && styles.pressed]}>
                <Text style={styles.changeSpeakersText}>{'\u21C4'} Change speakers</Text>
              </Pressable>
            </View>

            <View style={styles.header}>
              <Text style={styles.eyebrow}>TRANSCRIPT</Text>
              <Text style={styles.title}>Session transcript</Text>
              <Text style={styles.caption}>
                {assignment?.source === 'doctor'
                  ? 'Labels confirmed by doctor'
                  : 'Labels set automatically'}
              </Text>
            </View>

            {needsCheck ? (
              <View style={styles.warningBanner}>
                <Text style={styles.warningText}>Please check the speaker labels.</Text>
              </View>
            ) : null}

            {onlyOneSpeaker ? (
              <View style={styles.infoBanner}>
                <Text style={styles.infoText}>
                  Only one voice detected. Speak in turns for better results.
                </Text>
              </View>
            ) : null}

            {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}

            <View style={styles.chatList}>
              {segments.map((seg) => {
                const key = String(seg.speaker);
                const role: SpeakerRole = speakerMap.types?.[key] ?? 'other';
                const label = speakerMap.labels?.[key] ?? `Speaker ${seg.speaker}`;
                const shade = DOCTOR_SHADES[(doctorShadeIndex[key] ?? 0) % DOCTOR_SHADES.length];

                if (role === 'doctor') {
                  return (
                    <View key={seg.id} style={[styles.bubbleRow, styles.rowRight]}>
                      <View style={[styles.doctorBubble, { backgroundColor: shade }]}>
                        <View style={styles.metaRow}>
                          <Text style={styles.metaIdLight}>{seg.id}</Text>
                          <Text style={styles.metaLabelLight}>{label}</Text>
                          <Text style={styles.metaTimeLight}>{formatTime(seg.start)}</Text>
                        </View>
                        <Text style={styles.doctorText}>{seg.text}</Text>
                      </View>
                    </View>
                  );
                }

                if (role === 'caretaker') {
                  return (
                    <View key={seg.id} style={[styles.bubbleRow, styles.rowLeft]}>
                      <View style={styles.caretakerBubble}>
                        <View style={styles.metaRow}>
                          <Text style={styles.metaId}>{seg.id}</Text>
                          <Text style={styles.metaLabel}>{label}</Text>
                          <Text style={styles.metaTime}>{formatTime(seg.start)}</Text>
                        </View>
                        <Text style={styles.caretakerText}>{seg.text}</Text>
                      </View>
                    </View>
                  );
                }

                return (
                  <View key={seg.id} style={[styles.bubbleRow, styles.rowCenter]}>
                    <View style={styles.otherBubble}>
                      <View style={styles.metaRow}>
                        <Text style={styles.metaId}>{seg.id}</Text>
                        <Text style={styles.metaOtherLabel}>{label}</Text>
                        <Text style={styles.metaTime}>{formatTime(seg.start)}</Text>
                      </View>
                      <Text style={styles.otherText}>{seg.text}</Text>
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.reportFooter}>
              <Pressable disabled style={styles.reportButtonDisabled}>
                <Text style={styles.reportButtonText}>Generate report</Text>
                <Text style={styles.reportComingSoon}>Coming soon</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      )}

      <Modal
        visible={pickerOpen}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setPickerOpen(false)}>
        <SafeAreaView style={styles.modalSafeArea}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={styles.modalContent}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPickerOpen(false)}
                style={styles.modalClose}>
                <Text style={styles.backText}>Cancel</Text>
              </Pressable>

              <Text style={styles.modalTitle}>Change speakers</Text>
              <Text style={styles.modalSubtitle}>
                Choose who each voice belongs to. Labels are numbered automatically.
              </Text>

              {pickerError ? <Text style={styles.errorBanner}>{pickerError}</Text> : null}

              <View style={styles.speakerPickerList}>
                {speakerSamples.map(({ speaker, sample }) => {
                  const selectedRole = draftRoles[speaker] ?? 'other';
                  const previewLabel = buildSpeakerMap(draftRoles, draftLeadDoctor, segments).speakerMap.labels[
                    String(speaker)
                  ];
                  return (
                    <View key={speaker} style={styles.pickerCard}>
                      <View style={styles.pickerHeader}>
                        <Text style={styles.pickerSpeakerTitle}>Speaker {speaker}</Text>
                        <Text style={styles.pickerGeneratedLabel}>{previewLabel ?? '—'}</Text>
                      </View>
                      <Text style={styles.pickerSample} numberOfLines={2}>
                        “{sample}”
                      </Text>

                      <View style={styles.roleButtonsRow}>
                        {(['doctor', 'caretaker', 'other'] as SpeakerRole[]).map((role) => {
                          const active = selectedRole === role;
                          const label =
                            role === 'doctor' ? 'Doctor' : role === 'caretaker' ? 'Caretaker' : 'Other';
                          return (
                            <Pressable
                              key={role}
                              accessibilityRole="button"
                              onPress={() => setSpeakerRole(speaker, role)}
                              style={[styles.roleButton, active && styles.roleButtonActive]}>
                              <Text style={[styles.roleButtonText, active && styles.roleButtonTextActive]}>
                                {label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      {draftDoctors.length >= 2 && selectedRole === 'doctor' ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setDraftLeadDoctor(speaker)}
                          style={[
                            styles.leadButton,
                            draftLeadDoctor === speaker && styles.leadButtonActive,
                          ]}>
                          <Text
                            style={[
                              styles.leadButtonText,
                              draftLeadDoctor === speaker && styles.leadButtonTextActive,
                            ]}>
                            {draftLeadDoctor === speaker ? '✓ Lead doctor (Doctor 1)' : 'Set as lead doctor'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              <Pressable
                accessibilityRole="button"
                disabled={isSaving}
                onPress={() => void handleSaveSpeakers()}
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.pressed,
                  isSaving && styles.disabled,
                ]}>
                <Text style={styles.primaryButtonText}>
                  {isSaving ? 'Saving…' : 'Save speaker labels'}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 40 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 14 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  backButton: { minHeight: 48, justifyContent: 'center', paddingRight: 8 },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  changeSpeakersButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeSpeakersText: { color: COLORS.teal, fontSize: 13, fontWeight: '800' },
  header: { gap: 4 },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  caption: { color: COLORS.muted, fontSize: 13 },
  warningBanner: {
    backgroundColor: COLORS.warningBackground,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 12,
    padding: 12,
  },
  warningText: { color: COLORS.warningText, fontSize: 14, fontWeight: '700' },
  infoBanner: {
    backgroundColor: '#EAF5F3',
    borderWidth: 1,
    borderColor: '#CBE0DC',
    borderRadius: 12,
    padding: 12,
  },
  infoText: { color: COLORS.text, fontSize: 13, lineHeight: 19 },
  errorBanner: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
  },
  chatList: { gap: 12, marginTop: 4 },
  bubbleRow: { width: '100%', flexDirection: 'row' },
  rowRight: { justifyContent: 'flex-end' },
  rowLeft: { justifyContent: 'flex-start' },
  rowCenter: { justifyContent: 'center' },
  doctorBubble: {
    maxWidth: '86%',
    borderRadius: 18,
    borderBottomRightRadius: 4,
    padding: 13,
    gap: 6,
  },
  caretakerBubble: {
    maxWidth: '86%',
    backgroundColor: COLORS.caretakerBubble,
    borderRadius: 18,
    borderBottomLeftRadius: 4,
    padding: 13,
    gap: 6,
  },
  otherBubble: {
    maxWidth: '82%',
    backgroundColor: COLORS.otherBubble,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 3,
    opacity: 0.78,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  metaIdLight: { color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '700' },
  metaLabelLight: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  metaTimeLight: { color: 'rgba(255,255,255,0.78)', fontSize: 11, marginLeft: 'auto' },
  doctorText: { color: '#FFFFFF', fontSize: 15, lineHeight: 22 },
  metaId: { color: '#8A9D9C', fontSize: 11, fontWeight: '700' },
  metaLabel: { color: COLORS.text, fontSize: 12, fontWeight: '800' },
  metaOtherLabel: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  metaTime: { color: COLORS.muted, fontSize: 11, marginLeft: 'auto' },
  caretakerText: { color: COLORS.text, fontSize: 15, lineHeight: 22 },
  otherText: { color: COLORS.muted, fontSize: 13, lineHeight: 18 },
  reportFooter: { marginTop: 12 },
  reportButtonDisabled: {
    minHeight: 56,
    borderRadius: 15,
    backgroundColor: '#DDE9E7',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  reportButtonText: { color: '#6E8584', fontSize: 15, fontWeight: '800' },
  reportComingSoon: { color: '#6E8584', fontSize: 11, fontWeight: '700', marginTop: 2 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  loadingText: { color: COLORS.muted, fontSize: 14 },
  emptyTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: COLORS.muted, fontSize: 14, textAlign: 'center' },
  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    marginTop: 6,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  modalSafeArea: { flex: 1, backgroundColor: COLORS.background },
  modalScroll: { flexGrow: 1, padding: 22, paddingBottom: 36 },
  modalContent: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 12 },
  modalClose: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  modalTitle: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  modalSubtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  speakerPickerList: { gap: 12, marginTop: 4 },
  pickerCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  pickerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pickerSpeakerTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  pickerGeneratedLabel: { color: COLORS.teal, fontSize: 13, fontWeight: '800' },
  pickerSample: { color: COLORS.muted, fontSize: 13, lineHeight: 19, fontStyle: 'italic' },
  roleButtonsRow: { flexDirection: 'row', gap: 8 },
  roleButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F7FAF9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleButtonActive: {
    backgroundColor: COLORS.teal,
    borderColor: COLORS.teal,
  },
  roleButtonText: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  roleButtonTextActive: { color: '#FFFFFF' },
  leadButton: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F7FAF9',
  },
  leadButtonActive: {
    borderColor: COLORS.teal,
    backgroundColor: '#EAF5F3',
  },
  leadButtonText: { color: COLORS.muted, fontSize: 13, fontWeight: '700' },
  leadButtonTextActive: { color: COLORS.teal },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.5 },
});
