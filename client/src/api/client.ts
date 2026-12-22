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
  latest_prescription_id?: string | null;
}

export interface MedicineItem {
  id: string;
  brand_name: string;
  salt_composition: string;
  strength: string;
  dosage_form: string;
  is_generic: boolean;
  requires_prescription: boolean;
  schedule_class: 'OTC' | 'H' | 'H1' | 'X' | 'NARCOTIC' | 'PSYCHOTROPIC';
  is_blocked_controlled: boolean;
  price_inr: string;
  stock_qty: number;
}

export interface PrescriptionItemRow {
  id: string;
  prescription_id: string;
  medicine_id: string;
  medicine_name_snapshot: string;
  salt_snapshot: string;
  strength_snapshot: string;
  dosage_form_snapshot: string;
  schedule_pattern: string;
  food_instruction: string;
  duration_days: number;
  quantity: number;
  notes: string | null;
  price_inr: string;
  requires_prescription: boolean;
  schedule_class: string;
}

export interface PrescriptionDetail {
  id: string;
  consultation_id: string;
  patient_user_id: string;
  family_member_id: string;
  doctor_user_id: string;
  doctor_reg_snapshot: string;
  general_advice: string | null;
  signed_at: string;
  version: number;
  supersedes_prescription_id: string | null;
  correction_reason: string | null;
  is_latest: boolean;
  doctor_name: string;
  doctor_specialty: string;
  doctor_council: string;
  patient_name: string;
  patient_age: number;
  patient_sex: string;
}

export interface PrescriptionVersionSummary {
  id: string;
  version: number;
  is_latest: boolean;
  signed_at: string;
  correction_reason: string | null;
}

export interface OrderAlertItem {
  id: string;
  order_id?: string;
  order_number?: string;
  alert_type:
    | 'POST_DISPATCH_RX_CORRECTED'
    | 'POST_DISPATCH_CLEARED'
    | 'POST_DISPATCH_RECALLED'
    | 'OTP_REISSUED';
  title: string;
  message: string;
  is_acknowledged: boolean;
  created_at: string;
}

export interface OrderSummary {
  id: string;
  order_number: string;
  status:
    | 'ORDER_PLACED'
    | 'PHARMACIST_APPROVED'
    | 'PHARMACIST_REJECTED'
    | 'OUT_FOR_DELIVERY'
    | 'DELIVERED'
    | 'CANCELLED';
  requires_pharmacist_approval: boolean;
  is_rx_on_hold?: boolean;
  post_dispatch_hold?: boolean;
  rx_hold_reason?: string | null;
  payment_method: 'COD' | 'TEST_ONLINE';
  payment_status: 'PENDING' | 'SIMULATED_PAID' | 'COD_COLLECTED';
  total_inr: string;
  delivery_address: string;
  delivery_phone: string;
  prescription_id: string | null;
  uploaded_rx_id: string | null;
  created_at: string;
}

export interface OrderDetail extends OrderSummary {
  delivery_code?: string | null;
  otp_used?: boolean;
  otp_attempts?: number;
  otp_reissued_at?: string | null;
  otp_reissue_reason?: string | null;
  pharmacist_note?: string | null;
  rider_name?: string | null;
  rider_phone?: string | null;
  rx_is_latest?: boolean | null;
  latest_prescription_id?: string | null;
  rx_hold_reviewed_at?: string | null;
  rx_hold_review_note?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
}

export interface OrderLineItem {
  id: string;
  medicine_id: string;
  quantity: number;
  unit_price_inr: string;
  requires_prescription: boolean;
  brand_name: string;
  salt_composition: string;
  strength: string;
  dosage_form: string;
  substituted_medicine_id?: string | null;
  substitution_status?: 'NONE' | 'PROPOSED_BY_PHARMACIST' | 'ACCEPTED_BY_PATIENT' | 'DECLINED_BY_PATIENT';
  substitution_reason?: string | null;
  substitute_brand_name?: string | null;
  substitute_salt?: string | null;
  substitute_strength?: string | null;
  substitute_form?: string | null;
  substitute_price_inr?: string | null;
  substitution_confirmed_by_name?: string | null;
}

export interface PharmacistOrderItem extends OrderSummary {
  patient_name: string;
  rx_version: number | null;
  rx_is_latest: boolean | null;
  rx_doctor_reg: string | null;
  rx_doctor_name: string | null;
  latest_prescription_id?: string | null;
  latest_rx_version?: number | null;
  otp_attempts: number;
  otp_reissued_at?: string | null;
  otp_reissue_reason?: string | null;
  rx_hold_reviewed_at?: string | null;
  rx_hold_review_note?: string | null;
  rider_user_id: string | null;
  rider_name: string | null;
  pharmacist_note: string | null;
  items: OrderLineItem[];
}

export interface AdminOrderSummary {
  id: string;
  order_number: string;
  status: string;
  is_rx_on_hold: boolean;
  post_dispatch_hold: boolean;
  otp_attempts: number;
  otp_reissued_at: string | null;
  otp_reissue_reason: string | null;
  payment_method: 'COD' | 'TEST_ONLINE';
  payment_status: string;
  total_inr: string;
  patient_name: string;
  rider_name: string | null;
  created_at: string;
}

export interface RiderUserSummary {
  id: string;
  full_name: string;
  phone: string;
  preferred_language: LanguageCode;
}

export interface RiderOrderSummary {
  id: string;
  order_number: string;
  status: 'PHARMACIST_APPROVED' | 'OUT_FOR_DELIVERY' | 'DELIVERED';
  delivery_address: string;
  delivery_phone: string;
  payment_method: 'COD' | 'TEST_ONLINE';
  payment_status: 'PENDING' | 'SIMULATED_PAID' | 'COD_COLLECTED';
  total_inr: string;
  otp_attempts: number;
  is_rx_on_hold?: boolean;
  post_dispatch_hold?: boolean;
  hold_notice?: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  created_at: string;
  patient_name: string;
  packet_item_count: number;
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

export interface SafetyEventItem {
  id: string;
  user_id: string | null;
  user_name: string | null;
  user_role: string | null;
  event_type:
    | 'EMERGENCY_108_TRIGGERED'
    | 'SCHEDULE_X_BLOCKED'
    | 'UNVERIFIED_DOCTOR_BLOCKED'
    | 'INVALID_SUBSTITUTE_BLOCKED'
    | 'OTP_FAILED_ATTEMPT';
  details: Record<string, unknown>;
  created_at: string;
}

export interface AdminMedicineItem extends MedicineItem {
  is_active: boolean;
  created_at?: string;
}

export interface OcrScanHistoryItem {
  id: string;
  confirmed_text: string;
  user_confirmed: boolean;
  confidence_score: string | null;
  low_confidence: boolean;
  source_type: 'UPLOAD' | 'CAMERA' | 'DEMO_PRESET';
  confirmed_at: string;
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
  getMedicines: (params?: { q?: string; filter?: 'all' | 'otc' | 'rx' }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.filter && params.filter !== 'all') qs.set('filter', params.filter);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ medicines: MedicineItem[] }>(`/api/medicines${suffix}`);
  },
  createPrescription: (payload: {
    consultationId: string;
    generalAdvice?: string;
    items: {
      medicineId: string;
      schedulePattern: string;
      foodInstruction: string;
      durationDays: number;
      quantity: number;
      notes?: string;
    }[];
  }) =>
    request<{ prescriptionId: string; version: number }>('/api/prescriptions', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  createPrescriptionCorrection: (
    prescriptionId: string,
    payload: {
      correctionReason: string;
      generalAdvice?: string;
      items: {
        medicineId: string;
        schedulePattern: string;
        foodInstruction: string;
        durationDays: number;
        quantity: number;
        notes?: string;
      }[];
    }
  ) =>
    request<{ prescriptionId: string; version: number }>(
      `/api/prescriptions/${prescriptionId}/correction`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    ),
  getPrescription: (id: string) =>
    request<{
      prescription: PrescriptionDetail;
      items: PrescriptionItemRow[];
      versions: PrescriptionVersionSummary[];
    }>(`/api/prescriptions/${id}`),
  uploadPrescriptionFile: async (file: File) => {
    const formData = new FormData();
    formData.append('rxFile', file);
    const res = await fetch('/api/uploads/prescription', {
      method: 'POST',
      credentials: 'include',
      body: formData
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(res.status, body.error || `Upload failed (${res.status})`);
    }
    return body as {
      uploadedRx: {
        id: string;
        original_filename: string;
        mime_type: string;
        size_bytes: number;
      };
    };
  },
  createOrder: (payload: {
    items: { medicineId: string; quantity: number }[];
    familyMemberId?: string | null;
    prescriptionId?: string | null;
    uploadedRxId?: string | null;
    consentId: string;
    paymentMethod: 'COD' | 'TEST_ONLINE';
    deliveryAddress: string;
    deliveryPhone: string;
  }) =>
    request<{ order: OrderDetail }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getOrders: () => request<{ orders: OrderSummary[] }>('/api/orders'),
  getOrder: (id: string) =>
    request<{ order: OrderDetail; items: OrderLineItem[]; alerts: OrderAlertItem[] }>(`/api/orders/${id}`),
  cancelOrder: (id: string, reason?: string) =>
    request<{
      order: { id: string; order_number: string; status: string; cancelled_at: string };
      latestPrescriptionId: string | null;
    }>(`/api/orders/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    }),
  payTestOrder: (id: string) =>
    request<{ order: { id: string; payment_status: string }; simulated: boolean }>(
      `/api/orders/${id}/pay-test`,
      { method: 'POST', body: JSON.stringify({}) }
    ),
  respondOrderSubstitution: (
    orderId: string,
    payload: { orderItemId: string; decision: 'ACCEPT' | 'DECLINE' }
  ) =>
    request<{ ok: boolean; substitutionStatus: string; totalInr?: string }>(
      `/api/orders/${orderId}/substitution-decision`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  getPharmacistRiders: () => request<{ riders: RiderUserSummary[] }>('/api/pharmacist/riders'),
  getPharmacistOrders: () =>
    request<{ orders: PharmacistOrderItem[]; alerts: OrderAlertItem[] }>('/api/pharmacist/orders'),
  reviewPostDispatchHold: (
    orderId: string,
    payload: { decision: 'CLEAR_FOR_DELIVERY' | 'RECALL_REJECT'; note: string }
  ) =>
    request<{ order: Record<string, unknown> }>(`/api/pharmacist/orders/${orderId}/review-hold`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  reissuePharmacistOtp: (orderId: string, reason: string) =>
    request<{ order: Record<string, unknown> }>(`/api/pharmacist/orders/${orderId}/reissue-otp`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    }),
  getOrderSubstitutes: (orderId: string) =>
    request<{ substitutesByItem: Record<string, MedicineItem[]> }>(
      `/api/pharmacist/orders/${orderId}/substitutes`
    ),
  proposeSubstitute: (
    orderId: string,
    payload: {
      orderItemId: string;
      substituteMedicineId: string;
      pharmacistConfirmed: true;
      reason?: string;
    }
  ) =>
    request<{ ok: boolean; substitutionStatus: string; substituteBrandName: string }>(
      `/api/pharmacist/orders/${orderId}/substitute`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  decidePharmacistOrder: (
    orderId: string,
    payload: { decision: 'APPROVE' | 'REJECT'; riderUserId?: string; note?: string }
  ) =>
    request<{ order: Record<string, unknown> }>(`/api/pharmacist/orders/${orderId}/decision`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getRiderOrders: () => request<{ orders: RiderOrderSummary[] }>('/api/rider/orders'),
  dispatchRiderOrder: (orderId: string) =>
    request<{ order: Record<string, unknown> }>(`/api/rider/orders/${orderId}/dispatch`, {
      method: 'POST',
      body: JSON.stringify({})
    }),
  confirmRiderDelivery: (orderId: string, otp: string) =>
    request<{ order: Record<string, unknown> }>(`/api/rider/orders/${orderId}/confirm-delivery`, {
      method: 'POST',
      body: JSON.stringify({ otp })
    }),
  getAdminDoctors: () => request<{ doctors: AdminDoctorItem[] }>('/api/admin/doctors'),
  getAdminUsers: () => request<{ users: AdminUserItem[] }>('/api/admin/users'),
  getAdminOrders: () => request<{ orders: AdminOrderSummary[] }>('/api/admin/orders'),
  reissueAdminOtp: (orderId: string, reason: string) =>
    request<{ order: Record<string, unknown> }>(`/api/admin/orders/${orderId}/reissue-otp`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    }),
  updateAdminUserStatus: (userId: string, payload: { isActive: boolean; note?: string }) =>
    request<{ user: { id: string; full_name: string; role: UserRole; is_active: boolean } }>(
      `/api/admin/users/${userId}/status`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    ),
  getAdminMedicines: () => request<{ medicines: AdminMedicineItem[] }>('/api/admin/medicines'),
  createAdminMedicine: (payload: {
    brandName: string;
    saltComposition: string;
    strength: string;
    dosageForm: string;
    isGeneric: boolean;
    scheduleClass: 'OTC' | 'H' | 'H1' | 'X' | 'NARCOTIC' | 'PSYCHOTROPIC';
    priceInr: number;
    stockQty: number;
  }) =>
    request<{ medicine: AdminMedicineItem }>('/api/admin/medicines', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  updateMedicineSchedule: (
    medicineId: string,
    payload: {
      scheduleClass: 'OTC' | 'H' | 'H1' | 'X' | 'NARCOTIC' | 'PSYCHOTROPIC';
      reason: string;
    }
  ) =>
    request<{ medicine: AdminMedicineItem }>(`/api/admin/medicines/${medicineId}/schedule`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    }),
  updateAdminMedicineMeta: (
    medicineId: string,
    payload: { priceInr?: number; stockQty?: number; isActive?: boolean }
  ) =>
    request<{ medicine: AdminMedicineItem }>(`/api/admin/medicines/${medicineId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    }),
  getAdminAuditLogs: (action?: string) => {
    const qs = action ? `?action=${encodeURIComponent(action)}` : '';
    return request<{ logs: AuditLogItem[]; readOnly: boolean }>(`/api/admin/audit-logs${qs}`);
  },
  getAdminSafetyEvents: (eventType?: string) => {
    const qs = eventType ? `?eventType=${encodeURIComponent(eventType)}` : '';
    return request<{ events: SafetyEventItem[]; readOnly: boolean }>(
      `/api/admin/safety-events${qs}`
    );
  },
  confirmOcrScan: (payload: {
    rawText: string;
    confirmedText: string;
    userConfirmed: true;
    confidence?: number;
    sourceType: 'UPLOAD' | 'CAMERA' | 'DEMO_PRESET';
  }) =>
    request<{
      scan: {
        id: string;
        confirmedText: string;
        confidence: number | null;
        lowConfidence: boolean;
        sourceType: string;
        confirmedAt: string;
      };
      dosageAdviceProvided: boolean;
      productMatchesProvided: boolean;
      genericClaimsProvided: boolean;
      safetyNotice: string;
    }>('/api/ocr/confirm', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getOcrScans: () => request<{ scans: OcrScanHistoryItem[] }>('/api/ocr/scans'),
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
