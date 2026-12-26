import { supabase } from './supabase';
import type { SpeakerMap, TranscriptSegment } from './transcriptsStore';

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
const REQUEST_TIMEOUT_MS = 120_000;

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

async function getAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.error('[Supabase session error]', { code: error.code, message: error.message });
    throw new Error('Could not verify your login session. Please sign in again.');
  }
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('You must be signed in to transcribe a recording.');
  }
  return token;
}

async function apiFetch<T>(path: string, init: RequestInit): Promise<T> {
  if (!API_URL) {
    throw new Error('Backend address is missing. Set EXPO_PUBLIC_API_URL in mobile/.env.');
  }

  const token = await getAccessToken();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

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
      try {
        const errJson = (await response.json()) as { detail?: string };
        detail = errJson.detail ?? '';
      } catch {
        // Ignore non-JSON error bodies.
      }
      throw new Error(detail || `Server returned an error (${response.status}).`);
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
