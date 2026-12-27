import { supabase } from './supabase';

export type Caretaker = {
  id: string;
  patientId: string;
  doctorId: string;
  name: string;
  relation: string;
  phone: string;
  pinSet: boolean;
  createdAt: string;
};

type CaretakerRow = {
  id: string;
  patient_id: string;
  doctor_id: string;
  name: string;
  relation: string | null;
  phone: string | null;
  pin_set: boolean | null;
  created_at: string;
};

const CARETAKER_COLUMNS = 'id, patient_id, doctor_id, name, relation, phone, pin_set, created_at';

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

function mapCaretaker(row: CaretakerRow): Caretaker {
  return {
    id: row.id,
    patientId: row.patient_id,
    doctorId: row.doctor_id,
    name: row.name ?? '',
    relation: row.relation ?? '',
    phone: row.phone ?? '',
    pinSet: Boolean(row.pin_set),
    createdAt: row.created_at,
  };
}

export async function listCaretakers(patientId: string): Promise<Caretaker[]> {
  const { data, error } = await supabase
    .from('caretakers')
    .select(CARETAKER_COLUMNS)
    .eq('patient_id', patientId)
    .order('created_at', { ascending: true });

  if (error) throw logAndWrapError('caretakers list', error);
  return (data ?? []).map((row) => mapCaretaker(row as CaretakerRow));
}

export async function getCaretaker(id: string): Promise<Caretaker | null> {
  const { data, error } = await supabase
    .from('caretakers')
    .select(CARETAKER_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) throw logAndWrapError('caretaker fetch', error);
  return data ? mapCaretaker(data as CaretakerRow) : null;
}

export async function createCaretaker(input: {
  patientId: string;
  name: string;
  relation?: string;
  phone?: string;
}): Promise<Caretaker> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw logAndWrapError('auth error', authError);
  const doctorId = authData.user?.id;
  if (!doctorId) throw new Error('You must be signed in to add a caretaker.');

  const { data, error } = await supabase
    .from('caretakers')
    .insert({
      patient_id: input.patientId,
      doctor_id: doctorId,
      name: input.name.trim(),
      relation: (input.relation ?? '').trim(),
      phone: (input.phone ?? '').trim(),
      pin_set: false,
    })
    .select(CARETAKER_COLUMNS)
    .single();

  if (error) throw logAndWrapError('caretakers insert', error);
  return mapCaretaker(data as CaretakerRow);
}

export async function updateCaretaker(
  id: string,
  input: { name?: string; relation?: string; phone?: string },
): Promise<Caretaker | null> {
  const patch: Record<string, string> = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.relation !== undefined) patch.relation = input.relation.trim();
  if (input.phone !== undefined) patch.phone = input.phone.trim();

  const { data, error } = await supabase
    .from('caretakers')
    .update(patch)
    .eq('id', id)
    .select(CARETAKER_COLUMNS)
    .maybeSingle();

  if (error) throw logAndWrapError('caretakers update', error);
  return data ? mapCaretaker(data as CaretakerRow) : null;
}
