import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../../contexts/auth-context';
import {
  addFavourite,
  customiseTemplate,
  duplicateTemplate,
  listFavourites,
  listMyTemplates,
  removeFavourite,
  setArchived,
  type Favourite,
  type Template,
} from '../../../lib/templatesStore';

const COLORS = {
  background: '#F6FAF9',
  surface: '#FFFFFF',
  teal: '#087F78',
  text: '#173A3A',
  muted: '#647C7C',
  border: '#DDE9E7',
  error: '#A93232',
  errorBackground: '#FFF2F1',
  toastBg: '#173A3A',
};

export default function FavouritesScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const currentDoctorId = session?.user?.id ?? null;

  const [favourites, setFavourites] = useState<Favourite[]>([]);
  const [myTemplates, setMyTemplates] = useState<Template[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [undoTemplateId, setUndoTemplateId] = useState<string | null>(null);

  const showToast = (msg: string, undoId: string | null = null) => {
    setToastMessage(msg);
    setUndoTemplateId(undoId);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => {
      setToastMessage(null);
      setUndoTemplateId(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const load = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const [favs, mine] = await Promise.all([listFavourites(), listMyTemplates()]);
      setFavourites(favs);
      setMyTemplates(mine);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to load workspace.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const handleUnfavourite = async (templateId: string, name: string) => {
    if (busyId) return;
    setBusyId(templateId);
    setErrorMessage('');
    const prev = favourites;
    setFavourites((curr) => curr.filter((f) => f.templateId !== templateId));
    try {
      await removeFavourite(templateId);
      showToast(`Removed "${name}" from favourites.`, templateId);
    } catch (error) {
      setFavourites(prev);
      setErrorMessage(error instanceof Error ? error.message : 'Could not remove favourite.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUndoUnfavourite = async () => {
    if (!undoTemplateId) return;
    const idToRestore = undoTemplateId;
    setToastMessage(null);
    setUndoTemplateId(null);
    try {
      await addFavourite(idToRestore);
      await load();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not undo.');
    }
  };

  const handleCustomise = async (template: Template) => {
    if (busyId) return;
    setBusyId(template.id);
    setErrorMessage('');
    try {
      const { id, duplicated } = await customiseTemplate(template);
      if (duplicated) {
        showToast("Your own copy was created. The original isn't changed.");
      }
      router.push(`/template-editor/${id}` as never);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not customise template.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyAndEdit = async (template: Template) => {
    if (busyId) return;
    setBusyId(template.id);
    setErrorMessage('');
    try {
      const copy = await duplicateTemplate(template.id);
      await addFavourite(copy.id).catch(() => {});
      showToast("Your own copy was created. The original isn't changed.");
      router.push(`/template-editor/${copy.id}` as never);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not copy template.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleArchive = async (template: Template) => {
    if (busyId) return;
    setBusyId(template.id);
    setErrorMessage('');
    try {
      await setArchived(template.id, !template.isArchived);
      await load();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not update archive status.');
    } finally {
      setBusyId(null);
    }
  };

  const getBadges = (tpl: Template): string[] => {
    const badges: string[] = [];
    if (tpl.isBuiltin) badges.push('Built-in');
    else if (tpl.isPublished) badges.push('Published');
    else badges.push('Draft');
    if (tpl.isArchived) badges.push('Archived');
    return badges;
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <View style={styles.header}>
            <Text style={styles.eyebrow}>WORKSPACE</Text>
            <Text style={styles.title}>Favourites</Text>
            <Text style={styles.subtitle}>
              Customise templates into your own drafts or create new ones.
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/template-editor/new' as never)}
            style={({ pressed }) => [styles.createButton, pressed && styles.pressed]}>
            <Text style={styles.createButtonText}>+ Create new template</Text>
          </Pressable>

          {errorMessage ? <Text style={styles.inlineError}>{errorMessage}</Text> : null}

          {isLoading ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={COLORS.teal} />
              <Text style={styles.loadingText}>Loading workspace...</Text>
            </View>
          ) : (
            <>
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>⭐ My favourites</Text>
                {favourites.length === 0 ? (
                  <View style={styles.emptyState}>
                    <Text style={styles.emptyText}>
                      No favourites yet. Star templates in Top templates, or create your own.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.list}>
                    {favourites.map((fav) => {
                      const tpl = fav.template;
                      const isMyDraft =
                        tpl.createdBy === currentDoctorId && !tpl.isPublished && !tpl.isBuiltin;
                      const isBusy = busyId === tpl.id;
                      const badges = getBadges(tpl);

                      return (
                        <Pressable
                          key={fav.templateId}
                          accessibilityRole="button"
                          onPress={() => router.push(`/template-preview/${tpl.id}` as never)}
                          style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
                          <View style={styles.cardTop}>
                            <View style={styles.cardTitleWrap}>
                              <Text style={styles.cardName}>{tpl.name}</Text>
                              <View style={styles.badgesRow}>
                                {badges.map((b) => (
                                  <View key={b} style={styles.badge}>
                                    <Text style={styles.badgeText}>{b}</Text>
                                  </View>
                                ))}
                              </View>
                            </View>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Remove ${tpl.name} from favourites`}
                              disabled={isBusy}
                              onPress={(e) => {
                                e.stopPropagation();
                                void handleUnfavourite(tpl.id, tpl.name);
                              }}
                              style={styles.starBtn}>
                              <Text style={styles.starIcon}>⭐</Text>
                            </Pressable>
                          </View>

                          <View style={styles.actionsRow}>
                            <Pressable
                              accessibilityRole="button"
                              disabled={isBusy}
                              onPress={(e) => {
                                e.stopPropagation();
                                void handleCustomise(tpl);
                              }}
                              style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
                              <Text style={styles.actionBtnText}>
                                {isMyDraft ? '✏️ Edit' : '✏️ Customise'}
                              </Text>
                            </Pressable>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>📝 My templates</Text>
                {myTemplates.length === 0 ? (
                  <View style={styles.emptyState}>
                    <Text style={styles.emptyText}>
                      You haven&apos;t created any custom templates yet.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.list}>
                    {myTemplates.map((tpl) => {
                      const isBusy = busyId === tpl.id;
                      const badges = getBadges(tpl);

                      return (
                        <Pressable
                          key={tpl.id}
                          accessibilityRole="button"
                          onPress={() => router.push(`/template-preview/${tpl.id}` as never)}
                          style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
                          <View style={styles.cardTitleWrap}>
                            <Text style={styles.cardName}>{tpl.name}</Text>
                            <View style={styles.badgesRow}>
                              {badges.map((b) => (
                                <View key={b} style={styles.badge}>
                                  <Text style={styles.badgeText}>{b}</Text>
                                </View>
                              ))}
                            </View>
                          </View>

                          <View style={styles.actionsRow}>
                            {!tpl.isPublished ? (
                              <Pressable
                                accessibilityRole="button"
                                disabled={isBusy}
                                onPress={(e) => {
                                  e.stopPropagation();
                                  router.push(`/template-editor/${tpl.id}` as never);
                                }}
                                style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
                                <Text style={styles.actionBtnText}>✏️ Edit</Text>
                              </Pressable>
                            ) : (
                              <>
                                <View style={styles.lockedPill}>
                                  <Text style={styles.lockedText}>🔒 Published</Text>
                                </View>
                                <Pressable
                                  accessibilityRole="button"
                                  disabled={isBusy}
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    void handleToggleArchive(tpl);
                                  }}
                                  style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
                                  <Text style={styles.actionBtnText}>
                                    {tpl.isArchived ? 'Unarchive' : 'Archive'}
                                  </Text>
                                </Pressable>
                                <Pressable
                                  accessibilityRole="button"
                                  disabled={isBusy}
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    void handleCopyAndEdit(tpl);
                                  }}
                                  style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
                                  <Text style={styles.actionBtnText}>Copy & edit</Text>
                                </Pressable>
                              </>
                            )}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            </>
          )}
        </View>
      </ScrollView>

      {toastMessage ? (
        <View style={styles.toast}>
          <Text style={styles.toastText}>{toastMessage}</Text>
          {undoTemplateId ? (
            <Pressable onPress={() => void handleUndoUnfavourite()} style={styles.undoBtn}>
              <Text style={styles.undoText}>Undo</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 80 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 16 },
  header: { gap: 4 },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 28, fontWeight: '800' },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  createButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  createButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  section: { gap: 10 },
  sectionTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  list: { gap: 10 },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  cardTitleWrap: { flex: 1, gap: 6 },
  cardName: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  badge: {
    backgroundColor: '#EAF5F3',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { color: COLORS.teal, fontSize: 11, fontWeight: '800' },
  starBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  starIcon: { fontSize: 20 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  actionBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: { color: COLORS.teal, fontSize: 13, fontWeight: '800' },
  lockedPill: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#EEF2F1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  emptyState: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 18,
  },
  emptyText: { color: COLORS.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  loadingState: { alignItems: 'center', paddingVertical: 32, gap: 10 },
  loadingText: { color: COLORS.muted, fontSize: 14 },
  inlineError: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
  },
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 18,
    backgroundColor: COLORS.toastBg,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  toastText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', flex: 1 },
  undoBtn: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 8 },
  undoText: { color: '#5EEAD4', fontSize: 14, fontWeight: '800' },
  pressed: { opacity: 0.78 },
});
