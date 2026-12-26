import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  addFavourite,
  listBuiltinTemplates,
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

export default function TemplatesScreen() {
  const router = useRouter();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [favouriteIds, setFavouriteIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const [builtins, favs] = await Promise.all([listBuiltinTemplates(), listMyFavourites()]);
      setTemplates(builtins);
      setFavouriteIds(new Set(favs.map((f) => f.templateId)));
    } catch (error) {
      setTemplates([]);
      setFavouriteIds(new Set());
      setErrorMessage(error instanceof Error ? error.message : 'Unable to load templates.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const toggleFavourite = async (templateId: string) => {
    if (busyId) return;
    const wasFav = favouriteIds.has(templateId);
    setBusyId(templateId);
    setErrorMessage('');
    // optimistic update
    setFavouriteIds((prev) => {
      const next = new Set(prev);
      if (wasFav) next.delete(templateId);
      else next.add(templateId);
      return next;
    });
    try {
      if (wasFav) await removeFavourite(templateId);
      else await addFavourite(templateId);
    } catch (error) {
      // revert
      setFavouriteIds((prev) => {
        const next = new Set(prev);
        if (wasFav) next.add(templateId);
        else next.delete(templateId);
        return next;
      });
      setErrorMessage(error instanceof Error ? error.message : 'Could not update favourite.');
    } finally {
      setBusyId(null);
    }
  };

  const header = useMemo(
    () => (
      <View style={styles.header}>
        <Text style={styles.eyebrow}>KURAL SATCHI</Text>
        <Text style={styles.title}>Top Templates</Text>
        <Text style={styles.subtitle}>Predefined clinical templates. Tap to preview, or save to favourites.</Text>
      </View>
    ),
    [],
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          {header}

          {isLoading ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={COLORS.teal} />
              <Text style={styles.loadingText}>Loading templates...</Text>
            </View>
          ) : errorMessage && templates.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>Could not load templates.</Text>
              <Text style={styles.emptyText}>{errorMessage}</Text>
              <Pressable onPress={() => void load()} style={styles.retryButton}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.list}>
              {errorMessage ? <Text style={styles.inlineError}>{errorMessage}</Text> : null}
              {templates.map((template) => {
                const isFav = favouriteIds.has(template.id);
                const isBusy = busyId === template.id;
                return (
                  <Pressable
                    key={template.id}
                    accessibilityRole="button"
                    onPress={() => router.push(`/template-preview/${template.id}` as never)}
                    style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
                    <View style={styles.cardTop}>
                      <View style={styles.cardTitleWrap}>
                        <Text style={styles.cardName} numberOfLines={2}>{template.name}</Text>
                        <Text style={styles.cardMeta}>
                          {template.fields.length} {template.fields.length === 1 ? 'section' : 'sections'}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={isFav ? `Remove ${template.name} from favourites` : `Add ${template.name} to favourites`}
                        disabled={isBusy}
                        onPress={(e) => {
                          e.stopPropagation();
                          void toggleFavourite(template.id);
                        }}
                        hitSlop={8}
                        style={({ pressed }) => [styles.heartButton, pressed && styles.heartPressed, isBusy && styles.disabled]}>
                        <Text style={[styles.heartIcon, isFav ? styles.heartIconActive : styles.heartIconInactive]}>
                          {isFav ? '\u2665' : '\u2661'}
                        </Text>
                      </Pressable>
                    </View>
                    {template.description ? (
                      <Text style={styles.cardDescription} numberOfLines={2}>{template.description}</Text>
                    ) : null}
                    <Text style={styles.openText}>Open preview</Text>
                  </Pressable>
                );
              })}
              {templates.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyTitle}>No templates available.</Text>
                  <Text style={styles.emptyText}>Built-in templates will appear here once they are configured.</Text>
                </View>
              ) : null}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 22, paddingBottom: 36 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center' },
  header: { marginBottom: 18 },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 30, fontWeight: '800', marginTop: 8 },
  subtitle: { color: COLORS.muted, fontSize: 15, lineHeight: 22, marginTop: 8 },
  loadingState: { minHeight: 240, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: COLORS.muted, fontSize: 14 },
  list: { gap: 12 },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  pressed: { opacity: 0.82 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  cardTitleWrap: { flex: 1 },
  cardName: { color: COLORS.text, fontSize: 17, fontWeight: '800', lineHeight: 22 },
  cardMeta: { color: COLORS.teal, fontSize: 12, fontWeight: '800', marginTop: 4 },
  heartButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F3F8F7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heartPressed: { opacity: 0.7 },
  heartIcon: { fontSize: 22, lineHeight: 24 },
  heartIconActive: { color: '#D45A6A' },
  heartIconInactive: { color: '#9AAEAC' },
  cardDescription: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  openText: { color: COLORS.teal, fontSize: 13, fontWeight: '800', marginTop: 2 },
  emptyState: {
    minHeight: 200,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: 20,
    gap: 8,
  },
  emptyTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: COLORS.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  inlineError: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, fontSize: 13, lineHeight: 18 },
  retryButton: { marginTop: 6, minHeight: 40, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: COLORS.teal },
  retryText: { color: COLORS.teal, fontWeight: '800', fontSize: 14 },
  disabled: { opacity: 0.5 },
});
