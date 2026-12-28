import { useCallback, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MlcSection } from '@/components/mlc-section';
import { transcribeRecording } from '../../../lib/api';
import {
  createCaretaker,
  listCaretakers,
  type Caretaker,
} from '../../../lib/caretakersStore';
import {
  dischargePatient,
  getPatient,
  PATIENT_LOCATIONS,
  patientLocationLabel,
  totalDaysInHospital,
  updatePatientLocation,
  type Patient,
  type PatientLocation,
} from '../../../lib/patientsStore';
import { listRecordings, type Recording } from '../../../lib/recordingsStore';
import { listReports, type ReportSummary } from '../../../lib/reportsStore';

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

const today = () => new Date().toISOString().slice(0, 10);

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatRecordingDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatTimeLeft(iso: string): string {
  const createdMs = new Date(iso).getTime();
  if (Number.isNaN(createdMs)) return 'Auto-deletes in 24h';
  const remainingMs = createdMs + 24 * 60 * 60 * 1000 - Date.now();
  if (remainingMs <= 0) return 'Expires soon';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours >= 1) return `${hours}h ${mins}m left before auto-delete`;
  return `${mins}m left before auto-delete`;
}

export default function PatientFolderScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [caretakers, setCaretakers] = useState<Caretaker[]>([]);
  const [transcribingId, setTranscribingId] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState('');
  const [reportsError, setReportsError] = useState('');
  const [addCaretakerVisible, setAddCaretakerVisible] = useState(false);
  const [newCtName, setNewCtName] = useState('');
  const [newCtRelation, setNewCtRelation] = useState('');
  const [newCtPhone, setNewCtPhone] = useState('');
  const [newCtError, setNewCtError] = useState('');
  const [isAddingCt, setIsAddingCt] = useState(false);
  const [resetTarget, setResetTarget] = useState<Caretaker | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [dischargeVisible, setDischargeVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [dischargeDate, setDischargeDate] = useState(today());
  const [dischargeStatus, setDischargeStatus] = useState('');
  const [locationVisible, setLocationVisible] = useState(false);
  const [newLocation, setNewLocation] = useState<PatientLocation>('icu');
  const [newBedNo, setNewBedNo] = useState('');
  const [locationError, setLocationError] = useState('');
  const [isSavingLocation, setIsSavingLocation] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    const patientId = Array.isArray(id) ? id[0] : id;
    if (!patientId) {
      setPatient(null);
      setRecordings([]);
      setReports([]);
      setCaretakers([]);
      return () => { active = false; };
    }
    void getPatient(patientId)
      .then((loaded) => {
        if (active) setPatient(loaded);
      })
      .catch((error: unknown) => {
        if (active) {
          setPatient(null);
          setErrorMessage(error instanceof Error ? error.message : 'Unable to load patient.');
        }
      });
    void listCaretakers(patientId)
      .then((loaded) => {
        if (active) setCaretakers(loaded);
      })
      .catch(() => {
        // Ignore if table not available.
      });
    void listReports(patientId)
      .then((loadedReports) => {
        if (active) {
          setReports(loadedReports);
          setReportsError('');
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setReportsError(error instanceof Error ? error.message : 'Unable to load reports.');
        }
      });
    void listRecordings(patientId)
      .then((loaded) => {
        if (active) {
          setRecordings(loaded);
          setRecordingError('');
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setRecordingError(error instanceof Error ? error.message : 'Unable to load recordings.');
        }
      });
    return () => { active = false; };
  }, [id]));

  if (!patient) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <Stack.Screen options={{ title: 'Patient Folder', headerShown: false }} />
        <View style={styles.notFound}>
          <Text style={styles.notFoundText}>Patient folder not found.</Text>
          <Pressable onPress={() => router.back()} style={styles.backButtonOnly}>
            <Text style={styles.backButtonText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const recovered = patient.status === 'recovered';
  const reportedRecordingIds = new Set(reports.map((r) => r.recordingId));
  const pendingRecordings = recordings.filter((rec) => !reportedRecordingIds.has(rec.id));
  const pendingVerificationCount = reports.filter((r) => r.status !== 'verified').length;

  const handleAddCaretaker = async () => {
    setNewCtError('');
    if (!newCtName.trim()) {
      setNewCtError('Caretaker name is required.');
      return;
    }
    setIsAddingCt(true);
    try {
      const ct = await createCaretaker({
        patientId: patient.id,
        name: newCtName.trim(),
        relation: newCtRelation.trim(),
        phone: newCtPhone.trim(),
      });
      setAddCaretakerVisible(false);
      setNewCtName('');
      setNewCtRelation('');
      setNewCtPhone('');
      router.push(`/caretaker/${ct.id}/set-pin?patientId=${patient.id}` as never);
    } catch (error) {
      setNewCtError(error instanceof Error ? error.message : 'Could not add caretaker.');
    } finally {
      setIsAddingCt(false);
    }
  };

  const openLocationForm = () => {
    setNewLocation(patient.location);
    setNewBedNo(patient.bedNo);
    setLocationError('');
    setLocationVisible(true);
  };

  const saveLocation = async () => {
    if (isSavingLocation) return;
    if (!newBedNo.trim()) {
      setLocationError('Bed number is required.');
      return;
    }
    setIsSavingLocation(true);
    setLocationError('');
    try {
      const updated = await updatePatientLocation(patient.id, {
        location: newLocation,
        bedNo: newBedNo,
      });
      setPatient(updated);
      setLocationVisible(false);
    } catch (error) {
      setLocationError(error instanceof Error ? error.message : 'Could not change the location.');
    } finally {
      setIsSavingLocation(false);
    }
  };

  const openDischargeForm = () => {
    setDischargeDate(today());
    setDischargeStatus('');
    setErrorMessage('');
    setDischargeVisible(true);
  };

  const continueToConfirm = () => {
    setErrorMessage('');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dischargeDate)) {
      setErrorMessage('Discharge date must use YYYY-MM-DD.');
      return;
    }
    if (!dischargeStatus.trim()) {
      setErrorMessage('Current status at discharge is required.');
      return;
    }
    setDischargeVisible(false);
    setConfirmVisible(true);
  };

  const confirmDischarge = () => {
    void dischargePatient(patient.id, {
      dischargeDate,
      dischargeStatus,
    }).then((updated) => {
      setConfirmVisible(false);
      if (updated) {
        setPatient(updated);
        router.back();
      }
    }).catch((error: unknown) => {
      setConfirmVisible(false);
      setErrorMessage(error instanceof Error ? error.message : 'Could not discharge this patient.');
    });
  };

  const handleTranscribeNow = async (recordingId: string) => {
    if (transcribingId) return;
    setTranscribingId(recordingId);
    setRecordingError('');
    try {
      await transcribeRecording(recordingId);
      setRecordings((current) =>
        current.map((rec) => (rec.id === recordingId ? { ...rec, hasTranscript: true } : rec)),
      );
      router.push(`/transcript/${recordingId}` as never);
    } catch (error) {
      setRecordingError(error instanceof Error ? error.message : 'Transcription failed.');
    } finally {
      setTranscribingId(null);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Stack.Screen options={{ title: 'Patient Folder', headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.backButton}>
            <Text style={styles.backText}>‹  Patients</Text>
          </Pressable>

          <View style={styles.headerCard}>
            <View style={styles.headerIdentity}>
              <Text style={styles.patientName}>{patient.name}</Text>
              <Text style={styles.patientCode}>{patient.patientCode}</Text>
              {patient.mlc ? <Text style={styles.mlcBadge}>MLC</Text> : null}
            </View>
            <View style={[styles.statusBadge, recovered && styles.recoveredBadge]}>
              <Text style={[styles.statusText, recovered && styles.recoveredText]}>
                {recovered ? 'Recovered' : 'Current'}
              </Text>
            </View>
          </View>

          {recovered ? (
            <View style={styles.dischargeCard}>
              <Text style={styles.dischargeLabel}>DISCHARGE SUMMARY</Text>
              <Text style={styles.dischargeDate}>Discharged: {patient.dischargeDate}</Text>
              <Text style={styles.dischargeStatusText}>{patient.dischargeStatus}</Text>
              <Text style={styles.daysText}>{totalDaysInHospital(patient)} total days in hospital</Text>
            </View>
          ) : (
            <View style={styles.stayCard}>
              <View style={styles.stayInfo}>
                <Text style={styles.stayText}>Day {totalDaysInHospital(patient)} in hospital</Text>
                <Text style={styles.bedText}>
                  {patientLocationLabel(patient.location)} • Bed {patient.bedNo}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Change patient location"
                onPress={openLocationForm}
                style={({ pressed }) => [styles.changeButton, pressed && styles.pressed]}>
                <Text style={styles.changeButtonText}>Change</Text>
              </Pressable>
            </View>
          )}

          {patient.mlc ? (
            <MlcSection
              mlc={patient.mlc}
              onChange={(mlc) => setPatient((current) => (current ? { ...current, mlc } : current))}
              onOpenInjuryMap={() => router.push(`/injury-map/${patient.id}` as never)}
              onEditDetails={() => router.push(`/mlc-details/${patient.id}` as never)}
            />
          ) : null}

          <View style={styles.sectionCard}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDetailsOpen((open) => !open)}
              style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Patient details</Text>
              <Text style={styles.sectionChevron}>{detailsOpen ? '⌃' : '⌄'}</Text>
            </Pressable>

            {detailsOpen ? (
              <View style={styles.detailsGrid}>
                <Detail label="PATIENT ID" value={patient.patientCode} />
                <Detail label="GENDER" value={patient.gender} />
                <Detail label="AGE" value={patient.mlc && !patient.age ? 'Unknown' : `${patient.age} years`} />
                <Detail label="HEIGHT" value={patient.heightCm ? `${patient.heightCm} cm` : '—'} />
                <Detail label="WEIGHT" value={patient.weightKg ? `${patient.weightKg} kg` : '—'} />
                <Detail label="PHONE" value={patient.phone || '—'} />
                <Detail label="CARETAKER" value={patient.caretakerName || '—'} />
                <Detail label="RELATION" value={patient.caretakerRelation || '—'} />
                <Detail label="BED" value={patient.bedNo} />
                <Detail label="ADMITTED" value={patient.admissionDate} />
                <View style={styles.fullDetail}>
                  <Text style={styles.detailLabel}>CURRENT PROBLEM</Text>
                  <Text style={styles.detailValue}>{patient.currentProblem || '—'}</Text>
                </View>
                <View style={styles.fullDetail}>
                  <Text style={styles.detailLabel}>HISTORY</Text>
                  <Text style={styles.detailValue}>{patient.history || '—'}</Text>
                </View>
              </View>
            ) : null}
          </View>

          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Pending recordings</Text>
            {recordingError ? <Text style={styles.modalError}>{recordingError}</Text> : null}
            {pendingRecordings.length === 0 ? (
              <View style={styles.reportsEmpty}>
                <Text style={styles.reportEmptyText}>No pending recordings.</Text>
              </View>
            ) : (
              <View style={styles.reportsList}>
                {pendingRecordings.map((rec) => {
                  const isTranscribing = transcribingId === rec.id;
                  return (
                    <Pressable
                      key={rec.id}
                      accessibilityRole="button"
                      disabled={isTranscribing}
                      onPress={() => {
                        if (rec.hasTranscript) {
                          router.push(`/transcript/${rec.id}` as never);
                        } else {
                          void handleTranscribeNow(rec.id);
                        }
                      }}
                      style={({ pressed }) => [styles.reportCard, pressed && styles.pressed]}>
                      <View style={styles.reportHeader}>
                        <Text style={styles.reportTitle}>{formatRecordingDate(rec.createdAt)}</Text>
                        <Text style={[styles.reportBadge, rec.hasTranscript ? styles.verified : styles.unverified]}>
                          {rec.hasTranscript ? 'Transcribed' : 'Not transcribed'}
                        </Text>
                      </View>
                      <Text style={styles.reportTemplate}>
                        Duration: {formatDuration(rec.durationSeconds)} • {formatTimeLeft(rec.createdAt)}
                      </Text>
                      <Text style={styles.reportDate}>
                        {rec.hasTranscript
                          ? 'Tap to open transcript'
                          : isTranscribing
                            ? 'Transcribing…'
                            : 'Transcribe now'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Caretakers</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setNewCtError('');
                  setAddCaretakerVisible(true);
                }}
                style={({ pressed }) => [styles.smallActionBtn, pressed && styles.pressed]}>
                <Text style={styles.smallActionBtnText}>+ Add caretaker</Text>
              </Pressable>
            </View>
            {caretakers.length === 0 ? (
              <View style={styles.reportsEmpty}>
                <Text style={styles.reportEmptyText}>No caretakers added yet.</Text>
              </View>
            ) : (
              <View style={styles.reportsList}>
                {caretakers.map((ct) => (
                  <View key={ct.id} style={styles.reportCard}>
                    <View style={styles.reportHeader}>
                      <Text style={styles.reportTitle}>
                        {ct.name}
                        {ct.relation ? ` (${ct.relation})` : ''}
                      </Text>
                      <Text style={[styles.reportBadge, ct.pinSet ? styles.verified : styles.unverified]}>
                        {ct.pinSet ? '✓ PIN set' : 'PIN not set'}
                      </Text>
                    </View>
                    <View style={styles.ctActionsRow}>
                      {!ct.pinSet ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            router.push(`/caretaker/${ct.id}/set-pin?patientId=${patient.id}` as never)
                          }
                          style={({ pressed }) => [styles.ctActionBtn, pressed && styles.pressed]}>
                          <Text style={styles.ctActionBtnText}>Set PIN</Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setResetTarget(ct)}
                          style={({ pressed }) => [styles.ctActionBtn, pressed && styles.pressed]}>
                          <Text style={styles.ctActionBtnText}>Reset PIN</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>

          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Reports</Text>
              {pendingVerificationCount > 0 ? (
                <Text style={styles.pendingVerifyText}>
                  Pending verification ({pendingVerificationCount})
                </Text>
              ) : null}
            </View>
            {reportsError ? <Text style={styles.modalError}>{reportsError}</Text> : null}
            {reports.some((report) => report.status === 'verified') ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(`/send-reports/${patient.id}` as never)}
                style={({ pressed }) => [styles.sendReportsButton, pressed && styles.pressed]}>
                <Text style={styles.sendReportsText}>Send reports to another doctor</Text>
              </Pressable>
            ) : null}
            {reports.length === 0 ? (
              <View style={styles.reportsEmpty}>
                <Text style={styles.reportEmptyText}>No reports yet. Record a counselling session to create one.</Text>
              </View>
            ) : (
              <View style={styles.reportsList}>
                {reports.map((report) => {
                  const badgeText =
                    report.status === 'verified'
                      ? '🟢 VERIFIED'
                      : report.disputed
                        ? '⚠️ DISPUTED'
                        : '🔴 UNVERIFIED';
                  const badgeStyle =
                    report.status === 'verified'
                      ? styles.verified
                      : report.disputed
                        ? styles.disputedBadge
                        : styles.unverified;
                  return (
                    <Pressable
                      key={report.id}
                      accessibilityRole="button"
                      onPress={() => router.push(`/report/${report.id}` as never)}
                      style={({ pressed }) => [styles.reportCard, pressed && styles.pressed]}>
                      <View style={styles.reportHeader}>
                        <Text style={styles.reportTitle}>Report #{report.reportNo}</Text>
                        <Text style={[styles.reportBadge, badgeStyle]}>{badgeText}</Text>
                      </View>
                      <Text style={styles.reportTemplate}>{report.templateName}</Text>
                      <Text style={styles.reportDate}>{formatRecordingDate(report.createdAt)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          {!recovered ? (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(`/record/${patient.id}` as never)}
                style={({ pressed }) => [styles.recordButton, pressed && styles.pressed]}>
                <Text style={styles.recordButtonText}>Record session</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={openDischargeForm}
                style={({ pressed }) => [styles.dischargeButton, pressed && styles.pressed]}>
                <Text style={styles.dischargeButtonText}>Mark as recovered / Discharge</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </ScrollView>

      <Modal visible={locationVisible} animationType="slide" transparent={false} onRequestClose={() => setLocationVisible(false)}>
        <SafeAreaView style={styles.modalSafeArea}>
          <View style={styles.modalContent}>
            <Pressable onPress={() => setLocationVisible(false)} style={styles.modalClose}>
              <Text style={styles.modalCloseText}>Cancel</Text>
            </Pressable>
            <Text style={styles.modalTitle}>Change location</Text>
            <Text style={styles.modalSubtitle}>Update where the patient is now. This does not discharge the patient.</Text>

            {locationError ? <Text style={styles.modalError}>{locationError}</Text> : null}

            <Text style={styles.fieldLabel}>Patient location</Text>
            <View style={styles.locationRow}>
              {PATIENT_LOCATIONS.map((option) => {
                const selected = newLocation === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setNewLocation(option.value)}
                    style={[styles.locationOption, selected && styles.locationOptionSelected]}>
                    <Text style={[styles.locationText, selected && styles.locationTextSelected]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>Bed number *</Text>
            <TextInput
              value={newBedNo}
              onChangeText={setNewBedNo}
              style={styles.textInput}
              placeholder={PATIENT_LOCATIONS.find((item) => item.value === newLocation)?.bedPlaceholder}
              placeholderTextColor={COLORS.muted}
              autoCapitalize="characters"
            />

            <Pressable
              accessibilityRole="button"
              disabled={isSavingLocation}
              onPress={() => void saveLocation()}
              style={({ pressed }) => [styles.modalContinue, pressed && styles.pressed]}>
              <Text style={styles.modalContinueText}>{isSavingLocation ? 'Saving…' : 'Save'}</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      <Modal visible={dischargeVisible} animationType="slide" transparent={false} onRequestClose={() => setDischargeVisible(false)}>
        <SafeAreaView style={styles.modalSafeArea}>
          <View style={styles.modalContent}>
            <Pressable onPress={() => setDischargeVisible(false)} style={styles.modalClose}>
              <Text style={styles.modalCloseText}>Cancel</Text>
            </Pressable>
            <Text style={styles.modalTitle}>Discharge</Text>
            <Text style={styles.modalSubtitle}>Record the recovery status before moving this patient to Recovered Patients.</Text>

            {errorMessage ? <Text style={styles.modalError}>{errorMessage}</Text> : null}

            <Text style={styles.fieldLabel}>Discharge date</Text>
            <TextInput
              value={dischargeDate}
              onChangeText={setDischargeDate}
              style={styles.textInput}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={COLORS.muted}
            />

            <Text style={styles.fieldLabel}>Current status at discharge</Text>
            <TextInput
              value={dischargeStatus}
              onChangeText={setDischargeStatus}
              style={[styles.textInput, styles.multiline]}
              placeholder="Describe the patient's condition at discharge"
              placeholderTextColor={COLORS.muted}
              multiline
              textAlignVertical="top"
            />

            <Pressable
              accessibilityRole="button"
              onPress={continueToConfirm}
              style={({ pressed }) => [styles.modalContinue, pressed && styles.pressed]}>
              <Text style={styles.modalContinueText}>Continue</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      <Modal visible={confirmVisible} animationType="fade" transparent onRequestClose={() => setConfirmVisible(false)}>
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>Move to Recovered Patients?</Text>
            <Text style={styles.confirmText}>This moves the patient to Recovered Patients. Continue?</Text>
            <View style={styles.confirmActions}>
              <Pressable onPress={() => setConfirmVisible(false)} style={styles.confirmCancel}>
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={confirmDischarge} style={styles.confirmProceed}>
                <Text style={styles.confirmProceedText}>Continue</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={addCaretakerVisible} animationType="slide" transparent={false} onRequestClose={() => setAddCaretakerVisible(false)}>
        <SafeAreaView style={styles.modalSafeArea}>
          <View style={styles.modalContent}>
            <Pressable onPress={() => setAddCaretakerVisible(false)} style={styles.modalClose}>
              <Text style={styles.modalCloseText}>Cancel</Text>
            </Pressable>
            <Text style={styles.modalTitle}>Add caretaker</Text>
            <Text style={styles.modalSubtitle}>Add a caretaker, then hand them the phone to set their private PIN.</Text>

            {newCtError ? <Text style={styles.modalError}>{newCtError}</Text> : null}

            <Text style={styles.fieldLabel}>Caretaker name *</Text>
            <TextInput
              value={newCtName}
              onChangeText={setNewCtName}
              style={styles.textInput}
              placeholder="Full name"
              placeholderTextColor={COLORS.muted}
              autoCapitalize="words"
            />

            <Text style={styles.fieldLabel}>Relation</Text>
            <TextInput
              value={newCtRelation}
              onChangeText={setNewCtRelation}
              style={styles.textInput}
              placeholder="Son, Daughter, Wife, Husband, etc."
              placeholderTextColor={COLORS.muted}
              autoCapitalize="words"
            />

            <Text style={styles.fieldLabel}>Phone (optional)</Text>
            <TextInput
              value={newCtPhone}
              onChangeText={setNewCtPhone}
              style={styles.textInput}
              placeholder="9876543210"
              placeholderTextColor={COLORS.muted}
              keyboardType="phone-pad"
            />

            <Pressable
              accessibilityRole="button"
              disabled={isAddingCt}
              onPress={() => void handleAddCaretaker()}
              style={({ pressed }) => [styles.modalContinue, pressed && styles.pressed]}>
              <Text style={styles.modalContinueText}>
                {isAddingCt ? 'Saving…' : 'Save & set PIN'}
              </Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      <Modal visible={Boolean(resetTarget)} animationType="fade" transparent onRequestClose={() => setResetTarget(null)}>
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>Reset caretaker PIN?</Text>
            <Text style={styles.confirmText}>
              {resetTarget?.name} will need to enter a new 4-digit PIN. Continue?
            </Text>
            <View style={styles.confirmActions}>
              <Pressable onPress={() => setResetTarget(null)} style={styles.confirmCancel}>
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const target = resetTarget;
                  setResetTarget(null);
                  if (target) {
                    router.push(`/caretaker/${target.id}/set-pin?patientId=${patient.id}&reset=true` as never);
                  }
                }}
                style={styles.confirmProceed}>
                <Text style={styles.confirmProceedText}>Reset PIN</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailItem}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1, padding: 22, paddingBottom: 36 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 14 },
  backButton: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  backText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  headerCard: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 18, padding: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerIdentity: { flex: 1 },
  patientName: { color: COLORS.text, fontSize: 23, fontWeight: '800' },
  patientCode: { color: COLORS.teal, fontSize: 13, fontWeight: '800', marginTop: 4 },
  mlcBadge: { alignSelf: 'flex-start', overflow: 'hidden', borderRadius: 8, backgroundColor: COLORS.error, color: '#FFFFFF', fontSize: 12, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, marginTop: 6 },
  statusBadge: { minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#EAF5F3', paddingHorizontal: 11 },
  recoveredBadge: { backgroundColor: '#EAF8EF' },
  statusText: { color: COLORS.tealDark, fontSize: 12, fontWeight: '800' },
  recoveredText: { color: '#176B46' },
  stayCard: { backgroundColor: '#EAF5F3', borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  stayInfo: { flex: 1, gap: 4 },
  changeButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: COLORS.teal, backgroundColor: COLORS.surface, paddingHorizontal: 14 },
  changeButtonText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  locationRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  locationOption: { flexGrow: 1, flexBasis: '45%', minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: '#FBFDFC' },
  locationOptionSelected: { borderColor: COLORS.teal, backgroundColor: '#EAF5F3' },
  locationText: { color: COLORS.muted, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  locationTextSelected: { color: COLORS.tealDark },
  stayText: { color: COLORS.tealDark, fontSize: 15, fontWeight: '800' },
  bedText: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  dischargeCard: { backgroundColor: '#EDF8F1', borderRadius: 16, padding: 16 },
  dischargeLabel: { color: '#176B46', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  dischargeDate: { color: COLORS.text, fontSize: 15, fontWeight: '800', marginTop: 8 },
  dischargeStatusText: { color: COLORS.muted, fontSize: 14, lineHeight: 21, marginTop: 6 },
  daysText: { color: '#176B46', fontSize: 13, fontWeight: '800', marginTop: 8 },
  sectionCard: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 18, padding: 16 },
  sectionHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sendReportsButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: COLORS.teal, marginVertical: 8 },
  sendReportsText: { color: COLORS.teal, fontSize: 14, fontWeight: '800' },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  sectionTitle: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  smallActionBtn: { minHeight: 48, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#EAF5F3', alignItems: 'center', justifyContent: 'center' },
  smallActionBtnText: { color: COLORS.teal, fontSize: 13, fontWeight: '800' },
  pendingVerifyText: { color: COLORS.error, fontSize: 12, fontWeight: '800' },
  disputedBadge: { color: '#B45309' },
  ctActionsRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  ctActionBtn: { minHeight: 48, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: COLORS.teal, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface },
  ctActionBtnText: { color: COLORS.teal, fontSize: 13, fontWeight: '800' },
  sectionChevron: { color: COLORS.teal, fontSize: 20, fontWeight: '800' },
  detailsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 6 },
  detailItem: { width: '48%', minHeight: 62, borderRadius: 12, backgroundColor: '#F7FAF9', padding: 10 },
  fullDetail: { width: '100%', borderRadius: 12, backgroundColor: '#F7FAF9', padding: 12 },
  detailLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  detailValue: { color: COLORS.text, fontSize: 14, lineHeight: 20, fontWeight: '700', marginTop: 5 },
  reportsEmpty: { minHeight: 130, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 14, backgroundColor: '#F7FAF9', padding: 18 },
  reportEmptyText: { color: COLORS.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  reportsList: { gap: 10, marginTop: 12 },
  reportCard: { borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#F9FBFA', padding: 14 },
  reportHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reportTitle: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  reportBadge: { fontSize: 10, fontWeight: '800' },
  verified: { color: '#176B46' },
  unverified: { color: COLORS.error },
  reportTemplate: { color: COLORS.muted, fontSize: 13, marginTop: 8 },
  reportDate: { color: COLORS.teal, fontSize: 12, fontWeight: '700', marginTop: 4 },
  recordButton: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: COLORS.teal },
  recordButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  dischargeButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: COLORS.error, backgroundColor: COLORS.surface },
  dischargeButtonText: { color: COLORS.error, fontSize: 15, fontWeight: '800' },
  notFound: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  notFoundText: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  backButtonOnly: { minHeight: 48, paddingHorizontal: 18, borderRadius: 12, backgroundColor: COLORS.teal, alignItems: 'center', justifyContent: 'center' },
  backButtonText: { color: '#FFFFFF', fontWeight: '800' },
  modalSafeArea: { flex: 1, backgroundColor: COLORS.surface },
  modalContent: { flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center', padding: 22, justifyContent: 'center' },
  modalClose: { alignSelf: 'flex-end', minHeight: 48, justifyContent: 'center' },
  modalCloseText: { color: COLORS.teal, fontSize: 15, fontWeight: '700' },
  modalTitle: { color: COLORS.text, fontSize: 28, fontWeight: '800' },
  modalSubtitle: { color: COLORS.muted, fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 20 },
  modalError: { color: COLORS.error, backgroundColor: COLORS.errorBackground, borderRadius: 12, padding: 12, marginBottom: 12 },
  fieldLabel: { color: COLORS.text, fontSize: 14, fontWeight: '700', marginTop: 12, marginBottom: 7 },
  textInput: { minHeight: 52, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: '#FBFDFC', color: COLORS.text, paddingHorizontal: 14, fontSize: 15 },
  multiline: { minHeight: 120, paddingTop: 14, paddingBottom: 14, textAlignVertical: 'top' },
  modalContinue: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.teal, marginTop: 18 },
  modalContinueText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  confirmBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(23,58,58,0.35)', padding: 22 },
  confirmCard: { width: '100%', maxWidth: 420, backgroundColor: COLORS.surface, borderRadius: 18, padding: 20 },
  confirmTitle: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  confirmText: { color: COLORS.muted, fontSize: 15, lineHeight: 22, marginTop: 8 },
  confirmActions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  confirmCancel: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: COLORS.border },
  confirmCancelText: { color: COLORS.text, fontWeight: '800' },
  confirmProceed: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: COLORS.teal },
  confirmProceedText: { color: '#FFFFFF', fontWeight: '800' },
  pressed: { opacity: 0.72 },
});
