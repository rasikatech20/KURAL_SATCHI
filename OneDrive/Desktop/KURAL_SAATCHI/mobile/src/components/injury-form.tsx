import { useState } from 'react';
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
import { SafeAreaView } from 'react-native-safe-area-context';

import { BODY_ZONES, getZone, zoneCentre, zoneLabel, type BodyView } from '../../lib/bodyZones';
import type { InjuryInput } from '../../lib/injuriesStore';
import {
  ESTIMATED_AGES,
  INJURY_TYPES,
  POSSIBLE_CAUSES,
  type EstimatedAge,
  type InjuryType,
  type PossibleCause,
} from '../../lib/injuryOptions';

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

export type InjuryDraft = Partial<Omit<InjuryInput, 'view' | 'zoneId' | 'x' | 'y'>> & {
  view: BodyView;
  zoneId: string | null;
  x: number;
  y: number;
};

const SIZE_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;
const sizeInput = (value: number | null | undefined) => (value ? String(value) : '');

function Chips<T extends string>({
  options,
  value,
  onSelect,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onSelect: (value: T) => void;
}) {
  return (
    <View style={styles.chipRow}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onSelect(option.value)}
            style={[styles.chip, selected && styles.chipSelected]}>
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function InjuryForm({
  draft,
  isEditing,
  onCancel,
  onSave,
}: {
  draft: InjuryDraft;
  isEditing: boolean;
  onCancel: () => void;
  onSave: (input: InjuryInput) => Promise<void>;
}) {
  const [zoneId, setZoneId] = useState(draft.zoneId);
  const [position, setPosition] = useState({ x: draft.x, y: draft.y });
  const [choosingZone, setChoosingZone] = useState(!draft.zoneId);
  const [injuryType, setInjuryType] = useState<InjuryType | null>(draft.injuryType ?? null);
  const [possibleCause, setPossibleCause] = useState<PossibleCause | null>(draft.possibleCause ?? null);
  const [estimatedAge, setEstimatedAge] = useState<EstimatedAge | null>(draft.estimatedAge ?? null);
  const [length, setLength] = useState(sizeInput(draft.lengthCm));
  const [breadth, setBreadth] = useState(sizeInput(draft.breadthCm));
  const [depth, setDepth] = useState(sizeInput(draft.depthCm));
  const [notMeasured, setNotMeasured] = useState(
    isEditing && !draft.lengthCm && !draft.breadthCm && !draft.depthCm,
  );
  const [note, setNote] = useState(draft.note ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const zone = zoneId ? getZone(draft.view, zoneId) : null;

  const chooseZone = (id: string) => {
    if (id !== zoneId) {
      const nextZone = getZone(draft.view, id);
      // Move the pin too, so it always matches the written location.
      if (nextZone) setPosition(zoneCentre(nextZone));
      setZoneId(id);
    }
    setChoosingZone(false);
  };

  const handleSave = async () => {
    if (isSaving) return;
    const sizes = [length, breadth, depth].map((value) => value.trim().replace(',', '.'));
    if (!zoneId) return setErrorMessage('Choose the body part.');
    if (!injuryType) return setErrorMessage('Choose the injury type.');
    if (!notMeasured && sizes.every((value) => !value)) {
      return setErrorMessage('Enter the size, or tap "Not measured".');
    }
    if (!notMeasured && sizes.some((value) => value && (!SIZE_PATTERN.test(value) || Number(value) <= 0))) {
      return setErrorMessage('Sizes must be numbers above 0, such as 4 or 0.5.');
    }
    if (!possibleCause) return setErrorMessage('Choose the possible cause, or "Opinion reserved".');
    if (!estimatedAge) return setErrorMessage('Choose the estimated age, or "Not certain".');

    const [lengthCm, breadthCm, depthCm] = sizes.map((value) =>
      notMeasured || !value ? null : Number(value),
    );
    setIsSaving(true);
    setErrorMessage('');
    try {
      await onSave({
        view: draft.view,
        zoneId,
        ...position,
        injuryType,
        lengthCm,
        breadthCm,
        depthCm,
        possibleCause,
        estimatedAge,
        note: note.trim(),
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save the injury.');
      setIsSaving(false);
    }
  };

  const sizeFields = [
    { label: 'Length', value: length, onChange: setLength },
    { label: 'Breadth', value: breadth, onChange: setBreadth },
    { label: 'Depth', value: depth, onChange: setDepth },
  ];

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <Pressable accessibilityRole="button" disabled={isSaving} onPress={onCancel} style={styles.cancelButton}>
              <Text style={styles.linkText}>Cancel</Text>
            </Pressable>

            <View style={styles.zoneCard}>
              <Text style={styles.zoneLabel}>
                {zone ? zoneLabel(draft.view, zone) : `Choose the body part, ${draft.view}`}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setChoosingZone((open) => !open)}
                style={styles.cancelButton}>
                <Text style={styles.linkText}>{choosingZone ? 'Close list' : 'Wrong place? Change it'}</Text>
              </Pressable>
              {choosingZone ? (
                <Chips
                  options={BODY_ZONES[draft.view].map((item) => ({
                    value: item.id,
                    label: item.side ? item.name.replace(item.side, item.side.toUpperCase()) : item.name,
                  }))}
                  value={zoneId}
                  onSelect={chooseZone}
                />
              ) : null}
            </View>

            <Text style={styles.heading}>Injury type</Text>
            <Chips options={INJURY_TYPES} value={injuryType} onSelect={setInjuryType} />

            <Text style={styles.heading}>Size (cm)</Text>
            <View style={styles.sizeRow}>
              {sizeFields.map((field) => (
                <TextInput
                  key={field.label}
                  accessibilityLabel={`${field.label} in centimetres`}
                  value={field.value}
                  onChangeText={(value) => {
                    field.onChange(value);
                    setNotMeasured(false);
                  }}
                  placeholder={field.label}
                  placeholderTextColor={COLORS.muted}
                  keyboardType="decimal-pad"
                  style={[styles.input, styles.sizeInput]}
                />
              ))}
            </View>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: notMeasured }}
              onPress={() => {
                setNotMeasured((value) => !value);
                setLength('');
                setBreadth('');
                setDepth('');
              }}
              style={[styles.chip, styles.notMeasured, notMeasured && styles.chipSelected]}>
              <Text style={[styles.chipText, notMeasured && styles.chipTextSelected]}>Not measured</Text>
            </Pressable>

            <Text style={styles.heading}>Possible cause</Text>
            <Chips options={POSSIBLE_CAUSES} value={possibleCause} onSelect={setPossibleCause} />

            <Text style={styles.heading}>Estimated age</Text>
            <Chips options={ESTIMATED_AGES} value={estimatedAge} onSelect={setEstimatedAge} />

            <Text style={styles.heading}>Note (optional)</Text>
            <TextInput
              accessibilityLabel="Injury note"
              value={note}
              onChangeText={setNote}
              maxLength={300}
              multiline
              textAlignVertical="top"
              style={[styles.input, styles.noteInput]}
            />

            {errorMessage ? (
              <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={isSaving}
              onPress={() => void handleSave()}
              style={({ pressed }) => [styles.saveButton, pressed && styles.pressed]}>
              {isSaving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.saveButtonText}>{isEditing ? 'Save changes' : 'Save injury'}</Text>
              )}
            </Pressable>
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
  cancelButton: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  linkText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  zoneCard: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, padding: 16 },
  zoneLabel: { color: COLORS.text, fontSize: 20, lineHeight: 27, fontWeight: '800' },
  heading: { color: COLORS.text, fontSize: 16, fontWeight: '800', marginTop: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 46, justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface, paddingHorizontal: 14 },
  chipSelected: { borderColor: COLORS.teal, backgroundColor: '#EAF5F3' },
  chipText: { color: COLORS.muted, fontSize: 14, fontWeight: '700' },
  chipTextSelected: { color: COLORS.tealDark },
  notMeasured: { alignSelf: 'flex-start' },
  sizeRow: { flexDirection: 'row', gap: 8 },
  input: { minHeight: 50, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 12, color: COLORS.text, fontSize: 15, backgroundColor: COLORS.surface },
  sizeInput: { flex: 1, minWidth: 0 },
  noteInput: { minHeight: 80, paddingTop: 12 },
  errorText: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  saveButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal, marginTop: 6 },
  saveButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  pressed: { opacity: 0.75 },
});
