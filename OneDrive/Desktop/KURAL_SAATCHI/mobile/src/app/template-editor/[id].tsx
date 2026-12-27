import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  addFavourite,
  createTemplate,
  getTemplate,
  publishTemplate,
  TEMPLATE_CATEGORIES,
  updateTemplate,
  type TemplateField,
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

const MAX_HEADINGS = 15;

export default function TemplateEditorScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const resolvedId = Array.isArray(id) ? id[0] : id;
  const isNew = resolvedId === 'new';

  const [loading, setLoading] = useState(!isNew);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Daily update');
  const [fields, setFields] = useState<TemplateField[]>([{ heading: '', hint: '' }]);
  const [basedOnName, setBasedOnName] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(false);

  const [previewMode, setPreviewMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const allowLeaveRef = useRef(false);

  const [publishOpen, setPublishOpen] = useState(false);
  const [noPatientInfoChecked, setNoPatientInfoChecked] = useState(false);

  const load = useCallback(async () => {
    if (isNew || !resolvedId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMessage('');
    try {
      const tpl = await getTemplate(resolvedId);
      if (!tpl) {
        setErrorMessage('Template not found.');
        return;
      }
      setName(tpl.name);
      setDescription(tpl.description);
      setCategory(tpl.category || 'Other');
      setFields(tpl.fields.length > 0 ? tpl.fields : [{ heading: '', hint: '' }]);
      setIsLocked(tpl.isPublished || tpl.isBuiltin);
      if (tpl.basedOn) {
        const orig = await getTemplate(tpl.basedOn).catch(() => null);
        if (orig) setBasedOnName(orig.name);
      }
      setDirty(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load template.');
    } finally {
      setLoading(false);
    }
  }, [isNew, resolvedId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Warn on leaving with unsaved changes.
  useEffect(() => {
    const addListener = navigation.addListener as unknown as (
      type: 'beforeRemove',
      listener: (event: {
        preventDefault: () => void;
        data: { action: Parameters<typeof navigation.dispatch>[0] };
      }) => void,
    ) => () => void;

    const unsubscribe = addListener('beforeRemove', (event) => {
      if (!dirty || allowLeaveRef.current) return;
      event.preventDefault();

      if (Platform.OS === 'web') {
        const leave =
          typeof window !== 'undefined' &&
          window.confirm('Discard unsaved changes to this template?');
        if (leave) {
          allowLeaveRef.current = true;
          navigation.dispatch(event.data.action);
        }
        return;
      }

      Alert.alert('Unsaved changes', 'Leave without saving your changes?', [
        { text: 'Keep editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            allowLeaveRef.current = true;
            navigation.dispatch(event.data.action);
          },
        },
      ]);
    });
    return unsubscribe;
  }, [dirty, navigation]);

  const validate = (): string | null => {
    const trimmedName = name.trim();
    if (!trimmedName) return 'Template name is required.';
    if (trimmedName.length > 60) return 'Template name must be 60 characters or less.';
    if (description.trim().length > 200) return 'Description must be 200 characters or less.';
    if (fields.length === 0) return 'Add at least 1 heading.';

    const seen = new Set<string>();
    for (let i = 0; i < fields.length; i += 1) {
      const h = fields[i].heading.trim();
      if (!h) return `Heading #${i + 1} cannot be empty.`;
      if (h.length > 60) return `Heading #${i + 1} must be 60 characters or less.`;
      if (fields[i].hint.trim().length > 200) {
        return `Hint for "${h}" must be 200 characters or less.`;
      }
      const lower = h.toLowerCase();
      if (seen.has(lower)) return `Duplicate heading: "${h}".`;
      seen.add(lower);
    }
    return null;
  };

  const cleanFields = (): TemplateField[] =>
    fields.map((f) => ({ heading: f.heading.trim(), hint: f.hint.trim() }));

  const handleSaveDraft = async (): Promise<string | null> => {
    const err = validate();
    if (err) {
      setErrorMessage(err);
      return null;
    }
    setIsSaving(true);
    setErrorMessage('');
    try {
      if (isNew) {
        const created = await createTemplate({
          name: name.trim(),
          description: description.trim(),
          category,
          fields: cleanFields(),
        });
        await addFavourite(created.id).catch(() => {});
        setDirty(false);
        allowLeaveRef.current = true;
        router.replace(`/template-editor/${created.id}` as never);
        return created.id;
      } else if (resolvedId) {
        await updateTemplate(resolvedId, {
          name: name.trim(),
          description: description.trim(),
          category,
          fields: cleanFields(),
        });
        setDirty(false);
        return resolvedId;
      }
      return null;
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Could not save draft.');
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!noPatientInfoChecked || isSaving) return;
    const savedId = await handleSaveDraft();
    if (!savedId) {
      setPublishOpen(false);
      return;
    }
    setIsSaving(true);
    setErrorMessage('');
    try {
      await publishTemplate(savedId);
      setPublishOpen(false);
      setDirty(false);
      allowLeaveRef.current = true;
      router.replace('/(tabs)/favourites' as never);
    } catch (e) {
      setPublishOpen(false);
      setErrorMessage(e instanceof Error ? e.message : 'Could not publish template.');
    } finally {
      setIsSaving(false);
    }
  };

  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setFields(next);
    setDirty(true);
  };

  const removeField = (index: number) => {
    if (fields.length <= 1) {
      setErrorMessage('A template must have at least 1 heading.');
      return;
    }
    setFields(fields.filter((_, i) => i !== index));
    setDirty(true);
  };

  const addField = () => {
    if (fields.length >= MAX_HEADINGS) {
      setErrorMessage(`Maximum ${MAX_HEADINGS} headings allowed.`);
      return;
    }
    setFields([...fields, { heading: '', hint: '' }]);
    setDirty(true);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <Stack.Screen options={{ title: 'Template Editor', headerShown: false }} />
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.teal} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Template Editor', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.content}>
          <View style={styles.topBar}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.back()}
              style={styles.backButton}>
              <Text style={styles.backText}>{'\u2190'} Back</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => setPreviewMode((p) => !p)}
              style={styles.previewToggle}>
              <Text style={styles.previewToggleText}>
                {previewMode ? 'Edit' : 'Preview'}
              </Text>
            </Pressable>
          </View>

          <Text style={styles.eyebrow}>{isNew ? 'NEW TEMPLATE' : 'EDIT DRAFT'}</Text>
          <Text style={styles.title}>{name.trim() || 'Untitled template'}</Text>

          {basedOnName ? (
            <Text style={styles.basedOnText}>Customised from: {basedOnName}</Text>
          ) : null}

          {isLocked ? (
            <Text style={styles.errorBanner}>
              This template is published and locked. Copy it from Favourites to make changes.
            </Text>
          ) : null}

          {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}

          {previewMode ? (
            <View style={styles.card}>
              <Text style={styles.previewMeta}>{category}</Text>
              <Text style={styles.previewTitle}>{name.trim() || 'Untitled template'}</Text>
              {description.trim() ? (
                <Text style={styles.previewDesc}>{description.trim()}</Text>
              ) : null}
              <View style={styles.fieldsList}>
                {fields.map((f, idx) => (
                  <View key={idx} style={styles.previewField}>
                    <Text style={styles.previewFieldHeading}>
                      {f.heading.trim() || `Heading #${idx + 1}`}
                    </Text>
                    {f.hint.trim() ? (
                      <Text style={styles.previewFieldHint}>{f.hint.trim()}</Text>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <>
              <View style={styles.card}>
                <Text style={styles.fieldLabel}>Template name *</Text>
                <TextInput
                  value={name}
                  onChangeText={(v) => {
                    setName(v);
                    setDirty(true);
                  }}
                  maxLength={60}
                  editable={!isLocked}
                  style={styles.input}
                  placeholder="e.g. Daily ICU Update"
                  placeholderTextColor={COLORS.muted}
                />

                <Text style={styles.fieldLabel}>Description</Text>
                <TextInput
                  value={description}
                  onChangeText={(v) => {
                    setDescription(v);
                    setDirty(true);
                  }}
                  maxLength={200}
                  editable={!isLocked}
                  style={[styles.input, styles.multiline]}
                  placeholder="Short summary of when to use this template"
                  placeholderTextColor={COLORS.muted}
                  multiline
                  textAlignVertical="top"
                />

                <Text style={styles.fieldLabel}>Category</Text>
                <View style={styles.chipsRow}>
                  {TEMPLATE_CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <Pressable
                        key={cat}
                        disabled={isLocked}
                        onPress={() => {
                          setCategory(cat);
                          setDirty(true);
                        }}
                        style={[styles.catChip, active && styles.catChipActive]}>
                        <Text style={[styles.catChipText, active && styles.catChipTextActive]}>
                          {cat}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>
                  Headings ({fields.length}/{MAX_HEADINGS})
                </Text>

                {fields.map((field, idx) => (
                  <View key={idx} style={styles.headingCard}>
                    <View style={styles.headingTopRow}>
                      <Text style={styles.headingIndex}>Heading #{idx + 1}</Text>
                      {!isLocked ? (
                        <View style={styles.reorderRow}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Move up"
                            disabled={idx === 0}
                            onPress={() => moveField(idx, -1)}
                            style={[styles.iconBtn, idx === 0 && styles.disabled]}>
                            <Text style={styles.iconBtnText}>↑</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Move down"
                            disabled={idx === fields.length - 1}
                            onPress={() => moveField(idx, 1)}
                            style={[styles.iconBtn, idx === fields.length - 1 && styles.disabled]}>
                            <Text style={styles.iconBtnText}>↓</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Remove heading"
                            onPress={() => removeField(idx)}
                            style={styles.iconBtn}>
                            <Text style={styles.deleteBtnText}>🗑</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>

                    <TextInput
                      value={field.heading}
                      onChangeText={(v) => {
                        const next = [...fields];
                        next[idx] = { ...next[idx], heading: v };
                        setFields(next);
                        setDirty(true);
                      }}
                      maxLength={60}
                      editable={!isLocked}
                      style={styles.input}
                      placeholder="Heading *"
                      placeholderTextColor={COLORS.muted}
                    />

                    <TextInput
                      value={field.hint}
                      onChangeText={(v) => {
                        const next = [...fields];
                        next[idx] = { ...next[idx], hint: v };
                        setFields(next);
                        setDirty(true);
                      }}
                      maxLength={200}
                      editable={!isLocked}
                      style={[styles.input, styles.multiline]}
                      placeholder="Hint for the AI (e.g. Oxygen levels, ventilator settings, breathing changes)"
                      placeholderTextColor={COLORS.muted}
                      multiline
                      textAlignVertical="top"
                    />
                  </View>
                ))}

                {!isLocked && fields.length < MAX_HEADINGS ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={addField}
                    style={({ pressed }) => [styles.addHeadingBtn, pressed && styles.pressed]}>
                    <Text style={styles.addHeadingText}>+ Add heading</Text>
                  </Pressable>
                ) : null}
              </View>

              {!isLocked ? (
                <View style={styles.footerActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSaving}
                    onPress={() => void handleSaveDraft()}
                    style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                    <Text style={styles.primaryButtonText}>
                      {isSaving ? 'Saving…' : 'Save draft'}
                    </Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    disabled={isSaving}
                    onPress={() => {
                      const err = validate();
                      if (err) {
                        setErrorMessage(err);
                        return;
                      }
                      setNoPatientInfoChecked(false);
                      setPublishOpen(true);
                    }}
                    style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
                    <Text style={styles.secondaryButtonText}>Publish</Text>
                  </Pressable>
                </View>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>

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
                disabled={!noPatientInfoChecked || isSaving}
                onPress={() => void handlePublish()}
                style={[
                  styles.modalPublish,
                  (!noPatientInfoChecked || isSaving) && styles.disabled,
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
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { minHeight: 48, justifyContent: 'center', paddingRight: 8 },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  previewToggle: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewToggleText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  eyebrow: { color: COLORS.teal, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '800' },
  basedOnText: { color: COLORS.muted, fontSize: 13, fontStyle: 'italic' },
  errorBanner: {
    color: COLORS.error,
    backgroundColor: COLORS.errorBackground,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  sectionTitle: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  fieldLabel: { color: COLORS.text, fontSize: 14, fontWeight: '700', marginTop: 4 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: '#FBFDFC',
    paddingHorizontal: 12,
    fontSize: 15,
    color: COLORS.text,
  },
  multiline: { minHeight: 76, paddingTop: 10, paddingBottom: 10 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  catChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F7FAF9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  catChipActive: { borderColor: COLORS.teal, backgroundColor: '#EAF5F3' },
  catChipText: { color: COLORS.muted, fontSize: 13, fontWeight: '700' },
  catChipTextActive: { color: COLORS.teal, fontWeight: '800' },
  headingCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F9FBFA',
    padding: 12,
    gap: 8,
  },
  headingTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headingIndex: { color: COLORS.teal, fontSize: 12, fontWeight: '800' },
  reorderRow: { flexDirection: 'row', gap: 6 },
  iconBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnText: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  deleteBtnText: { fontSize: 15 },
  addHeadingBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addHeadingText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  footerActions: { gap: 10 },
  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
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
  },
  secondaryButtonText: { color: COLORS.teal, fontSize: 15, fontWeight: '800' },
  previewMeta: { color: COLORS.teal, fontSize: 11, fontWeight: '800' },
  previewTitle: { color: COLORS.text, fontSize: 22, fontWeight: '800' },
  previewDesc: { color: COLORS.muted, fontSize: 14 },
  fieldsList: { gap: 8, marginTop: 6 },
  previewField: { backgroundColor: '#F7FAF9', borderRadius: 12, padding: 12, gap: 4 },
  previewFieldHeading: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  previewFieldHint: { color: COLORS.muted, fontSize: 13 },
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
  disabled: { opacity: 0.45 },
});
