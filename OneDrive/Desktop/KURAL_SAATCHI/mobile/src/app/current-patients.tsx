import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PatientCard } from '@/components/patient-card';
import { listPatients, type Patient } from '../../lib/patientsStore';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  tealDark: '#066A64',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
};

export default function CurrentPatientsScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState<Patient[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    setIsLoading(true);
    setErrorMessage('');
    void listPatients('current')
      .then((loaded) => {
        if (active) setPatients(loaded);
      })
      .catch((error: unknown) => {
        if (active) {
          setPatients([]);
          setErrorMessage(error instanceof Error ? error.message : 'Unable to load patients.');
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => { active = false; };
  }, []));

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? patients.filter((patient) =>
        patient.name.toLowerCase().includes(normalizedQuery)
        || patient.patientCode.toLowerCase().includes(normalizedQuery))
    : patients;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Current Patients', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.content}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.backButton}>
            <Text style={styles.backText}>‹  Dashboard</Text>
          </Pressable>

          <Text style={styles.eyebrow}>PATIENTS</Text>
          <Text style={styles.title}>Current Patients</Text>

          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search name or patient ID"
            placeholderTextColor={COLORS.muted}
            style={styles.searchInput}
            autoCapitalize="none"
            accessibilityLabel="Search current patients"
          />

          {isLoading ? (
            <View style={styles.loadingState}><ActivityIndicator color={COLORS.teal} /><Text style={styles.loadingText}>Loading patients…</Text></View>
          ) : errorMessage ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>Could not load patients.</Text>
              <Text style={styles.emptyText}>{errorMessage}</Text>
            </View>
          ) : filtered.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>◎</Text>
              <Text style={styles.emptyTitle}>No current patients.</Text>
              <Text style={styles.emptyText}>Tap + to add one</Text>
            </View>
          ) : (
            <View style={styles.list}>
              {filtered.map((patient) => (
                <PatientCard
                  key={patient.id}
                  patient={patient}
                  onPress={() => router.push(`/patient-folder/${patient.id}` as never)}
                />
              ))}
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/new-patient')}
            style={({ pressed }) => [styles.newButton, pressed && styles.pressed]}>
            <Text style={styles.newButtonText}>+ New Patient</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 22, paddingBottom: 36 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 16 },
  backButton: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: COLORS.text, fontSize: 30, fontWeight: '800', marginTop: -8 },
  searchInput: { minHeight: 52, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: COLORS.surface, color: COLORS.text, fontSize: 15, paddingHorizontal: 16 },
  loadingState: { minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: COLORS.muted, fontSize: 14 },
  emptyState: { minHeight: 240, alignItems: 'center', justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  emptyIcon: { color: COLORS.teal, fontSize: 38 },
  emptyTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800', marginTop: 8 },
  emptyText: { color: COLORS.muted, fontSize: 14, marginTop: 4 },
  list: { gap: 12 },
  newButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal },
  newButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.75 },
});
