import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/contexts/auth-context';
import { getPatient, type Patient } from '../../../lib/patientsStore';
import { listReports, type ReportSummary } from '../../../lib/reportsStore';
import {
  doctorTitle,
  findDoctor,
  formatShareDate,
  reportCountLabel,
  sendReports,
  type DoctorMatch,
} from '../../../lib/sharesStore';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  selected: '#EAF5F3',
  error: '#A93232',
  errorBackground: '#FFF2F1',
};

const CONSENT_TEXT =
  "I confirm I have a valid clinical reason and, where required, the patient's/caretaker's consent to share these reports.";

export default function SendReportsScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { patientId } = useLocalSearchParams<{ patientId: string }>();
  const resolvedPatientId = Array.isArray(patientId) ? patientId[0] : patientId;

  // One key per screen, so a retry after a lost connection cannot send twice.
  const [requestKey] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [username, setUsername] = useState('');
  const [recipient, setRecipient] = useState<DoctorMatch | null>(null);
  const [lookupMessage, setLookupMessage] = useState('');
  const [reason, setReason] = useState('');
  const [consent, setConsent] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (!resolvedPatientId) return;
        const [loadedPatient, loadedReports] = await Promise.all([
          getPatient(resolvedPatientId),
          listReports(resolvedPatientId),
        ]);
        if (!active) return;
        setPatient(loadedPatient);
        setReports(loadedReports);
      } catch (error) {
        if (active) setErrorMessage(error instanceof Error ? error.message : 'Unable to load reports.');
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [resolvedPatientId]);

  const verifiedReports = reports.filter((report) => report.status === 'verified');
  const hiddenCount = reports.length - verifiedReports.length;
  const isReady = selectedIds.length > 0 && recipient && reason.trim().length >= 3 && consent;

  const toggleReport = (id: string) =>
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );

  const handleFind = async () => {
    if (!username.trim() || isSearching) return;
    setIsSearching(true);
    setRecipient(null);
    setLookupMessage('');
    try {
      const match = await findDoctor(username);
      if (!match) setLookupMessage('No doctor found');
      else if (match.id === session?.user.id) setLookupMessage('You cannot send reports to yourself.');
      else setRecipient(match);
    } catch (error) {
      setLookupMessage(error instanceof Error ? error.message : 'Could not search. Please try again.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSend = async () => {
    if (!isReady || isSending) return;
    setIsSending(true);
    setErrorMessage('');
    try {
      await sendReports({ requestKey, recipientId: recipient.id, reportIds: selectedIds, reason, consent });
      router.replace('/shared-reports?tab=sent' as never);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not send the reports.');
      setIsSending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <Stack.Screen options={{ title: 'Send reports', headerShown: false }} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
              <Text style={styles.linkText}>‹  Patient folder</Text>
            </Pressable>
            <Text style={styles.title}>Send reports</Text>
            {patient ? <Text style={styles.mutedText}>{patient.name} • {patient.patientCode}</Text> : null}

            {isLoading ? (
              <ActivityIndicator color={COLORS.teal} />
            ) : (
              <>
                <Text style={styles.heading}>1. Choose reports</Text>
                {verifiedReports.length === 0 ? (
                  <Text style={styles.mutedText}>This patient has no verified reports to send.</Text>
                ) : null}
                {verifiedReports.map((report) => {
                  const checked = selectedIds.includes(report.id);
                  return (
                    <Pressable
                      key={report.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      disabled={isSending}
                      onPress={() => toggleReport(report.id)}
                      style={[styles.optionCard, checked && styles.optionSelected]}>
                      <Text style={styles.checkbox}>{checked ? '☑' : '☐'}</Text>
                      <View style={styles.flex}>
                        <Text style={styles.cardTitle}>Report #{report.reportNo} • {report.templateName}</Text>
                        <Text style={styles.mutedText}>{formatShareDate(report.createdAt)}</Text>
                      </View>
                    </Pressable>
                  );
                })}
                {hiddenCount > 0 ? (
                  <Text style={styles.mutedText}>
                    {reportCountLabel(hiddenCount)} not shown, because only verified reports can be sent.
                  </Text>
                ) : null}

                <Text style={styles.heading}>2. Find the doctor</Text>
                <View style={styles.searchRow}>
                  <TextInput
                    accessibilityLabel="Doctor's username"
                    value={username}
                    onChangeText={(value) => {
                      setUsername(value);
                      setRecipient(null);
                      setLookupMessage('');
                    }}
                    onSubmitEditing={() => void handleFind()}
                    editable={!isSearching && !isSending}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="Exact username"
                    placeholderTextColor={COLORS.muted}
                    style={[styles.input, styles.flex]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSearching || isSending}
                    onPress={() => void handleFind()}
                    style={({ pressed }) => [styles.findButton, pressed && styles.pressed]}>
                    {isSearching ? <ActivityIndicator color={COLORS.teal} /> : <Text style={styles.linkText}>Find</Text>}
                  </Pressable>
                </View>
                {lookupMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{lookupMessage}</Text> : null}
                {recipient ? (
                  <View style={[styles.optionCard, styles.optionSelected]}>
                    <View style={styles.flex}>
                      <Text style={styles.cardTitle}>{doctorTitle(recipient.fullName)}</Text>
                      <Text style={styles.mutedText}>{recipient.specialization}</Text>
                      <Text style={styles.mutedText}>{recipient.hospital}</Text>
                      <Text style={styles.checkText}>Check that this is the right person.</Text>
                    </View>
                  </View>
                ) : null}

                <Text style={styles.heading}>3. Reason for sharing</Text>
                <TextInput
                  accessibilityLabel="Reason for sharing"
                  value={reason}
                  onChangeText={setReason}
                  editable={!isSending}
                  maxLength={300}
                  multiline
                  textAlignVertical="top"
                  placeholder="e.g. Second opinion before surgery"
                  placeholderTextColor={COLORS.muted}
                  style={[styles.input, styles.reasonInput]}
                />

                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: consent }}
                  disabled={isSending}
                  onPress={() => setConsent((value) => !value)}
                  style={[styles.optionCard, consent && styles.optionSelected]}>
                  <Text style={styles.checkbox}>{consent ? '☑' : '☐'}</Text>
                  <Text style={[styles.consentText, styles.flex]}>{CONSENT_TEXT}</Text>
                </Pressable>

                <Text style={styles.mutedText}>
                  You can cancel until the doctor accepts. After that, access cannot be withdrawn.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={!isReady || isSending}
                  onPress={() => void handleSend()}
                  style={({ pressed }) => [
                    styles.sendButton,
                    (!isReady || isSending) && styles.disabled,
                    pressed && styles.pressed,
                  ]}>
                  {isSending ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.sendText}>
                      {selectedIds.length > 0 ? `Send ${reportCountLabel(selectedIds.length)}` : 'Send'}
                    </Text>
                  )}
                </Pressable>
              </>
            )}
            {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 40 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 10 },
  backButton: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  linkText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  title: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  heading: { color: COLORS.text, fontSize: 17, fontWeight: '800', marginTop: 10 },
  mutedText: { color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  optionCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 14 },
  optionSelected: { borderColor: COLORS.teal, backgroundColor: COLORS.selected },
  checkbox: { color: COLORS.teal, fontSize: 24 },
  cardTitle: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  checkText: { color: COLORS.teal, fontSize: 13, fontWeight: '700', marginTop: 6 },
  consentText: { color: COLORS.text, fontSize: 14, lineHeight: 21 },
  searchRow: { flexDirection: 'row', gap: 8 },
  input: { minHeight: 50, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, color: COLORS.text, fontSize: 15, backgroundColor: COLORS.surface },
  reasonInput: { minHeight: 80, paddingTop: 12 },
  findButton: { minWidth: 76, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.teal, borderRadius: 12 },
  sendButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal },
  sendText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  errorText: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
});
