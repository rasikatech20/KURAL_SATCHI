import { Link } from 'expo-router';
import { useRouter } from 'expo-router';
import { useLinkingURL } from 'expo-linking';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { completeAuthCallback } from '../../../lib/auth-callback';

const COLORS = {
  background: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  error: '#A93232',
};

export default function AuthCallbackScreen() {
  const router = useRouter();
  const callbackUrl = useLinkingURL();
  const handledUrl = useRef<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!callbackUrl || handledUrl.current === callbackUrl) {
      return;
    }

    handledUrl.current = callbackUrl;
    const finishCallback = async () => {
      try {
        await completeAuthCallback(callbackUrl);
        router.replace('/dashboard');
      } catch {
        setErrorMessage('This confirmation link is invalid or expired. Request a new email and try again.');
        setStatus('error');
      }
    };

    void finishCallback();
  }, [callbackUrl]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        {status === 'loading' ? (
          <>
            <ActivityIndicator color={COLORS.teal} size="large" />
            <Text style={styles.title}>Confirming your email</Text>
            <Text style={styles.subtitle}>Please wait while we finish setting up your account.</Text>
          </>
        ) : (
          <>
            <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text>
            <Link href="/login" asChild>
              <Pressable accessibilityRole="link" style={styles.button}>
                <Text style={styles.buttonText}>Return to log in</Text>
              </Pressable>
            </Link>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 14,
  },
  title: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
  },
  error: {
    color: COLORS.error,
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  button: {
    minHeight: 50,
    justifyContent: 'center',
    paddingHorizontal: 22,
    borderRadius: 13,
    backgroundColor: COLORS.teal,
  },
  buttonText: {
    color: COLORS.background,
    fontSize: 16,
    fontWeight: '700',
  },
});