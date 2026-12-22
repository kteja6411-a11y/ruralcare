import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PhoneCall } from 'lucide-react';
import {
  api,
  ApiError,
  type CallMode,
  type EmergencyFlagKey,
  type FamilyMember,
  type VerifiedDoctorItem
} from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

const EMERGENCY_FLAG_KEYS: EmergencyFlagKey[] = [
  'chest_pain',
  'severe_breathing',
  'heavy_bleeding',
  'unconscious_seizure',
  'severe_burn_poison'
];

export const PreConsultSafetyPage: React.FC = () => {
  const { doctorId } = useParams<{ doctorId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { t, language } = useI18n();

  const initialMode: CallMode =
    searchParams.get('mode') === 'AUDIO_ONLY' ? 'AUDIO_ONLY' : 'VIDEO';

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [doctor, setDoctor] = useState<VerifiedDoctorItem | null>(null);
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [familyMemberId, setFamilyMemberId] = useState('');
  const [callMode, setCallMode] = useState<CallMode>(initialMode);
  const [intakeNote, setIntakeNote] = useState('');

  const [selectedFlags, setSelectedFlags] = useState<EmergencyFlagKey[]>([]);
  const [confirmedNone, setConfirmedNone] = useState(false);
  const [emergencyStopped, setEmergencyStopped] = useState(false);
  const [screeningId, setScreeningId] = useState<string | null>(null);

  const [consentAccepted, setConsentAccepted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.role !== 'patient') {
      if (!authLoading) setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    Promise.all([api.getVerifiedDoctors(), api.getFamily()])
      .then(([docRes, famRes]) => {
        if (!active) return;
        const found = docRes.doctors.find((d) => d.id === doctorId) ?? null;
        setDoctor(found);
        setFamily(famRes.members);
        if (famRes.members[0]) {
          setFamilyMemberId(famRes.members[0].id);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, authLoading, doctorId, t]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }

  if (!user) {
    return (
      <Navigate
        to={`/login?next=${encodeURIComponent(`/book/${doctorId ?? ''}?mode=${initialMode}`)}`}
        replace
      />
    );
  }

  if (user.role !== 'patient') {
    return (
      <section className="rounded-2xl border border-[#DCE6E3] bg-white p-6 sm:p-8">
        <h1 className="text-2xl font-bold">{t('family.patientOnlyTitle')}</h1>
        <p className="mt-2 text-base text-[#4B635E]">{t('family.patientOnlyDesc')}</p>
        <Link
          to="/login"
          className="mt-5 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {t('accountBar.switchOrSignIn')}
        </Link>
      </section>
    );
  }

  if (!doctor) {
    return (
      <section className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6">
        <h1 className="text-2xl font-bold text-[#10231F]">{t('doctors.empty')}</h1>
        <Link
          to="/doctors"
          className="mt-4 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {t('consultations.backToDoctors')}
        </Link>
      </section>
    );
  }

  if (emergencyStopped) {
    return (
      <section
        role="alert"
        aria-labelledby="emergency-stop-heading"
        className="mx-auto max-w-2xl rounded-2xl border-2 border-[#B3261E] bg-white p-6 sm:p-8 space-y-5"
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#B3261E] text-white">
            <PhoneCall className="h-6 w-6" />
          </span>
          <h1 id="emergency-stop-heading" className="text-2xl font-bold text-[#B3261E] sm:text-3xl">
            {t('booking.emergencyStopTitle')}
          </h1>
        </div>

        <p className="text-base leading-relaxed text-[#10231F]">{t('booking.emergencyStopBody')}</p>

        <div className="rounded-xl bg-[#FDECEC] p-4 text-sm text-[#10231F]">
          {t('emergency.simulatedNote')}
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <a
            href="tel:108"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#B3261E] px-6 py-3 text-base font-semibold text-white hover:bg-[#931E17]"
          >
            <PhoneCall className="h-5 w-5" />
            {t('emergency.dialNow')}
          </a>
          <button
            type="button"
            onClick={() => {
              setEmergencyStopped(false);
              setSelectedFlags([]);
              setConfirmedNone(false);
              setScreeningId(null);
            }}
            className="min-h-[48px] rounded-xl border border-[#DCE6E3] bg-white px-5 py-3 text-base font-semibold text-[#4B635E] hover:bg-[#F6FAF9]"
          >
            {t('booking.emergencyStartOver')}
          </button>
        </div>
      </section>
    );
  }

  const toggleFlag = (flag: EmergencyFlagKey) => {
    setConfirmedNone(false);
    setSelectedFlags((prev) =>
      prev.includes(flag) ? prev.filter((f) => f !== flag) : [...prev, flag]
    );
  };

  const handleStep2Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.emergencyCheck({
        redFlags: selectedFlags,
        confirmedNoEmergency: selectedFlags.length === 0 && confirmedNone
      });

      if (!res.passed || res.emergencyAction === 'CALL_108') {
        setEmergencyStopped(true);
        setScreeningId(null);
        return;
      }

      setScreeningId(res.screeningId);
      setStep(3);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!consentAccepted || !screeningId) {
      setError(t('booking.consentCheckbox'));
      return;
    }

    setSubmitting(true);
    try {
      const consentRes = await api.recordConsent('TELEMEDICINE_CONSULT', language);
      const res = await api.bookConsultation({
        doctorUserId: doctor.id,
        familyMemberId,
        callMode,
        screeningId,
        consentId: consentRes.consent.id,
        intakeNote: intakeNote.trim() || undefined
      });
      navigate(`/consultations/${res.consultation.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const selectedMember = family.find((m) => m.id === familyMemberId);

  return (
    <section aria-labelledby="book-heading" className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-sm font-semibold text-[#0B6B5D]">
          {t('booking.stepProgress', { step })}
        </p>
        <h1 id="book-heading" className="mt-1 text-3xl font-bold text-[#10231F]">
          {step === 1
            ? t('booking.step1Title')
            : step === 2
              ? t('booking.step2Title')
              : t('booking.step3Title')}
        </h1>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm font-semibold text-[#10231F]"
        >
          {error}
        </div>
      )}

      {step === 1 && (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-5">
          {family.length === 0 ? (
            <div>
              <p className="text-base text-[#4B635E]">{t('booking.needFamilyFirst')}</p>
              <Link
                to="/family"
                className="mt-4 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white"
              >
                {t('nav.myFamily')}
              </Link>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="fam-select" className="block text-sm font-semibold">
                  {t('booking.selectFamily')}
                </label>
                <select
                  id="fam-select"
                  value={familyMemberId}
                  onChange={(e) => setFamilyMemberId(e.target.value)}
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] bg-white px-4 py-2 text-base"
                >
                  {family.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({t(`family.relations.${m.relation}`)}, {m.age_years}{' '}
                      {t('family.yearsUnit')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-sm font-semibold">{t('booking.callModeLabel')}</span>
                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setCallMode('VIDEO')}
                    className={`min-h-[48px] rounded-xl border px-4 py-3 text-left text-base font-semibold ${
                      callMode === 'VIDEO'
                        ? 'border-2 border-[#0B6B5D] bg-[#EAF3F1] text-[#0B6B5D]'
                        : 'border-[#DCE6E3] bg-white text-[#10231F]'
                    }`}
                  >
                    {t('booking.videoOption')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCallMode('AUDIO_ONLY')}
                    className={`min-h-[48px] rounded-xl border px-4 py-3 text-left text-base font-semibold ${
                      callMode === 'AUDIO_ONLY'
                        ? 'border-2 border-[#0B6B5D] bg-[#EAF3F1] text-[#0B6B5D]'
                        : 'border-[#DCE6E3] bg-white text-[#10231F]'
                    }`}
                  >
                    {t('booking.audioOption')}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="intake-note" className="block text-sm font-semibold">
                  {t('booking.intakeNoteLabel')}
                </label>
                <input
                  id="intake-note"
                  type="text"
                  maxLength={300}
                  value={intakeNote}
                  onChange={(e) => setIntakeNote(e.target.value)}
                  placeholder={t('booking.intakeNotePlaceholder')}
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
                />
                <p className="mt-2 rounded-xl bg-[#F6FAF9] p-3 text-sm text-[#4B635E]">
                  {t('booking.noDiagnosisNotice')}
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
                >
                  {t('booking.nextBtn')}
                </button>
                <Link
                  to="/doctors"
                  className="inline-flex min-h-[48px] items-center rounded-xl border border-[#DCE6E3] px-5 py-3 text-base font-semibold text-[#4B635E]"
                >
                  {t('booking.backBtn')}
                </Link>
              </div>
            </>
          )}
        </div>
      )}

      {step === 2 && (
        <form
          onSubmit={handleStep2Submit}
          className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-4"
        >
          <p className="text-lg font-bold text-[#10231F]">{t('booking.emergencyQuestion')}</p>

          <div className="space-y-2.5">
            {EMERGENCY_FLAG_KEYS.map((flag) => (
              <label
                key={flag}
                className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-[#DCE6E3] bg-[#F6FAF9] px-4 py-3 text-base"
              >
                <input
                  type="checkbox"
                  checked={selectedFlags.includes(flag)}
                  onChange={() => toggleFlag(flag)}
                  className="h-5 w-5 accent-[#B3261E]"
                />
                <span>{t(`booking.emergencyFlags.${flag}`)}</span>
              </label>
            ))}

            <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border-2 border-[#CBE0DC] bg-[#EAF3F1] px-4 py-3 text-base font-semibold text-[#0B6B5D]">
              <input
                type="checkbox"
                checked={confirmedNone}
                onChange={(e) => {
                  setConfirmedNone(e.target.checked);
                  if (e.target.checked) setSelectedFlags([]);
                }}
                className="h-5 w-5 accent-[#0B6B5D]"
              />
              <span>{t('booking.noneOfThese')}</span>
            </label>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C] disabled:opacity-60"
            >
              {t('booking.nextBtn')}
            </button>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[48px] rounded-xl border border-[#DCE6E3] px-5 py-3 text-base font-semibold text-[#4B635E]"
            >
              {t('booking.backBtn')}
            </button>
          </div>
        </form>
      )}

      {step === 3 && (
        <form
          onSubmit={handleConfirmBooking}
          className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-5"
        >
          <div className="rounded-xl bg-[#EAF3F1] p-4 space-y-1 text-base">
            <p>
              <strong>{t('booking.doctorLabel')}:</strong> {doctor.full_name} ({t('doctors.regLabel')}{' '}
              {doctor.registration_number})
            </p>
            <p>
              <strong>{t('booking.patientLabel')}:</strong> {selectedMember?.full_name}
            </p>
            <p>
              <strong>{t('booking.callModeLabel')}:</strong>{' '}
              {callMode === 'AUDIO_ONLY' ? t('booking.audioOption') : t('booking.videoOption')}
            </p>
          </div>

          <div className="space-y-3">
            <h2 className="text-lg font-bold text-[#10231F]">{t('booking.consentTitle')}</h2>
            <p className="text-sm leading-relaxed text-[#4B635E]">{t('booking.consentText')}</p>
            <label className="flex items-start gap-3 rounded-xl border border-[#CBE0DC] bg-[#F6FAF9] p-4 text-base">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-1 h-5 w-5 accent-[#0B6B5D]"
              />
              <span>{t('booking.consentCheckbox')}</span>
            </label>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C] disabled:opacity-60"
            >
              {t('booking.confirmBookingBtn')}
            </button>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[48px] rounded-xl border border-[#DCE6E3] px-5 py-3 text-base font-semibold text-[#4B635E]"
            >
              {t('booking.backBtn')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
