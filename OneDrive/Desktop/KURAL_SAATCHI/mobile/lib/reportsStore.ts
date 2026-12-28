import type { ReportContent, ReportTranscript } from './api';
import { supabase } from './supabase';

export type ReportSummary = {
  id: string;
  recordingId: string;
  reportNo: number;
  templateName: string;
  status: 'unverified' | 'verified';
  disputed: boolean;
  createdAt: string;
};

export type Report = {
  id: string;
  patientId: string;
  doctorId: string;
  templateId: string;
  recordingId: string;
  transcriptId: string;
  reportNo: number;
  content: ReportContent;
  contentSha256: string;
  transcript: ReportTranscript | null;
  transcriptSha256: string | null;
  audioSha256: string;
  durationSeconds: number;
  templateConfidence: number | null;
  status: 'unverified' | 'verified';
  verifiedAt: string | null;
  verifiedBy: string | null;
  disputed: boolean;
  finalizedAt: string | null;
  originalContent: ReportContent | null;
  editedAt: string | null;
  createdAt: string;
};

type ReportSummaryRow = {
  id: string;
  recording_id: string;
  report_no: number;
  content: ReportContent | null;
  status: 'unverified' | 'verified';
  disputed: boolean | null;
  created_at: string;
};

type ReportRow = {
  id: string;
  patient_id: string;
  doctor_id: string;
  template_id: string;
  recording_id: string;
  transcript_id: string;
  report_no: number;
  content: ReportContent;
  content_sha256: string;
  transcript: ReportTranscript | null;
  transcript_sha256: string | null;
  audio_sha256: string;
  duration_seconds: number;
  template_confidence: number | null;
  status: 'unverified' | 'verified';
  verified_at: string | null;
  verified_by: string | null;
  disputed: boolean | null;
  finalized_at: string | null;
  original_content: ReportContent | null;
  edited_at: string | null;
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

function mapSummary(row: ReportSummaryRow): ReportSummary {
  return {
    id: row.id,
    recordingId: row.recording_id,
    reportNo: Number(row.report_no ?? 0),
    templateName: row.content?.template?.name ?? 'Report',
    status: row.status === 'verified' ? 'verified' : 'unverified',
    disputed: Boolean(row.disputed),
    createdAt: row.created_at,
  };
}

function mapReport(row: ReportRow): Report {
  return {
    id: row.id,
    patientId: row.patient_id,
    doctorId: row.doctor_id,
    templateId: row.template_id,
    recordingId: row.recording_id,
    transcriptId: row.transcript_id,
    reportNo: Number(row.report_no ?? 0),
    content: row.content,
    contentSha256: row.content_sha256 ?? '',
    transcript: row.transcript ?? null,
    transcriptSha256: row.transcript_sha256 ?? null,
    audioSha256: row.audio_sha256 ?? '',
    durationSeconds: Number(row.duration_seconds ?? 0),
    templateConfidence:
      row.template_confidence === null || row.template_confidence === undefined
        ? null
        : Number(row.template_confidence),
    status: row.status === 'verified' ? 'verified' : 'unverified',
    verifiedAt: row.verified_at ?? null,
    verifiedBy: row.verified_by ?? null,
    disputed: Boolean(row.disputed),
    finalizedAt: row.finalized_at ?? null,
    originalContent: row.original_content ?? null,
    editedAt: row.edited_at ?? null,
    createdAt: row.created_at,
  };
}

/**
 * List reports for a patient, newest first.
 */
export async function listReports(patientId: string): Promise<ReportSummary[]> {
  const { data, error } = await supabase
    .from('reports')
    .select('id, recording_id, report_no, content, status, disputed, created_at')
    .eq('patient_id', patientId)
    .order('created_at', { ascending: false });

  if (error) throw logAndWrapError('reports list', error);
  return (data ?? []).map((row) => mapSummary(row as ReportSummaryRow));
}

export async function getReport(id: string): Promise<Report | null> {
  const { data, error } = await supabase
    .from('reports')
    .select(
      'id, patient_id, doctor_id, template_id, recording_id, transcript_id, report_no, content, content_sha256, transcript, transcript_sha256, audio_sha256, duration_seconds, template_confidence, status, verified_at, verified_by, disputed, finalized_at, original_content, edited_at, created_at',
    )
    .eq('id', id)
    .maybeSingle();

  if (error) throw logAndWrapError('report fetch', error);
  return data ? mapReport(data as ReportRow) : null;
}

export async function getReportByRecording(recordingId: string): Promise<Report | null> {
  const { data, error } = await supabase
    .from('reports')
    .select(
      'id, patient_id, doctor_id, template_id, recording_id, transcript_id, report_no, content, content_sha256, transcript, transcript_sha256, audio_sha256, duration_seconds, template_confidence, status, verified_at, verified_by, disputed, finalized_at, original_content, edited_at, created_at',
    )
    .eq('recording_id', recordingId)
    .maybeSingle();

  if (error) throw logAndWrapError('report by recording fetch', error);
  return data ? mapReport(data as ReportRow) : null;
}
