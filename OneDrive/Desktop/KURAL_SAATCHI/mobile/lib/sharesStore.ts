import type { ReportContent } from './api';
import { supabase } from './supabase';

export type ShareStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export type DoctorMatch = { id: string; fullName: string; specialization: string; hospital: string };

export type ReportShare = {
  id: string;
  isSender: boolean;
  otherName: string;
  otherSpecialization: string;
  otherHospital: string;
  reason: string;
  status: ShareStatus;
  reportCount: number;
  createdAt: string;
  respondedAt: string | null;
};

export type ShareItem = {
  reportId: string;
  reportNo: number;
  templateName: string;
  patientName: string;
  patientCode: string;
};

export type SharedReport = {
  reportNo: number;
  content: ReportContent;
  createdAt: string;
  verifiedAt: string | null;
  patientName: string;
  patientCode: string;
  senderName: string;
  sharedAt: string;
};

export const SHARE_STATUS_LABELS: Record<ShareStatus, string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

/** Adds "Dr." unless the doctor already typed it in their name. */
export function doctorTitle(name: string): string {
  return /^dr\b/i.test(name.trim()) ? name.trim() : `Dr. ${name.trim()}`;
}

export function reportCountLabel(count: number): string {
  return `${count} report${count === 1 ? '' : 's'}`;
}

export function formatShareDate(iso: string): string {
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

function shareError(error: { code?: string; message?: string }): Error {
  console.error('[Supabase sharing error]', { code: error.code, message: error.message });
  if (['PGRST202', 'PGRST205', '42703', '42P01'].includes(error.code ?? '')) {
    return new Error(
      'Report sharing is not set up yet. Run supabase/report_sharing.sql in the Supabase SQL Editor.',
    );
  }
  return new Error(error.message || 'Something went wrong. Please try again.');
}

export async function getUsername(doctorId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('doctors')
    .select('username')
    .eq('id', doctorId)
    .maybeSingle();
  if (error) throw shareError(error);
  return (data?.username as string | null | undefined) ?? null;
}

export async function setUsername(doctorId: string, username: string): Promise<string> {
  const { data, error } = await supabase
    .from('doctors')
    .update({ username: username.trim().toLowerCase() })
    .eq('id', doctorId)
    .select('username')
    .single();
  if (error?.code === '23505') throw new Error('That username is already taken.');
  if (error) throw shareError(error);
  return data.username as string;
}

export async function findDoctor(username: string): Promise<DoctorMatch | null> {
  const { data, error } = await supabase.rpc('find_doctor_by_username', { p_username: username });
  if (error) throw shareError(error);
  const row = (data as { id: string; full_name: string; specialization: string; hospital: string }[])[0];
  return row
    ? {
        id: row.id,
        fullName: row.full_name,
        specialization: row.specialization,
        hospital: row.hospital,
      }
    : null;
}

/** Retrying with the same requestKey returns the same request instead of sending twice. */
export async function sendReports(input: {
  requestKey: string;
  recipientId: string;
  reportIds: string[];
  reason: string;
  consent: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc('create_report_share', {
    p_request_key: input.requestKey,
    p_recipient_id: input.recipientId,
    p_report_ids: input.reportIds,
    p_reason: input.reason.trim(),
    p_consent: input.consent,
  });
  if (error) throw shareError(error);
}

export async function respondToShare(shareId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_to_report_share', {
    p_share_id: shareId,
    p_accept: accept,
  });
  if (error) throw shareError(error);
}

export async function cancelShare(shareId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_report_share', { p_share_id: shareId });
  if (error) throw shareError(error);
}

type ShareRow = {
  id: string;
  is_sender: boolean;
  other_name: string;
  other_specialization: string;
  other_hospital: string;
  reason: string;
  status: ShareStatus;
  report_count: number;
  created_at: string;
  responded_at: string | null;
};

export async function listShares(): Promise<ReportShare[]> {
  const { data, error } = await supabase.rpc('list_report_shares');
  if (error) throw shareError(error);
  return (data as ShareRow[]).map((row) => ({
    id: row.id,
    isSender: row.is_sender,
    otherName: row.other_name,
    otherSpecialization: row.other_specialization,
    otherHospital: row.other_hospital,
    reason: row.reason,
    status: row.status,
    reportCount: row.report_count,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
  }));
}

export async function countPendingShares(doctorId: string): Promise<number> {
  const { count, error } = await supabase
    .from('report_shares')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', doctorId)
    .eq('status', 'pending');
  if (error) throw shareError(error);
  return count ?? 0;
}

type ShareItemRow = {
  report_id: string;
  report_no: number;
  template_name: string | null;
  patient_name: string;
  patient_code: string;
};

export async function listShareItems(shareId: string): Promise<ShareItem[]> {
  const { data, error } = await supabase.rpc('list_share_items', { p_share_id: shareId });
  if (error) throw shareError(error);
  return (data as ShareItemRow[]).map((row) => ({
    reportId: row.report_id,
    reportNo: row.report_no,
    templateName: row.template_name ?? 'Report',
    patientName: row.patient_name,
    patientCode: row.patient_code,
  }));
}

/** Each call is recorded in the audit log as one opening. */
export async function openSharedReport(shareId: string, reportId: string): Promise<SharedReport> {
  const { data, error } = await supabase.rpc('get_shared_report', {
    p_share_id: shareId,
    p_report_id: reportId,
  });
  if (error) throw shareError(error);
  const row = data as {
    report_no: number;
    content: ReportContent;
    created_at: string;
    verified_at: string | null;
    patient_name: string;
    patient_code: string;
    sender_name: string;
    shared_at: string;
  };
  return {
    reportNo: row.report_no,
    content: row.content,
    createdAt: row.created_at,
    verifiedAt: row.verified_at,
    patientName: row.patient_name,
    patientCode: row.patient_code,
    senderName: row.sender_name,
    sharedAt: row.shared_at,
  };
}

let channelCount = 0;

/**
 * Calls onChange when one of this doctor's requests changes, and on every (re)connection
 * so nothing is missed while offline. Returns the function that stops listening.
 */
export function subscribeToShares(onChange: () => void): () => void {
  channelCount += 1;
  const channel = supabase
    .channel(`report-shares-${channelCount}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'report_shares' }, onChange)
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') onChange();
    });
  return () => {
    void supabase.removeChannel(channel);
  };
}
