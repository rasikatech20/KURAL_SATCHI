import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createPatient, type CreatePatientInput } from '../../lib/patientsStore';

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
  success: '#176B46',
  successBackground: '#EDF8F1',
};

const today = () => new Date().toISOString().slice(0, 10);

export default function NewPatientScreen() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [patientCode, setPatientCode] = useState('');
  const [gender, setGender] = useState<'Male' | 'Female' | 'Other' | ''>('');
  const [age, setAge] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [phone, setPhone] = useState('');
  const [caretakerName, setCaretakerName] = useState('');
  const [caretakerRelation, setCaretakerRelation] = useState('');
  const [currentProblem, setCurrentProblem] = useState('');
  const [history, setHistory] = useState('');
  const [admissionDate, setAdmissionDate] = useState(today());
  const [bedNo, setBedNo] = useState('');
  const [pinSet, setPinSet] = useState(false);
  const [pinVisible, setPinVisible] = useState(false);
  const [pinStage, setPinStage] = useState<'first' | 'confirm' | 'done'>('first');
  const [firstPin, setFirstPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const folderPreview = useMemo(() => {
    const previewName = name.trim() || 'Patient Name';
    const previewCode = patientCode.trim() || 'Patient ID';
    return `${previewName} (${previewCode})`;
  }, [name, patientCode]);

  const validateIntake = () => {
    setErrorMessage('');
    if (!name.trim()) return 'Patient name is required.';
    if (!patientCode.trim()) return 'Patient ID is required.';
    if (!gender) return 'Gender is required.';
    if (!age.trim()) return 'Age is required.';
    if (!/^\d+$/.test(age.trim())) return 'Age must be a whole number.';
    if (!caretakerName.trim()) return 'Caretaker name is required.';
    if (!phone.trim()) return 'Phone number is required.';
    if (!/^\d{7,15}$/.test(phone.trim())) return 'Enter a valid numeric phone number.';
    if (!bedNo.trim()) return 'Bed number is required.';
    if (heightCm && !/^\d+(\.\d+)?$/.test(heightCm.trim())) return 'Height must be numeric.';
    if (weightKg && !/^\d+(\.\d+)?$/.test(weightKg.trim())) return 'Weight must be numeric.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(admissionDate)) return 'Admission date must use YYYY-MM-DD.';
    return '';
  };

  const openPinPad = () => {
    const validationError = validateIntake();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }
    setErrorMessage('');
    setPinError('');
    setFirstPin('');
    setConfirmPin('');
    setPinStage('first');
    setPinVisible(true);
  };

  const enterPinDigit = (digit: string) => {
    setPinError('');
    if (pinStage === 'done') return;

    if (pinStage === 'first') {
      const next = `${firstPin}${digit}`.slice(0, 4);
      setFirstPin(next);
      if (next.length === 4) {
        setPinStage('confirm');
        setConfirmPin('');
      }
      return;
    }

    const next = `${confirmPin}${digit}`.slice(0, 4);
    setConfirmPin(next);
    if (next.length === 4) {
      if (next === firstPin) {
        setPinSet(true);
        setPinStage('done');
      } else {
        setPinError('PIN does not match. Enter the same PIN again.');
        setConfirmPin('');
        setPinStage('confirm');
      }
    }
  };

  const backspacePin = () => {
    setPinError('');
    if (pinStage === 'first') setFirstPin((value) => value.slice(0, -1));
    if (pinStage === 'confirm') setConfirmPin((value) => value.slice(0, -1));
  };

  const closePinPad = () => {
    setPinVisible(false);
    setPinStage('first');
    setFirstPin('');
    setConfirmPin('');
    setPinError('');
  };

  const savePatient = async () => {
    const validationError = validateIntake();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }
    if (!pinSet) {
      setErrorMessage('Set the caretaker PIN before saving.');
      return;
    }

    setIsSaving(true);
    setErrorMessage('');
    const input: CreatePatientInput = {
      patientCode: patientCode.trim(),
      name: name.trim(),
      gender: gender as 'Male' | 'Female' | 'Other',
      age: Number(age),
      heightCm: heightCm.trim() ? Number(heightCm) : 0,
      weightKg: weightKg.trim() ? Number(weightKg) : 0,
      phone: phone.trim(),
      caretakerName: caretakerName.trim(),
      caretakerRelation: caretakerRelation.trim(),
      currentProblem: currentProblem.trim(),
      history: history.trim(),
      admissionDate,
      bedNo: bedNo.trim(),
      caretakerPinSet: true,
    };

    try {
      const patient = await createPatient(input);
      router.replace(`/patient-folder/${patient.id}` as never);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save the patient.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'New Patient', headerShown: false }} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          onTouchStart={() => Keyboard.dismiss()}>
          <View style={styles.content}>
            <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.backButton}>
              <Text style={styles.backText}>‹  Dashboard</Text>
            </Pressable>

            <Text style={styles.eyebrow}>NEW PATIENT</Text>
            <Text style={styles.title}>Patient intake</Text>

            <View style={styles.previewCard}>
              <Text style={styles.previewLabel}>FOLDER NAME</Text>
              <Text style={styles.previewText}>{folderPreview}</Text>
            </View>

            {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}

            <View style={styles.formCard}>
              <Text style={styles.fieldLabel}>Patient name *</Text>
              <TextInput value={name} onChangeText={setName} style={styles.input} placeholder="Full name" placeholderTextColor={COLORS.muted} autoCapitalize="words" />

              <Text style={styles.fieldLabel}>Patient ID *</Text>
              <TextInput value={patientCode} onChangeText={setPatientCode} style={styles.input} placeholder="ICU-2024-017" placeholderTextColor={COLORS.muted} autoCapitalize="characters" />

              <Text style={styles.fieldLabel}>Gender *</Text>
              <View style={styles.genderRow}>
                {(['Male', 'Female', 'Other'] as const).map((option) => (
                  <Pressable
                    key={option}
                    onPress={() => setGender(option)}
                    style={[styles.genderOption, gender === option && styles.genderOptionSelected]}>
                    <Text style={[styles.genderText, gender === option && styles.genderTextSelected]}>{option}</Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.metricRow}>
                <View style={styles.metricField}>
                  <Text style={styles.fieldLabel}>Age *</Text>
                  <TextInput value={age} onChangeText={setAge} style={styles.input} placeholder="68" placeholderTextColor={COLORS.muted} keyboardType="number-pad" />
                </View>
                <View style={styles.metricField}>
                  <Text style={styles.fieldLabel}>Height (cm)</Text>
                  <TextInput value={heightCm} onChangeText={setHeightCm} style={styles.input} placeholder="172" placeholderTextColor={COLORS.muted} keyboardType="decimal-pad" />
                </View>
              </View>

              <View style={styles.metricRow}>
                <View style={styles.metricField}>
                  <Text style={styles.fieldLabel}>Weight (kg)</Text>
                  <TextInput value={weightKg} onChangeText={setWeightKg} style={styles.input} placeholder="74" placeholderTextColor={COLORS.muted} keyboardType="decimal-pad" />
                </View>
                <View style={styles.metricField}>
                  <Text style={styles.fieldLabel}>Phone *</Text>
                  <TextInput value={phone} onChangeText={setPhone} style={styles.input} placeholder="9876543210" placeholderTextColor={COLORS.muted} keyboardType="phone-pad" />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Caretaker name *</Text>
              <TextInput value={caretakerName} onChangeText={setCaretakerName} style={styles.input} placeholder="Caretaker full name" placeholderTextColor={COLORS.muted} autoCapitalize="words" />

              <Text style={styles.fieldLabel}>Caretaker relation</Text>
              <TextInput value={caretakerRelation} onChangeText={setCaretakerRelation} style={styles.input} placeholder="Wife, son, daughter, etc." placeholderTextColor={COLORS.muted} autoCapitalize="words" />

              <Text style={styles.fieldLabel}>Current problem</Text>
              <TextInput value={currentProblem} onChangeText={setCurrentProblem} style={[styles.input, styles.multiline]} placeholder="Describe the current condition" placeholderTextColor={COLORS.muted} multiline textAlignVertical="top" />

              <Text style={styles.fieldLabel}>History</Text>
              <TextInput value={history} onChangeText={setHistory} style={[styles.input, styles.multiline]} placeholder="Relevant medical history" placeholderTextColor={COLORS.muted} multiline textAlignVertical="top" />

              <Text style={styles.fieldLabel}>Admission date</Text>
              <TextInput value={admissionDate} onChangeText={setAdmissionDate} style={styles.input} placeholder="YYYY-MM-DD" placeholderTextColor={COLORS.muted} autoCapitalize="none" />

              <Text style={styles.fieldLabel}>Bed number *</Text>
              <TextInput value={bedNo} onChangeText={setBedNo} style={styles.input} placeholder="ICU-04" placeholderTextColor={COLORS.muted} autoCapitalize="characters" />
            </View>

            {pinSet ? (
              <View style={styles.pinSuccess}>
                <Text style={styles.pinSuccessText}>PIN set successfully</Text>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={openPinPad}
                style={({ pressed }) => [styles.pinButton, pressed && styles.pressed]}>
                <Text style={styles.pinButtonText}>Set caretaker PIN</Text>
              </Pressable>
            )}

            {pinSet ? (
              <Pressable
                accessibilityRole="button"
                disabled={isSaving}
                onPress={savePatient}
                style={({ pressed }) => [styles.saveButton, pressed && !isSaving && styles.pressed, isSaving && styles.disabled]}>
                {isSaving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>Save patient</Text>}
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={pinVisible} animationType="slide" presentationStyle="fullScreen" onRequestClose={closePinPad}>
        <SafeAreaView style={styles.pinSafeArea}>
          <Pressable onPress={closePinPad} accessibilityRole="button" style={styles.pinCloseButton}>
            <Text style={styles.pinCloseText}>Cancel</Text>
          </Pressable>

          {pinStage === 'done' ? (
            <View style={styles.pinDoneState}>
              <Text style={styles.pinDoneIcon}>●</Text>
              <Text style={styles.pinDoneTitle}>PIN set. Please return the phone to the doctor.</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPinVisible(false)}
                style={styles.pinDoneButton}>
                <Text style={styles.pinDoneButtonText}>Continue</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.pinPadContainer}>
              <Text style={styles.pinHandMessage}>Please hand the phone to the caretaker</Text>
              <Text style={styles.pinInstruction}>{pinStage === 'first' ? 'Enter 4-digit PIN' : 'Enter the same PIN again'}</Text>

              <View style={styles.dotsRow}>
                {[0, 1, 2, 3].map((index) => {
                  const value = pinStage === 'first' ? firstPin : confirmPin;
                  return <View key={index} style={[styles.dot, index < value.length && styles.dotFilled]} />;
                })}
              </View>

              {pinError ? <Text style={styles.pinErrorText}>{pinError}</Text> : null}

              <View style={styles.numberGrid}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => (
                  <Pressable
                    key={number}
                    onPress={() => enterPinDigit(String(number))}
                    style={({ pressed }) => [styles.numberKey, pressed && styles.pressed]}>
                    <Text style={styles.numberKeyText}>{number}</Text>
                  </Pressable>
                ))}
                <View style={styles.numberKeyPlaceholder} />
                <Pressable onPress={() => enterPinDigit('0')} style={({ pressed }) => [styles.numberKey, pressed && styles.pressed]}>
                  <Text style={styles.numberKeyText}>0</Text>
                </Pressable>
                <Pressable onPress={backspacePin} style={({ pressed }) => [styles.numberKey, pressed && styles.pressed]}>
                  <Text style={styles.numberKeyText}>⌫</Text>
                </Pressable>
              </View>
            </View>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, padding: 22, paddingBottom: 36 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 14 },
  backButton: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: COLORS.text, fontSize: 30, fontWeight: '800', marginTop: -6 },
  previewCard: { backgroundColor: '#EAF5F3', borderRadius: 16, padding: 16 },
  previewLabel: { color: COLORS.tealDark, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  previewText: { color: COLORS.text, fontSize: 16, fontWeight: '800', marginTop: 6 },
  errorText: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  formCard: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 18, padding: 16 },
  fieldLabel: { color: COLORS.text, fontSize: 14, fontWeight: '700', marginTop: 12, marginBottom: 7 },
  input: { minHeight: 52, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: '#FBFDFC', color: COLORS.text, fontSize: 15, paddingHorizontal: 14 },
  multiline: { minHeight: 92, paddingTop: 14, paddingBottom: 14 },
  genderRow: { flexDirection: 'row', gap: 8 },
  genderOption: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: '#FBFDFC' },
  genderOptionSelected: { borderColor: COLORS.teal, backgroundColor: '#EAF5F3' },
  genderText: { color: COLORS.muted, fontSize: 14, fontWeight: '700' },
  genderTextSelected: { color: COLORS.tealDark },
  metricRow: { flexDirection: 'row', gap: 10 },
  metricField: { flex: 1 },
  pinButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: COLORS.teal, backgroundColor: COLORS.surface },
  pinButtonText: { color: COLORS.tealDark, fontSize: 15, fontWeight: '800' },
  pinSuccess: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.successBackground },
  pinSuccessText: { color: COLORS.success, fontSize: 15, fontWeight: '800' },
  saveButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal },
  saveButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.72 },
  pinSafeArea: { flex: 1, backgroundColor: '#FFFFFF' },
  pinCloseButton: { alignSelf: 'flex-end', minWidth: 72, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  pinCloseText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  pinPadContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 30 },
  pinHandMessage: { color: COLORS.muted, fontSize: 16, textAlign: 'center', marginBottom: 18 },
  pinInstruction: { color: COLORS.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  dotsRow: { flexDirection: 'row', gap: 14, marginTop: 22, marginBottom: 16 },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: COLORS.teal, backgroundColor: '#FFFFFF' },
  dotFilled: { backgroundColor: COLORS.teal },
  pinErrorText: { color: COLORS.error, fontSize: 14, minHeight: 20, marginBottom: 8, textAlign: 'center' },
  numberGrid: { width: '100%', maxWidth: 330, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  numberKey: { width: '30%', aspectRatio: 1.35, maxHeight: 68, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#F1F7F5' },
  numberKeyPlaceholder: { width: '30%', aspectRatio: 1.35 },
  numberKeyText: { color: COLORS.text, fontSize: 24, fontWeight: '700' },
  pinDoneState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 18 },
  pinDoneIcon: { color: COLORS.success, fontSize: 36 },
  pinDoneTitle: { color: COLORS.text, fontSize: 22, lineHeight: 30, fontWeight: '800', textAlign: 'center' },
  pinDoneButton: { minHeight: 52, minWidth: 180, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal },
  pinDoneButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
