import { supabase } from './supabase';
import type { SpeakerMap, TranscriptSegment } from './transcriptsStore';

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
const DEFAULT_TIMEOUT_MS = 180_000;
const GENERATE_REPORT_TIMEOUT_MS = 180_000;

export type TranscribeResponse = {
  transcript_id: string;
  recording_id: string;
  audio_sha256: string;
  model: string;
  speakers: number[];
  segments: TranscriptSegment[];
  speaker_map: SpeakerMap;
  speaker_source: 'auto' | 'doctor' | null;
  confidence: number;
};

export type TemplateSuggestion = {
  template_id: string;
  name: string;
  description: string;
  confidence: number;
};

export type KeywordPoint = {
  text: string;
  segment_id: string;
  word_indices: number[];
  full_text: string;
};

export type ReportTranscriptSegment = {
  id: string;
  start: number;
  end: number;
  text: string;
  role: 'doctor' | 'caretaker' | 'other';
  label: string;
};

export type ReportTranscript = {
  segments: ReportTranscriptSegment[];
  speaker_map: SpeakerMap;
  model: string;
};

export type ReportSection = {
  heading: string;
  hint: string;
  segment_ids: string[];
  points?: KeywordPoint[];
  text: string;
  speakers: string[];
  discussed: boolean;
};

export type ReportQuery = {
  question: string;
  q_ids: string[];
  asked_by: string[];
  answer: string;
  answer_points?: KeywordPoint[];
  a_ids: string[];
  answered_by: string[];
  unanswered: boolean;
};

export type ReportContent = {
  template: { id: string; name: string };
  sections: ReportSection[];
  queries: ReportQuery[];
  model: string;
  generated_at: string;
  doctor_note?: string;
};

export type ReportPointSelection = {
  segment_id: string;
  full: boolean;
};

export type GenerateReportResponse = {
  id: string;
  patient_id: string;
  doctor_id: string;
  template_id: string;
  recording_id: string;
  transcript_id: string;
  report_no: number;
  content: ReportContent;
  content_sha256: string;
  transcript?: ReportTranscript | null;
  transcript_sha256?: string | null;
  audio_sha256: string;
  duration_seconds: number;
  template_confidence: number | null;
  status: 'unverified' | 'verified';
  verified_at?: string | null;
  verified_by?: string | null;
  disputed?: boolean;
  finalized_at?: string | null;
  original_content?: ReportContent | null;
  edited_at?: string | null;
  created_at: string;
};

export class ApiError extends Error {
  status: number;
  attemptsLeft?: number;
  minutesLeft?: number;

  constructor(
    message: string,
    status: number,
    extra?: { attemptsLeft?: number; minutesLeft?: number },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.attemptsLeft = extra?.attemptsLeft;
    this.minutesLeft = extra?.minutesLeft;
  }
}

async function getAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.error('[Supabase session error]', { code: error.code, message: error.message });
    throw new Error('Could not verify your login session. Please sign in again.');
  }
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('You must be signed in to perform this action.');
  }
  return token;
}

async function apiFetch<T>(
  path: string,
  init: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  if (!API_URL) {
    throw new Error('Backend address is missing. Set EXPO_PUBLIC_API_URL in mobile/.env.');
  }

  const token = await getAccessToken();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });

    if (!response.ok) {
      let detail = '';
      let attemptsLeft: number | undefined;
      let minutesLeft: number | undefined;
      try {
        const errJson = (await response.json()) as {
          detail?: string;
          attempts_left?: number;
          minutes_left?: number;
        };
        detail = errJson.detail ?? '';
        attemptsLeft = errJson.attempts_left;
        minutesLeft = errJson.minutes_left;
      } catch {
        // Ignore non-JSON error bodies.
      }
      throw new ApiError(
        detail || `Server returned an error (${response.status}).`,
        response.status,
        { attemptsLeft, minutesLeft },
      );
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('The request timed out. Please check the backend and try again.');
    }
    if (error instanceof TypeError) {
      throw new Error("Can't reach the server. Is the backend running and on the same Wi-Fi?");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function transcribeRecording(recordingId: string): Promise<TranscribeResponse> {
  return apiFetch<TranscribeResponse>('/transcribe', {
    method: 'POST',
    body: JSON.stringify({ recording_id: recordingId }),
  });
}

export async function suggestTemplate(recordingId: string): Promise<TemplateSuggestion[]> {
  return apiFetch<TemplateSuggestion[]>('/suggest-template', {
    method: 'POST',
    body: JSON.stringify({ recording_id: recordingId }),
  });
}

export async function generateReport(
  recordingId: string,
  templateId: string,
): Promise<GenerateReportResponse> {
  return apiFetch<GenerateReportResponse>(
    '/generate-report',
    {
      method: 'POST',
      body: JSON.stringify({ recording_id: recordingId, template_id: templateId }),
    },
    GENERATE_REPORT_TIMEOUT_MS,
  );
}

export async function setCaretakerPin(
  caretakerId: string,
  pin: string,
  pinConfirm: string,
  reset: boolean = false,
): Promise<{ ok: boolean; caretaker_id: string }> {
  return apiFetch<{ ok: boolean; caretaker_id: string }>(`/caretakers/${caretakerId}/set-pin`, {
    method: 'POST',
    body: JSON.stringify({ pin, pin_confirm: pinConfirm, reset }),
  });
}

export async function verifyReport(
  reportId: string,
  input: {
    caretakerId: string;
    pin: string;
    action: 'verified' | 'disputed';
    comment?: string;
  },
): Promise<GenerateReportResponse> {
  return apiFetch<GenerateReportResponse>(`/reports/${reportId}/verify`, {
    method: 'POST',
    body: JSON.stringify({
      caretaker_id: input.caretakerId,
      pin: input.pin,
      action: input.action,
      comment: input.comment?.trim() || undefined,
    }),
  });
}

export async function updateReportContent(
  reportId: string,
  input: {
    expectedSha256: string;
    sections: { index: number; points: ReportPointSelection[] }[];
    answers: { query_index: number; points: ReportPointSelection[] }[];
    doctorNote: string;
  },
): Promise<GenerateReportResponse> {
  return apiFetch<GenerateReportResponse>(`/reports/${reportId}/content`, {
    method: 'PATCH',
    body: JSON.stringify({
      expected_sha256: input.expectedSha256,
      sections: input.sections,
      answers: input.answers,
      doctor_note: input.doctorNote,
    }),
  });
}

export async function finalizeReport(
  reportId: string,
  expectedSha256: string,
): Promise<GenerateReportResponse> {
  return apiFetch<GenerateReportResponse>(`/reports/${reportId}/finalize`, {
    method: 'POST',
    body: JSON.stringify({ expected_sha256: expectedSha256 }),
  });
}
