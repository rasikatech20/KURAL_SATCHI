import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { loadInjuries } from '../../lib/injuriesStore';
import {
  advanceMlcIntimation,
  formatMlcTime,
  MLC_CASE_TYPES,
  MLC_CONDITIONS,
  type MlcCase,
} from '../../lib/mlcStore';

const COLORS = {
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
  errorBackground: '#FFF2F1',
  errorBorder: '#F2C6C2',
};

export function MlcSection({
  mlc,
  onChange,
  onEditDetails,
  onOpenInjuryMap,
}: {
  mlc: MlcCase;
  onChange: (mlc: MlcCase) => void;
  onEditDetails: () => void;
  onOpenInjuryMap: () => void;
}) {
  const [policeStation, setPoliceStation] = useState('');
  const [policeReference, setPoliceReference] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [injurySummary, setInjurySummary] = useState('');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadInjuries(mlc.id)
        .then(({ injuries, finalizedAt }) => {
          if (active) setInjurySummary(` (${injuries.length}${finalizedAt ? ', finalised' : ''})`);
        })
        .catch(() => {
          // The injury map screen shows the error.
          if (active) setInjurySummary('');
        });
      return () => {
        active = false;
      };
    }, [mlc.id]),
  );

  const caseType = MLC_CASE_TYPES.find((item) => item.value === mlc.caseType)?.label;
  const condition = MLC_CONDITIONS.find((item) => item.value === mlc.condition)?.label;
  const nextStatus =
    mlc.intimationStatus === 'pending'
      ? 'sent'
      : mlc.intimationStatus === 'sent'
        ? 'acknowledged'
        : null;

  const advance = async (status: 'sent' | 'acknowledged') => {
    if (isSaving) return;
    setIsSaving(true);
    setErrorMessage('');
    try {
      onChange(await advanceMlcIntimation(mlc.id, status, { policeStation, policeReference }));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not update the status.');
    } finally {
      setIsSaving(false);
    }
  };

  const confirmAdvance = () => {
    if (!nextStatus) return;
    const title = nextStatus === 'sent' ? 'Mark as sent?' : 'Mark as acknowledged?';
    const message =
      nextStatus === 'sent'
        ? 'Confirm that the police have been informed. This cannot be undone.'
        : 'Confirm that the police have acknowledged it. This cannot be undone.';
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title} ${message}`)) {
        void advance(nextStatus);
      }
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', onPress: () => void advance(nextStatus) },
    ]);
  };

  const steps = [
    { label: 'Pending', time: mlc.openedAt },
    { label: 'Sent', time: mlc.sentAt },
    { label: 'Acknowledged', time: mlc.acknowledgedAt },
  ];

  return (
    <View style={styles.card}>
      <Text style={styles.mlcNo}>{mlc.mlcNo}</Text>
      <Text style={styles.bodyText}>
        {caseType} • {condition}
      </Text>
      <Text style={styles.mutedText}>Opened {formatMlcTime(mlc.openedAt)}</Text>
      {mlc.emergencyConsent ? (
        <Text style={styles.mutedText}>Emergency treatment, consent not obtainable</Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        onPress={onEditDetails}
        style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}>
        <Text style={styles.outlineButtonText}>Complete patient details</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={onOpenInjuryMap}
        style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}>
        <Text style={styles.outlineButtonText}>Injury map{injurySummary}</Text>
      </Pressable>

      <Text style={styles.heading}>Police intimation</Text>
      {steps.map((step) => (
        <View key={step.label} style={styles.stepRow}>
          <Text style={[styles.stepLabel, !step.time && styles.stepWaiting]}>
            {step.time ? '●' : '○'} {step.label}
          </Text>
          <Text style={styles.mutedText}>{step.time ? formatMlcTime(step.time) : '—'}</Text>
        </View>
      ))}
      {mlc.policeStation ? (
        <Text style={styles.bodyText}>Police station: {mlc.policeStation}</Text>
      ) : null}
      {mlc.policeReference ? (
        <Text style={styles.bodyText}>Reference: {mlc.policeReference}</Text>
      ) : null}

      {nextStatus === 'acknowledged' ? (
        <>
          <TextInput
            accessibilityLabel="Police station"
            value={policeStation}
            onChangeText={setPoliceStation}
            maxLength={120}
            style={styles.input}
            placeholder="Police station (optional)"
            placeholderTextColor={COLORS.muted}
          />
          <TextInput
            accessibilityLabel="Reference number"
            value={policeReference}
            onChangeText={setPoliceReference}
            maxLength={120}
            style={styles.input}
            placeholder="Reference number (optional)"
            placeholderTextColor={COLORS.muted}
          />
        </>
      ) : null}

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
      {nextStatus ? (
        <Pressable
          accessibilityRole="button"
          disabled={isSaving}
          onPress={confirmAdvance}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
          <Text style={styles.primaryButtonText}>
            {isSaving
              ? 'Saving…'
              : nextStatus === 'sent'
                ? 'Mark as sent'
                : 'Mark as acknowledged'}
          </Text>
        </Pressable>
      ) : null}
      <Text style={styles.noteText}>
        This app does not notify the police. Update this after informing them.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    borderRadius: 16,
    padding: 16,
    gap: 8,
  },
  mlcNo: { color: COLORS.error, fontSize: 18, fontWeight: '800' },
  heading: { color: COLORS.text, fontSize: 16, fontWeight: '800', marginTop: 8 },
  bodyText: { color: COLORS.text, fontSize: 14, lineHeight: 21 },
  mutedText: { color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  noteText: { color: COLORS.muted, fontSize: 12, lineHeight: 18, fontStyle: 'italic' },
  stepRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  stepLabel: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  stepWaiting: { color: COLORS.muted },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 15,
    color: COLORS.text,
    backgroundColor: '#FBFDFC',
  },
  errorText: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  outlineButton: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  outlineButtonText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  pressed: { opacity: 0.72 },
});
