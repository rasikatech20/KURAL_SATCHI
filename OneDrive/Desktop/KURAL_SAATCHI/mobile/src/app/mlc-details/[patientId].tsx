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

import {
  getPatient,
  updatePatientDetails,
  type Patient,
  type PatientGender,
} from '../../../lib/patientsStore';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  tealDark: '#066A64',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
  errorBackground: '#FFF2F1',
};

const GENDERS: PatientGender[] = ['Male', 'Female', 'Other', 'Unknown'];

export default function MlcDetailsScreen() {
  const router = useRouter();
  const { patientId } = useLocalSearchParams<{ patientId: string }>();
  const resolvedPatientId = Array.isArray(patientId) ? patientId[0] : patientId;

  const [patient, setPatient] = useState<Patient | null>(null);
  const [name, setName] = useState('');
  const [gender, setGender] = useState<PatientGender>('Unknown');
  const [age, setAge] = useState('');
  const [phone, setPhone] = useState('');
  const [currentProblem, setCurrentProblem] = useState('');
  const [history, setHistory] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const loaded = resolvedPatientId ? await getPatient(resolvedPatientId) : null;
        if (!active || !loaded?.mlc) return;
        setPatient(loaded);
        setName(loaded.name);
        setGender(loaded.gender);
        setAge(loaded.age ? String(loaded.age) : '');
        setPhone(loaded.phone);
        setCurrentProblem(loaded.currentProblem);
        setHistory(loaded.history);
      } catch (error) {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : 'Unable to load patient.');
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

  const handleSave = async () => {
    if (!patient || isSaving) return;
    if (!name.trim()) {
      setErrorMessage('Enter a name, or keep "Unknown patient".');
      return;
    }
    if (age.trim() && !/^\d{1,3}$/.test(age.trim())) {
      setErrorMessage('Age must be a whole number.');
      return;
    }
    if (phone.trim() && !/^\d{7,15}$/.test(phone.trim())) {
      setErrorMessage('Enter a valid numeric phone number.');
      return;
    }
    setIsSaving(true);
    setErrorMessage('');
    try {
      await updatePatientDetails(patient.id, {
        name,
        gender,
        age: age.trim() ? Number(age) : 0,
        phone,
        currentProblem,
        history,
      });
      router.back();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save the details.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Patient details', headerShown: false }} />
      {isLoading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.teal} />
        </View>
      ) : !patient ? (
        <View style={styles.centerState}>
          <Text style={styles.heading}>{errorMessage || 'MLC patient not found.'}</Text>
          <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
            <Text style={styles.backText}>Go back</Text>
          </Pressable>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
            <View style={styles.content}>
              <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backButton}>
                <Text style={styles.backText}>‹  Patient folder</Text>
              </Pressable>
              <Text style={styles.mlcNo}>{patient.mlc?.mlcNo}</Text>
              <Text style={styles.heading}>Complete patient details</Text>

              <View style={styles.formCard}>
                <Text style={styles.fieldLabel}>Patient name *</Text>
                <TextInput value={name} onChangeText={setName} style={styles.input} selectTextOnFocus placeholder="Unknown patient" placeholderTextColor={COLORS.muted} autoCapitalize="words" />

                <Text style={styles.fieldLabel}>Gender</Text>
                <View style={styles.optionRow}>
                  {GENDERS.map((option) => (
                    <Pressable
                      key={option}
                      accessibilityRole="button"
                      accessibilityState={{ selected: gender === option }}
                      onPress={() => setGender(option)}
                      style={[styles.option, gender === option && styles.optionSelected]}>
                      <Text style={[styles.optionText, gender === option && styles.optionTextSelected]}>{option}</Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>Age (leave empty if unknown)</Text>
                <TextInput value={age} onChangeText={setAge} style={styles.input} keyboardType="number-pad" />

                <Text style={styles.fieldLabel}>Phone</Text>
                <TextInput value={phone} onChangeText={setPhone} style={styles.input} keyboardType="phone-pad" />

                <Text style={styles.fieldLabel}>Current problem</Text>
                <TextInput value={currentProblem} onChangeText={setCurrentProblem} style={[styles.input, styles.multiline]} multiline textAlignVertical="top" />

                <Text style={styles.fieldLabel}>History</Text>
                <TextInput value={history} onChangeText={setHistory} style={[styles.input, styles.multiline]} multiline textAlignVertical="top" />
              </View>

              {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
              <Pressable
                accessibilityRole="button"
                disabled={isSaving}
                onPress={() => void handleSave()}
                style={({ pressed }) => [styles.saveButton, pressed && styles.pressed]}>
                {isSaving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>Save details</Text>}
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 40 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 12 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  backButton: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  mlcNo: { color: COLORS.error, fontSize: 15, fontWeight: '800' },
  heading: { color: COLORS.text, fontSize: 24, fontWeight: '800' },
  formCard: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 18, padding: 16 },
  fieldLabel: { color: COLORS.text, fontSize: 14, fontWeight: '700', marginTop: 12, marginBottom: 7 },
  input: { minHeight: 50, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, color: COLORS.text, fontSize: 15, backgroundColor: '#FBFDFC' },
  multiline: { minHeight: 90, paddingTop: 12 },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { flexGrow: 1, flexBasis: '45%', minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: '#FBFDFC' },
  optionSelected: { borderColor: COLORS.teal, backgroundColor: '#EAF5F3' },
  optionText: { color: COLORS.muted, fontSize: 14, fontWeight: '700' },
  optionTextSelected: { color: COLORS.tealDark },
  errorText: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  saveButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal },
  saveButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  pressed: { opacity: 0.72 },
});
