import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, type ConsultationItem, type MedicineItem } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

interface LineDraft {
  medicineId: string;
  schedulePattern: string;
  foodInstruction: string;
  durationDays: number;
  quantity: number;
}

export const PrescribePage: React.FC = () => {
  const { id: consultationId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();

  const [consultation, setConsultation] = useState<ConsultationItem | null>(null);
  const [safeMedicines, setSafeMedicines] = useState<MedicineItem[]>([]);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [generalAdvice, setGeneralAdvice] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.role !== 'doctor' || !consultationId) {
      if (!authLoading) setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    Promise.all([api.getConsultation(consultationId), api.getMedicines()])
      .then(async ([cRes, mRes]) => {
        if (!active) return;
        setConsultation(cRes.consultation);
        const allowed = mRes.medicines.filter((m) => !m.is_blocked_controlled);
        setSafeMedicines(allowed);

        if (cRes.consultation.latest_prescription_id) {
          const rxRes = await api.getPrescription(cRes.consultation.latest_prescription_id);
          if (!active) return;
          setGeneralAdvice(rxRes.prescription.general_advice ?? '');
          setLines(
            rxRes.items.map((item) => ({
              medicineId: item.medicine_id,
              schedulePattern: item.schedule_pattern,
              foodInstruction: item.food_instruction,
              durationDays: item.duration_days,
              quantity: item.quantity
            }))
          );
        } else if (allowed[0]) {
          setLines([
            {
              medicineId: allowed[0].id,
              schedulePattern: 'Morning and night',
              foodInstruction: 'after food',
              durationDays: 5,
              quantity: 10
            }
          ]);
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
  }, [user, authLoading, consultationId, t]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }
  if (!user) {
    return <Navigate to={`/login?next=/consultations/${consultationId}/prescribe`} replace />;
  }
  if (user.role !== 'doctor') {
    return (
      <section className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6">
        <h1 className="text-2xl font-bold">{t('consultations.unauthorizedTitle')}</h1>
      </section>
    );
  }
  if (!consultation) {
    return (
      <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4">
        {error ?? t('common.errorGeneric')}
      </div>
    );
  }

  const isCorrection = Boolean(consultation.latest_prescription_id);

  const addLine = () => {
    if (!safeMedicines[0]) return;
    setLines((prev) => [
      ...prev,
      {
        medicineId: safeMedicines[0].id,
        schedulePattern: 'Morning and night',
        foodInstruction: 'after food',
        durationDays: 5,
        quantity: 10
      }
    ]);
  };

  const updateLine = (idx: number, patch: Partial<LineDraft>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const removeLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payloadItems = lines.map((l) => ({
        medicineId: l.medicineId,
        schedulePattern: l.schedulePattern,
        foodInstruction: l.foodInstruction,
        durationDays: Number(l.durationDays),
        quantity: Number(l.quantity)
      }));

      const res = isCorrection
        ? await api.createPrescriptionCorrection(consultation.latest_prescription_id!, {
            correctionReason,
            generalAdvice: generalAdvice.trim() || undefined,
            items: payloadItems
          })
        : await api.createPrescription({
            consultationId: consultation.id,
            generalAdvice: generalAdvice.trim() || undefined,
            items: payloadItems
          });

      navigate(`/prescriptions/${res.prescriptionId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="prescribe-heading" className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 id="prescribe-heading" className="text-3xl font-bold text-[#10231F]">
          {isCorrection ? t('rx.correctionTitle') : t('rx.composeTitle')}
        </h1>
        <p className="mt-1 text-base text-[#4B635E]">
          {consultation.family_member_name} ({consultation.family_member_age} {t('family.yearsUnit')}) ·{' '}
          {t('doctors.regLabel')} {user.doctorProfile?.registrationNumber}
        </p>
      </div>

      <div className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm text-[#10231F] space-y-1">
        <p className="font-semibold">{t('rx.immutableNote')}</p>
        <p className="text-[#4B635E]">{t('rx.controlledBlockedNote')}</p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm font-semibold">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-5">
        {isCorrection && (
          <div>
            <label htmlFor="corr-reason" className="block text-sm font-semibold">
              {t('rx.correctionReasonLabel')}
            </label>
            <input
              id="corr-reason"
              type="text"
              required
              minLength={3}
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
            />
          </div>
        )}

        <div className="space-y-4">
          {lines.map((line, idx) => (
            <div key={idx} className="rounded-xl border border-[#DCE6E3] bg-[#F6FAF9] p-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor={`med-${idx}`} className="block text-sm font-semibold">
                    {t('rx.medicineLabel')}
                  </label>
                  <select
                    id={`med-${idx}`}
                    value={line.medicineId}
                    onChange={(e) => updateLine(idx, { medicineId: e.target.value })}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                  >
                    {safeMedicines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.brand_name} — {m.salt_composition} {m.strength} ({m.dosage_form})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor={`sched-${idx}`} className="block text-sm font-semibold">
                    {t('rx.scheduleLabel')}
                  </label>
                  <input
                    id={`sched-${idx}`}
                    type="text"
                    required
                    value={line.schedulePattern}
                    onChange={(e) => updateLine(idx, { schedulePattern: e.target.value })}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor={`food-${idx}`} className="block text-sm font-semibold">
                    {t('rx.foodLabel')}
                  </label>
                  <select
                    id={`food-${idx}`}
                    value={line.foodInstruction}
                    onChange={(e) => updateLine(idx, { foodInstruction: e.target.value })}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                  >
                    <option value="after food">after food</option>
                    <option value="before food">before food</option>
                    <option value="anytime">anytime</option>
                  </select>
                </div>

                <div>
                  <label htmlFor={`days-${idx}`} className="block text-sm font-semibold">
                    {t('rx.durationLabel')}
                  </label>
                  <input
                    id={`days-${idx}`}
                    type="number"
                    min={1}
                    max={180}
                    required
                    value={line.durationDays}
                    onChange={(e) => updateLine(idx, { durationDays: Number(e.target.value) })}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor={`qty-${idx}`} className="block text-sm font-semibold">
                    {t('rx.quantityLabel')}
                  </label>
                  <input
                    id={`qty-${idx}`}
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={line.quantity}
                    onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {lines.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeLine(idx)}
                  className="text-sm font-semibold text-[#4B635E] hover:underline"
                >
                  {t('family.remove')}
                </button>
              )}
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={addLine}
          className="min-h-[44px] rounded-xl border border-[#0B6B5D] px-4 py-2 text-sm font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
        >
          + {t('rx.addLineBtn')}
        </button>

        <div>
          <label htmlFor="rx-advice" className="block text-sm font-semibold">
            {t('rx.adviceLabel')}
          </label>
          <textarea
            id="rx-advice"
            rows={2}
            value={generalAdvice}
            onChange={(e) => setGeneralAdvice(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={submitting || lines.length === 0}
            className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C] disabled:opacity-60"
          >
            {isCorrection ? t('rx.submitCorrectionBtn') : t('rx.submitRxBtn')}
          </button>
          <Link
            to={`/consultations/${consultation.id}`}
            className="inline-flex min-h-[48px] items-center rounded-xl border border-[#DCE6E3] px-5 py-3 text-base font-semibold text-[#4B635E]"
          >
            {t('booking.backBtn')}
          </Link>
        </div>
      </form>
    </section>
  );
};
