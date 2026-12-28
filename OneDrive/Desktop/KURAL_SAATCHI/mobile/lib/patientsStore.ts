import { mapMlcCase, MLC_COLUMNS, type MlcCase, type MlcCaseRow } from './mlcStore';
import { supabase } from './supabase';

function databaseErrorMessage(error: unknown): Error {
  const candidate = error as { code?: string; message?: string; details?: string; hint?: string };
  const code = candidate?.code;
  const message = candidate?.message ?? (error instanceof Error ? error.message : 'Unknown database error');
  const details = candidate?.details;

  console.error('[Supabase patients error]', { code, message, details });

  if (code === 'PGRST200' && message.includes('mlc_cases')) {
    return new Error('MLC is not set up yet. Run supabase/mlc_cases.sql in the Supabase SQL Editor, then try again.');
  }

  if (code === 'PGRST205' || message.includes('Could not find the table') || message.includes('relation "patients"')) {
    return new Error('The patients table is missing. Run supabase/005_recording_pipeline.sql in the Supabase SQL Editor, then try again.');
  }
  if (code === '42501' || message.toLowerCase().includes('row-level security') || message.toLowerCase().includes('permission denied')) {
    return new Error(`Supabase denied patient access (${code ?? 'permission error'}). Confirm you are signed in and the patients RLS policies are applied, then retry. ${message}`);
  }
  if (code === '23505') {
    return new Error('A patient with this Patient ID already exists. Use a unique Patient ID.');
  }
  return new Error(message);
}

export type PatientStatus = 'current' | 'recovered';

export type PatientGender = 'Male' | 'Female' | 'Other' | 'Unknown';

export type PatientLocation = 'emergency' | 'icu' | 'ward' | 'recovery_room';

export const PATIENT_LOCATIONS: {
  value: PatientLocation;
  label: string;
  bedPlaceholder: string;
}[] = [
  { value: 'emergency', label: 'Emergency', bedPlaceholder: 'ER-01' },
  { value: 'icu', label: 'ICU', bedPlaceholder: 'ICU-04' },
  { value: 'ward', label: 'Ward', bedPlaceholder: 'W-12' },
  { value: 'recovery_room', label: 'Recovery room', bedPlaceholder: 'RR-02' },
];

export function patientLocationLabel(location: PatientLocation): string {
  return PATIENT_LOCATIONS.find((item) => item.value === location)?.label ?? 'ICU';
}

export type PatientReport = {
  id: string;
  templateName: string;
  date: string;
  verified: boolean;
};

export type Patient = {
  id: string;
  patientCode: string;
  name: string;
  gender: PatientGender;
  age: number;
  heightCm: number;
  weightKg: number;
  phone: string;
  caretakerName: string;
  caretakerRelation: string;
  currentProblem: string;
  history: string;
  admissionDate: string;
  bedNo: string;
  location: PatientLocation;
  status: PatientStatus;
  caretakerPinSet: boolean;
  dischargeDate: string | null;
  dischargeStatus: string;
  reports: PatientReport[];
  mlc: MlcCase | null;
};

export type CreatePatientInput = Omit<
  Patient,
  'id' | 'status' | 'dischargeDate' | 'dischargeStatus' | 'reports' | 'mlc'
>;

type PatientRow = {
  id: string;
  patient_code: string;
  name: string;
  gender: PatientGender;
  age: number;
  height_cm: number;
  weight_kg: number;
  phone: string;
  caretaker_name: string;
  caretaker_relation: string;
  current_problem: string;
  history: string;
  admission_date: string;
  bed_no: string;
  location: PatientLocation;
  status: PatientStatus;
  caretaker_pin_set: boolean;
  discharge_date: string | null;
  discharge_status: string;
  reports?: PatientReport[] | null;
  mlc_cases?: MlcCaseRow | MlcCaseRow[] | null;
};

function mapPatient(row: PatientRow): Patient {
  const mlcRow = Array.isArray(row.mlc_cases) ? row.mlc_cases[0] : row.mlc_cases;
  return {
    id: row.id,
    patientCode: row.patient_code,
    name: row.name,
    gender: row.gender,
    age: row.age,
    heightCm: Number(row.height_cm ?? 0),
    weightKg: Number(row.weight_kg ?? 0),
    phone: row.phone ?? '',
    caretakerName: row.caretaker_name ?? '',
    caretakerRelation: row.caretaker_relation ?? '',
    currentProblem: row.current_problem ?? '',
    history: row.history ?? '',
    admissionDate: row.admission_date,
    bedNo: row.bed_no ?? '',
    location: row.location ?? 'icu',
    status: row.status,
    caretakerPinSet: row.caretaker_pin_set ?? false,
    dischargeDate: row.discharge_date,
    dischargeStatus: row.discharge_status ?? '',
    reports: Array.isArray(row.reports) ? row.reports : [],
    mlc: mlcRow ? mapMlcCase(mlcRow) : null,
  };
}

const PATIENT_COLUMNS: string =
  `id, patient_code, name, gender, age, height_cm, weight_kg, phone, caretaker_name, caretaker_relation, current_problem, history, admission_date, bed_no, location, status, caretaker_pin_set, discharge_date, discharge_status, created_at, mlc_cases(${MLC_COLUMNS})`;

export async function listPatients(status: PatientStatus): Promise<Patient[]> {
  const { data, error } = await supabase
    .from('patients')
    .select(PATIENT_COLUMNS)
    .eq('status', status)
    .order(status === 'current' ? 'admission_date' : 'discharge_date', { ascending: false });

  if (error) throw databaseErrorMessage(error);
  return (data ?? []).map((row) => mapPatient(row as unknown as PatientRow));
}

export async function getPatient(id: string): Promise<Patient | null> {
  const { data, error } = await supabase
    .from('patients')
    .select(PATIENT_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) throw databaseErrorMessage(error);
  return data ? mapPatient(data as unknown as PatientRow) : null;
}

export async function createPatient(data: CreatePatientInput): Promise<Patient> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const doctorId = authData.user?.id;
  if (!doctorId) throw new Error('You must be signed in to create a patient.');

  const { data: row, error } = await supabase
    .from('patients')
    .insert({
      doctor_id: doctorId,
      patient_code: data.patientCode,
      name: data.name,
      gender: data.gender,
      age: data.age,
      height_cm: data.heightCm,
      weight_kg: data.weightKg,
      phone: data.phone,
      caretaker_name: data.caretakerName,
      caretaker_relation: data.caretakerRelation,
      current_problem: data.currentProblem,
      history: data.history,
      admission_date: data.admissionDate,
      bed_no: data.bedNo,
      location: data.location,
      status: 'current',
      caretaker_pin_set: data.caretakerPinSet,
      discharge_date: null,
      discharge_status: '',
    })
    .select(PATIENT_COLUMNS)
    .single();

  if (error) throw databaseErrorMessage(error);
  return mapPatient(row as unknown as PatientRow);
}

export async function updatePatientLocation(
  id: string,
  data: { location: PatientLocation; bedNo: string },
): Promise<Patient> {
  const { data: row, error } = await supabase
    .from('patients')
    .update({ location: data.location, bed_no: data.bedNo.trim() })
    .eq('id', id)
    .eq('status', 'current')
    .select(PATIENT_COLUMNS)
    .maybeSingle();

  if (error) throw databaseErrorMessage(error);
  if (!row) throw new Error('Only current patients can be moved. Please reload this folder.');
  return mapPatient(row as unknown as PatientRow);
}

export async function updatePatientDetails(
  id: string,
  data: Pick<Patient, 'name' | 'gender' | 'age' | 'phone' | 'currentProblem' | 'history'>,
): Promise<Patient> {
  const { data: row, error } = await supabase
    .from('patients')
    .update({
      name: data.name.trim(),
      gender: data.gender,
      age: data.age,
      phone: data.phone.trim(),
      current_problem: data.currentProblem.trim(),
      history: data.history.trim(),
    })
    .eq('id', id)
    .select(PATIENT_COLUMNS)
    .maybeSingle();

  if (error) throw databaseErrorMessage(error);
  if (!row) throw new Error('Patient not found. Please reload the folder.');
  return mapPatient(row as unknown as PatientRow);
}

export async function dischargePatient(
  id: string,
  data: { dischargeDate: string; dischargeStatus: string },
): Promise<Patient | null> {
  const { data: row, error } = await supabase
    .from('patients')
    .update({
      status: 'recovered',
      discharge_date: data.dischargeDate,
      discharge_status: data.dischargeStatus.trim(),
    })
    .eq('id', id)
    .select(PATIENT_COLUMNS)
    .maybeSingle();

  if (error) throw databaseErrorMessage(error);
  return row ? mapPatient(row as unknown as PatientRow) : null;
}

export function totalDaysInHospital(patient: Patient): number {
  const start = new Date(`${patient.admissionDate}T00:00:00`);
  const endDate = patient.status === 'recovered' && patient.dischargeDate
    ? patient.dischargeDate
    : new Date().toISOString().slice(0, 10);
  const end = new Date(`${endDate}T00:00:00`);
  const diff = Math.floor((end.getTime() - start.getTime()) / 86400000);
  return Math.max(1, diff + 1);
}

export async function countPatients(status: PatientStatus): Promise<number> {
  const { count, error } = await supabase
    .from('patients')
    .select('id', { count: 'exact', head: true })
    .eq('status', status);

  if (error) throw databaseErrorMessage(error);
  return count ?? 0;
}
