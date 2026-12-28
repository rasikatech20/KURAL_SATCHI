import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { KeywordPoint } from '../../../lib/api';
import { doctorTitle, formatShareDate, openSharedReport, type SharedReport } from '../../../lib/sharesStore';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  bannerBackground: '#EAF5F3',
};

function Points({ points }: { points: KeywordPoint[] }) {
  return points.map((point, index) => (
    <View key={`${point.segment_id}-${index}`} style={styles.point}>
      <Text style={styles.bodyText}>• {point.text}</Text>
      {point.full_text !== point.text ? (
        <Text style={styles.fullText}>Full sentence: {point.full_text}</Text>
      ) : null}
    </View>
  ));
}

export default function SharedReportScreen() {
  const router = useRouter();
  const { reportId, shareId } = useLocalSearchParams<{ reportId: string; shareId: string }>();
  const [report, setReport] = useState<SharedReport | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    openSharedReport(shareId, reportId)
      .then((loaded) => {
        if (active) setReport(loaded);
      })
      .catch((error: Error) => {
        if (active) setErrorMessage(error.message);
      });
    return () => {
      active = false;
    };
  }, [reportId, shareId]);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Shared report', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
            <Text style={styles.backText}>‹  Back</Text>
          </Pressable>
          {errorMessage ? <Text accessibilityRole="alert" style={styles.heading}>{errorMessage}</Text> : null}
          {!report && !errorMessage ? <ActivityIndicator color={COLORS.teal} /> : null}

          {report ? (
            <>
              <View style={styles.banner}>
                <Text style={styles.bannerText}>
                  Shared by {doctorTitle(report.senderName)} on {formatShareDate(report.sharedAt)} – read only
                </Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.eyebrow}>REPORT #{report.reportNo}</Text>
                <Text style={styles.title}>{report.content.template?.name ?? 'Report'}</Text>
                <Text style={styles.bodyText}>{report.patientName} • {report.patientCode}</Text>
                <Text style={styles.mutedText}>Created {formatShareDate(report.createdAt)}</Text>
                {report.verifiedAt ? (
                  <Text style={styles.mutedText}>Verified by the caretaker on {formatShareDate(report.verifiedAt)}</Text>
                ) : null}
              </View>

              {(report.content.sections ?? []).map((section, index) => (
                <View key={`${section.heading}-${index}`} style={styles.card}>
                  <Text style={styles.heading}>{section.heading}</Text>
                  {section.points?.length ? (
                    <Points points={section.points} />
                  ) : section.discussed && section.text ? (
                    <Text style={styles.bodyText}>{section.text}</Text>
                  ) : (
                    <Text style={styles.mutedText}>Not discussed in this session</Text>
                  )}
                </View>
              ))}

              <View style={styles.card}>
                <Text style={styles.heading}>Queries from caretaker</Text>
                {(report.content.queries ?? []).length === 0 ? (
                  <Text style={styles.mutedText}>No caretaker queries recorded.</Text>
                ) : null}
                {(report.content.queries ?? []).map((query, index) => (
                  <View key={`q-${index}`} style={styles.query}>
                    <Text style={styles.question}>Q. {query.question}</Text>
                    {query.answer_points?.length ? (
                      <Points points={query.answer_points} />
                    ) : (
                      <Text style={styles.bodyText}>
                        {!query.unanswered && query.answer ? `A. ${query.answer}` : '⚠️ No answer recorded'}
                      </Text>
                    )}
                  </View>
                ))}
              </View>

              {report.content.doctor_note ? (
                <View style={styles.card}>
                  <Text style={styles.heading}>Doctor&apos;s note (typed by the doctor)</Text>
                  <Text style={styles.bodyText}>{report.content.doctor_note}</Text>
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 40 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 12 },
  backButton: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  banner: { backgroundColor: COLORS.bannerBackground, borderWidth: 1, borderColor: COLORS.teal, borderRadius: 14, padding: 14 },
  bannerText: { color: COLORS.teal, fontSize: 14, lineHeight: 20, fontWeight: '800' },
  card: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, padding: 16, gap: 8 },
  eyebrow: { color: COLORS.teal, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  title: { color: COLORS.text, fontSize: 22, fontWeight: '800' },
  heading: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  bodyText: { color: COLORS.text, fontSize: 15, lineHeight: 23 },
  mutedText: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  point: { gap: 2 },
  fullText: { color: COLORS.muted, fontSize: 13, lineHeight: 19, paddingLeft: 12 },
  query: { gap: 6, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10 },
  question: { color: COLORS.text, fontSize: 15, lineHeight: 22, fontWeight: '700' },
});
