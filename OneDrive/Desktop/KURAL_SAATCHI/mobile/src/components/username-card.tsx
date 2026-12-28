import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { getUsername, setUsername } from '../../lib/sharesStore';

const COLORS = {
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
};

/** Lets a doctor choose the permanent username that others use to send them reports. */
export function UsernameCard({ doctorId }: { doctorId: string }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [isBusy, setIsBusy] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    getUsername(doctorId)
      .then((username) => {
        if (active) setSaved(username);
      })
      .catch((error: Error) => {
        if (active) setErrorMessage(error.message);
      })
      .finally(() => {
        if (active) setIsBusy(false);
      });
    return () => {
      active = false;
    };
  }, [doctorId]);

  const username = value.trim().toLowerCase();

  const save = async () => {
    setIsBusy(true);
    setErrorMessage('');
    try {
      setSaved(await setUsername(doctorId, username));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save the username.');
    } finally {
      setIsBusy(false);
    }
  };

  const confirmSave = () => {
    if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
      setErrorMessage('Use 3 to 30 letters, numbers, dots or underscores.');
      return;
    }
    const title = `Set username to "${username}"?`;
    const message = 'It cannot be changed later.';
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title} ${message}`)) void save();
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Set username', onPress: () => void save() },
    ]);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.label}>USERNAME</Text>
      {saved ? (
        <Text style={styles.saved}>{saved}</Text>
      ) : (
        <>
          <TextInput
            accessibilityLabel="Username"
            value={value}
            onChangeText={setValue}
            editable={!isBusy}
            maxLength={30}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="e.g. priya.icu"
            placeholderTextColor={COLORS.muted}
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={confirmSave}
            style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
            {isBusy ? <ActivityIndicator color={COLORS.teal} /> : <Text style={styles.buttonText}>Set username</Text>}
          </Pressable>
        </>
      )}
      <Text style={styles.hint}>Other doctors use this to send you reports. It cannot be changed once set.</Text>
      {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: COLORS.surface, borderRadius: 20, borderColor: COLORS.border, borderWidth: 1, padding: 18, marginBottom: 16, gap: 8 },
  label: { color: COLORS.muted, fontSize: 13, fontWeight: '500' },
  saved: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  input: { backgroundColor: '#F9FBFC', borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, paddingVertical: 12, paddingHorizontal: 16, fontSize: 15, color: COLORS.text },
  button: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: COLORS.teal },
  buttonText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  hint: { color: COLORS.muted, fontSize: 12, lineHeight: 18 },
  error: { color: COLORS.error, fontSize: 14, lineHeight: 20 },
  pressed: { opacity: 0.75 },
});
