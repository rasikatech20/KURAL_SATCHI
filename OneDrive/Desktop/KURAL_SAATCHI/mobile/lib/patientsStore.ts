export type PatientStatus = 'current' | 'recovered';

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
  gender: 'Male' | 'Female' | 'Other';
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
  status: PatientStatus;
  caretakerPinSet: boolean;
  dischargeDate: string | null;
  dischargeStatus: string;
  reports: PatientReport[];
};

export type CreatePatientInput = Omit<
  Patient,
  'id' | 'status' | 'dischargeDate' | 'dischargeStatus' | 'reports'
>;

const patients: Patient[] = [
  {
    id: 'patient-1',
    patientCode: 'ICU-2024-017',
    name: 'Arun Kumar',
    gender: 'Male',
    age: 68,
    heightCm: 172,
    weightKg: 74,
    phone: '9876543210',
    caretakerName: 'Meena Kumar',
    caretakerRelation: 'Wife',
    currentProblem: 'Severe community-acquired pneumonia with type 2 respiratory failure.',
    history: 'Type 2 diabetes, hypertension, former smoker.',
    admissionDate: '2026-12-21',
    bedNo: 'ICU-04',
    status: 'current',
    caretakerPinSet: true,
    dischargeDate: null,
    dischargeStatus: '',
    reports: [],
  },
  {
    id: 'patient-2',
    patientCode: 'ICU-2024-018',
    name: 'Lakshmi Iyer',
    gender: 'Female',
    age: 54,
    heightCm: 158,
    weightKg: 62,
    phone: '9123456780',
    caretakerName: 'Karthik Iyer',
    caretakerRelation: 'Son',
    currentProblem: 'Post-operative sepsis after emergency abdominal surgery.',
    history: 'Hypothyroidism and recurrent urinary tract infections.',
    admissionDate: '2026-12-22',
    bedNo: 'ICU-07',
    status: 'current',
    caretakerPinSet: true,
    dischargeDate: null,
    dischargeStatus: '',
    reports: [],
  },
  {
    id: 'patient-3',
    patientCode: 'ICU-2024-019',
    name: 'Mohammed Rahman',
    gender: 'Male',
    age: 61,
    heightCm: 168,
    weightKg: 79,
    phone: '9988776655',
    caretakerName: 'Farah Rahman',
    caretakerRelation: 'Daughter',
    currentProblem: 'Decompensated heart failure with acute pulmonary oedema.',
    history: 'Coronary artery disease and chronic kidney disease stage 3.',
    admissionDate: '2026-12-23',
    bedNo: 'ICU-02',
    status: 'current',
    caretakerPinSet: true,
    dischargeDate: null,
    dischargeStatus: '',
    reports: [],
  },
  {
    id: 'patient-4',
    patientCode: 'ICU-2024-020',
    name: 'Priya Natarajan',
    gender: 'Female',
    age: 43,
    heightCm: 163,
    weightKg: 57,
    phone: '9444333222',
    caretakerName: 'Suresh Natarajan',
    caretakerRelation: 'Husband',
    currentProblem: 'Acute exacerbation of asthma with hypercapnic respiratory failure.',
    history: 'Persistent asthma and allergic rhinitis.',
    admissionDate: '2026-12-24',
    bedNo: 'ICU-09',
    status: 'current',
    caretakerPinSet: false,
    dischargeDate: null,
    dischargeStatus: '',
    reports: [],
  },
  {
    id: 'patient-5',
    patientCode: 'ICU-2024-012',
    name: 'Ramesh Vellore',
    gender: 'Male',
    age: 72,
    heightCm: 170,
    weightKg: 68,
    phone: '9000012345',
    caretakerName: 'Anitha Vellore',
    caretakerRelation: 'Daughter',
    currentProblem: 'Recovered from acute ischemic stroke after ICU monitoring.',
    history: 'Atrial fibrillation and dyslipidaemia.',
    admissionDate: '2026-12-10',
    bedNo: 'ICU-12',
    status: 'recovered',
    caretakerPinSet: true,
    dischargeDate: '2026-12-20',
    dischargeStatus: 'Haemodynamically stable. Neurological deficit improved. Cleared for ward transfer.',
    reports: [],
  },
  {
    id: 'patient-6',
    patientCode: 'ICU-2024-014',
    name: 'Janaki Raman',
    gender: 'Female',
    age: 59,
    heightCm: 160,
    weightKg: 71,
    phone: '9090909090',
    caretakerName: 'Balu Raman',
    caretakerRelation: 'Brother',
    currentProblem: 'Recovered after metabolic encephalopathy and electrolyte correction.',
    history: 'Alcohol-associated liver disease and hypertension.',
    admissionDate: '2026-12-13',
    bedNo: 'ICU-05',
    status: 'recovered',
    caretakerPinSet: true,
    dischargeDate: '2026-12-22',
    dischargeStatus: 'Alert and oriented. Electrolytes stable. Discharged with liver clinic follow-up.',
    reports: [],
  },
];

export function listPatients(status: PatientStatus): Patient[] {
  return patients
    .filter((patient) => patient.status === status)
    .slice()
    .sort((a, b) => {
      const dateA = status === 'current' ? a.admissionDate : a.dischargeDate ?? '';
      const dateB = status === 'current' ? b.admissionDate : b.dischargeDate ?? '';
      return dateB.localeCompare(dateA);
    });
}

export function getPatient(id: string): Patient | null {
  return patients.find((patient) => patient.id === id) ?? null;
}

export function createPatient(data: CreatePatientInput): Patient {
  const newPatient: Patient = {
    ...data,
    id: `patient-${Date.now()}`,
    status: 'current',
    dischargeDate: null,
    dischargeStatus: '',
    reports: [],
  };
  patients.unshift(newPatient);
  return newPatient;
}

export function dischargePatient(
  id: string,
  data: { dischargeDate: string; dischargeStatus: string },
): Patient | null {
  const patient = patients.find((item) => item.id === id);
  if (!patient) return null;

  patient.status = 'recovered';
  patient.dischargeDate = data.dischargeDate;
  patient.dischargeStatus = data.dischargeStatus.trim();
  return patient;
}

export function totalDaysInIcu(patient: Patient): number {
  const start = new Date(`${patient.admissionDate}T00:00:00`);
  const endDate = patient.status === 'recovered' && patient.dischargeDate
    ? patient.dischargeDate
    : new Date().toISOString().slice(0, 10);
  const end = new Date(`${endDate}T00:00:00`);
  const diff = Math.floor((end.getTime() - start.getTime()) / 86400000);
  return Math.max(1, diff + 1);
}

export function countPatients(status: PatientStatus): number {
  return patients.filter((patient) => patient.status === status).length;
}
