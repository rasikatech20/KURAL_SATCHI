import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { InjuryForm, type InjuryDraft } from '@/components/injury-form';
import {
  BODY_IMAGE_HEIGHT,
  BODY_IMAGE_WIDTH,
  findZone,
  getZone,
  zonePhrase,
  type BodyView,
} from '../../../lib/bodyZones';
import {
  addInjury,
  finalizeInjuries,
  loadInjuries,
  removeInjury,
  updateInjury,
  type Injury,
  type InjuryInput,
} from '../../../lib/injuriesStore';
import { injurySentence } from '../../../lib/injuryOptions';
import { formatMlcTime, type MlcCase } from '../../../lib/mlcStore';
import { getPatient } from '../../../lib/patientsStore';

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

const BODY_IMAGES = {
  front: require('../../../assets/images/body-front.webp'),
  back: require('../../../assets/images/body-back.webp'),
};
const PIN_SIZE = 26;

function confirmAction(title: string, message: string, action: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title} ${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

export default function InjuryMapScreen() {
  const router = useRouter();
  const { patientId } = useLocalSearchParams<{ patientId: string }>();
  const resolvedPatientId = Array.isArray(patientId) ? patientId[0] : patientId;

  const [mlc, setMlc] = useState<MlcCase | null>(null);
  const [injuries, setInjuries] = useState<Injury[]>([]);
  const [finalizedAt, setFinalizedAt] = useState<string | null>(null);
  const [view, setView] = useState<BodyView>('front');
  const [mapSize, setMapSize] = useState({ width: 0, height: 0 });
  const [draft, setDraft] = useState<InjuryDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [hint, setHint] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const patient = resolvedPatientId ? await getPatient(resolvedPatientId) : null;
        if (!patient?.mlc) return;
        const loaded = await loadInjuries(patient.mlc.id);
        if (!active) return;
        setMlc(patient.mlc);
        setInjuries(loaded.injuries);
        setFinalizedAt(loaded.finalizedAt);
      } catch (error) {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : 'Unable to load the injury map.');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [resolvedPatientId]);

  const isLocked = Boolean(finalizedAt);

  const handleTap = (event: GestureResponderEvent) => {
    if (isLocked || isBusy || !mapSize.width) return;
    const native = event.nativeEvent as GestureResponderEvent['nativeEvent'] & {
      offsetX?: number;
      offsetY?: number;
    };
    // Web click events report offsetX/offsetY instead of locationX/locationY.
    const x = (native.locationX ?? native.offsetX ?? -1) / mapSize.width;
    const y = (native.locationY ?? native.offsetY ?? -1) / mapSize.height;
    const zone = findZone(view, x, y);
    if (!zone) {
      setHint('Tap on the body, or choose the body part from a list.');
      return;
    }
    setHint('');
    setEditingId(null);
    setDraft({ view, zoneId: zone.id, x, y });
  };

  const closeForm = () => {
    setDraft(null);
    setEditingId(null);
  };

  const handleSave = async (input: InjuryInput) => {
    if (!mlc) return;
    if (editingId) {
      const updated = await updateInjury(editingId, input);
      setInjuries((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } else {
      const added = await addInjury(mlc.id, input);
      setInjuries((current) => [...current, added]);
    }
    closeForm();
  };

  const run = async (task: () => Promise<void>) => {
    if (isBusy) return;
    setIsBusy(true);
    setErrorMessage('');
    try {
      await task();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setIsBusy(false);
    }
  };

  const confirmRemove = (injury: Injury, number: number) =>
    confirmAction(`Remove injury #${number}?`, 'Later injuries will be renumbered.', 'Remove', () =>
      void run(async () => {
        await removeInjury(injury.id);
        setInjuries((current) => current.filter((item) => item.id !== injury.id));
      }),
    );

  const confirmFinalize = () =>
    confirmAction(
      'Finalise this injury list?',
      'You cannot add, edit or remove injuries afterwards.',
      'Finalise',
      () =>
        void run(async () => {
          if (mlc) setFinalizedAt(await finalizeInjuries(mlc.id, injuries.length));
        }),
    );

  if (isLoading || !mlc) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <Stack.Screen options={{ title: 'Injury map', headerShown: false }} />
        <View style={styles.centerState}>
          {isLoading ? (
            <ActivityIndicator color={COLORS.teal} />
          ) : (
            <>
              <Text style={styles.emptyText}>{errorMessage || 'MLC patient not found.'}</Text>
              <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.linkButton}>
                <Text style={styles.linkText}>Go back</Text>
              </Pressable>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Injury map', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.linkButton}>
            <Text style={styles.linkText}>‹  Patient folder</Text>
          </Pressable>
          <Text style={styles.mlcNo}>{mlc.mlcNo}</Text>
          <Text style={styles.title}>Injury map</Text>
          {finalizedAt ? (
            <Text style={styles.lockedText}>
              Finalised on {formatMlcTime(finalizedAt)}. This list is locked.
            </Text>
          ) : (
            <Text style={styles.mutedText}>Tap where the injury is.</Text>
          )}

          <View style={styles.viewToggle}>
            {(['front', 'back'] as const).map((option) => (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: view === option }}
                onPress={() => {
                  setView(option);
                  setHint('');
                }}
                style={[styles.toggleButton, view === option && styles.toggleSelected]}>
                <Text style={[styles.toggleText, view === option && styles.toggleTextSelected]}>
                  {option === 'front' ? 'Front' : 'Back'} (
                  {injuries.filter((item) => item.view === option).length})
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.mapCard}>
            <View style={styles.sideRow}>
              <Text style={styles.sideText}>{view === 'front' ? "Patient's RIGHT" : "Patient's LEFT"}</Text>
              <Text style={styles.sideText}>{view === 'front' ? "Patient's LEFT" : "Patient's RIGHT"}</Text>
            </View>
            <Pressable
              accessibilityLabel={`Body map, ${view} view`}
              onPress={handleTap}
              onLayout={(event) => {
                const { width, height } = event.nativeEvent.layout;
                setMapSize({ width, height });
              }}
              style={styles.map}>
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Image source={BODY_IMAGES[view]} style={styles.mapImage} contentFit="fill" />
                {injuries.map((injury, index) =>
                  injury.view === view ? (
                    <View
                      key={injury.id}
                      style={[
                        styles.pin,
                        {
                          left: injury.x * mapSize.width - PIN_SIZE / 2,
                          top: injury.y * mapSize.height - PIN_SIZE / 2,
                        },
                      ]}>
                      <Text style={styles.pinText}>{index + 1}</Text>
                    </View>
                  ) : null,
                )}
              </View>
            </Pressable>
          </View>

          {hint ? <Text style={styles.hintText}>{hint}</Text> : null}
          {!isLocked ? (
            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={() => {
                setHint('');
                setEditingId(null);
                setDraft({ view, zoneId: null, x: 0.5, y: 0.5 });
              }}
              style={styles.linkButton}>
              <Text style={styles.linkText}>Choose body part from a list ({view})</Text>
            </Pressable>
          ) : null}

          <Text style={styles.heading}>Injuries ({injuries.length})</Text>
          {injuries.length === 0 ? <Text style={styles.mutedText}>No injuries recorded yet.</Text> : null}
          {injuries.map((injury, index) => {
            const zone = getZone(injury.view, injury.zoneId);
            return (
              <View key={injury.id} style={styles.injuryCard}>
                <Text style={styles.injuryText}>
                  <Text style={styles.injuryNumber}>#{index + 1}. </Text>
                  {injurySentence(injury, zone ? zonePhrase(injury.view, zone) : injury.zoneId)}
                </Text>
                {!isLocked ? (
                  <View style={styles.actionRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Edit injury ${index + 1}`}
                      disabled={isBusy}
                      onPress={() => {
                        setEditingId(injury.id);
                        setDraft(injury);
                      }}
                      style={styles.actionButton}>
                      <Text style={styles.linkText}>Edit</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove injury ${index + 1}`}
                      disabled={isBusy}
                      onPress={() => confirmRemove(injury, index + 1)}
                      style={styles.actionButton}>
                      <Text style={styles.removeText}>Remove</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}

          {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
          {!isLocked && injuries.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={confirmFinalize}
              style={({ pressed }) => [styles.finalizeButton, pressed && styles.pressed]}>
              {isBusy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.finalizeText}>Finalise injury list</Text>
              )}
            </Pressable>
          ) : null}
          <Text style={styles.noteText}>
            Cause and age are the doctor&apos;s estimates. This list does not replace the hospital&apos;s official
            medico-legal report.
          </Text>
        </View>
      </ScrollView>

      <Modal visible={draft !== null} animationType="slide" onRequestClose={closeForm}>
        {draft ? (
          <InjuryForm draft={draft} isEditing={editingId !== null} onCancel={closeForm} onSave={handleSave} />
        ) : null}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 40 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 10 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  emptyText: { color: COLORS.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  linkButton: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  linkText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  mlcNo: { color: COLORS.error, fontSize: 15, fontWeight: '800' },
  title: { color: COLORS.text, fontSize: 26, fontWeight: '800' },
  mutedText: { color: COLORS.muted, fontSize: 14, lineHeight: 21 },
  lockedText: { color: COLORS.success, backgroundColor: COLORS.successBackground, borderRadius: 12, padding: 12, fontSize: 14, fontWeight: '700' },
  viewToggle: { flexDirection: 'row', gap: 8 },
  toggleButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface },
  toggleSelected: { borderColor: COLORS.teal, backgroundColor: COLORS.teal },
  toggleText: { color: COLORS.muted, fontSize: 15, fontWeight: '800' },
  toggleTextSelected: { color: '#FFFFFF' },
  mapCard: { backgroundColor: '#000000', borderRadius: 18, paddingVertical: 14, alignItems: 'center', gap: 8 },
  sideRow: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  sideText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  map: { width: '88%', aspectRatio: BODY_IMAGE_WIDTH / BODY_IMAGE_HEIGHT },
  mapImage: { width: '100%', height: '100%' },
  pin: { position: 'absolute', width: PIN_SIZE, height: PIN_SIZE, borderRadius: PIN_SIZE / 2, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#D92D20', alignItems: 'center', justifyContent: 'center' },
  pinText: { color: '#FFFFFF', fontSize: 12, lineHeight: 15, fontWeight: '800' },
  hintText: { color: COLORS.error, fontSize: 14, fontWeight: '700' },
  heading: { color: COLORS.text, fontSize: 18, fontWeight: '800', marginTop: 4 },
  injuryCard: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 14, gap: 6 },
  injuryText: { color: COLORS.text, fontSize: 15, lineHeight: 23 },
  injuryNumber: { color: COLORS.error, fontWeight: '800' },
  actionRow: { flexDirection: 'row', gap: 20 },
  actionButton: { minHeight: 44, justifyContent: 'center' },
  removeText: { color: COLORS.error, fontSize: 15, fontWeight: '700' },
  errorText: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  finalizeButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal },
  finalizeText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  noteText: { color: COLORS.muted, fontSize: 12, lineHeight: 18, fontStyle: 'italic' },
  pressed: { opacity: 0.75 },
});
