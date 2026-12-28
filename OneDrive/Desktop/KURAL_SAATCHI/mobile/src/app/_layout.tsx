import { Stack, SplashScreen } from 'expo-router';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';

import { AuthProvider, useAuth } from '@/contexts/auth-context';

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { isLoading, session } = useAuth();

  useEffect(() => {
    if (!isLoading) {
      SplashScreen.hide();
    }
  }, [isLoading]);

  if (isLoading) {
    return null;
  }

  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#FFFFFF' } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="auth/callback" />
        <Stack.Protected guard={Boolean(session)}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="profile-edit" />
          <Stack.Screen name="current-patients" />
          <Stack.Screen name="recovered-patients" />
          <Stack.Screen name="new-patient" />
          <Stack.Screen name="mlc-triage" />
          <Stack.Screen name="mlc-details/[patientId]" />
          <Stack.Screen name="injury-map/[patientId]" />
          <Stack.Screen name="caretaker/[id]/set-pin" />
          <Stack.Screen name="patient-folder/[id]" />
          <Stack.Screen name="record/[patientId]" />
          <Stack.Screen name="transcript/[recordingId]" />
          <Stack.Screen name="report/[reportId]" />
          <Stack.Screen name="report/[reportId]/edit" />
          <Stack.Screen name="report/[reportId]/verify" />
          <Stack.Screen name="send-reports/[patientId]" />
          <Stack.Screen name="shared-reports" />
          <Stack.Screen name="share-request/[shareId]" />
          <Stack.Screen name="shared-report/[reportId]" />
          <Stack.Screen name="template-preview/[id]" />
          <Stack.Screen name="template-editor/[id]" />
          <Stack.Screen name="dashboard" />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="login" />
          <Stack.Screen name="signup" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
    </AuthProvider>
  );
}
