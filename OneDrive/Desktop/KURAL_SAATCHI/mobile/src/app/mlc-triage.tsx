import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  formatMlcTime,
  MLC_CASE_TYPES,
  MLC_CONDITIONS,
  openMlcCase,
  type MlcCase,
  type MlcCaseType,
  type MlcCondition,
} from '../../lib/mlcStore';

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

export default function MlcTriageScreen() {
  const router = useRouter();
  // One key per screen, so a retry after a lost connection cannot open two cases.
  const [requestKey] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const [caseType, setCaseType] = useState<MlcCaseType | null>(null);
  const [condition, setCondition] = useState<MlcCondition | null>(null);
  const [emergencyConsent, setEmergencyConsent] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [opened, setOpened] = useState<MlcCase | null>(null);

  const isReady = Boolean(caseType && condition);

  const handleOpen = async () => {
    if (!caseType || !condition || isSaving) return;
    setIsSaving(true);
    setErrorMessage('');
    try {
      setOpened(
        await openMlcCase({
          requestKey,
          caseType,
          condition,
          emergencyConsent: condition === 'critical' && emergencyConsent,
        }),
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not open the MLC.');
    } finally {
      setIsSaving(false);
    }
  };

  const renderOption = (label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      disabled={isSaving}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        selected && styles.optionSelected,
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <Stack.Screen options={{ title: 'Emergency MLC', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {opened ? (
          <View style={styles.content}>
            <View style={styles.openedCard}>
              <Text style={styles.eyebrow}>MLC OPENED</Text>
              <Text style={styles.mlcNo}>{opened.mlcNo}</Text>
              <Text style={styles.subtitle}>Opened: {formatMlcTime(opened.openedAt)}</Text>
              <Text style={styles.pendingText}>Police intimation: PENDING</Text>
              <Text style={styles.noteText}>
                This app does not notify the police. Update the tracker after informing them.
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace(`/patient-folder/${opened.patientId}` as never)}
              style={({ pressed }) => [styles.openButton, styles.folderButton, pressed && styles.pressed]}>
              <Text style={styles.openButtonText}>Open patient folder</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.content}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.back()}
              style={styles.backButton}>
              <Text style={styles.backText}>‹  Dashboard</Text>
            </Pressable>
            <Text style={styles.eyebrow}>EMERGENCY MLC</Text>
            <Text style={styles.subtitle}>
              Do not delay treatment for this form. Details can be added later.
            </Text>

            <Text style={styles.heading}>1. Case type</Text>
            <View style={styles.optionGrid}>
              {MLC_CASE_TYPES.map((item) =>
                renderOption(item.label, caseType === item.value, () => setCaseType(item.value)),
              )}
            </View>

            <Text style={styles.heading}>2. Condition</Text>
            <View style={styles.optionGrid}>
              {MLC_CONDITIONS.map((item) =>
                renderOption(item.label, condition === item.value, () => {
                  setCondition(item.value);
                  setEmergencyConsent(false);
                }),
              )}
            </View>

            {condition === 'critical' ? (
              <>
                <Text style={styles.heading}>3. Consent (tap if it applies)</Text>
                <View style={styles.optionGrid}>
                  {renderOption(
                    `${emergencyConsent ? '✓ ' : ''}Emergency treatment, consent not obtainable`,
                    emergencyConsent,
                    () => setEmergencyConsent((value) => !value),
                  )}
                </View>
              </>
            ) : null}

            {errorMessage ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {errorMessage}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={!isReady || isSaving}
              onPress={() => void handleOpen()}
              style={({ pressed }) => [
                styles.openButton,
                (!isReady || isSaving) && styles.disabled,
                pressed && styles.pressed,
              ]}>
              {isSaving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.openButtonText}>OPEN MLC</Text>
              )}
            </Pressable>
          </View>
        )}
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
  eyebrow: { color: COLORS.error, fontSize: 16, fontWeight: '800', letterSpacing: 1.2 },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 21 },
  heading: { color: COLORS.text, fontSize: 17, fontWeight: '800', marginTop: 6 },
  optionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  option: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 64,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
  },
  optionSelected: { borderColor: COLORS.error, backgroundColor: COLORS.errorBackground },
  optionText: { color: COLORS.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  optionTextSelected: { color: COLORS.error, fontWeight: '800' },
  openButton: {
    minHeight: 60,
    borderRadius: 14,
    backgroundColor: COLORS.error,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  folderButton: { backgroundColor: COLORS.teal },
  openButtonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  openedCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 24,
    gap: 10,
    alignItems: 'center',
    marginTop: 40,
  },
  mlcNo: { color: COLORS.text, fontSize: 28, fontWeight: '800' },
  pendingText: { color: COLORS.error, fontSize: 16, fontWeight: '800' },
  noteText: { color: COLORS.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  errorText: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
});
