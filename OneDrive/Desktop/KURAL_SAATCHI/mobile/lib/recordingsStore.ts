import { Platform } from 'react-native';
import { File } from 'expo-file-system';

import { supabase } from './supabase';

export type Recording = {
  id: string;
  patientId: string;
  doctorId: string;
  storagePath: string;
  durationSeconds: number;
  createdAt: string;
  hasTranscript: boolean;
  transcriptId: string | null;
};

type RecordingRow = {
  id: string;
  patient_id: string;
  doctor_id: string;
  storage_path: string;
  duration_seconds: number;
  created_at: string;
  transcripts?: { id: string }[] | { id: string } | null;
};

function logAndWrapError(context: string, error: unknown): Error {
  const candidate = error as { code?: string; message?: string; details?: string };
  console.error(`[Supabase ${context}]`, {
    code: candidate?.code,
    message: candidate?.message ?? (error instanceof Error ? error.message : String(error)),
    details: candidate?.details,
  });
  const message = candidate?.message ?? (error instanceof Error ? error.message : 'Database error');
  return new Error(message);
}

function mapRecording(row: RecordingRow): Recording {
  const transcriptRef = Array.isArray(row.transcripts) ? row.transcripts[0] : row.transcripts;
  return {
    id: row.id,
    patientId: row.patient_id,
    doctorId: row.doctor_id,
    storagePath: row.storage_path,
    durationSeconds: Number(row.duration_seconds ?? 0),
    createdAt: row.created_at,
    hasTranscript: Boolean(transcriptRef?.id),
    transcriptId: transcriptRef?.id ?? null,
  };
}

function normalizeAudioUri(fileUri: string): string {
  const trimmed = fileUri.trim();
  if (Platform.OS === 'android' && !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return `file://${trimmed}`;
  }
  return trimmed;
}

function detectAudioFormat(uri: string): { ext: string; contentType: string } {
  // Strip query/hash fragments before checking the extension.
  const clean = uri.split(/[?#]/, 1)[0].toLowerCase();
  if (clean.endsWith('.mp4')) return { ext: 'mp4', contentType: 'audio/mp4' };
  if (clean.endsWith('.m4a')) return { ext: 'm4a', contentType: 'audio/m4a' };
  if (clean.endsWith('.webm')) return { ext: 'webm', contentType: 'audio/webm' };
  if (clean.endsWith('.wav')) return { ext: 'wav', contentType: 'audio/wav' };
  if (clean.endsWith('.3gp')) return { ext: '3gp', contentType: 'audio/3gpp' };
  if (Platform.OS === 'web') return { ext: 'webm', contentType: 'audio/webm' };
  return { ext: 'm4a', contentType: 'audio/m4a' };
}

/**
 * Upload an audio file to the private `recordings` bucket and create the DB row.
 * Storage path: <doctor_id>/<patient_id>/<timestamp>.<ext>
 */
export async function uploadRecording(
  patientId: string,
  fileUri: string,
  durationSeconds: number,
): Promise<Recording> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw logAndWrapError('auth error', authError);
  const doctorId = authData.user?.id;
  if (!doctorId) throw new Error('You must be signed in to upload a recording.');

  const normalizedUri = normalizeAudioUri(fileUri);
  const { ext, contentType } = detectAudioFormat(normalizedUri);
  const timestamp = Date.now();
  const storagePath = `${doctorId}/${patientId}/${timestamp}.${ext}`;

  // Read audio bytes: File.arrayBuffer() on Android/iOS (SDK 58), fetch on web blob URIs.
  let arrayBuffer: ArrayBuffer;
  try {
    if (Platform.OS === 'web') {
      const fileResponse = await fetch(normalizedUri);
      if (!fileResponse.ok) {
        throw new Error(`HTTP ${fileResponse.status} while reading recorded audio.`);
      }
      arrayBuffer = await fileResponse.arrayBuffer();
    } else {
      const file = new File(normalizedUri);
      arrayBuffer = await file.arrayBuffer();
    }
  } catch (readError) {
    const message = readError instanceof Error ? readError.message : String(readError);
    console.error('[Recording read error]', { uri: normalizedUri, platform: Platform.OS, message });
    throw new Error(`Could not read the recorded audio file: ${message}`);
  }

  const { error: uploadError } = await supabase.storage
    .from('recordings')
    .upload(storagePath, arrayBuffer, {
      contentType,
      upsert: false,
    });

  if (uploadError) {
    console.error('[Recording upload error]', {
      uri: normalizedUri,
      storagePath,
      contentType,
      message: uploadError.message,
    });
    throw logAndWrapError('recordings storage upload', uploadError);
  }

  const roundedDuration = Math.max(0, Math.round(durationSeconds));
  const { data: row, error: insertError } = await supabase
    .from('recordings')
    .insert({
      patient_id: patientId,
      doctor_id: doctorId,
      storage_path: storagePath,
      duration_seconds: roundedDuration,
    })
    .select('id, patient_id, doctor_id, storage_path, duration_seconds, created_at')
    .single();

  if (insertError) throw logAndWrapError('recordings insert', insertError);

  return mapRecording(row as RecordingRow);
}

/**
 * List all recordings for a patient, newest first, including transcript status.
 */
export async function listRecordings(patientId: string): Promise<Recording[]> {
  const { data, error } = await supabase
    .from('recordings')
    .select('id, patient_id, doctor_id, storage_path, duration_seconds, created_at, transcripts(id)')
    .eq('patient_id', patientId)
    .order('created_at', { ascending: false });

  if (error) throw logAndWrapError('recordings list', error);
  return (data ?? []).map((row) => mapRecording(row as RecordingRow));
}

export async function getRecording(recordingId: string): Promise<Recording | null> {
  const { data, error } = await supabase
    .from('recordings')
    .select('id, patient_id, doctor_id, storage_path, duration_seconds, created_at, transcripts(id)')
    .eq('id', recordingId)
    .maybeSingle();

  if (error) throw logAndWrapError('recording fetch', error);
  return data ? mapRecording(data as RecordingRow) : null;
}
