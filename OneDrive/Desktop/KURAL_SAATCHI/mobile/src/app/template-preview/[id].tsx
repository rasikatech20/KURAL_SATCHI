import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  addFavourite,
  getTemplate,
  listMyFavourites,
  removeFavourite,
  type Template,
} from '../../../lib/templatesStore';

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

export default function TemplatePreviewScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const templateId = Array.isArray(id) ? id[0] : id;

  const [template, setTemplate] = useState<Template | null>(null);
  const [isFavourite, setIsFavourite] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const load = useCallback(async () => {
    if (!templateId) {
      setTemplate(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    try {
      const [loadedTemplate, favs] = await Promise.all([
        getTemplate(templateId),
        listMyFavourites(),
      ]);
      setTemplate(loadedTemplate);
      setIsFavourite(favs.some((fav) => fav.templateId === templateId));
    } catch (error) {
      setTemplate(null);
      setErrorMessage(error instanceof Error ? error.message : 'Unable to load template.');
    } finally {
      setIsLoading(false);
    }
  }, [templateId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const toggleFavourite = async () => {
    if (!template || isBusy) return;
    const wasFav = isFavourite;
    setIsBusy(true);
    setErrorMessage('');
    setIsFavourite(!wasFav);
    try {
      if (wasFav) await removeFavourite(template.id);
      else await addFavourite(template.id);
    } catch (error) {
      setIsFavourite(wasFav);
      setErrorMessage(error instanceof Error ? error.message : 'Could not update favourite.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Template Preview', headerShown: false }} />
      {isLoading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.teal} />
          <Text style={styles.loadingText}>Loading template...</Text>
        </View>
      ) : !template ? (
        <View style={styles.centerState}>
          <Text style={styles.notFoundTitle}>
            {errorMessage ? 'Could not load template.' : 'Template not found.'}
          </Text>
          {errorMessage ? <Text style={styles.notFoundText}>{errorMessage}</Text> : null}
          <View style={styles.notFoundActions}>
            {errorMessage ? (
              <Pressable onPress={() => void load()} style={styles.retryButton}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => router.back()} style={styles.backButtonOnly}>
              <Text style={styles.backButtonText}>Go back</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.content}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.back()}
              style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
              <Text style={styles.backText}>{'\u2190'} Back</Text>
            </Pressable>

            <View style={styles.headerCard}>
              <Text style={styles.eyebrow}>TEMPLATE PREVIEW</Text>
              <Text style={styles.title}>{template.name}</Text>
              {template.description ? (
                <Text style={styles.description}>{template.description}</Text>
              ) : null}
              <Text style={styles.meta}>
                {template.fields.length} {template.fields.length === 1 ? 'section' : 'sections'}
              </Text>
            </View>

            {errorMessage ? <Text style={styles.inlineError}>{errorMessage}</Text> : null}

            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={() => void toggleFavourite()}
              style={({ pressed }) => [
                styles.favButton,
                isFavourite ? styles.favButtonActive : styles.favButtonInactive,
                pressed && styles.pressed,
                isBusy && styles.disabled,
              ]}>
              <Text style={[styles.favHeart, isFavourite ? styles.favHeartActive : styles.favHeartInactive]}>
                {isFavourite ? '\u2665' : '\u2661'}
              </Text>
              <Text style={[styles.favButtonText, isFavourite ? styles.favButtonTextActive : styles.favButtonTextInactive]}>
                {isFavourite ? 'Remove from Favourites' : 'Add to Favourites'}
              </Text>
            </Pressable>

            <View style={styles.sectionsList}>
              {template.fields.map((field, index) => (
                <View key={`${field.heading}-${index}`} style={styles.sectionCard}>
                  <Text style={styles.sectionHeading}>{field.heading}</Text>
                  {field.hint ? <Text style={styles.sectionHint}>{field.hint}</Text> : null}
                </View>
              ))}

              <View style={[styles.sectionCard, styles.caretakerCard]}>
                <Text style={styles.sectionHeading}>Queries from caretaker</Text>
                <Text style={styles.caretakerNote}>Added automatically to every report.</Text>
              </View>
            </View>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 22, paddingBottom: 36 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 14 },
  backButton: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  headerCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 18,
    gap: 8,
  },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: COLORS.text, fontSize: 26, fontWeight: '800', lineHeight: 32 },
  description: { color: COLORS.muted, fontSize: 15, lineHeight: 22 },
  meta: { color: COLORS.teal, fontSize: 12, fontWeight: '800', marginTop: 2 },
  favButton: {
    minHeight: 52,
    borderRadius: 14,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
  },
  favButtonInactive: {
    backgroundColor: COLORS.teal,
    borderColor: COLORS.teal,
  },
  favButtonActive: {
    backgroundColor: '#FDF2F4',
    borderColor: '#EBC5CC',
  },
  favHeart: { fontSize: 20, lineHeight: 22 },
  favHeartInactive: { color: '#FFFFFF' },
  favHeartActive: { color: '#D45A6A' },
  favButtonText: { fontSize: 15, fontWeight: '800' },
  favButtonTextInactive: { color: '#FFFFFF' },
  favButtonTextActive: { color: '#A93245' },
  sectionsList: { gap: 10 },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  sectionHeading: { color: COLORS.text, fontSize: 16, fontWeight: '800', lineHeight: 22 },
  sectionHint: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  caretakerCard: {
    backgroundColor: '#EAF5F3',
    borderColor: '#CBE0DC',
  },
  caretakerNote: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  inlineError: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    lineHeight: 18,
  },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  loadingText: { color: COLORS.muted, fontSize: 14 },
  notFoundTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  notFoundText: { color: COLORS.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  notFoundActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: COLORS.teal, fontWeight: '800', fontSize: 14 },
  backButtonOnly: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.5 },
});
