import { supabase } from './supabase';

export type SpeakerRole = 'doctor' | 'caretaker' | 'other';

export type SpeakerMap = {
  mode?: 'voice' | 'content';
  labels: Record<string, string>;
  types: Record<string, SpeakerRole>;
  segment_roles?: Record<string, SpeakerRole>;
  segment_labels?: Record<string, string>;
};

export type TranscriptSegment = {
  id: string;
  speaker: number;
  start: number;
  end: number;
  raw_text: string;
  text: string;
};

export type Transcript = {
  id: string;
  recordingId: string;
  doctorId: string;
  provider: string;
  model: string;
  audioSha256: string;
  segments: TranscriptSegment[];
  createdAt: string;
};

export type SpeakerAssignment = {
  id: string;
  transcriptId: string;
  speakerMap: SpeakerMap;
  source: 'auto' | 'doctor';
  confidence: number;
  createdAt: string;
};

type TranscriptRow = {
  id: string;
  recording_id: string;
  doctor_id: string;
  provider: string;
  model: string;
  audio_sha256: string;
  segments: TranscriptSegment[] | null;
  created_at: string;
};

type SpeakerAssignmentRow = {
  id: string;
  transcript_id: string;
  speaker_map: SpeakerMap | null;
  source: 'auto' | 'doctor';
  confidence: number | null;
  created_at: string;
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

function emptySpeakerMap(): SpeakerMap {
  return { labels: {}, types: {} };
}

/**
 * Generate consistent speaker labels from role choices.
 * Mirrors the backend numbering rules: lead doctor first, then first appearance.
 */
export function buildSpeakerMap(
  roleBySpeaker: Record<number, SpeakerRole>,
  leadDoctorSpeaker: number | null,
  segments: TranscriptSegment[],
): { speakerMap: SpeakerMap; isValid: boolean } {
  const orderedSpeakers: number[] = [];
  for (const seg of segments) {
    if (!orderedSpeakers.includes(seg.speaker)) {
      orderedSpeakers.push(seg.speaker);
    }
  }

  const types: Record<string, SpeakerRole> = {};
  let doctors: number[] = [];
  const caretakers: number[] = [];
  const others: number[] = [];

  for (const spk of orderedSpeakers) {
    const role: SpeakerRole = roleBySpeaker[spk] ?? 'other';
    types[String(spk)] = role;
    if (role === 'doctor') doctors.push(spk);
    else if (role === 'caretaker') caretakers.push(spk);
    else others.push(spk);
  }

  const isValid = doctors.length > 0;

  if (leadDoctorSpeaker !== null && doctors.includes(leadDoctorSpeaker)) {
    doctors = [leadDoctorSpeaker, ...doctors.filter((d) => d !== leadDoctorSpeaker)];
  }

  const labels: Record<string, string> = {};
  if (doctors.length === 1) {
    labels[String(doctors[0])] = 'Doctor';
  } else {
    doctors.forEach((spk, idx) => {
      labels[String(spk)] = `Doctor ${idx + 1}`;
    });
  }

  if (caretakers.length === 1) {
    labels[String(caretakers[0])] = 'Caretaker';
  } else {
    caretakers.forEach((spk, idx) => {
      labels[String(spk)] = `Caretaker ${idx + 1}`;
    });
  }

  for (const spk of others) {
    labels[String(spk)] = 'Other';
  }

  return { speakerMap: { labels, types }, isValid };
}

export async function getTranscriptByRecording(recordingId: string): Promise<Transcript | null> {
  const { data, error } = await supabase
    .from('transcripts')
    .select('id, recording_id, doctor_id, provider, model, audio_sha256, segments, created_at')
    .eq('recording_id', recordingId)
    .maybeSingle();

  if (error) throw logAndWrapError('transcript fetch', error);
  if (!data) return null;
  const row = data as TranscriptRow;
  return {
    id: row.id,
    recordingId: row.recording_id,
    doctorId: row.doctor_id,
    provider: row.provider,
    model: row.model,
    audioSha256: row.audio_sha256,
    segments: Array.isArray(row.segments) ? row.segments : [],
    createdAt: row.created_at,
  };
}

export async function getLatestSpeakerMap(transcriptId: string): Promise<SpeakerAssignment | null> {
  const { data, error } = await supabase
    .from('speaker_assignments')
    .select('id, transcript_id, speaker_map, source, confidence, created_at')
    .eq('transcript_id', transcriptId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw logAndWrapError('speaker_assignments fetch', error);
  if (!data) return null;
  const row = data as SpeakerAssignmentRow;
  return {
    id: row.id,
    transcriptId: row.transcript_id,
    speakerMap: row.speaker_map ?? emptySpeakerMap(),
    source: row.source,
    confidence: Number(row.confidence ?? 0),
    createdAt: row.created_at,
  };
}

export async function saveSpeakerMap(
  transcriptId: string,
  speakerMap: SpeakerMap,
): Promise<SpeakerAssignment> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw logAndWrapError('auth error', authError);
  const doctorId = authData.user?.id;
  if (!doctorId) throw new Error('You must be signed in to save speaker labels.');

  const { data, error } = await supabase
    .from('speaker_assignments')
    .insert({
      transcript_id: transcriptId,
      doctor_id: doctorId,
      speaker_map: speakerMap,
      source: 'doctor',
      confidence: 1.0,
    })
    .select('id, transcript_id, speaker_map, source, confidence, created_at')
    .single();

  if (error) throw logAndWrapError('speaker_assignments insert', error);
  const row = data as SpeakerAssignmentRow;
  return {
    id: row.id,
    transcriptId: row.transcript_id,
    speakerMap: row.speaker_map ?? emptySpeakerMap(),
    source: row.source,
    confidence: Number(row.confidence ?? 1),
    createdAt: row.created_at,
  };
}
