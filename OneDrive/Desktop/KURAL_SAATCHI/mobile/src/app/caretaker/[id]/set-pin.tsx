import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PinPad } from '../../../components/pin-pad';
import { setCaretakerPin } from '../../../../lib/api';
import { getCaretaker, type Caretaker } from '../../../../lib/caretakersStore';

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
};

type Stage = 'handoff' | 'enter' | 'confirm' | 'saving' | 'done';

export default function SetCaretakerPinScreen() {
  const router = useRouter();
  const { id, patientId, reset, returnTo } = useLocalSearchParams<{
    id: string;
    patientId?: string;
    reset?: string;
    returnTo?: string;
  }>();
  const caretakerId = Array.isArray(id) ? id[0] : id;
  const resolvedPatientId = Array.isArray(patientId) ? patientId[0] : patientId;
  const isReset = reset === 'true' || reset === '1';

  const [caretaker, setCaretaker] = useState<Caretaker | null>(null);
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<Stage>('handoff');
  const [firstPin, setFirstPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    if (!caretakerId) {
      setLoading(false);
      return () => {
        active = false;
      };
    }
    void getCaretaker(caretakerId)
      .then((ct) => {
        if (active) setCaretaker(ct);
      })
      .catch((err: unknown) => {
        if (active) {
          setErrorMessage(err instanceof Error ? err.message : 'Unable to load caretaker.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [caretakerId]);

  // Clear PIN state when leaving this screen.
  useEffect(() => {
    return () => {
      setFirstPin('');
      setConfirmPin('');
    };
  }, []);

  const submitPins = useCallback(
    async (pin1: string, pin2: string) => {
      if (!caretakerId) return;
      if (pin1 !== pin2) {
        setErrorMessage('PINs do not match. Please enter the same 4-digit PIN again.');
        setConfirmPin('');
        return;
      }
      setStage('saving');
      setErrorMessage('');
      try {
        await setCaretakerPin(caretakerId, pin1, pin2, isReset);
        setFirstPin('');
        setConfirmPin('');
        setStage('done');
      } catch (err) {
        setFirstPin('');
        setConfirmPin('');
        setStage('enter');
        setErrorMessage(
          err instanceof Error ? err.message : 'Could not save PIN. Please choose another PIN.',
        );
      }
    },
    [caretakerId, isReset],
  );

  const handleFirstPinChange = (next: string) => {
    setErrorMessage('');
    setFirstPin(next);
    if (next.length === 4) {
      setConfirmPin('');
      setStage('confirm');
    }
  };

  const handleConfirmPinChange = (next: string) => {
    setErrorMessage('');
    setConfirmPin(next);
    if (next.length === 4) {
      void submitPins(firstPin, next);
    }
  };

  const handleContinueAfterDone = () => {
    if (returnTo) {
      router.replace(returnTo as never);
      return;
    }
    const targetPatientId = resolvedPatientId || caretaker?.patientId;
    if (targetPatientId) {
      router.replace(`/patient-folder/${targetPatientId}` as never);
    } else {
      router.back();
    }
  };

  const caretakerName = caretaker?.name || 'the caretaker';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Set Caretaker PIN', headerShown: false }} />
      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.teal} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.content}>
            {stage === 'handoff' ? (
              <View style={styles.card}>
                <Text style={styles.eyebrow}>PRIVATE CARETAKER PIN</Text>
                <Text style={styles.title}>
                  Please hand the phone to {caretakerName}. Doctor, please look away.
                </Text>
                <Text style={styles.subtitle}>
                  This 4-digit PIN is private to {caretakerName} and will be used to verify reports.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setStage('enter')}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                  <Text style={styles.primaryButtonText}>I&apos;m {caretakerName}</Text>
                </Pressable>
              </View>
            ) : stage === 'saving' ? (
              <View style={styles.card}>
                <ActivityIndicator color={COLORS.teal} size="large" />
                <Text style={styles.title}>Saving PIN…</Text>
              </View>
            ) : stage === 'done' ? (
              <View style={styles.card}>
                <View style={styles.successBadge}>
                  <Text style={styles.successBadgeText}>✓ PIN saved</Text>
                </View>
                <Text style={styles.title}>
                  PIN saved. Please hand the phone back to the doctor.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={handleContinueAfterDone}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                  <Text style={styles.primaryButtonText}>Continue</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.eyebrow}>{caretakerName.toUpperCase()}</Text>
                <Text style={styles.title}>
                  {stage === 'enter' ? 'Enter a 4-digit PIN' : 'Enter the same PIN again'}
                </Text>
                <Text style={styles.subtitle}>
                  Avoid simple PINs like 0000, 1234, or 1212.
                </Text>

                {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

                <PinPad
                  value={stage === 'enter' ? firstPin : confirmPin}
                  onChange={stage === 'enter' ? handleFirstPinChange : handleConfirmPinChange}
                />

                {stage === 'confirm' ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setFirstPin('');
                      setConfirmPin('');
                      setErrorMessage('');
                      setStage('enter');
                    }}
                    style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>Start over</Text>
                  </Pressable>
                ) : null}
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
  scrollContent: { flexGrow: 1, padding: 22, justifyContent: 'center' },
  content: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center' },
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
  title: { color: COLORS.text, fontSize: 22, lineHeight: 30, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  errorText: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    textAlign: 'center',
    width: '100%',
  },
  successBadge: {
    backgroundColor: COLORS.successBackground,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  successBadgeText: { color: COLORS.success, fontSize: 14, fontWeight: '800' },
  primaryButton: {
    width: '100%',
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  secondaryButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { color: COLORS.teal, fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.78 },
});
