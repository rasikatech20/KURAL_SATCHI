import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

const COLORS = {
  text: '#173A3A',
  muted: '#647C7C',
  border: '#D8E5E3',
  teal: '#087F78',
  white: '#FFFFFF',
};

type AuthFieldProps = TextInputProps & {
  label: string;
};

export function AuthField({ label, style, ...inputProps }: AuthFieldProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={COLORS.muted}
        selectionColor={COLORS.teal}
        style={[styles.input, style]}
        {...inputProps}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  label: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
  },
  input: {
    minHeight: 54,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    color: COLORS.text,
    fontSize: 16,
    paddingHorizontal: 16,
  },
});
