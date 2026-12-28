import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  cancelShare,
  doctorTitle,
  formatShareDate,
  listShareItems,
  listShares,
  reportCountLabel,
  respondToShare,
  SHARE_STATUS_LABELS,
  subscribeToShares,
  type ReportShare,
  type ShareItem,
} from '../../../lib/sharesStore';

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

export default function ShareRequestScreen() {
  const router = useRouter();
  const { shareId } = useLocalSearchParams<{ shareId: string }>();
  const resolvedShareId = Array.isArray(shareId) ? shareId[0] : shareId;

  const [share, setShare] = useState<ReportShare | null>(null);
  const [items, setItems] = useState<ShareItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const load = useCallback(async () => {
    const found = (await listShares()).find((item) => item.id === resolvedShareId) ?? null;
    const canSeeItems = found && (found.isSender || found.status === 'accepted');
    const loadedItems = canSeeItems ? await listShareItems(found.id) : [];
    return { found, loadedItems };
  }, [resolvedShareId]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const refresh = async () => {
        try {
          const { found, loadedItems } = await load();
          if (!active) return;
          setShare(found);
          setItems(loadedItems);
        } catch (error) {
          if (active) setErrorMessage(error instanceof Error ? error.message : 'Unable to load the request.');
        } finally {
          if (active) setIsLoading(false);
        }
      };
      void refresh();
      const unsubscribe = subscribeToShares(() => void refresh());
      return () => {
        active = false;
        unsubscribe();
      };
    }, [load]),
  );

  const run = async (action: () => Promise<void>) => {
    if (isBusy) return;
    setIsBusy(true);
    setErrorMessage('');
    try {
      await action();
      const { found, loadedItems } = await load();
      setShare(found);
      setItems(loadedItems);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setIsBusy(false);
    }
  };

  const confirm = (title: string, message: string, button: string, action: () => Promise<void>) => {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title} ${message}`)) void run(action);
      return;
    }
    Alert.alert(title, message, [
      { text: 'Go back', style: 'cancel' },
      { text: button, style: 'destructive', onPress: () => void run(action) },
    ]);
  };

  const isPending = share?.status === 'pending';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Share request', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
            <Text style={styles.backText}>‹  Shared reports</Text>
          </Pressable>

          {isLoading ? <ActivityIndicator color={COLORS.teal} /> : null}
          {!isLoading && !share && !errorMessage ? <Text style={styles.title}>Request not found.</Text> : null}

          {share ? (
            <>
              <Text style={styles.title}>
                {share.isSender ? 'Sent to' : 'From'} {doctorTitle(share.otherName)}
              </Text>
              <View style={styles.card}>
                <Text style={styles.mutedText}>{share.otherSpecialization} • {share.otherHospital}</Text>
                <Text style={styles.label}>REASON</Text>
                <Text style={styles.bodyText}>{share.reason}</Text>
                <Text style={styles.label}>DATE</Text>
                <Text style={styles.bodyText}>{formatShareDate(share.createdAt)}</Text>
                <Text style={styles.label}>REPORTS</Text>
                <Text style={styles.bodyText}>{reportCountLabel(share.reportCount)}</Text>
                <Text style={styles.label}>STATUS</Text>
                <Text style={styles.bodyText}>
                  {SHARE_STATUS_LABELS[share.status]}
                  {share.respondedAt ? ` on ${formatShareDate(share.respondedAt)}` : ''}
                </Text>
              </View>

              {isPending && !share.isSender ? (
                <>
                  <Text style={styles.mutedText}>You can read the reports after you accept.</Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isBusy}
                    onPress={() => void run(() => respondToShare(share.id, true))}
                    style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                    {isBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Accept</Text>}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isBusy}
                    onPress={() =>
                      confirm('Decline this request?', 'You will not be able to read these reports.', 'Decline', () =>
                        respondToShare(share.id, false),
                      )
                    }
                    style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}>
                    <Text style={styles.outlineText}>Decline</Text>
                  </Pressable>
                </>
              ) : null}

              {isPending && share.isSender ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={isBusy}
                  onPress={() =>
                    confirm('Cancel this request?', 'The doctor will not be able to accept it.', 'Cancel request', () =>
                      cancelShare(share.id),
                    )
                  }
                  style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}>
                  <Text style={styles.outlineText}>Cancel request</Text>
                </Pressable>
              ) : null}

              {items.map((item) => (
                <Pressable
                  key={item.reportId}
                  accessibilityRole="button"
                  onPress={() =>
                    router.push(
                      (share.isSender
                        ? `/report/${item.reportId}`
                        : `/shared-report/${item.reportId}?shareId=${share.id}`) as never,
                    )
                  }
                  style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
                  <Text style={styles.cardTitle}>Report #{item.reportNo} • {item.templateName}</Text>
                  <Text style={styles.mutedText}>{item.patientName} • {item.patientCode}</Text>
                </Pressable>
              ))}
            </>
          ) : null}
          {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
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
  title: { color: COLORS.text, fontSize: 24, lineHeight: 31, fontWeight: '800' },
  card: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 16, gap: 4 },
  cardTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  label: { color: COLORS.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1, marginTop: 10 },
  bodyText: { color: COLORS.text, fontSize: 15, lineHeight: 22 },
  mutedText: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  primaryButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal },
  primaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  outlineButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: COLORS.error },
  outlineText: { color: COLORS.error, fontSize: 15, fontWeight: '800' },
  errorText: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  pressed: { opacity: 0.75 },
});
