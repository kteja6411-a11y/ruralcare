import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, ApiError, type ConsultationItem } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

export const MyConsultationsPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();
  const [items, setItems] = useState<ConsultationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.role !== 'patient') {
      if (!authLoading) setLoading(false);
      return;
    }
    let active = true;
    api
      .getConsultations()
      .then((res) => {
        if (active) setItems(res.consultations);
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
  }, [user, authLoading, t]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }
  if (!user) {
    return <Navigate to="/login?next=/consultations" replace />;
  }
  if (user.role !== 'patient') {
    return <Navigate to={user.role === 'doctor' ? '/doctor' : '/'} replace />;
  }

  return (
    <section aria-labelledby="my-calls-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="my-calls-heading" className="text-3xl font-bold text-[#10231F]">
            {t('consultations.myCallsTitle')}
          </h1>
          <p className="mt-1 text-base text-[#4B635E]">{t('consultations.myCallsSubtitle')}</p>
        </div>
        <Link
          to="/doctors"
          className="inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
        >
          {t('home.ctaDoctor')}
        </Link>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 text-base text-[#4B635E]">
          {t('consultations.emptyCalls')}
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((c) => (
            <article key={c.id} className="rounded-2xl border border-[#DCE6E3] bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#10231F]">{c.doctor_name}</h2>
                  <p className="mt-1 text-sm text-[#4B635E]">
                    {c.doctor_specialty} · {t('doctors.regLabel')}{' '}
                    <span className="text-[#10231F]">{c.doctor_registration_number}</span>
                  </p>
                  <p className="mt-1 text-sm text-[#4B635E]">
                    {t('booking.patientLabel')}: <strong className="text-[#10231F]">{c.family_member_name}</strong> ·{' '}
                    {c.call_mode === 'AUDIO_ONLY' ? t('booking.audioOption') : t('booking.videoOption')}
                  </p>
                </div>
                <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-sm font-semibold text-[#0B6B5D]">
                  {t(`consultations.statuses.${c.status}`)}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <Link
                  to={`/consultations/${c.id}`}
                  className="inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
                >
                  {t('consultations.openRoomBtn')}
                </Link>
                {c.latest_prescription_id && (
                  <Link
                    to={`/prescriptions/${c.latest_prescription_id}`}
                    className="inline-flex min-h-[48px] items-center rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
                  >
                    {t('rx.viewRxBtn')}
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
