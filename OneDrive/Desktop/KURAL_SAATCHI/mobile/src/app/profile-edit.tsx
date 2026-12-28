import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { UsernameCard } from '@/components/username-card';
import { useAuth } from '@/contexts/auth-context';
import { supabase } from '../../lib/supabase';

const AVATAR_BUCKET = 'avatars';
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

type DoctorProfile = {
  full_name: string;
  hospital: string;
  specialization: string;
  avatar_url: string | null;
};

export default function ProfileEditScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const [doctor, setDoctor] = useState<DoctorProfile | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fullName, setFullName] = useState('');
  const [hospital, setHospital] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    let active = true;
    const userId = session?.user.id;
    if (!userId) return () => { active = false; };

    const loadProfile = async () => {
      const { data, error } = await supabase
        .from('doctors')
        .select('full_name, hospital, specialization, avatar_url')
        .eq('id', userId)
        .maybeSingle();

      if (!active) return;

      if (data) {
        const profile = data as DoctorProfile;
        setDoctor(profile);
        setAvatarUrl(profile.avatar_url ?? null);
        setFullName(profile.full_name);
        setHospital(profile.hospital);
        setSpecialization(profile.specialization);
        setErrorMessage('');
        setIsLoading(false);
        return;
      }

      // The signup trigger normally creates this row. This fallback preserves
      // the details collected during signup if the trigger was slightly delayed.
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
          const normalized = upsertError.message.toLowerCase();
          if (normalized.includes('permission denied') || normalized.includes('row-level security')) {
            setErrorMessage('Supabase denied access to doctors. Grant authenticated SELECT/INSERT/UPDATE privileges and add the doctors INSERT/SELECT/UPDATE RLS policies, then rerun the signup trigger SQL.');
          } else {
            setErrorMessage(`Could not restore your signup profile: ${upsertError.message}`);
          }
        } else {
          setDoctor(signupProfile);
          setAvatarUrl(null);
          setFullName(signupProfile.full_name);
          setHospital(signupProfile.hospital);
          setSpecialization(signupProfile.specialization);
        }
      } else if (error) {
        setErrorMessage('Could not load your profile. Please verify the doctors table and access policy.');
      }
      setIsLoading(false);
    };

    void loadProfile();
    return () => { active = false; };
  }, [session?.user.id, session?.user.user_metadata]);

  const choosePhoto = async () => {
    setErrorMessage('');
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setErrorMessage('Photo-library permission is required to upload a profile photo.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (!result.canceled) setSelectedPhoto(result.assets[0]);
  };

  const saveProfile = async () => {
    const userId = session?.user.id;
    if (!userId) return;

    const trimmedName = fullName.trim();
    const trimmedHospital = hospital.trim();
    const trimmedSpecialization = specialization.trim();

    setErrorMessage('');
    setSuccessMessage('');

    if (!trimmedName) {
      setErrorMessage('Full name is required.');
      return;
    }
    if (!trimmedHospital) {
      setErrorMessage('Hospital / clinic cannot be blank.');
      return;
    }
    if (!trimmedSpecialization) {
      setErrorMessage('Specialization cannot be blank.');
      return;
    }

    setIsSaving(true);
    try {
      let nextAvatarUrl = avatarUrl;

      if (selectedPhoto) {
        const mimeType = selectedPhoto.mimeType?.startsWith('image/')
          ? selectedPhoto.mimeType
          : 'image/jpeg';
        const extensionByMimeType: Record<string, string> = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
          'image/heic': 'heic',
        };
        const extension = extensionByMimeType[mimeType] || 'jpg';
        const objectPath = `${userId}/profile-${Date.now()}.${extension}`;

        const imageResponse = await fetch(selectedPhoto.uri);
        if (!imageResponse.ok) throw new Error('Unable to read the selected photo.');
        const imageData = await imageResponse.arrayBuffer();

        const { error: uploadError } = await supabase.storage
          .from(AVATAR_BUCKET)
          .upload(objectPath, imageData, {
            contentType: mimeType,
            cacheControl: '3600',
            upsert: false,
          });
        if (uploadError) throw uploadError;

        const publicUrl = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(objectPath).data.publicUrl;
        nextAvatarUrl = `${publicUrl}?v=${Date.now()}`;
      }

      const { error: updateError } = await supabase
        .from('doctors')
        .update({
          full_name: trimmedName,
          hospital: trimmedHospital,
          specialization: trimmedSpecialization,
          avatar_url: nextAvatarUrl,
        })
        .eq('id', userId);
      if (updateError) throw updateError;

      setAvatarUrl(nextAvatarUrl);
      setSelectedPhoto(null);
      setSuccessMessage('Profile updated successfully.');
      setTimeout(() => router.back(), 650);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const normalized = message.toLowerCase();
      if (normalized.includes('bucket') || normalized.includes('policy') || normalized.includes('row-level') || normalized.includes('violates')) {
        setErrorMessage('Profile photo upload is blocked by Supabase Storage. Create a public "avatars" bucket, then allow authenticated INSERTs in it for folders named after the signed-in user ID.');
      } else if (normalized.includes('not found') || normalized.includes('does not exist')) {
        setErrorMessage('The "avatars" Storage bucket does not exist. Create it as public in Supabase Storage, then try again.');
      } else {
        setErrorMessage(message || 'The profile could not be saved. Please try again.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const photoUri = selectedPhoto?.uri ?? avatarUrl;

  return (
    <SafeAreaView style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Edit profile', headerShown: false }} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.backButton}>
              <Text style={styles.backText}>‹  Dashboard</Text>
            </Pressable>
            <Text style={styles.eyebrow}>YOUR PROFILE</Text>
            <Text style={styles.title}>Edit profile</Text>
            <Text style={styles.subtitle}>Update your name, hospital, specialization, and profile photo.</Text>

            {isLoading ? (
              <View style={styles.loadingState}><ActivityIndicator color={COLORS.teal} size="large" /></View>
            ) : (
              <>
                <View style={styles.detailsCard}>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.detailLabel}>FULL NAME *</Text>
                    <TextInput
                      value={fullName}
                      onChangeText={(value) => { setFullName(value); setSuccessMessage(''); }}
                      style={styles.textInput}
                      placeholder="Full name"
                      placeholderTextColor={COLORS.muted}
                      autoCapitalize="words"
                    />
                  </View>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.detailLabel}>HOSPITAL / CLINIC *</Text>
                    <TextInput
                      value={hospital}
                      onChangeText={(value) => { setHospital(value); setSuccessMessage(''); }}
                      style={styles.textInput}
                      placeholder="Hospital or clinic"
                      placeholderTextColor={COLORS.muted}
                      autoCapitalize="words"
                    />
                  </View>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.detailLabel}>SPECIALIZATION *</Text>
                    <TextInput
                      value={specialization}
                      onChangeText={(value) => { setSpecialization(value); setSuccessMessage(''); }}
                      style={styles.textInput}
                      placeholder="Specialization"
                      placeholderTextColor={COLORS.muted}
                      autoCapitalize="words"
                    />
                  </View>
                </View>

                {session ? <UsernameCard doctorId={session.user.id} /> : null}

                <View style={styles.photoCard}>
                  <Pressable onPress={choosePhoto} accessibilityRole="button" accessibilityLabel="Choose profile photo">
                    <View style={styles.avatarFrame}>
                      {photoUri ? (
                        <Image source={{ uri: photoUri }} style={styles.avatar} contentFit="cover" />
                      ) : (
                        <Text style={styles.avatarInitial}>{doctor?.full_name?.trim().charAt(0).toUpperCase() || '+'}</Text>
                      )}
                    </View>
                  </Pressable>
                  <Text style={styles.photoHint}>Choose a clear, square photo</Text>
                  <Pressable onPress={choosePhoto} style={({ pressed }) => [styles.photoButton, pressed && styles.pressed]}>
                    <Text style={styles.photoButtonText}>{photoUri ? 'Change photo' : 'Add photo'}</Text>
                  </Pressable>
                </View>

                {successMessage ? <Text accessibilityRole="alert" style={styles.successText}>{successMessage}</Text> : null}
                {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={isSaving}
                  onPress={saveProfile}
                  style={({ pressed }) => [styles.saveButton, pressed && !isSaving && styles.pressed, isSaving && styles.disabled]}>
                  {isSaving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>Save profile</Text>}
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, padding: 22, paddingBottom: 36 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  backButton: { alignSelf: 'flex-start', paddingVertical: 8, marginBottom: 18 },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: COLORS.text, fontSize: 30, fontWeight: '800', marginTop: 6 },
  subtitle: { color: COLORS.muted, fontSize: 15, lineHeight: 22, marginTop: 7, marginBottom: 22 },
  loadingState: { flex: 1, minHeight: 300, alignItems: 'center', justifyContent: 'center' },
  detailsCard: { backgroundColor: COLORS.surface, borderRadius: 20, borderColor: COLORS.border, borderWidth: 1, padding: 18, marginBottom: 16 },
  fieldGroup: { marginBottom: 16 },
  detailLabel: { color: COLORS.muted, fontSize: 13, fontWeight: '500' },
  textInput: { backgroundColor: '#F9FBFC', borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, paddingVertical: 12, paddingHorizontal: 16, fontSize: 15, color: COLORS.text },
  photoCard: { alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: 20, borderColor: COLORS.border, borderWidth: 1, padding: 20, marginBottom: 16 },
  avatarFrame: { width: 104, height: 104, borderRadius: 52, borderWidth: 4, borderColor: '#E7F3F1', backgroundColor: '#DCEDEA', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatar: { width: '100%', height: '100%' },
  avatarInitial: { color: COLORS.teal, fontSize: 40, fontWeight: '400' },
  photoHint: { color: COLORS.muted, fontSize: 13, marginTop: 4 },
  photoButton: { borderRadius: 12, backgroundColor: '#EAF5F3', paddingHorizontal: 16, paddingVertical: 10, marginTop: 13 },
  photoButtonText: { color: COLORS.tealDark, fontSize: 13, fontWeight: '800' },
  errorText: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  successText: { color: '#4CAF50', fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  saveButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal, marginTop: 4 },
  saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.6 },
});
