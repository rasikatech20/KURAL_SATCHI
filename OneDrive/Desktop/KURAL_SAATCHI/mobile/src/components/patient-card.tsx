import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Patient } from '../../lib/patientsStore';
import { patientLocationLabel, totalDaysInHospital } from '../../lib/patientsStore';

const COLORS = {
  teal: '#087F78',
  tealDark: '#066A64',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  surface: '#FFFFFF',
  greenBackground: '#EAF5F3',
};

export function PatientCard({ patient, onPress }: { patient: Patient; onPress: () => void }) {
  const recovered = patient.status === 'recovered';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.headerRow}>
        <View style={styles.identity}>
          <Text style={styles.name}>{patient.name}</Text>
          <Text style={styles.code}>{patient.patientCode}</Text>
          {patient.mlc ? <Text style={styles.mlcBadge}>MLC</Text> : null}
        </View>
        <View style={[styles.statusBadge, recovered && styles.recoveredBadge]}>
          <Text style={[styles.statusText, recovered && styles.recoveredText]}>
            {recovered ? 'Recovered' : `${patientLocationLabel(patient.location)} • Bed ${patient.bedNo}`}
          </Text>
        </View>
      </View>

      <View style={styles.metaRow}>
        <Text style={styles.meta}>{patient.mlc && !patient.age ? 'Age unknown' : `${patient.age} yrs`} • {patient.gender}</Text>
        <Text style={styles.dayText}>{totalDaysInHospital(patient)} days in hospital</Text>
      </View>

      <Text numberOfLines={1} style={styles.problem}>{patient.currentProblem}</Text>

      <View style={styles.footerRow}>
        {recovered ? (
          <Text style={styles.footerText}>Discharged: {patient.dischargeDate}</Text>
        ) : (
          <Text style={styles.footerText}>Admitted: {patient.admissionDate}</Text>
        )}
        <Text style={styles.openText}>Open folder ›</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  pressed: { opacity: 0.72 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  identity: { flex: 1 },
  name: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  code: { color: COLORS.teal, fontSize: 13, fontWeight: '800', marginTop: 3 },
  mlcBadge: { alignSelf: 'flex-start', overflow: 'hidden', borderRadius: 8, backgroundColor: '#A93232', color: '#FFFFFF', fontSize: 12, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, marginTop: 6 },
  statusBadge: { minHeight: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: COLORS.greenBackground, paddingHorizontal: 10 },
  recoveredBadge: { backgroundColor: '#EAF8EF' },
  statusText: { color: COLORS.tealDark, fontSize: 12, fontWeight: '800' },
  recoveredText: { color: '#176B46' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  meta: { color: COLORS.muted, fontSize: 13, fontWeight: '600' },
  dayText: { color: COLORS.tealDark, fontSize: 13, fontWeight: '800' },
  problem: { color: COLORS.text, fontSize: 14, lineHeight: 20 },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 2 },
  footerText: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  openText: { color: COLORS.teal, fontSize: 13, fontWeight: '800' },
});
