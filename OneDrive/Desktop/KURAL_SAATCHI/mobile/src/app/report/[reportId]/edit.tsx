import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  updateReportContent,
  type KeywordPoint,
  type ReportContent,
  type ReportPointSelection,
} from '../../../../lib/api';
import { getReport, type Report } from '../../../../lib/reportsStore';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
  errorBackground: '#FFF2F1',
  chipBackground: '#EEF2F1',
};

const NOTE_MAX_LENGTH = 2000;

type Group = { kind: 'section' | 'answer'; index: number };
type Picker = { mode: 'add'; group: Group } | { mode: 'move'; group: Group; segmentId: string };

function toSelections(points: KeywordPoint[] | undefined, ids: string[]): ReportPointSelection[] {
  // Older reports have segment IDs but no keyword points.
  if (!points || points.length === 0) {
    return ids.map((id) => ({ segment_id: id, full: true }));
  }
  return points.map((pt) => ({ segment_id: pt.segment_id, full: pt.text === pt.full_text }));
}

function collectShortPhrases(content: ReportContent | null): Record<string, string> {
  const phrases: Record<string, string> = {};
  const points = [
    ...(content?.sections ?? []).flatMap((section) => section.points ?? []),
    ...(content?.queries ?? []).flatMap((query) => query.answer_points ?? []),
  ];
  for (const pt of points) {
    if (pt.text && pt.text !== pt.full_text && !phrases[pt.segment_id]) {
      phrases[pt.segment_id] = pt.text;
    }
  }
  return phrases;
}

export default function EditReportScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { reportId } = useLocalSearchParams<{ reportId: string }>();
  const resolvedReportId = Array.isArray(reportId) ? reportId[0] : reportId;

  const [report, setReport] = useState<Report | null>(null);
  const [sectionLines, setSectionLines] = useState<ReportPointSelection[][]>([]);
  const [answerLines, setAnswerLines] = useState<ReportPointSelection[][]>([]);
  const [note, setNote] = useState('');
  const [picker, setPicker] = useState<Picker | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const allowLeaveRef = useRef(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const loaded = resolvedReportId ? await getReport(resolvedReportId) : null;
        if (!active) return;
        setReport(loaded);
        setSectionLines(
          (loaded?.content?.sections ?? []).map((s) => toSelections(s.points, s.segment_ids)),
        );
        setAnswerLines(
          (loaded?.content?.queries ?? []).map((q) => toSelections(q.answer_points, q.a_ids)),
        );
        setNote(loaded?.content?.doctor_note ?? '');
      } catch (err) {
        if (active) setErrorMessage(err instanceof Error ? err.message : 'Unable to load report.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [resolvedReportId]);

  // Warn on leaving with unsaved changes.
  useEffect(() => {
    const addListener = navigation.addListener as unknown as (
      type: 'beforeRemove',
      listener: (event: {
        preventDefault: () => void;
        data: { action: Parameters<typeof navigation.dispatch>[0] };
      }) => void,
    ) => () => void;

    const unsubscribe = addListener('beforeRemove', (event) => {
      if (!dirty || allowLeaveRef.current) return;
      event.preventDefault();
      const leave = () => {
        allowLeaveRef.current = true;
        navigation.dispatch(event.data.action);
      };

      if (Platform.OS === 'web') {
        if (
          typeof window !== 'undefined' &&
          window.confirm('Discard unsaved changes to this report?')
        ) {
          leave();
        }
        return;
      }

      Alert.alert('Unsaved changes', 'Leave without saving your changes?', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: leave },
      ]);
    });
    return unsubscribe;
  }, [dirty, navigation]);

  const segments = report?.transcript?.segments ?? [];
  const orderById = new Map(segments.map((seg, idx) => [seg.id, idx]));
  const segmentById = new Map(segments.map((seg) => [seg.id, seg]));
  const doctorSegments = segments.filter((seg) => seg.role === 'doctor');
  const shortPhrases = {
    ...collectShortPhrases(report?.originalContent ?? null),
    ...collectShortPhrases(report?.content ?? null),
  };
  const usedInSections = new Set(sectionLines.flat().map((line) => line.segment_id));
  const sections = report?.content?.sections ?? [];
  const queries = report?.content?.queries ?? [];
  const isEditable =
    Boolean(report) &&
    report?.status !== 'verified' &&
    !report?.finalizedAt &&
    segments.length > 0;

  const linesOf = (group: Group) =>
    (group.kind === 'section' ? sectionLines : answerLines)[group.index] ?? [];

  const changeGroup = (
    group: Group,
    change: (lines: ReportPointSelection[]) => ReportPointSelection[],
  ) => {
    const setLines = group.kind === 'section' ? setSectionLines : setAnswerLines;
    setLines((prev) =>
      prev.map((lines, idx) =>
        idx === group.index
          ? change(lines).sort(
              (a, b) => (orderById.get(a.segment_id) ?? 0) - (orderById.get(b.segment_id) ?? 0),
            )
          : lines,
      ),
    );
    setDirty(true);
  };

  const removeLine = (group: Group, segmentId: string) =>
    changeGroup(group, (lines) => lines.filter((line) => line.segment_id !== segmentId));

  const toggleFull = (group: Group, segmentId: string) =>
    changeGroup(group, (lines) =>
      lines.map((line) =>
        line.segment_id === segmentId ? { ...line, full: !line.full } : line,
      ),
    );

  const addLine = (group: Group, segmentId: string) => {
    changeGroup(group, (lines) => [...lines, { segment_id: segmentId, full: true }]);
    setPicker(null);
  };

  const moveLine = (from: Group, segmentId: string, toIndex: number) => {
    const line = linesOf(from).find((item) => item.segment_id === segmentId);
    if (line) {
      removeLine(from, segmentId);
      changeGroup({ kind: 'section', index: toIndex }, (lines) => [...lines, line]);
    }
    setPicker(null);
  };

  const handleSave = async () => {
    if (!report || saving) return;
    setSaving(true);
    setErrorMessage('');
    try {
      await updateReportContent(report.id, {
        expectedSha256: report.contentSha256,
        sections: sectionLines.map((points, index) => ({ index, points })),
        answers: answerLines.map((points, idx) => ({ query_index: idx, points })),
        doctorNote: note,
      });
      allowLeaveRef.current = true;
      router.back();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save the report.');
    } finally {
      setSaving(false);
    }
  };

  const renderLines = (group: Group) => {
    const lines = linesOf(group);
    return (
      <>
        {lines.length === 0 ? (
          <Text style={styles.mutedItalic}>
            {group.kind === 'section' ? 'Not discussed in this session' : 'No answer recorded'}
          </Text>
        ) : (
          lines.map((line) => {
            const fullText = segmentById.get(line.segment_id)?.text ?? '';
            const shortText = shortPhrases[line.segment_id];
            // A line already in a section cannot also move there from an answer.
            const canMove =
              group.kind === 'section'
                ? sections.length > 1
                : sections.length > 0 && !usedInSections.has(line.segment_id);
            return (
              <View key={line.segment_id} style={styles.lineCard}>
                <Text style={styles.lineText}>
                  {line.full || !shortText ? fullText : shortText}
                </Text>
                <View style={styles.lineActions}>
                  {shortText ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={saving}
                      onPress={() => toggleFull(group, line.segment_id)}
                      style={({ pressed }) => [styles.lineBtn, pressed && styles.pressed]}>
                      <Text style={styles.lineBtnText}>
                        {line.full ? 'Use short phrase' : 'Use full sentence'}
                      </Text>
                    </Pressable>
                  ) : null}
                  {canMove ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={saving}
                      onPress={() =>
                        setPicker({ mode: 'move', group, segmentId: line.segment_id })
                      }
                      style={({ pressed }) => [styles.lineBtn, pressed && styles.pressed]}>
                      <Text style={styles.lineBtnText}>Move</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving}
                    onPress={() => removeLine(group, line.segment_id)}
                    style={({ pressed }) => [styles.lineBtn, pressed && styles.pressed]}>
                    <Text style={styles.removeText}>Remove</Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={() => setPicker({ mode: 'add', group })}
          style={({ pressed }) => [styles.addBtn, pressed && styles.pressed]}>
          <Text style={styles.lineBtnText}>+ Add doctor line</Text>
        </Pressable>
      </>
    );
  };

  const renderPickerOptions = () => {
    if (!picker) return null;
    if (picker.mode === 'move') {
      return sections.map((section, idx) =>
        picker.group.kind === 'section' && picker.group.index === idx ? null : (
          <Pressable
            key={`${section.heading}-${idx}`}
            accessibilityRole="button"
            onPress={() => moveLine(picker.group, picker.segmentId, idx)}
            style={({ pressed }) => [styles.lineCard, pressed && styles.pressed]}>
            <Text style={styles.lineText}>{section.heading}</Text>
          </Pressable>
        ),
      );
    }

    const inGroup = new Set(linesOf(picker.group).map((line) => line.segment_id));
    const available = doctorSegments.filter((seg) =>
      picker.group.kind === 'section' ? !usedInSections.has(seg.id) : !inGroup.has(seg.id),
    );
    if (available.length === 0) {
      return <Text style={styles.mutedItalic}>No unused doctor lines.</Text>;
    }
    return available.map((seg) => (
      <Pressable
        key={seg.id}
        accessibilityRole="button"
        onPress={() => addLine(picker.group, seg.id)}
        style={({ pressed }) => [styles.lineCard, pressed && styles.pressed]}>
        <Text style={styles.lineMeta}>
          {seg.id} • {seg.label}
        </Text>
        <Text style={styles.lineText}>{seg.text}</Text>
      </Pressable>
    ));
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Edit Report', headerShown: false }} />
      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.teal} />
        </View>
      ) : !report || !isEditable ? (
        <View style={styles.centerState}>
          <Text style={styles.emptyTitle}>
            {!report
              ? errorMessage || 'Report not found.'
              : segments.length === 0
                ? 'This report has no saved conversation, so it cannot be edited.'
                : 'This report is finalised and cannot be edited.'}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.back()}
            style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Go back</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets>
          <View style={styles.content}>
            <Text style={styles.eyebrow}>REPORT #{report.reportNo}</Text>
            <Text style={styles.title}>Edit report</Text>
            <Text style={styles.subtitle}>
              Report lines always use the exact words spoken. Use the note for anything else.
            </Text>

            {sections.map((section, idx) => (
              <View key={`${section.heading}-${idx}`} style={styles.sectionCard}>
                <Text style={styles.sectionHeading}>{section.heading}</Text>
                {renderLines({ kind: 'section', index: idx })}
              </View>
            ))}

            {queries.length > 0 ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionHeading}>Queries from caretaker</Text>
                {queries.map((query, idx) => (
                  <View key={`q-${idx}`} style={styles.queryBlock}>
                    <Text style={styles.questionText}>Q: {query.question}</Text>
                    {renderLines({ kind: 'answer', index: idx })}
                  </View>
                ))}
              </View>
            ) : null}

            <View style={styles.sectionCard}>
              <Text style={styles.sectionHeading}>Doctor&apos;s note (typed by the doctor)</Text>
              <TextInput
                accessibilityLabel="Doctor's note"
                value={note}
                onChangeText={(value) => {
                  setNote(value);
                  setDirty(true);
                }}
                editable={!saving}
                maxLength={NOTE_MAX_LENGTH}
                multiline
                textAlignVertical="top"
                placeholder="Optional. The caretaker will see this note."
                placeholderTextColor={COLORS.muted}
                style={styles.noteInput}
              />
              <Text style={styles.lineMeta}>
                {note.length}/{NOTE_MAX_LENGTH}
              </Text>
            </View>

            {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
            <Pressable
              accessibilityRole="button"
              disabled={saving || !dirty}
              onPress={() => void handleSave()}
              style={({ pressed }) => [
                styles.primaryButton,
                (pressed || !dirty) && styles.pressed,
              ]}>
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryButtonText}>Save changes</Text>
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => router.back()}
              style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </ScrollView>
      )}

      <Modal visible={picker !== null} animationType="slide" onRequestClose={() => setPicker(null)}>
        <SafeAreaView style={styles.safeArea}>
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <View style={styles.content}>
              <Text style={styles.title}>
                {picker?.mode === 'move' ? 'Move to section' : 'Add doctor line'}
              </Text>
              {renderPickerOptions()}
              <Pressable
                accessibilityRole="button"
                onPress={() => setPicker(null)}
                style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}>
                <Text style={styles.cancelText}>Cancel</Text>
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
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  emptyTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '800' },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 21 },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  sectionHeading: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  mutedItalic: { color: COLORS.muted, fontSize: 14, fontStyle: 'italic' },
  lineCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F9FBFA',
    padding: 12,
    gap: 8,
  },
  lineText: { color: COLORS.text, fontSize: 15, lineHeight: 22 },
  lineMeta: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  lineActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  lineBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: COLORS.chipBackground,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lineBtnText: { color: COLORS.teal, fontSize: 13, fontWeight: '700' },
  removeText: { color: COLORS.error, fontSize: 13, fontWeight: '700' },
  addBtn: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  queryBlock: { gap: 8, paddingTop: 4 },
  questionText: { color: COLORS.text, fontSize: 14, lineHeight: 21, fontWeight: '700' },
  noteInput: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    color: COLORS.text,
    backgroundColor: '#FBFDFC',
  },
  errorText: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  cancelButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.6 },
});
