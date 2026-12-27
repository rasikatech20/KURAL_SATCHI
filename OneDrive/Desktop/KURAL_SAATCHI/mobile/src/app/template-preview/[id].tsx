import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../../contexts/auth-context';
import {
  addFavourite,
  customiseTemplate,
  getTemplate,
  listFavourites,
  publishTemplate,
  removeFavourite,
  setArchived,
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
};

export default function TemplatePreviewScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const currentDoctorId = session?.user?.id ?? null;

  const { id } = useLocalSearchParams<{ id: string }>();
  const templateId = Array.isArray(id) ? id[0] : id;

  const [template, setTemplate] = useState<Template | null>(null);
  const [isFavourite, setIsFavourite] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Publish confirmation modal
  const [publishOpen, setPublishOpen] = useState(false);
  const [noPatientInfoChecked, setNoPatientInfoChecked] = useState(false);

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
        listFavourites(),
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

  const handleCustomise = async () => {
    if (!template || isBusy) return;
    setIsBusy(true);
    setErrorMessage('');
    try {
      const { id: targetId } = await customiseTemplate(template);
      router.push(`/template-editor/${targetId}` as never);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not customise template.');
    } finally {
      setIsBusy(false);
    }
  };

  const handlePublish = async () => {
    if (!template || isBusy || !noPatientInfoChecked) return;
    setIsBusy(true);
    setErrorMessage('');
    try {
      const updated = await publishTemplate(template.id);
      setTemplate(updated);
      setPublishOpen(false);
    } catch (error) {
      setPublishOpen(false);
      setErrorMessage(error instanceof Error ? error.message : 'Could not publish template.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!template || isBusy) return;
    setIsBusy(true);
    setErrorMessage('');
    try {
      const updated = await setArchived(template.id, !template.isArchived);
      setTemplate(updated);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not update archive status.');
    } finally {
      setIsBusy(false);
    }
  };

  const isMine = Boolean(template && template.createdBy === currentDoctorId);
  const isMyDraft = Boolean(template && isMine && !template.isPublished && !template.isBuiltin);
  const isMyPublished = Boolean(template && isMine && template.isPublished && !template.isBuiltin);

  const authorText = !template
    ? ''
    : template.isBuiltin
      ? 'Built-in'
      : isMine
        ? 'by you'
        : template.authorName
          ? `by ${template.authorName}`
          : 'Published';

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
          <Pressable onPress={() => router.back()} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Go back</Text>
          </Pressable>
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

            {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}

            <View style={styles.headerCard}>
              <Text style={styles.eyebrow}>{template.category.toUpperCase()}</Text>
              <Text style={styles.title}>{template.name}</Text>
              {template.description ? (
                <Text style={styles.description}>{template.description}</Text>
              ) : null}
              <Text style={styles.metaText}>
                {authorText} • Used {template.usageCount} {template.usageCount === 1 ? 'time' : 'times'}
              </Text>
            </View>

            <View style={styles.actionsGrid}>
              <Pressable
                accessibilityRole="button"
                disabled={isBusy}
                onPress={() => void toggleFavourite()}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
                <Text style={styles.secondaryButtonText}>
                  {isFavourite ? '⭐ Favourited' : '☆ Add to favourites'}
                </Text>
              </Pressable>

              {isMyDraft ? (
                <>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isBusy}
                    onPress={() => router.push(`/template-editor/${template.id}` as never)}
                    style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                    <Text style={styles.primaryButtonText}>✏️ Edit</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isBusy}
                    onPress={() => {
                      setNoPatientInfoChecked(false);
                      setPublishOpen(true);
                    }}
                    style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
                    <Text style={styles.secondaryButtonText}>Publish</Text>
                  </Pressable>
                </>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={isBusy}
                  onPress={() => void handleCustomise()}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                  <Text style={styles.primaryButtonText}>✏️ Customise</Text>
                </Pressable>
              )}
            </View>

            {isMyPublished ? (
              <View style={styles.lockedBanner}>
                <Text style={styles.lockedText}>
                  🔒 Published, locked. Copy it to make changes.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={isBusy}
                  onPress={() => void handleToggleArchive()}
                  style={({ pressed }) => [styles.archiveBtn, pressed && styles.pressed]}>
                  <Text style={styles.archiveBtnText}>
                    {template.isArchived ? 'Unarchive' : 'Archive'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Headings ({template.fields.length})</Text>
              <View style={styles.fieldsList}>
                {template.fields.map((field, idx) => (
                  <View key={`${field.heading}-${idx}`} style={styles.fieldCard}>
                    <Text style={styles.fieldHeading}>{field.heading}</Text>
                    {field.hint ? <Text style={styles.fieldHint}>{field.hint}</Text> : null}
                  </View>
                ))}
              </View>
            </View>
          </View>
        </ScrollView>
      )}

      <Modal visible={publishOpen} animationType="fade" transparent onRequestClose={() => setPublishOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Publish template?</Text>
            <Text style={styles.modalText}>
              Publishing makes this template visible to all doctors. It can&apos;t be edited afterwards (you can copy or archive it).
            </Text>

            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: noPatientInfoChecked }}
              onPress={() => setNoPatientInfoChecked((v) => !v)}
              style={styles.checkboxRow}>
              <View style={[styles.checkbox, noPatientInfoChecked && styles.checkboxChecked]}>
                {noPatientInfoChecked ? <Text style={styles.checkmark}>✓</Text> : null}
              </View>
              <Text style={styles.checkboxLabel}>
                This template contains no patient names or details.
              </Text>
            </Pressable>

            <View style={styles.modalActions}>
              <Pressable onPress={() => setPublishOpen(false)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={!noPatientInfoChecked || isBusy}
                onPress={() => void handlePublish()}
                style={[
                  styles.modalPublish,
                  (!noPatientInfoChecked || isBusy) && styles.disabled,
                ]}>
                <Text style={styles.modalPublishText}>Publish</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 20, paddingBottom: 40 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 14 },
  backButton: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  errorBanner: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
  },
  headerCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 18,
    gap: 6,
  },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '800' },
  description: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  metaText: { color: COLORS.muted, fontSize: 12, fontWeight: '700', marginTop: 4 },
  actionsGrid: { gap: 10 },
  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  secondaryButton: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  secondaryButtonText: { color: COLORS.teal, fontSize: 15, fontWeight: '800' },
  lockedBanner: {
    backgroundColor: '#EEF2F1',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  lockedText: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  archiveBtn: {
    alignSelf: 'flex-start',
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.teal,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  archiveBtnText: { color: COLORS.teal, fontSize: 13, fontWeight: '800' },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  sectionTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  fieldsList: { gap: 10 },
  fieldCard: {
    borderRadius: 12,
    backgroundColor: '#F7FAF9',
    padding: 12,
    gap: 4,
  },
  fieldHeading: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  fieldHint: { color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  loadingText: { color: COLORS.muted, fontSize: 14 },
  notFoundTitle: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  notFoundText: { color: COLORS.muted, fontSize: 14, textAlign: 'center' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23,58,58,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 22,
    gap: 14,
  },
  modalTitle: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  modalText: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: COLORS.teal },
  checkmark: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  checkboxLabel: { flex: 1, color: COLORS.text, fontSize: 13, fontWeight: '700' },
  modalActions: { flexDirection: 'row', gap: 10 },
  modalCancel: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: { color: COLORS.text, fontWeight: '800' },
  modalPublish: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPublishText: { color: '#FFFFFF', fontWeight: '800' },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.5 },
});
