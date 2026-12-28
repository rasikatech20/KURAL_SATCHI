import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/contexts/auth-context';
import { supabase } from '../../../lib/supabase';
import { countPatients } from '../../../lib/patientsStore';
import { countPendingShares, subscribeToShares } from '../../../lib/sharesStore';

type DoctorProfile = {
  full_name: string;
  hospital: string;
  specialization: string;
  avatar_url: string | null;
};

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

export default function DashboardScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const [doctor, setDoctor] = useState<DoctorProfile | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [currentPatientCount, setCurrentPatientCount] = useState(0);
  const [recoveredPatientCount, setRecoveredPatientCount] = useState(0);
  const [pendingShareCount, setPendingShareCount] = useState(0);
  const doctorId = session?.user.id;

  useFocusEffect(
    useCallback(() => {
      if (!doctorId) return;
      let active = true;
      const refresh = () => {
        countPendingShares(doctorId)
          .then((count) => {
            if (active) setPendingShareCount(count);
          })
          .catch(() => {
            // The Shared reports screen shows the error.
            if (active) setPendingShareCount(0);
          });
      };
      refresh();
      const unsubscribe = subscribeToShares(refresh);
      return () => {
        active = false;
        unsubscribe();
      };
    }, [doctorId]),
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void Promise.all([countPatients('current'), countPatients('recovered')])
        .then(([currentCount, recoveredCount]) => {
          if (active) {
            setCurrentPatientCount(currentCount);
            setRecoveredPatientCount(recoveredCount);
          }
        })
        .catch(() => {
          if (active) {
            setCurrentPatientCount(0);
            setRecoveredPatientCount(0);
          }
        });
      const userId = session?.user.id;
      if (!userId) return () => { active = false; };

      setIsLoadingProfile(true);
      void (async () => {
        const { data, error } = await supabase
          .from('doctors')
          .select('full_name, hospital, specialization, avatar_url')
          .eq('id', userId)
          .maybeSingle();
        if (!active) return;

        if (data) {
          setDoctor(data as DoctorProfile);
          setErrorMessage('');
          setIsLoadingProfile(false);
          return;
        }

        const metadata = session?.user.user_metadata as Record<string, unknown> | undefined;
        const signupProfile: DoctorProfile = {
          full_name: typeof metadata?.full_name === 'string' ? metadata.full_name : '',
          hospital: typeof metadata?.hospital === 'string' ? metadata.hospital : '',
          specialization: typeof metadata?.specialization === 'string' ? metadata.specialization : '',
          avatar_url: null,
        };

        if (signupProfile.full_name || signupProfile.hospital || signupProfile.specialization) {
          const { error: upsertError } = await supabase
            .from('doctors')
            .upsert({ id: userId, ...signupProfile, avatar_url: null }, { onConflict: 'id' });
          if (!active) return;
          if (upsertError) {
            setDoctor(null);
            const normalized = upsertError.message.toLowerCase();
            if (normalized.includes('permission denied') || normalized.includes('row-level security')) {
              setErrorMessage('Supabase denied access to doctors. Grant authenticated SELECT/INSERT/UPDATE privileges and add the doctors INSERT/SELECT/UPDATE RLS policies, then rerun the signup trigger SQL.');
            } else {
              setErrorMessage(`Your doctor profile could not be restored: ${upsertError.message}`);
            }
          } else {
            setDoctor(signupProfile);
            setErrorMessage('');
          }
        } else if (error) {
          setDoctor(null);
          setErrorMessage('Your doctor profile could not be loaded. Check your connection and profile access policies, then try again.');
        }
        setIsLoadingProfile(false);
      })().catch(() => {
        if (!active) return;
        setDoctor(null);
        setErrorMessage('Unable to connect while loading your doctor profile. Try again.');
        setIsLoadingProfile(false);
      });

      return () => { active = false; };
    }, [session?.user.id, session?.user.user_metadata, reloadAttempt]),
  );

  const openProfilePhoto = () => router.push('/profile-edit' as never);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    setErrorMessage('');
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      router.replace('/login');
    } catch {
      setErrorMessage('Unable to log out right now. Please try again.');
      setIsLoggingOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.content}>
          <View style={styles.topRow}>
            <View>
              <Text style={styles.eyebrow}>மெய்Care</Text>
              <Text style={styles.heading}>Dashboard</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add or change profile photo"
              onPress={openProfilePhoto}
              style={({ pressed }) => [styles.editButton, pressed && styles.pressed]}>
              <Text style={styles.editButtonText}>Edit profile</Text>
            </Pressable>
          </View>

          {isLoadingProfile ? (
            <View style={styles.loadingCard}>
              <ActivityIndicator color={COLORS.teal} size="large" />
              <Text style={styles.mutedText}>Loading your doctor profile…</Text>
            </View>
          ) : doctor ? (
            <View style={styles.profileCard}>
              <View style={styles.profileSummary}>
                <View style={styles.avatarFrame}>
                  {doctor.avatar_url ? (
                    <Image source={{ uri: doctor.avatar_url }} style={styles.avatar} contentFit="cover" />
                  ) : (
                    <Text style={styles.avatarInitials}>{doctor.full_name.trim().charAt(0).toUpperCase() || 'D'}</Text>
                  )}
                </View>
                <View style={styles.profileDetails}>
                  <Text style={styles.welcome}>Welcome back</Text>
                  <Text style={styles.doctorName}>{doctor.full_name}</Text>
                  <View style={styles.badge}><Text style={styles.badgeText}>{doctor.specialization}</Text></View>
                  <Text style={styles.hospitalText} numberOfLines={1}>{doctor.hospital}</Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={openProfilePhoto}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                <Text style={styles.primaryButtonText}>Edit profile</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.errorCard}>
              <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage || 'No doctor profile is linked to this account yet.'}</Text>
              <Pressable onPress={() => setReloadAttempt((attempt) => attempt + 1)} style={styles.retryButton}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          )}

          {errorMessage && doctor ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

          <View style={styles.patientGrid}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/current-patients')}
              style={({ pressed }) => [styles.patientCard, pressed && styles.pressed]}>
              <Text style={styles.patientCardIcon}>●</Text>
              <Text style={styles.patientCardTitle}>Current Patients</Text>
              <Text style={styles.patientCount}>{currentPatientCount}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/recovered-patients')}
              style={({ pressed }) => [styles.patientCard, pressed && styles.pressed]}>
              <Text style={styles.patientCardIcon}>✓</Text>
              <Text style={styles.patientCardTitle}>Recovered Patients</Text>
              <Text style={styles.patientCount}>{recoveredPatientCount}</Text>
            </Pressable>
          </View>

          <View style={styles.newPatientRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/mlc-triage' as never)}
              style={({ pressed }) => [styles.newPatientButton, styles.mlcButton, pressed && styles.pressed]}>
              <Text style={styles.newPatientText}>+  Emergency MLC</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/new-patient')}
              style={({ pressed }) => [styles.newPatientButton, pressed && styles.pressed]}>
              <Text style={styles.newPatientText}>+  New Patient</Text>
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Shared reports, ${pendingShareCount} new`}
            onPress={() => router.push('/shared-reports' as never)}
            style={({ pressed }) => [styles.sharedButton, pressed && styles.pressed]}>
            <Text style={styles.logoutText}>Shared reports</Text>
            {pendingShareCount > 0 ? <Text style={styles.sharedBadge}>{pendingShareCount}</Text> : null}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={isLoggingOut}
            onPress={handleLogout}
            style={({ pressed }) => [styles.logoutButton, pressed && styles.pressed, isLoggingOut && styles.disabled]}>
            {isLoggingOut ? <ActivityIndicator color={COLORS.teal} /> : <Text style={styles.logoutText}>Log out</Text>}
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  page: { flexGrow: 1, paddingHorizontal: 22, paddingVertical: 12 },
  content: { flexGrow: 1, width: '100%', maxWidth: 520, alignSelf: 'center', justifyContent: 'space-between', gap: 8 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  heading: { color: COLORS.text, fontSize: 26, fontWeight: '800', marginTop: 3, letterSpacing: -0.5 },
  editButton: { backgroundColor: '#E7F3F1', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  editButtonText: { color: COLORS.tealDark, fontSize: 12, fontWeight: '800' },
  loadingCard: { minHeight: 150, backgroundColor: COLORS.surface, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 10 },
  mutedText: { color: COLORS.muted, fontSize: 14 },
  profileCard: { backgroundColor: COLORS.surface, borderColor: COLORS.border, borderWidth: 1, borderRadius: 20, padding: 14, shadowColor: '#173A3A', shadowOpacity: 0.04, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  profileSummary: { flexDirection: 'row', alignItems: 'center' },
  avatarFrame: { width: 82, height: 82, borderRadius: 41, borderWidth: 3, borderColor: '#E7F3F1', backgroundColor: '#DCEDEA', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatar: { width: '100%', height: '100%' },
  avatarInitials: { color: COLORS.tealDark, fontSize: 32, fontWeight: '800' },
  profileDetails: { flex: 1, marginLeft: 12 },
  welcome: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  doctorName: { color: COLORS.text, fontSize: 19, fontWeight: '800', marginTop: 2 },
  badge: { alignSelf: 'flex-start', borderRadius: 16, backgroundColor: '#EAF5F3', paddingHorizontal: 8, paddingVertical: 4, marginTop: 5 },
  badgeText: { color: COLORS.tealDark, fontSize: 10, fontWeight: '700' },
  hospitalText: { color: COLORS.muted, fontSize: 12, marginTop: 4 },
  primaryButton: { minHeight: 42, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: COLORS.teal, marginTop: 10 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  errorCard: { backgroundColor: COLORS.errorBackground, borderRadius: 16, padding: 14, gap: 8 },
  errorText: { color: COLORS.error, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  retryButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderColor: COLORS.teal, borderWidth: 1 },
  retryText: { color: COLORS.teal, fontWeight: '800' },
  patientGrid: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  patientCard: { flex: 1, minHeight: 112, backgroundColor: COLORS.surface, borderColor: COLORS.border, borderWidth: 1, borderRadius: 16, padding: 10, alignItems: 'center', justifyContent: 'center', gap: 4 },
  patientCardIcon: { fontSize: 22, lineHeight: 22, color: COLORS.teal },
  patientCardTitle: { color: COLORS.text, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  patientCount: { color: COLORS.teal, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  newPatientRow: { flexDirection: 'row', gap: 12 },
  mlcButton: { backgroundColor: COLORS.error },
  newPatientButton: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: COLORS.teal },
  newPatientText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  sharedButton: { minHeight: 46, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderColor: COLORS.teal, borderWidth: 1, backgroundColor: COLORS.surface },
  sharedBadge: { minWidth: 24, overflow: 'hidden', borderRadius: 12, backgroundColor: COLORS.error, color: '#FFFFFF', fontSize: 13, lineHeight: 24, fontWeight: '800', textAlign: 'center', paddingHorizontal: 6 },
  logoutButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderColor: COLORS.border, borderWidth: 1, backgroundColor: COLORS.surface },
  logoutText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.6 },
});
