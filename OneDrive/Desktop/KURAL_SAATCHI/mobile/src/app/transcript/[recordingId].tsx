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
  generateReport,
  suggestTemplate,
  type TemplateSuggestion,
} from '../../../lib/api';
import { listMyFavourites, type Favourite } from '../../../lib/templatesStore';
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

  // Single-line role correction modal state
  const [editingSegmentId, setEditingSegmentId] = useState<string | null>(null);
  const [isSavingLine, setIsSavingLine] = useState(false);

  // Generate report bottom-sheet state
  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<TemplateSuggestion[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [allFavourites, setAllFavourites] = useState<Favourite[]>([]);
  const [showAllFavourites, setShowAllFavourites] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [reportError, setReportError] = useState('');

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

  const hasLabels =
    Object.keys(speakerMap.labels ?? {}).length > 0 ||
    Object.keys(speakerMap.segment_roles ?? {}).length > 0;
  const isContentMode = speakerMap.mode === 'content';
  const lowConfidence = (assignment?.confidence ?? 0) < 0.7;
  const needsCheck = !hasLabels || lowConfidence;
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

  const handleConfirmLabelsLookCorrect = async () => {
    if (!transcript || isSavingLine) return;
    setIsSavingLine(true);
    setErrorMessage('');
    try {
      const saved = await saveSpeakerMap(transcript.id, speakerMap);
      setAssignment(saved);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not confirm speaker labels.');
    } finally {
      setIsSavingLine(false);
    }
  };

  const handleUpdateSegmentRole = async (segmentId: string, newRole: SpeakerRole) => {
    if (!transcript || isSavingLine) return;
    setIsSavingLine(true);
    setErrorMessage('');
    try {
      const nextSegmentRoles: Record<string, SpeakerRole> = {
        ...(speakerMap.segment_roles ?? {}),
        [segmentId]: newRole,
      };
      const newLabel =
        newRole === 'doctor' ? 'Doctor' : newRole === 'caretaker' ? 'Caretaker' : 'Other';
      const nextSegmentLabels: Record<string, string> = {
        ...(speakerMap.segment_labels ?? {}),
        [segmentId]: newLabel,
      };
      const nextMap: SpeakerMap = {
        ...speakerMap,
        segment_roles: nextSegmentRoles,
        segment_labels: nextSegmentLabels,
      };
      const saved = await saveSpeakerMap(transcript.id, nextMap);
      setAssignment(saved);
      setEditingSegmentId(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not update line role.');
    } finally {
      setIsSavingLine(false);
    }
  };

  const handleOpenGenerateReport = async () => {
    if (!resolvedRecordingId) return;
    setReportError('');
    if (needsCheck) {
      setReportError('Please check the speaker labels before generating.');
      return;
    }

    setIsSuggesting(true);
    setShowAllFavourites(false);
    try {
      const ranked = await suggestTemplate(resolvedRecordingId);
      setSuggestions(ranked);
      setSelectedTemplateId(ranked[0]?.template_id ?? null);
      setAllFavourites([]);
      setReportSheetOpen(true);
    } catch (error) {
      setReportError(
        error instanceof Error ? error.message : 'Could not suggest a template. Please try again.',
      );
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleShowOtherFavourites = async () => {
    setReportError('');
    try {
      const favs = await listMyFavourites();
      setAllFavourites(favs);
      setShowAllFavourites(true);
    } catch (error) {
      setReportError(
        error instanceof Error ? error.message : 'Could not load your favourite templates.',
      );
    }
  };

  const handleGenerateReport = async () => {
    if (!resolvedRecordingId || !selectedTemplateId || isGenerating) return;
    setIsGenerating(true);
    setReportError('');
    try {
      const report = await generateReport(resolvedRecordingId, selectedTemplateId);
      setReportSheetOpen(false);
      // Replace transcript screen because the transcript no longer exists after purge.
      router.replace(`/report/${report.id}/verify` as never);
    } catch (error) {
      setReportError(
        error instanceof Error ? error.message : 'Could not generate report. Please try again.',
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const suggestedIds = new Set(suggestions.map((s) => s.template_id));
  const otherFavourites = allFavourites.filter((fav) => !suggestedIds.has(fav.templateId));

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

            {isContentMode ? (
              <View style={styles.warningBanner}>
                <Text style={styles.warningText}>
                  Only one voice was detected, so roles were guessed from what was said. Tap any line to correct it.
                </Text>
              </View>
            ) : needsCheck ? (
              <View style={styles.warningBanner}>
                <Text style={styles.warningText}>Please check the speaker labels.</Text>
              </View>
            ) : null}

            {lowConfidence && hasLabels ? (
              <Pressable
                accessibilityRole="button"
                disabled={isSavingLine}
                onPress={() => void handleConfirmLabelsLookCorrect()}
                style={({ pressed }) => [styles.confirmLabelsBtn, pressed && styles.pressed]}>
                <Text style={styles.confirmLabelsBtnText}>
                  {isSavingLine ? 'Saving…' : 'Labels look correct'}
                </Text>
              </Pressable>
            ) : null}

            {onlyOneSpeaker && !isContentMode ? (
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
                const role: SpeakerRole =
                  speakerMap.segment_roles?.[seg.id] ?? speakerMap.types?.[key] ?? 'other';
                const label =
                  speakerMap.segment_labels?.[seg.id] ??
                  speakerMap.labels?.[key] ??
                  `Speaker ${seg.speaker}`;
                const shade = DOCTOR_SHADES[(doctorShadeIndex[key] ?? 0) % DOCTOR_SHADES.length];

                if (role === 'doctor') {
                  return (
                    <View key={seg.id} style={[styles.bubbleRow, styles.rowRight]}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setEditingSegmentId(seg.id)}
                        style={({ pressed }) => [
                          styles.doctorBubble,
                          { backgroundColor: shade },
                          pressed && styles.pressed,
                        ]}>
                        <View style={styles.metaRow}>
                          <Text style={styles.metaIdLight}>{seg.id}</Text>
                          <Text style={styles.metaLabelLight}>{label}</Text>
                          <Text style={styles.metaTimeLight}>{formatTime(seg.start)}</Text>
                        </View>
                        <Text style={styles.doctorText}>{seg.text}</Text>
                      </Pressable>
                    </View>
                  );
                }

                if (role === 'caretaker') {
                  return (
                    <View key={seg.id} style={[styles.bubbleRow, styles.rowLeft]}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setEditingSegmentId(seg.id)}
                        style={({ pressed }) => [
                          styles.caretakerBubble,
                          pressed && styles.pressed,
                        ]}>
                        <View style={styles.metaRow}>
                          <Text style={styles.metaId}>{seg.id}</Text>
                          <Text style={styles.metaLabel}>{label}</Text>
                          <Text style={styles.metaTime}>{formatTime(seg.start)}</Text>
                        </View>
                        <Text style={styles.caretakerText}>{seg.text}</Text>
                      </Pressable>
                    </View>
                  );
                }

                return (
                  <View key={seg.id} style={[styles.bubbleRow, styles.rowCenter]}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setEditingSegmentId(seg.id)}
                      style={({ pressed }) => [styles.otherBubble, pressed && styles.pressed]}>
                      <View style={styles.metaRow}>
                        <Text style={styles.metaId}>{seg.id}</Text>
                        <Text style={styles.metaOtherLabel}>{label}</Text>
                        <Text style={styles.metaTime}>{formatTime(seg.start)}</Text>
                      </View>
                      <Text style={styles.otherText}>{seg.text}</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>

            <View style={styles.reportFooter}>
              <View style={styles.privacyBanner}>
                <Text style={styles.privacyBannerText}>
                  This recording and transcript will be permanently deleted once the report is generated (or after 24 hours).
                </Text>
              </View>
              {reportError && !reportSheetOpen ? (
                <Text style={styles.errorBanner}>{reportError}</Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={isSuggesting || isGenerating}
                onPress={() => void handleOpenGenerateReport()}
                style={({ pressed }) => [
                  styles.reportButton,
                  pressed && styles.pressed,
                  (isSuggesting || isGenerating) && styles.disabled,
                ]}>
                {isSuggesting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.reportButtonText}>Generate report</Text>
                )}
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

      <Modal
        visible={reportSheetOpen}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (!isGenerating) setReportSheetOpen(false);
        }}>
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Choose a template</Text>
              <Pressable
                accessibilityRole="button"
                disabled={isGenerating}
                onPress={() => setReportSheetOpen(false)}
                style={styles.sheetClose}>
                <Text style={styles.backText}>Close</Text>
              </Pressable>
            </View>

            {reportError ? <Text style={styles.errorBanner}>{reportError}</Text> : null}

            {isGenerating ? (
              <View style={styles.generatingBox}>
                <ActivityIndicator color={COLORS.teal} size="large" />
                <Text style={styles.generatingTitle}>Filling template…</Text>
                <Text style={styles.generatingHint}>
                  Copying exact sentences from the conversation and deleting the audio for privacy.
                </Text>
              </View>
            ) : (
              <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
                {suggestions.map((sug, index) => {
                  const selected = selectedTemplateId === sug.template_id;
                  const pct = Math.round(sug.confidence * 100);
                  return (
                    <Pressable
                      key={sug.template_id}
                      accessibilityRole="button"
                      onPress={() => setSelectedTemplateId(sug.template_id)}
                      style={[styles.templateOption, selected && styles.templateOptionSelected]}>
                      <View style={styles.templateOptionHeader}>
                        <Text style={styles.templateOptionName}>
                          {index === 0 ? '⭐ ' : ''}
                          {sug.name}
                        </Text>
                        <Text style={styles.confidenceBadge}>{pct}%</Text>
                      </View>
                      {sug.description ? (
                        <Text style={styles.templateOptionDesc} numberOfLines={2}>
                          {sug.description}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}

                {!showAllFavourites ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleShowOtherFavourites()}
                    style={({ pressed }) => [styles.otherFavButton, pressed && styles.pressed]}>
                    <Text style={styles.otherFavButtonText}>Choose another favourite</Text>
                  </Pressable>
                ) : otherFavourites.length === 0 ? (
                  <Text style={styles.noMoreFavsText}>All your favourites are already listed above.</Text>
                ) : (
                  otherFavourites.map((fav) => {
                    const selected = selectedTemplateId === fav.templateId;
                    return (
                      <Pressable
                        key={fav.templateId}
                        accessibilityRole="button"
                        onPress={() => setSelectedTemplateId(fav.templateId)}
                        style={[styles.templateOption, selected && styles.templateOptionSelected]}>
                        <View style={styles.templateOptionHeader}>
                          <Text style={styles.templateOptionName}>{fav.template.name}</Text>
                        </View>
                        {fav.template.description ? (
                          <Text style={styles.templateOptionDesc} numberOfLines={2}>
                            {fav.template.description}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            )}

            {!isGenerating ? (
              <Pressable
                accessibilityRole="button"
                disabled={!selectedTemplateId}
                onPress={() => void handleGenerateReport()}
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.pressed,
                  !selectedTemplateId && styles.disabled,
                ]}>
                <Text style={styles.primaryButtonText}>Generate</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(editingSegmentId)}
        animationType="fade"
        transparent
        onRequestClose={() => {
          if (!isSavingLine) setEditingSegmentId(null);
        }}>
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Correct line {editingSegmentId}</Text>
              <Pressable
                accessibilityRole="button"
                disabled={isSavingLine}
                onPress={() => setEditingSegmentId(null)}
                style={styles.sheetClose}>
                <Text style={styles.backText}>Cancel</Text>
              </Pressable>
            </View>
            <View style={styles.roleButtonsRow}>
              {(['doctor', 'caretaker', 'other'] as SpeakerRole[]).map((r) => (
                <Pressable
                  key={r}
                  accessibilityRole="button"
                  disabled={isSavingLine}
                  onPress={() => {
                    if (editingSegmentId) void handleUpdateSegmentRole(editingSegmentId, r);
                  }}
                  style={({ pressed }) => [styles.roleButton, pressed && styles.pressed]}>
                  <Text style={styles.roleButtonText}>
                    {r === 'doctor' ? 'Doctor' : r === 'caretaker' ? 'Caretaker' : 'Other'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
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
  confirmLabelsBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmLabelsBtnText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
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
  reportFooter: { marginTop: 12, gap: 10 },
  privacyBanner: {
    backgroundColor: COLORS.warningBackground,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 12,
    padding: 12,
  },
  privacyBannerText: { color: COLORS.warningText, fontSize: 13, fontWeight: '700', lineHeight: 19 },
  reportButton: {
    minHeight: 56,
    borderRadius: 15,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  reportButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23,58,58,0.42)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 28,
    maxHeight: '80%',
    gap: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  sheetClose: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 6 },
  sheetList: { flexGrow: 0 },
  sheetListContent: { gap: 10, paddingVertical: 4 },
  templateOption: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F7FAF9',
    padding: 14,
    gap: 4,
    minHeight: 56,
  },
  templateOptionSelected: {
    borderColor: COLORS.teal,
    backgroundColor: '#EAF5F3',
  },
  templateOptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  templateOptionName: { color: COLORS.text, fontSize: 15, fontWeight: '800', flex: 1 },
  confidenceBadge: {
    color: COLORS.teal,
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  templateOptionDesc: { color: COLORS.muted, fontSize: 13, lineHeight: 18 },
  otherFavButton: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  otherFavButtonText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  noMoreFavsText: { color: COLORS.muted, fontSize: 13, textAlign: 'center', paddingVertical: 8 },
  generatingBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 28, gap: 12 },
  generatingTitle: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  generatingHint: { color: COLORS.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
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
