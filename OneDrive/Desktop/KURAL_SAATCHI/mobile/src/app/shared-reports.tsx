import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  doctorTitle,
  formatShareDate,
  listShares,
  reportCountLabel,
  SHARE_STATUS_LABELS,
  subscribeToShares,
  type ReportShare,
} from '../../lib/sharesStore';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
  errorBackground: '#FFF2F1',
};

export default function SharedReportsScreen() {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [showSent, setShowSent] = useState(tab === 'sent');
  const [shares, setShares] = useState<ReportShare[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const load = async () => {
        try {
          const loaded = await listShares();
          if (!active) return;
          setShares(loaded);
          setErrorMessage('');
        } catch (error) {
          if (active) setErrorMessage(error instanceof Error ? error.message : 'Unable to load requests.');
        } finally {
          if (active) setIsLoading(false);
        }
      };
      void load();
      const unsubscribe = subscribeToShares(() => void load());
      return () => {
        active = false;
        unsubscribe();
      };
    }, []),
  );

  const pendingCount = shares.filter((share) => !share.isSender && share.status === 'pending').length;
  const visibleShares = shares.filter((share) => share.isSender === showSent);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Shared reports', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <Pressable
            accessibilityRole="button"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/dashboard'))}
            style={styles.backButton}>
            <Text style={styles.backText}>‹  Back</Text>
          </Pressable>
          <Text style={styles.title}>Shared reports</Text>

          <View style={styles.toggleRow}>
            {[false, true].map((sent) => (
              <Pressable
                key={String(sent)}
                accessibilityRole="tab"
                accessibilityState={{ selected: showSent === sent }}
                onPress={() => setShowSent(sent)}
                style={[styles.toggleButton, showSent === sent && styles.toggleSelected]}>
                <Text style={[styles.toggleText, showSent === sent && styles.toggleTextSelected]}>
                  {sent ? 'Sent' : `Received${pendingCount > 0 ? ` (${pendingCount} new)` : ''}`}
                </Text>
              </Pressable>
            ))}
          </View>

          {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
          {isLoading ? <ActivityIndicator color={COLORS.teal} /> : null}
          {!isLoading && !errorMessage && visibleShares.length === 0 ? (
            <Text style={styles.mutedText}>
              {showSent
                ? 'Nothing sent yet. Open a patient folder and tap "Send reports".'
                : 'No reports received yet.'}
            </Text>
          ) : null}

          {visibleShares.map((share) => {
            const name = doctorTitle(share.otherName);
            const count = reportCountLabel(share.reportCount);
            const isNew = !share.isSender && share.status === 'pending';
            return (
              <Pressable
                key={share.id}
                accessibilityRole="button"
                onPress={() => router.push(`/share-request/${share.id}` as never)}
                style={({ pressed }) => [styles.card, isNew && styles.cardNew, pressed && styles.pressed]}>
                <Text style={styles.cardTitle}>
                  {share.isSender ? `${count} sent to ${name}` : `${name} has sent you ${count}`}
                </Text>
                <Text style={styles.mutedText}>{formatShareDate(share.createdAt)}</Text>
                <Text style={[styles.status, isNew && styles.statusNew]}>{SHARE_STATUS_LABELS[share.status]}</Text>
              </Pressable>
            );
          })}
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
  title: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  toggleRow: { flexDirection: 'row', gap: 8 },
  toggleButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface },
  toggleSelected: { borderColor: COLORS.teal, backgroundColor: COLORS.teal },
  toggleText: { color: COLORS.muted, fontSize: 15, fontWeight: '800' },
  toggleTextSelected: { color: '#FFFFFF' },
  card: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 16, gap: 4 },
  cardNew: { borderColor: COLORS.teal, borderWidth: 2 },
  cardTitle: { color: COLORS.text, fontSize: 16, lineHeight: 23, fontWeight: '800' },
  mutedText: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  status: { color: COLORS.muted, fontSize: 13, fontWeight: '800' },
  statusNew: { color: COLORS.error },
  errorText: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  pressed: { opacity: 0.75 },
});
