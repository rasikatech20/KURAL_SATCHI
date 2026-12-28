import { supabase } from './supabase';

export type MlcCaseType = 'road_accident' | 'assault' | 'poisoning' | 'burns' | 'fall' | 'other';
export type MlcCondition = 'critical' | 'stable';
export type IntimationStatus = 'pending' | 'sent' | 'acknowledged';

export const MLC_CASE_TYPES: { value: MlcCaseType; label: string }[] = [
  { value: 'road_accident', label: 'Road accident' },
  { value: 'assault', label: 'Assault' },
  { value: 'poisoning', label: 'Poisoning' },
  { value: 'burns', label: 'Burns' },
  { value: 'fall', label: 'Fall' },
  { value: 'other', label: 'Other / Unknown' },
];

export const MLC_CONDITIONS: { value: MlcCondition; label: string }[] = [
  { value: 'critical', label: 'Critical / Unconscious' },
  { value: 'stable', label: 'Stable / Conscious' },
];

export type MlcCase = {
  id: string;
  mlcNo: string;
  patientId: string;
  caseType: MlcCaseType;
  condition: MlcCondition;
  emergencyConsent: boolean;
  openedAt: string;
  intimationStatus: IntimationStatus;
  sentAt: string | null;
  acknowledgedAt: string | null;
  policeStation: string;
  policeReference: string;
};

export type MlcCaseRow = {
  id: string;
  mlc_no: string;
  patient_id: string;
  case_type: MlcCaseType;
  condition: MlcCondition;
  emergency_consent: boolean;
  opened_at: string;
  intimation_status: IntimationStatus;
  sent_at: string | null;
  acknowledged_at: string | null;
  police_station: string;
  police_reference: string;
};

export const MLC_COLUMNS =
  'id, mlc_no, patient_id, case_type, condition, emergency_consent, opened_at, intimation_status, sent_at, acknowledged_at, police_station, police_reference';

export function mapMlcCase(row: MlcCaseRow): MlcCase {
  return {
    id: row.id,
    mlcNo: row.mlc_no,
    patientId: row.patient_id,
    caseType: row.case_type,
    condition: row.condition,
    emergencyConsent: row.emergency_consent,
    openedAt: row.opened_at,
    intimationStatus: row.intimation_status,
    sentAt: row.sent_at,
    acknowledgedAt: row.acknowledged_at,
    policeStation: row.police_station,
    policeReference: row.police_reference,
  };
}

export function formatMlcTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function mlcError(error: { code?: string; message?: string }): Error {
  console.error('[Supabase MLC error]', { code: error.code, message: error.message });
  if (error.code === 'PGRST202') {
    return new Error('MLC is not set up yet. Run supabase/mlc_cases.sql in the Supabase SQL Editor.');
  }
  return new Error(error.message || 'Could not save the MLC. Please try again.');
}

/** Retrying with the same requestKey returns the same case instead of opening another. */
export async function openMlcCase(input: {
  requestKey: string;
  caseType: MlcCaseType;
  condition: MlcCondition;
  emergencyConsent: boolean;
}): Promise<MlcCase> {
  const { data, error } = await supabase.rpc('open_mlc_case', {
    p_request_key: input.requestKey,
    p_case_type: input.caseType,
    p_condition: input.condition,
    p_emergency_consent: input.emergencyConsent,
  });
  if (error) throw mlcError(error);
  return mapMlcCase(data as MlcCaseRow);
}

export async function advanceMlcIntimation(
  caseId: string,
  status: 'sent' | 'acknowledged',
  details: { policeStation?: string; policeReference?: string } = {},
): Promise<MlcCase> {
  const { data, error } = await supabase.rpc('advance_mlc_intimation', {
    p_case_id: caseId,
    p_status: status,
    p_police_station: details.policeStation ?? '',
    p_police_reference: details.policeReference ?? '',
  });
  if (error) throw mlcError(error);
  return mapMlcCase(data as MlcCaseRow);
}
