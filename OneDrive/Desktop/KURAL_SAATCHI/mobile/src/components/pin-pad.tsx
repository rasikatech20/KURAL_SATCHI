import { Pressable, StyleSheet, Text, View } from 'react-native';

const COLORS = {
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  keyBg: '#F7FAF9',
};

type PinPadProps = {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
};

const ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['', '0', 'del'],
] as const;

export function PinPad({ value, onChange, disabled = false }: PinPadProps) {
  const pressDigit = (digit: string) => {
    if (disabled || value.length >= 4) return;
    onChange(`${value}${digit}`);
  };

  const pressBackspace = () => {
    if (disabled || value.length === 0) return;
    onChange(value.slice(0, -1));
  };

  return (
    <View style={styles.container}>
      <View style={styles.dotsRow} accessibilityLabel={`Entered ${value.length} of 4 digits`}>
        {[0, 1, 2, 3].map((idx) => (
          <View key={idx} style={[styles.dot, idx < value.length && styles.dotFilled]} />
        ))}
      </View>

      <View style={styles.keypad}>
        {ROWS.map((row, rIdx) => (
          <View key={rIdx} style={styles.keyRow}>
            {row.map((key, cIdx) => {
              if (key === '') {
                return <View key={`empty-${cIdx}`} style={styles.keySpacer} />;
              }
              if (key === 'del') {
                return (
                  <Pressable
                    key="del"
                    accessibilityRole="button"
                    accessibilityLabel="Backspace"
                    disabled={disabled}
                    onPress={pressBackspace}
                    style={({ pressed }) => [
                      styles.keyButton,
                      pressed && styles.pressed,
                      disabled && styles.disabled,
                    ]}>
                    <Text style={styles.keyText}>⌫</Text>
                  </Pressable>
                );
              }
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={`Digit ${key}`}
                  disabled={disabled}
                  onPress={() => pressDigit(key)}
                  style={({ pressed }) => [
                    styles.keyButton,
                    pressed && styles.pressed,
                    disabled && styles.disabled,
                  ]}>
                  <Text style={styles.keyText}>{key}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', gap: 18, width: '100%' },
  dotsRow: { flexDirection: 'row', gap: 16, paddingVertical: 6 },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.surface,
  },
  dotFilled: {
    backgroundColor: COLORS.teal,
  },
  keypad: { width: '100%', maxWidth: 300, gap: 10 },
  keyRow: { flexDirection: 'row', gap: 10 },
  keySpacer: { flex: 1, minHeight: 58 },
  keyButton: {
    flex: 1,
    minHeight: 58,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.keyBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { color: COLORS.text, fontSize: 22, fontWeight: '800' },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
});
