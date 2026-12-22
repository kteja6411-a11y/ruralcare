import type { LanguageCode } from '../i18n';

export type UserRole = 'patient' | 'doctor' | 'pharmacist' | 'rider' | 'admin';
export type CallMode = 'VIDEO' | 'AUDIO_ONLY';
export type ConsultationStatus = 'BOOKED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type EmergencyFlagKey =
  | 'chest_pain'
  | 'severe_breathing'
  | 'heavy_bleeding'
  | 'unconscious_seizure'
  | 'severe_burn_poison';

export interface DoctorProfile {
  specialty: string;
  languages: string[];
  registrationNumber: string;
  registrationCouncil: string;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'SUSPENDED';
  consultationFeeInr: number;
}

export interface User {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: UserRole;
  preferredLanguage: LanguageCode;
  isDemo: boolean;
  doctorProfile?: DoctorProfile | null;
}

export interface FamilyMember {
  id: string;
  account_user_id: string;
  full_name: string;
  relation: 'self' | 'spouse' | 'child' | 'parent' | 'other';
  age_years: number;
  sex: 'female' | 'male' | 'other';
  preferred_language: LanguageCode;
  allergies_notes: string | null;
  created_at: string;
}

export interface ConsentRecord {
  id: string;
  consent_type: 'TELEMEDICINE_CONSULT' | 'PRESCRIPTION_ORDER' | 'OCR_SCAN' | 'DATA_PRIVACY';
  consent_version: string;
  language: LanguageCode;
  accepted: boolean;
  accepted_at: string;
}

export interface VerifiedDoctorItem {
  id: string;
  full_name: string;
  is_demo: boolean;
  specialty: string;
  languages: string[];
  registration_number: string;
  registration_council: string;
  verification_status: 'VERIFIED';
  consultation_fee_inr: number;
}

export interface ConsultationItem {
  id: string;
  patient_user_id: string;
  family_member_id: string;
  doctor_user_id: string;
  consent_id: string;
  call_mode: CallMode;
  scheduled_for: string;
  intake_note: string | null;
  emergency_screen_passed: boolean;
  status: ConsultationStatus;
  room_code: string;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  doctor_name: string;
  doctor_specialty: string;
  doctor_registration_number: string;
  doctor_languages: string[];
  patient_account_name: string;
  family_member_name: string;
  family_member_relation: string;
  family_member_age: number;
  family_member_sex: string;
  family_member_language: LanguageCode;
  family_member_allergies: string | null;
}

export interface AdminDoctorItem {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  is_active: boolean;
  is_demo: boolean;
  specialty: string;
  languages: string[];
  registration_number: string;
  registration_council: string;
  verification_status: 'PENDING' | 'VERIFIED' | 'SUSPENDED';
  verified_by: string | null;
  verified_at: string | null;
  verified_by_name: string | null;
  consultation_fee_inr: number;
}

export interface AdminUserItem {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  role: UserRole;
  preferred_language: LanguageCode;
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
  verification_status: 'PENDING' | 'VERIFIED' | 'SUSPENDED' | null;
  registration_number: string | null;
}

export interface AuditLogItem {
  id: string;
  actor_user_id: string | null;
  actor_role: string;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, body.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export const api = {
  getMe: () => request<{ user: User | null }>('/api/auth/me'),
  login: (identifier: string, password: string) =>
    request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password })
    }),
  register: (payload: {
    fullName: string;
    phone: string;
    email?: string;
    password: string;
    ageYears: number;
    sex: 'female' | 'male' | 'other';
    preferredLanguage: LanguageCode;
    acceptPrivacyConsent: true;
  }) =>
    request<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  updateLanguage: (language: LanguageCode) =>
    request<{ preferredLanguage: LanguageCode }>('/api/auth/language', {
      method: 'PATCH',
      body: JSON.stringify({ language })
    }),
  getConsents: () => request<{ consents: ConsentRecord[] }>('/api/consents'),
  recordConsent: (consentType: ConsentRecord['consent_type'], language: LanguageCode) =>
    request<{ consent: ConsentRecord }>('/api/consents', {
      method: 'POST',
      body: JSON.stringify({ consentType, language, accepted: true, consentVersion: 'v1.0' })
    }),
  getFamily: () => request<{ members: FamilyMember[] }>('/api/family'),
  addFamilyMember: (payload: {
    fullName: string;
    relation: 'spouse' | 'child' | 'parent' | 'other';
    ageYears: number;
    sex: 'female' | 'male' | 'other';
    preferredLanguage: LanguageCode;
    allergiesNotes?: string | null;
  }) =>
    request<{ member: FamilyMember }>('/api/family', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  updateFamilyMember: (
    id: string,
    payload: Partial<{
      fullName: string;
      relation: 'self' | 'spouse' | 'child' | 'parent' | 'other';
      ageYears: number;
      sex: 'female' | 'male' | 'other';
      preferredLanguage: LanguageCode;
      allergiesNotes: string | null;
    }>
  ) =>
    request<{ member: FamilyMember }>(`/api/family/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    }),
  deleteFamilyMember: (id: string) =>
    request<{ ok: boolean }>(`/api/family/${id}`, { method: 'DELETE' }),
  getVerifiedDoctors: (params?: { language?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.language) qs.set('language', params.language);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ doctors: VerifiedDoctorItem[] }>(`/api/doctors${suffix}`);
  },
  emergencyCheck: (payload: { redFlags: EmergencyFlagKey[]; confirmedNoEmergency: boolean }) =>
    request<{
      passed: boolean;
      emergencyAction: 'CALL_108' | null;
      screeningId: string | null;
      message?: string;
    }>('/api/safety/emergency-check', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  bookConsultation: (payload: {
    doctorUserId: string;
    familyMemberId: string;
    callMode: CallMode;
    screeningId: string;
    consentId: string;
    intakeNote?: string;
  }) =>
    request<{ consultation: ConsultationItem }>('/api/consultations', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getConsultations: () => request<{ consultations: ConsultationItem[] }>('/api/consultations'),
  getConsultation: (id: string) =>
    request<{ consultation: ConsultationItem }>(`/api/consultations/${id}`),
  updateConsultationStatus: (
    id: string,
    payload: { status?: ConsultationStatus; callMode?: CallMode }
  ) =>
    request<{ consultation: ConsultationItem }>(`/api/consultations/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    }),
  getAdminDoctors: () => request<{ doctors: AdminDoctorItem[] }>('/api/admin/doctors'),
  getAdminUsers: () => request<{ users: AdminUserItem[] }>('/api/admin/users'),
  getAdminAuditLogs: () => request<{ logs: AuditLogItem[] }>('/api/admin/audit-logs'),
  verifyDoctor: (
    userId: string,
    payload: {
      verificationStatus: 'VERIFIED' | 'PENDING' | 'SUSPENDED';
      registrationNumber?: string;
      registrationCouncil?: string;
    }
  ) =>
    request<{ doctorProfile: Record<string, unknown> }>(`/api/admin/doctors/${userId}/verify`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    })
};
