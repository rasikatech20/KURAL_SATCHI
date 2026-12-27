import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  addFavourite,
  listAllTemplates,
  listFavourites,
  listTopTemplates,
  removeFavourite,
  searchTemplates,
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
  starActive: '#D97706',
};

export default function TopTemplatesScreen() {
  const router = useRouter();
  const [topTemplates, setTopTemplates] = useState<Template[]>([]);
  const [allTemplates, setAllTemplates] = useState<Template[]>([]);
  const [favouriteIds, setFavouriteIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Template[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const [top, all, favs] = await Promise.all([
        listTopTemplates(),
        listAllTemplates(),
        listFavourites(),
      ]);
      setTopTemplates(top);
      setAllTemplates(all);
      setFavouriteIds(new Set(favs.map((f) => f.templateId)));
    } catch (error) {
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

  // 300ms debounced search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(() => {
      void searchTemplates(trimmed)
        .then((results) => {
          setSearchResults(results);
        })
        .catch((err: unknown) => {
          setErrorMessage(err instanceof Error ? err.message : 'Search failed.');
        })
        .finally(() => {
          setIsSearching(false);
        });
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const toggleFavourite = async (templateId: string) => {
    if (busyId) return;
    const wasFav = favouriteIds.has(templateId);
    setBusyId(templateId);
    setErrorMessage('');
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

  const renderTemplateCard = (template: Template, rank?: number) => {
    const isFav = favouriteIds.has(template.id);
    const isBusy = busyId === template.id;
    const authorLabel = template.isBuiltin
      ? 'Built-in'
      : template.authorName
        ? `by ${template.authorName}`
        : 'Published';

    return (
      <Pressable
        key={`${rank ?? 'all'}-${template.id}`}
        accessibilityRole="button"
        onPress={() => router.push(`/template-preview/${template.id}` as never)}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
        <View style={styles.cardTop}>
          {rank !== undefined ? (
            <View style={styles.rankBadge}>
              <Text style={styles.rankText}>{rank}</Text>
            </View>
          ) : null}
          <View style={styles.cardTitleWrap}>
            <Text style={styles.cardName} numberOfLines={2}>
              {template.name}
            </Text>
            <Text style={styles.cardMeta}>
              {template.category} • Used {template.usageCount} {template.usageCount === 1 ? 'time' : 'times'} • {authorLabel}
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
            style={({ pressed }) => [styles.starButton, pressed && styles.pressed, isBusy && styles.disabled]}>
            <Text style={[styles.starIcon, isFav && styles.starActive]}>
              {isFav ? '⭐' : '☆'}
            </Text>
          </Pressable>
        </View>
        {template.description ? (
          <Text style={styles.cardDescription} numberOfLines={2}>
            {template.description}
          </Text>
        ) : null}
      </Pressable>
    );
  };

  const isSearchActive = searchQuery.trim().length > 0;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.content}>
          <View style={styles.header}>
            <Text style={styles.eyebrow}>KURAL SATCHI</Text>
            <Text style={styles.title}>Top Templates</Text>
            <Text style={styles.subtitle}>Discover templates. Tap any template to preview or star it.</Text>
          </View>

          <View style={styles.searchWrap}>
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search templates by name, category…"
              placeholderTextColor={COLORS.muted}
              style={styles.searchInput}
              autoCapitalize="none"
              clearButtonMode="while-editing"
            />
          </View>

          {errorMessage ? <Text style={styles.inlineError}>{errorMessage}</Text> : null}

          {isLoading ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={COLORS.teal} />
              <Text style={styles.loadingText}>Loading templates...</Text>
            </View>
          ) : isSearchActive ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Search results</Text>
              {isSearching ? (
                <ActivityIndicator color={COLORS.teal} />
              ) : searchResults.length === 0 ? (
                <Text style={styles.emptyText}>No matching templates found.</Text>
              ) : (
                <View style={styles.list}>
                  {searchResults.map((tpl) => renderTemplateCard(tpl))}
                </View>
              )}
            </View>
          ) : (
            <>
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>🏆 Top 5 templates</Text>
                <View style={styles.list}>
                  {topTemplates.map((tpl, idx) => renderTemplateCard(tpl, idx + 1))}
                </View>
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>📚 All templates</Text>
                <View style={styles.list}>
                  {allTemplates.map((tpl) => renderTemplateCard(tpl))}
                </View>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 36 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 16 },
  header: { gap: 4 },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 28, fontWeight: '800' },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  searchWrap: { width: '100%' },
  searchInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    fontSize: 15,
    color: COLORS.text,
  },
  section: { gap: 10 },
  sectionTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  list: { gap: 10 },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rankBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#EAF5F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  cardTitleWrap: { flex: 1, gap: 2 },
  cardName: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  cardMeta: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  cardDescription: { color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  starButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  starIcon: { fontSize: 22, color: COLORS.muted },
  starActive: { color: COLORS.starActive },
  loadingState: { alignItems: 'center', paddingVertical: 32, gap: 10 },
  loadingText: { color: COLORS.muted, fontSize: 14 },
  emptyText: { color: COLORS.muted, fontSize: 14, paddingVertical: 12 },
  inlineError: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
  },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.5 },
});
