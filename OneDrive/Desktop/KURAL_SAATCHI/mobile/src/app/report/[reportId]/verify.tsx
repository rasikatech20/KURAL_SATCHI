import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PinPad } from '../../../components/pin-pad';
import { ApiError, verifyReport } from '../../../../lib/api';
import {
  createCaretaker,
  listCaretakers,
  type Caretaker,
} from '../../../../lib/caretakersStore';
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
  success: '#176B46',
  successBackground: '#EAF8EF',
  warningBackground: '#FFF9E6',
  warningBorder: '#F0D57B',
  warningText: '#9A5B00',
  caretakerBubble: '#EEF2F1',
  otherBubble: '#F4F6F5',
};

type VerifyStage = 'handoff' | 'review' | 'pin' | 'done';
type ReviewTab = 'template' | 'conversation';

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function VerifyReportScreen() {
  const router = useRouter();
  const { reportId } = useLocalSearchParams<{ reportId: string }>();
  const resolvedReportId = Array.isArray(reportId) ? reportId[0] : reportId;

  const [report, setReport] = useState<Report | null>(null);
  const [caretakersWithPin, setCaretakersWithPin] = useState<Caretaker[]>([]);
  const [selectedCaretakerId, setSelectedCaretakerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  const [stage, setStage] = useState<VerifyStage>('handoff');
  const [reviewTab, setReviewTab] = useState<ReviewTab>('template');
  const [action, setAction] = useState<'verified' | 'disputed'>('verified');
  const [comment, setComment] = useState('');
  const [showDisputeBox, setShowDisputeBox] = useState(false);

  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resultOutcome, setResultOutcome] = useState<'verified' | 'disputed' | null>(null);

  // Add caretaker modal for older patients without a caretaker PIN.
  const [addCtOpen, setAddCtOpen] = useState(false);
  const [ctName, setCtName] = useState('');
  const [ctRelation, setCtRelation] = useState('');
  const [ctPhone, setCtPhone] = useState('');
  const [ctError, setCtError] = useState('');
  const [addingCt, setAddingCt] = useState(false);

  const load = useCallback(async () => {
    if (!resolvedReportId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMessage('');
    try {
      const loaded = await getReport(resolvedReportId);
      if (loaded && loaded.status !== 'verified' && !loaded.finalizedAt) {
        // Drafts must be finalised by the doctor first.
        router.replace(`/report/${loaded.id}` as never);
        return;
      }
      setReport(loaded);
      if (loaded?.patientId) {
        const all = await listCaretakers(loaded.patientId);
        const withPin = all.filter((c) => c.pinSet);
        setCaretakersWithPin(withPin);
        setSelectedCaretakerId((prev) =>
          prev && withPin.some((c) => c.id === prev) ? prev : (withPin[0]?.id ?? null),
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load report.');
    } finally {
      setLoading(false);
    }
  }, [resolvedReportId, router]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Clear PIN when leaving.
  useEffect(() => {
    return () => setPin('');
  }, []);

  const submitVerification = useCallback(
    async (enteredPin: string) => {
      if (!resolvedReportId || !selectedCaretakerId || submitting) return;
      setSubmitting(true);
      setPinError('');
      try {
        await verifyReport(resolvedReportId, {
          caretakerId: selectedCaretakerId,
          pin: enteredPin,
          action,
          comment: action === 'disputed' ? comment : undefined,
        });
        setPin('');
        setResultOutcome(action);
        setStage('done');
      } catch (err) {
        setPin('');
        if (err instanceof ApiError) {
          if (err.status === 423) {
            const mins = err.minutesLeft ?? 15;
            setPinError(`Too many attempts. Try again in ${mins} minutes.`);
          } else if (err.status === 401) {
            const left = err.attemptsLeft ?? 0;
            setPinError(
              left > 0
                ? `Wrong PIN. ${left} attempts left.`
                : 'Too many attempts. Try again in 15 minutes.',
            );
          } else {
            setPinError(err.message);
          }
        } else {
          setPinError(err instanceof Error ? err.message : 'Verification failed.');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [action, comment, resolvedReportId, selectedCaretakerId, submitting],
  );

  const handlePinChange = (next: string) => {
    setPinError('');
    setPin(next);
    if (next.length === 4) {
      void submitVerification(next);
    }
  };

  const handleAddCaretaker = async () => {
    if (!report) return;
    setCtError('');
    if (!ctName.trim()) {
      setCtError('Caretaker name is required.');
      return;
    }
    setAddingCt(true);
    try {
      const ct = await createCaretaker({
        patientId: report.patientId,
        name: ctName.trim(),
        relation: ctRelation.trim(),
        phone: ctPhone.trim(),
      });
      setAddCtOpen(false);
      setCtName('');
      setCtRelation('');
      setCtPhone('');
      router.push(
        `/caretaker/${ct.id}/set-pin?patientId=${report.patientId}&returnTo=${encodeURIComponent(`/report/${report.id}/verify`)}` as never,
      );
    } catch (err) {
      setCtError(err instanceof Error ? err.message : 'Could not add caretaker.');
    } finally {
      setAddingCt(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <Stack.Screen options={{ title: 'Verify Report', headerShown: false }} />
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.teal} />
        </View>
      </SafeAreaView>
    );
  }

  if (!report) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <Stack.Screen options={{ title: 'Verify Report', headerShown: false }} />
        <View style={styles.centerState}>
          <Text style={styles.title}>{errorMessage || 'Report not found.'}</Text>
          <Pressable onPress={() => router.back()} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const sections = report.content?.sections ?? [];
  const queries = report.content?.queries ?? [];
  const transcriptSegments = report.transcript?.segments ?? [];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Verify Report', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          {stage === 'handoff' ? (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>REPORT #{report.reportNo}</Text>
              <Text style={styles.title}>
                Report ready. Please hand the phone to the caretaker for verification.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setStage('review')}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                <Text style={styles.primaryButtonText}>Hand to caretaker</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace(`/report/${report.id}` as never)}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
                <Text style={styles.secondaryButtonText}>Verify later</Text>
              </Pressable>
            </View>
          ) : stage === 'done' ? (
            <View style={styles.card}>
              {resultOutcome === 'verified' ? (
                <View style={styles.successBox}>
                  <Text style={styles.successText}>
                    Verified. This report is now locked. Please hand the phone back to the doctor.
                  </Text>
                </View>
              ) : (
                <View style={styles.warningBox}>
                  <Text style={styles.warningText}>Your concern has been recorded.</Text>
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace(`/report/${report.id}` as never)}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                <Text style={styles.primaryButtonText}>View report</Text>
              </Pressable>
            </View>
          ) : stage === 'pin' ? (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>ENTER CARETAKER PIN</Text>
              <Text style={styles.title}>
                {action === 'verified' ? 'Confirm verification' : 'Confirm concern'}
              </Text>
              {pinError ? <Text style={styles.errorText}>{pinError}</Text> : null}
              <PinPad value={pin} onChange={handlePinChange} disabled={submitting} />
              {submitting ? <ActivityIndicator color={COLORS.teal} /> : null}
              <Pressable
                accessibilityRole="button"
                disabled={submitting}
                onPress={() => {
                  setPin('');
                  setPinError('');
                  setStage('review');
                }}
                style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Back</Text>
              </Pressable>
            </View>
          ) : caretakersWithPin.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>NO CARETAKER PIN</Text>
              <Text style={styles.title}>
                Add a caretaker and set their PIN to verify this report
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setCtError('');
                  setAddCtOpen(true);
                }}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                <Text style={styles.primaryButtonText}>Add caretaker</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace(`/report/${report.id}` as never)}
                style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Verify later</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.tabBar}>
                <Pressable
                  accessibilityRole="tab"
                  onPress={() => setReviewTab('template')}
                  style={[styles.tabBtn, reviewTab === 'template' && styles.tabBtnActive]}>
                  <Text style={[styles.tabText, reviewTab === 'template' && styles.tabTextActive]}>
                    Filled template
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="tab"
                  onPress={() => setReviewTab('conversation')}
                  style={[styles.tabBtn, reviewTab === 'conversation' && styles.tabBtnActive]}>
                  <Text style={[styles.tabText, reviewTab === 'conversation' && styles.tabTextActive]}>
                    Full conversation
                  </Text>
                </Pressable>
              </View>

              {reviewTab === 'template' ? (
                <View style={styles.reviewList}>
                  {sections.map((sec, idx) => (
                    <View key={`${sec.heading}-${idx}`} style={styles.sectionCard}>
                      <Text style={styles.sectionHeading}>{sec.heading}</Text>
                      {sec.points && sec.points.length > 0 ? (
                        sec.points.map((pt, pIdx) => (
                          <Text key={`${pt.segment_id}-${pIdx}`} style={styles.pointLine}>
                            • {pt.text}
                          </Text>
                        ))
                      ) : sec.discussed && sec.text ? (
                        <Text style={styles.pointLine}>{sec.text}</Text>
                      ) : (
                        <Text style={styles.mutedItalic}>Not discussed in this session</Text>
                      )}
                    </View>
                  ))}

                  {queries.length > 0 ? (
                    <View style={styles.sectionCard}>
                      <Text style={styles.sectionHeading}>Queries from caretaker</Text>
                      {queries.map((q, idx) => (
                        <View key={`q-${idx}`} style={styles.queryBox}>
                          <Text style={styles.qaText}>Q: {q.question}</Text>
                          <Text style={styles.qaText}>
                            A: {q.unanswered ? 'No answer recorded' : q.answer}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {report.content?.doctor_note ? (
                    <View style={styles.sectionCard}>
                      <Text style={styles.sectionHeading}>
                        Doctor&apos;s note (typed by the doctor)
                      </Text>
                      <Text style={styles.pointLine}>{report.content.doctor_note}</Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.reviewList}>
                  {transcriptSegments.length === 0 ? (
                    <View style={styles.sectionCard}>
                      <Text style={styles.mutedItalic}>
                        Full conversation not available for this report.
                      </Text>
                    </View>
                  ) : (
                    transcriptSegments.map((seg) => (
                      <View
                        key={seg.id}
                        style={[
                          styles.bubble,
                          seg.role === 'doctor'
                            ? styles.docBubble
                            : seg.role === 'caretaker'
                              ? styles.ctBubble
                              : styles.otherBubble,
                        ]}>
                        <Text style={seg.role === 'doctor' ? styles.docMeta : styles.ctMeta}>
                          {seg.id} • {seg.label} • {formatTime(seg.start)}
                        </Text>
                        <Text style={seg.role === 'doctor' ? styles.docText : styles.ctText}>
                          {seg.text}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              )}

              {caretakersWithPin.length > 1 ? (
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionHeading}>Who is verifying?</Text>
                  <View style={styles.ctSelectorList}>
                    {caretakersWithPin.map((ct) => {
                      const active = selectedCaretakerId === ct.id;
                      return (
                        <Pressable
                          key={ct.id}
                          accessibilityRole="button"
                          onPress={() => setSelectedCaretakerId(ct.id)}
                          style={[styles.ctOption, active && styles.ctOptionActive]}>
                          <Text style={[styles.ctOptionText, active && styles.ctOptionTextActive]}>
                            {ct.name}
                            {ct.relation ? ` (${ct.relation})` : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {showDisputeBox ? (
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionHeading}>What is not right? (optional)</Text>
                  <TextInput
                    value={comment}
                    onChangeText={setComment}
                    style={styles.commentInput}
                    placeholder="Describe what needs to be corrected"
                    placeholderTextColor={COLORS.muted}
                    multiline
                    textAlignVertical="top"
                  />
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setAction('disputed');
                      setPin('');
                      setPinError('');
                      setStage('pin');
                    }}
                    style={({ pressed }) => [styles.disputeConfirmBtn, pressed && styles.pressed]}>
                    <Text style={styles.disputeConfirmText}>Continue with PIN</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.actionsStack}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setAction('verified');
                      setPin('');
                      setPinError('');
                      setStage('pin');
                    }}
                    style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                    <Text style={styles.primaryButtonText}>
                      ✅ Yes, this is what the doctor told me
                    </Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setShowDisputeBox(true)}
                    style={({ pressed }) => [styles.disputeBtn, pressed && styles.pressed]}>
                    <Text style={styles.disputeBtnText}>⚠️ Something is not right</Text>
                  </Pressable>
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>

      <Modal visible={addCtOpen} animationType="slide" transparent={false} onRequestClose={() => setAddCtOpen(false)}>
        <SafeAreaView style={styles.modalSafeArea}>
          <View style={styles.modalContent}>
            <Pressable onPress={() => setAddCtOpen(false)} style={styles.modalClose}>
              <Text style={styles.secondaryButtonText}>Cancel</Text>
            </Pressable>
            <Text style={styles.title}>Add caretaker</Text>
            {ctError ? <Text style={styles.errorText}>{ctError}</Text> : null}
            <Text style={styles.fieldLabel}>Caretaker name *</Text>
            <TextInput
              value={ctName}
              onChangeText={setCtName}
              style={styles.input}
              placeholder="Full name"
              placeholderTextColor={COLORS.muted}
            />
            <Text style={styles.fieldLabel}>Relation</Text>
            <TextInput
              value={ctRelation}
              onChangeText={setCtRelation}
              style={styles.input}
              placeholder="Son, Daughter, Wife, etc."
              placeholderTextColor={COLORS.muted}
            />
            <Text style={styles.fieldLabel}>Phone (optional)</Text>
            <TextInput
              value={ctPhone}
              onChangeText={setCtPhone}
              style={styles.input}
              placeholder="9876543210"
              placeholderTextColor={COLORS.muted}
              keyboardType="phone-pad"
            />
            <Pressable
              accessibilityRole="button"
              disabled={addingCt}
              onPress={() => void handleAddCaretaker()}
              style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>
                {addingCt ? 'Saving…' : 'Save & set PIN'}
              </Text>
            </Pressable>
          </View>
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
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 20,
    padding: 24,
    gap: 16,
    alignItems: 'center',
  },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 21, lineHeight: 29, fontWeight: '800', textAlign: 'center' },
  primaryButton: {
    width: '100%',
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  secondaryButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  errorText: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    textAlign: 'center',
    width: '100%',
  },
  successBox: { backgroundColor: COLORS.successBackground, borderRadius: 14, padding: 16, width: '100%' },
  successText: { color: COLORS.success, fontSize: 16, fontWeight: '800', textAlign: 'center', lineHeight: 23 },
  warningBox: { backgroundColor: COLORS.warningBackground, borderRadius: 14, padding: 16, width: '100%' },
  warningText: { color: COLORS.warningText, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  tabBar: { flexDirection: 'row', backgroundColor: '#EAF1F0', borderRadius: 14, padding: 4, gap: 4 },
  tabBtn: { flex: 1, minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tabBtnActive: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  tabText: { color: COLORS.muted, fontSize: 14, fontWeight: '700' },
  tabTextActive: { color: COLORS.teal, fontWeight: '800' },
  reviewList: { gap: 10 },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    gap: 8,
  },
  sectionHeading: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  pointLine: { color: COLORS.text, fontSize: 14, lineHeight: 21 },
  mutedItalic: { color: COLORS.muted, fontSize: 13, fontStyle: 'italic' },
  queryBox: { gap: 4, paddingTop: 4 },
  qaText: { color: COLORS.text, fontSize: 13, lineHeight: 19 },
  bubble: { borderRadius: 14, padding: 12, gap: 4 },
  docBubble: { backgroundColor: COLORS.teal, alignSelf: 'flex-end', maxWidth: '88%' },
  ctBubble: { backgroundColor: COLORS.caretakerBubble, alignSelf: 'flex-start', maxWidth: '88%' },
  otherBubble: { backgroundColor: COLORS.otherBubble, alignSelf: 'center', maxWidth: '84%' },
  docMeta: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '700' },
  ctMeta: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  docText: { color: '#FFFFFF', fontSize: 14, lineHeight: 20 },
  ctText: { color: COLORS.text, fontSize: 14, lineHeight: 20 },
  ctSelectorList: { gap: 8 },
  ctOption: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    justifyContent: 'center',
    backgroundColor: '#F7FAF9',
  },
  ctOptionActive: { borderColor: COLORS.teal, backgroundColor: '#EAF5F3' },
  ctOptionText: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  ctOptionTextActive: { color: COLORS.teal },
  actionsStack: { gap: 10 },
  disputeBtn: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disputeBtnText: { color: COLORS.warningText, fontSize: 15, fontWeight: '800' },
  commentInput: {
    minHeight: 96,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: COLORS.text,
    backgroundColor: '#FBFDFC',
  },
  disputeConfirmBtn: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: COLORS.warningText,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disputeConfirmText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  modalSafeArea: { flex: 1, backgroundColor: COLORS.surface },
  modalContent: { flex: 1, padding: 22, gap: 12, maxWidth: 520, width: '100%', alignSelf: 'center' },
  modalClose: { alignSelf: 'flex-end', minHeight: 48, justifyContent: 'center' },
  fieldLabel: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    color: COLORS.text,
    backgroundColor: '#FBFDFC',
  },
  pressed: { opacity: 0.78 },
});
