import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { finalizeReport, type KeywordPoint } from '../../../lib/api';
import { getCaretaker, type Caretaker } from '../../../lib/caretakersStore';
import { getPatient, type Patient } from '../../../lib/patientsStore';
import { getReport, type Report } from '../../../lib/reportsStore';
import { supabase } from '../../../lib/supabase';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
  errorBackground: '#FFF2F1',
  errorBorder: '#F2C6C2',
  verified: '#176B46',
  verifiedBackground: '#EAF8EF',
  verifiedBorder: '#BFE4CC',
  warningBackground: '#FFF9E6',
  warningBorder: '#F0D57B',
  warningText: '#7D5C00',
  chipBackground: '#EEF2F1',
  chipText: '#556B6B',
  caretakerBubble: '#EEF2F1',
  otherBubble: '#F4F6F5',
  highlightBorder: '#F0B429',
};

type ActiveTab = 'template' | 'conversation';
type DisplayMode = 'keywords' | 'full';

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function ReportScreen() {
  const router = useRouter();
  const { reportId } = useLocalSearchParams<{ reportId: string }>();
  const resolvedReportId = Array.isArray(reportId) ? reportId[0] : reportId;

  const [report, setReport] = useState<Report | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [verifiedByCaretaker, setVerifiedByCaretaker] = useState<Caretaker | null>(null);
  const [disputeComment, setDisputeComment] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState('');

  const [activeTab, setActiveTab] = useState<ActiveTab>('template');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('keywords');
  const [expandedPoints, setExpandedPoints] = useState<Record<string, boolean>>({});
  const [highlightedSegmentId, setHighlightedSegmentId] = useState<string | null>(null);

  const scrollViewRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const conversationOffsetY = useRef(0);
  const segmentOffsets = useRef<Record<string, number>>({});

  const load = useCallback(async () => {
    if (!resolvedReportId) {
      setReport(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage('');
    setFinalizeError('');
    try {
      const loaded = await getReport(resolvedReportId);
      setReport(loaded);
      if (loaded?.patientId) {
        const loadedPatient = await getPatient(loaded.patientId).catch(() => null);
        setPatient(loadedPatient);
      } else {
        setPatient(null);
      }
      if (loaded?.verifiedBy) {
        const ct = await getCaretaker(loaded.verifiedBy).catch(() => null);
        setVerifiedByCaretaker(ct);
      } else {
        setVerifiedByCaretaker(null);
      }
      if (loaded?.disputed && loaded.status !== 'verified') {
        const { data: verRows } = await supabase
          .from('report_verifications')
          .select('comment')
          .eq('report_id', loaded.id)
          .eq('action', 'disputed')
          .order('created_at', { ascending: false })
          .limit(1);
        setDisputeComment((verRows?.[0]?.comment as string | null | undefined) ?? null);
      } else {
        setDisputeComment(null);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to load report.');
    } finally {
      setIsLoading(false);
    }
  }, [resolvedReportId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Scroll to highlighted line after switching to Full conversation tab.
  useEffect(() => {
    if (activeTab !== 'conversation' || !highlightedSegmentId) return;
    const timer = setTimeout(() => {
      const segY = segmentOffsets.current[highlightedSegmentId];
      if (typeof segY === 'number') {
        scrollViewRef.current?.scrollTo({
          y: Math.max(0, conversationOffsetY.current + segY - 40),
          animated: true,
        });
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [activeTab, highlightedSegmentId]);

  const handleFinalize = async () => {
    if (!report || isFinalizing) return;
    setIsFinalizing(true);
    setFinalizeError('');
    try {
      await finalizeReport(report.id, report.contentSha256);
      router.push(`/report/${report.id}/verify` as never);
    } catch (error) {
      setFinalizeError(error instanceof Error ? error.message : 'Could not finalise the report.');
    } finally {
      setIsFinalizing(false);
    }
  };

  const confirmFinalize = () => {
    const message = 'You cannot edit this report after it is finalised.';
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Finalise this report? ${message}`)) {
        void handleFinalize();
      }
      return;
    }
    Alert.alert('Finalise this report?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Finalise', onPress: () => void handleFinalize() },
    ]);
  };

  const togglePoint = (key: string) => {
    setExpandedPoints((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const jumpToSegment = (segmentId: string) => {
    setHighlightedSegmentId(segmentId);
    setActiveTab('conversation');
  };

  const renderKeywordPoints = (points: KeywordPoint[], keyPrefix: string) => {
    if (displayMode === 'full') {
      return (
        <View style={styles.fullSentencesList}>
          {points.map((pt, idx) => (
            <View key={`${keyPrefix}-full-${pt.segment_id}-${idx}`} style={styles.fullSentenceRow}>
              <Text style={styles.sectionText}>{pt.full_text}</Text>
              <View style={styles.chipsRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Jump to ${pt.segment_id}`}
                  onPress={() => jumpToSegment(pt.segment_id)}
                  style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
                  <Text style={styles.chipText}>{pt.segment_id}</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      );
    }

    return (
      <View style={styles.pointsList}>
        {points.map((pt, idx) => {
          const pointKey = `${keyPrefix}-${pt.segment_id}-${idx}`;
          const isExpanded = Boolean(expandedPoints[pointKey]);
          return (
            <View key={pointKey} style={styles.pointBlock}>
              <View style={styles.pointRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isExpanded }}
                  onPress={() => togglePoint(pointKey)}
                  style={({ pressed }) => [styles.pointTouchable, pressed && styles.pressed]}>
                  <Text style={styles.bullet}>{'\u2022'}</Text>
                  <Text style={styles.pointText}>{pt.text}</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Jump to ${pt.segment_id} in full conversation`}
                  onPress={() => jumpToSegment(pt.segment_id)}
                  style={({ pressed }) => [styles.chip, styles.chipTapTarget, pressed && styles.pressed]}>
                  <Text style={styles.chipText}>{pt.segment_id}</Text>
                </Pressable>
              </View>

              {isExpanded ? (
                <View style={styles.expandedSentenceBox}>
                  <Text style={styles.expandedSentenceText}>
                    <Text style={styles.expandedLabel}>Full sentence: </Text>
                    {pt.full_text}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  };

  const isVerified = report?.status === 'verified';
  const isDraft = Boolean(report) && !isVerified && !report?.finalizedAt;
  const sections = report?.content?.sections ?? [];
  const queries = report?.content?.queries ?? [];
  const templateName = report?.content?.template?.name ?? 'Report';
  const transcriptSegments = report?.transcript?.segments ?? null;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Report', headerShown: false }} />
      {isLoading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.teal} />
          <Text style={styles.loadingText}>Loading report...</Text>
        </View>
      ) : !report ? (
        <View style={styles.centerState}>
          <Text style={styles.emptyTitle}>
            {errorMessage ? 'Could not load report.' : 'Report not found.'}
          </Text>
          {errorMessage ? <Text style={styles.emptyText}>{errorMessage}</Text> : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.back()}
            style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Go back</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView ref={scrollViewRef} contentContainerStyle={styles.scrollContent}>
          <View style={styles.content}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.back()}
              style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
              <Text style={styles.backText}>{'\u2190'} Back</Text>
            </Pressable>

            <View
              style={[
                styles.statusBanner,
                isVerified
                  ? styles.verifiedBanner
                  : isDraft
                    ? styles.draftBanner
                    : styles.unverifiedBanner,
              ]}>
              <Text
                style={[
                  styles.statusBannerTitle,
                  isVerified
                    ? styles.verifiedText
                    : isDraft
                      ? styles.draftText
                      : styles.unverifiedText,
                ]}>
                {isVerified
                  ? `🟢 VERIFIED${
                      verifiedByCaretaker
                        ? ` by ${verifiedByCaretaker.name}${
                            verifiedByCaretaker.relation
                              ? ` (${verifiedByCaretaker.relation})`
                              : ''
                          }`
                        : ''
                    }${report.verifiedAt ? ` on ${formatDate(report.verifiedAt)}` : ''}`
                  : isDraft
                    ? '📝 DRAFT'
                    : '🔴 UNVERIFIED'}
              </Text>
              <Text
                style={[
                  styles.statusBannerSubtitle,
                  isVerified
                    ? styles.verifiedText
                    : isDraft
                      ? styles.draftText
                      : styles.unverifiedText,
                ]}>
                {isVerified
                  ? 'This report is locked.'
                  : isDraft
                    ? 'Check and edit this report before sending it to the caretaker.'
                    : 'Finalised. Caretaker verification pending'}
              </Text>
            </View>

            {!isVerified && report.disputed ? (
              <View style={styles.disputedBanner}>
                <Text style={styles.disputedBannerTitle}>⚠️ Caretaker reported a problem</Text>
                {disputeComment ? (
                  <Text style={styles.disputedBannerComment}>{disputeComment}</Text>
                ) : null}
              </View>
            ) : null}

            {isDraft ? (
              <View style={styles.draftActions}>
                {finalizeError ? <Text style={styles.finalizeError}>{finalizeError}</Text> : null}
                {transcriptSegments && transcriptSegments.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={isFinalizing}
                    onPress={() => router.push(`/report/${report.id}/edit` as never)}
                    style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}>
                    <Text style={styles.editBtnText}>Edit report</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={isFinalizing}
                  onPress={confirmFinalize}
                  style={({ pressed }) => [styles.verifyActionBtn, pressed && styles.pressed]}>
                  {isFinalizing ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.verifyActionBtnText}>Finalise & send to caretaker</Text>
                  )}
                </Pressable>
              </View>
            ) : !isVerified ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(`/report/${report.id}/verify` as never)}
                style={({ pressed }) => [styles.verifyActionBtn, pressed && styles.pressed]}>
                <Text style={styles.verifyActionBtnText}>Caretaker verification</Text>
              </Pressable>
            ) : null}

            {/* Primary Tabs: Filled template | Full conversation */}
            <View style={styles.tabBar}>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'template' }}
                onPress={() => setActiveTab('template')}
                style={[styles.tabButton, activeTab === 'template' && styles.tabButtonActive]}>
                <Text
                  style={[
                    styles.tabButtonText,
                    activeTab === 'template' && styles.tabButtonTextActive,
                  ]}>
                  Filled template
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'conversation' }}
                onPress={() => setActiveTab('conversation')}
                style={[
                  styles.tabButton,
                  activeTab === 'conversation' && styles.tabButtonActive,
                ]}>
                <Text
                  style={[
                    styles.tabButtonText,
                    activeTab === 'conversation' && styles.tabButtonTextActive,
                  ]}>
                  Full conversation
                </Text>
              </Pressable>
            </View>

            <View style={styles.headerCard}>
              <Text style={styles.eyebrow}>REPORT #{report.reportNo}</Text>
              <Text style={styles.title}>{templateName}</Text>
              <Text style={styles.metaText}>{formatDate(report.createdAt)}</Text>
              {patient ? (
                <Text style={styles.patientText}>
                  {patient.name} • {patient.patientCode}
                </Text>
              ) : null}
            </View>

            {activeTab === 'template' ? (
              <>
                {/* Toggle: Keywords | Full sentences */}
                <View style={styles.modeToggleWrap}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: displayMode === 'keywords' }}
                    onPress={() => setDisplayMode('keywords')}
                    style={[
                      styles.modeToggleButton,
                      displayMode === 'keywords' && styles.modeToggleActive,
                    ]}>
                    <Text
                      style={[
                        styles.modeToggleText,
                        displayMode === 'keywords' && styles.modeToggleTextActive,
                      ]}>
                      Keywords
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: displayMode === 'full' }}
                    onPress={() => setDisplayMode('full')}
                    style={[
                      styles.modeToggleButton,
                      displayMode === 'full' && styles.modeToggleActive,
                    ]}>
                    <Text
                      style={[
                        styles.modeToggleText,
                        displayMode === 'full' && styles.modeToggleTextActive,
                      ]}>
                      Full sentences
                    </Text>
                  </Pressable>
                </View>

                {sections.map((section, idx) => {
                  const hasPoints = Array.isArray(section.points) && section.points.length > 0;
                  return (
                    <View key={`${section.heading}-${idx}`} style={styles.sectionCard}>
                      <Text style={styles.sectionHeading}>{section.heading}</Text>

                      {hasPoints ? (
                        <>
                          {renderKeywordPoints(section.points!, `sec-${idx}`)}
                          {section.speakers.length > 0 ? (
                            <View style={styles.chipsRow}>
                              {section.speakers.map((speaker) => (
                                <View key={speaker} style={styles.speakerChip}>
                                  <Text style={styles.speakerChipText}>{speaker}</Text>
                                </View>
                              ))}
                            </View>
                          ) : null}
                        </>
                      ) : section.discussed && section.text ? (
                        <>
                          <Text style={styles.sectionText}>{section.text}</Text>
                          <View style={styles.chipsRow}>
                            {section.segment_ids.map((sid) => (
                              <Pressable
                                key={sid}
                                accessibilityRole="button"
                                onPress={() => jumpToSegment(sid)}
                                style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
                                <Text style={styles.chipText}>{sid}</Text>
                              </Pressable>
                            ))}
                            {section.speakers.map((speaker) => (
                              <View key={speaker} style={styles.speakerChip}>
                                <Text style={styles.speakerChipText}>{speaker}</Text>
                              </View>
                            ))}
                          </View>
                        </>
                      ) : (
                        <Text style={styles.notDiscussedText}>Not discussed in this session</Text>
                      )}
                    </View>
                  );
                })}

                <View style={styles.sectionCard}>
                  <Text style={styles.sectionHeading}>Queries from caretaker</Text>
                  {queries.length === 0 ? (
                    <Text style={styles.notDiscussedText}>No caretaker queries recorded.</Text>
                  ) : (
                    <View style={styles.queriesList}>
                      {queries.map((item, idx) => {
                        const hasAnswerPoints =
                          Array.isArray(item.answer_points) && item.answer_points.length > 0;
                        return (
                          <View key={`q-${idx}`} style={styles.queryCard}>
                            <View style={styles.qaBlock}>
                              <Text style={styles.qaLabel}>
                                Q{item.asked_by.length ? ` • ${item.asked_by.join(', ')}` : ''}
                              </Text>
                              <Text style={styles.qaText}>{item.question}</Text>
                              {item.q_ids.length > 0 ? (
                                <View style={styles.chipsRow}>
                                  {item.q_ids.map((qid) => (
                                    <Pressable
                                      key={qid}
                                      accessibilityRole="button"
                                      onPress={() => jumpToSegment(qid)}
                                      style={({ pressed }) => [
                                        styles.chip,
                                        pressed && styles.pressed,
                                      ]}>
                                      <Text style={styles.chipText}>{qid}</Text>
                                    </Pressable>
                                  ))}
                                </View>
                              ) : null}
                            </View>

                            <View style={styles.qaDivider} />

                            {item.unanswered || (!hasAnswerPoints && !item.answer) ? (
                              <View style={styles.unansweredBox}>
                                <Text style={styles.unansweredText}>⚠️ No answer recorded</Text>
                              </View>
                            ) : hasAnswerPoints ? (
                              <View style={styles.qaBlock}>
                                <Text style={styles.qaLabelAnswer}>
                                  A
                                  {item.answered_by.length
                                    ? ` • ${item.answered_by.join(', ')}`
                                    : ''}
                                </Text>
                                {renderKeywordPoints(item.answer_points!, `ans-${idx}`)}
                              </View>
                            ) : (
                              <View style={styles.qaBlock}>
                                <Text style={styles.qaLabelAnswer}>
                                  A
                                  {item.answered_by.length
                                    ? ` • ${item.answered_by.join(', ')}`
                                    : ''}
                                </Text>
                                <Text style={styles.qaText}>{item.answer}</Text>
                              </View>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>

                {report.content?.doctor_note ? (
                  <View style={styles.sectionCard}>
                    <Text style={styles.sectionHeading}>
                      Doctor&apos;s note (typed by the doctor)
                    </Text>
                    <Text style={styles.sectionText}>{report.content.doctor_note}</Text>
                  </View>
                ) : null}

                <View style={styles.footerNote}>
                  <Text style={styles.footerNoteText}>
                    Keywords use only the doctor&apos;s own words, in the order spoken. Tap any point to see the full sentence.
                  </Text>
                </View>
              </>
            ) : (
              <View
                onLayout={(event) => {
                  conversationOffsetY.current = event.nativeEvent.layout.y;
                }}
                style={styles.conversationContainer}>
                <View style={styles.footerNote}>
                  <Text style={styles.footerNoteText}>
                    Exact conversation, saved with this report. The audio has been deleted.
                  </Text>
                </View>

                {!transcriptSegments || transcriptSegments.length === 0 ? (
                  <View style={styles.sectionCard}>
                    <Text style={styles.notDiscussedText}>
                      Full conversation not available for this report.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.chatList}>
                    {transcriptSegments.map((seg) => {
                      const isHighlighted = highlightedSegmentId === seg.id;
                      const onSegLayout = (y: number) => {
                        segmentOffsets.current[seg.id] = y;
                      };

                      if (seg.role === 'doctor') {
                        return (
                          <View
                            key={seg.id}
                            onLayout={(e) => onSegLayout(e.nativeEvent.layout.y)}
                            style={[styles.bubbleRow, styles.rowRight]}>
                            <View
                              style={[
                                styles.doctorBubble,
                                isHighlighted && styles.highlightedBubble,
                              ]}>
                              <View style={styles.metaRow}>
                                <Text style={styles.metaIdLight}>{seg.id}</Text>
                                <Text style={styles.metaLabelLight}>{seg.label}</Text>
                                <Text style={styles.metaTimeLight}>{formatTime(seg.start)}</Text>
                              </View>
                              <Text style={styles.doctorText}>{seg.text}</Text>
                            </View>
                          </View>
                        );
                      }

                      if (seg.role === 'caretaker') {
                        return (
                          <View
                            key={seg.id}
                            onLayout={(e) => onSegLayout(e.nativeEvent.layout.y)}
                            style={[styles.bubbleRow, styles.rowLeft]}>
                            <View
                              style={[
                                styles.caretakerBubble,
                                isHighlighted && styles.highlightedBubble,
                              ]}>
                              <View style={styles.metaRow}>
                                <Text style={styles.metaId}>{seg.id}</Text>
                                <Text style={styles.metaLabel}>{seg.label}</Text>
                                <Text style={styles.metaTime}>{formatTime(seg.start)}</Text>
                              </View>
                              <Text style={styles.caretakerText}>{seg.text}</Text>
                            </View>
                          </View>
                        );
                      }

                      return (
                        <View
                          key={seg.id}
                          onLayout={(e) => onSegLayout(e.nativeEvent.layout.y)}
                          style={[styles.bubbleRow, styles.rowCenter]}>
                          <View
                            style={[
                              styles.otherBubble,
                              isHighlighted && styles.highlightedBubble,
                            ]}>
                            <View style={styles.metaRow}>
                              <Text style={styles.metaId}>{seg.id}</Text>
                              <Text style={styles.metaOtherLabel}>{seg.label}</Text>
                              <Text style={styles.metaTime}>{formatTime(seg.start)}</Text>
                            </View>
                            <Text style={styles.otherText}>{seg.text}</Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            )}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 40 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 14 },
  backButton: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  statusBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 2,
  },
  unverifiedBanner: {
    backgroundColor: COLORS.errorBackground,
    borderColor: COLORS.errorBorder,
  },
  verifiedBanner: {
    backgroundColor: COLORS.verifiedBackground,
    borderColor: COLORS.verifiedBorder,
  },
  statusBannerTitle: { fontSize: 14, fontWeight: '800', letterSpacing: 0.5 },
  statusBannerSubtitle: { fontSize: 13, fontWeight: '600' },
  draftBanner: {
    backgroundColor: COLORS.warningBackground,
    borderColor: COLORS.warningBorder,
  },
  draftText: { color: COLORS.warningText },
  draftActions: { gap: 10 },
  editBtn: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtnText: { color: COLORS.teal, fontSize: 15, fontWeight: '800' },
  finalizeError: { color: COLORS.error, fontSize: 14, lineHeight: 20 },
  unverifiedText: { color: COLORS.error },
  verifiedText: { color: COLORS.verified },
  disputedBanner: {
    backgroundColor: COLORS.warningBackground,
    borderColor: COLORS.warningBorder,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  disputedBannerTitle: { color: COLORS.warningText, fontSize: 14, fontWeight: '800' },
  disputedBannerComment: { color: COLORS.text, fontSize: 13, lineHeight: 19 },
  verifyActionBtn: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifyActionBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#EAF1F0',
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  tabButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  tabButtonActive: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tabButtonText: { color: COLORS.muted, fontSize: 14, fontWeight: '700' },
  tabButtonTextActive: { color: COLORS.teal, fontWeight: '800' },
  modeToggleWrap: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  modeToggleButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeToggleActive: {
    backgroundColor: COLORS.teal,
  },
  modeToggleText: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  modeToggleTextActive: { color: '#FFFFFF', fontWeight: '800' },
  headerCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 18,
    gap: 4,
  },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '800' },
  metaText: { color: COLORS.muted, fontSize: 13, marginTop: 2 },
  patientText: { color: COLORS.text, fontSize: 14, fontWeight: '700', marginTop: 4 },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  sectionHeading: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  sectionText: { color: COLORS.text, fontSize: 15, lineHeight: 23 },
  notDiscussedText: { color: COLORS.muted, fontSize: 14, fontStyle: 'italic' },
  pointsList: { gap: 10 },
  pointBlock: { gap: 6 },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  pointTouchable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    minHeight: 40,
    paddingVertical: 4,
  },
  bullet: { color: COLORS.teal, fontSize: 18, lineHeight: 22, fontWeight: '800' },
  pointText: { flex: 1, color: COLORS.text, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  expandedSentenceBox: {
    marginLeft: 18,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.border,
    paddingLeft: 10,
    paddingVertical: 2,
  },
  expandedSentenceText: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 20,
    fontStyle: 'italic',
  },
  expandedLabel: { fontWeight: '700', fontStyle: 'normal', color: COLORS.chipText },
  fullSentencesList: { gap: 10 },
  fullSentenceRow: { gap: 6 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  chip: {
    backgroundColor: COLORS.chipBackground,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipTapTarget: {
    minWidth: 44,
    minHeight: 32,
  },
  chipText: { color: COLORS.chipText, fontSize: 11, fontWeight: '700' },
  speakerChip: {
    backgroundColor: '#EAF5F3',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  speakerChipText: { color: COLORS.teal, fontSize: 11, fontWeight: '700' },
  queriesList: { gap: 10 },
  queryCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F9FBFA',
    padding: 12,
    gap: 10,
  },
  qaBlock: { gap: 6 },
  qaLabel: { color: COLORS.muted, fontSize: 12, fontWeight: '800' },
  qaLabelAnswer: { color: COLORS.teal, fontSize: 12, fontWeight: '800' },
  qaText: { color: COLORS.text, fontSize: 14, lineHeight: 21 },
  qaDivider: { height: 1, backgroundColor: COLORS.border },
  unansweredBox: {
    backgroundColor: COLORS.warningBackground,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  unansweredText: { color: COLORS.warningText, fontSize: 13, fontWeight: '700' },
  footerNote: {
    borderRadius: 14,
    backgroundColor: '#EAF5F3',
    padding: 14,
    marginTop: 4,
  },
  footerNoteText: { color: COLORS.text, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  conversationContainer: { gap: 14 },
  chatList: { gap: 12 },
  bubbleRow: { width: '100%', flexDirection: 'row' },
  rowRight: { justifyContent: 'flex-end' },
  rowLeft: { justifyContent: 'flex-start' },
  rowCenter: { justifyContent: 'center' },
  doctorBubble: {
    maxWidth: '86%',
    backgroundColor: COLORS.teal,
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
  highlightedBubble: {
    borderWidth: 3,
    borderColor: COLORS.highlightBorder,
    opacity: 1,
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
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  loadingText: { color: COLORS.muted, fontSize: 14 },
  emptyTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: COLORS.muted, fontSize: 14, textAlign: 'center' },
  primaryButton: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.78 },
});
