import { Link } from 'expo-router';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthField } from '@/components/auth-field';
import { supabase } from '../../lib/supabase';

const COLORS = {
  background: '#FFFFFF',
  teal: '#087F78',
  tealDark: '#066A64',
  text: '#173A3A',
  muted: '#647C7C',
  error: '#A93232',
  errorBackground: '#FFF2F1',
  success: '#176B46',
  successBackground: '#EDF8F1',
};

function friendlySignupError(message: string) {
  const normalizedMessage = message.toLowerCase();
  if (normalizedMessage.includes('unexpected end') || normalizedMessage.includes('json parse')) {
    return 'Supabase returned an empty or invalid signup response. Check whether this account was created in Supabase Auth → Users, then review the Expo terminal for the signup HTTP status and Supabase Auth logs.';
  }
  if (normalizedMessage.includes('already registered') || normalizedMessage.includes('already exists')) {
    return 'An account with this email already exists. Try logging in instead.';
  }
  if (normalizedMessage.includes('password')) {
    return 'Your password does not meet the requirements. Use at least 6 characters.';
  }
  if (normalizedMessage.includes('network')) {
    return 'Unable to connect. Check your internet connection and try again.';
  }
  return message || 'We could not create your account. Please try again.';
}

export default function SignupScreen() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [hospital, setHospital] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSignup = async () => {
    Keyboard.dismiss();
    setErrorMessage('');
    setNotice('');

    const normalizedName = fullName.trim();
    const normalizedHospital = hospital.trim();
    const normalizedSpecialization = specialization.trim();
    const normalizedEmail = email.trim();

    if (!normalizedName || !normalizedHospital || !normalizedSpecialization || !normalizedEmail || !password || !confirmPassword) {
      setErrorMessage('Complete all fields to create your account.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Use a password with at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Your passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          emailRedirectTo: Linking.createURL('auth/callback', { scheme: 'mobile' }),
          data: {
            full_name: normalizedName,
            hospital: normalizedHospital,
            specialization: normalizedSpecialization,
          },
        },
      });
      if (error) {
        setErrorMessage(friendlySignupError(error.message));
      } else if (data.session) {
        router.replace('/dashboard');
      } else if (!data.session) {
        setNotice('Your account was created. Check your email and confirm your address to finish signing up.');
      }
    } catch (error) {
      if (
        error instanceof SyntaxError ||
        (error instanceof Error && /unexpected end|json/i.test(error.message))
      ) {
        setErrorMessage(
          'The server returned an incomplete response. Check your connection and Supabase project settings, then try again. If it continues, check Supabase Auth logs.',
        );
      } else {
        setErrorMessage('Something went wrong while creating your account. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
            <View style={styles.content}>
              <View style={styles.brandRow}>
                <View style={styles.brandMark}>
                  <Text style={styles.brandMarkText}>KS</Text>
                </View>
                <Text style={styles.brandName}>Kural Satchi</Text>
              </View>

              <View style={styles.headingBlock}>
                <Text style={styles.title}>Create your account</Text>
                <Text style={styles.subtitle}>Set up your doctor profile to get started.</Text>
              </View>

              <View style={styles.form}>
                <AuthField
                  label="Full name"
                  placeholder="Dr. Maya Raman"
                  value={fullName}
                  onChangeText={setFullName}
                  autoCapitalize="words"
                  autoComplete="name"
                  textContentType="name"
                  returnKeyType="next"
                />
                <AuthField
                  label="Hospital"
                  placeholder="Hospital or clinic name"
                  value={hospital}
                  onChangeText={setHospital}
                  autoCapitalize="words"
                  returnKeyType="next"
                />
                <AuthField
                  label="Specialization"
                  placeholder="Critical care, cardiology, etc."
                  value={specialization}
                  onChangeText={setSpecialization}
                  autoCapitalize="words"
                  returnKeyType="next"
                />
                <AuthField
                  label="Email address"
                  placeholder="doctor@hospital.com"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                />
                <AuthField
                  label="Password"
                  placeholder="At least 6 characters"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  returnKeyType="next"
                />
                <AuthField
                  label="Confirm password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  returnKeyType="done"
                  onSubmitEditing={handleSignup}
                />

                {errorMessage ? (
                  <Text accessibilityRole="alert" style={styles.errorMessage}>
                    {errorMessage}
                  </Text>
                ) : null}
                {notice ? <Text style={styles.noticeMessage}>{notice}</Text> : null}

                <Pressable
                  accessibilityRole="button"
                  disabled={isSubmitting}
                  onPress={handleSignup}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pressed && !isSubmitting && styles.pressed,
                    isSubmitting && styles.disabledButton,
                  ]}>
                  {isSubmitting ? (
                    <ActivityIndicator color={COLORS.background} />
                  ) : (
                    <Text style={styles.primaryButtonText}>Create account</Text>
                  )}
                </Pressable>
              </View>

              <View style={styles.footer}>
                <Text style={styles.footerText}>Already have an account?</Text>
                <Link href="/login" asChild>
                  <Pressable accessibilityRole="link" hitSlop={8}>
                    <Text style={styles.linkText}>Log in</Text>
                  </Pressable>
                </Link>
              </View>
            </View>
          </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  content: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMarkText: {
    color: COLORS.background,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  brandName: {
    color: COLORS.text,
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  headingBlock: {
    marginTop: 30,
    marginBottom: 24,
    gap: 8,
  },
  title: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 16,
    lineHeight: 23,
  },
  form: {
    gap: 17,
  },
  errorMessage: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  noticeMessage: {
    color: COLORS.success,
    backgroundColor: COLORS.successBackground,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  primaryButton: {
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  primaryButtonText: {
    color: COLORS.background,
    fontSize: 16,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.65,
  },
  pressed: {
    backgroundColor: COLORS.tealDark,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 24,
    paddingVertical: 10,
  },
  footerText: {
    color: COLORS.muted,
    fontSize: 15,
  },
  linkText: {
    color: COLORS.teal,
    fontSize: 15,
    fontWeight: '700',
  },
});
