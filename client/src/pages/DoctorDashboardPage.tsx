import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, ApiError, type ConsultationItem } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

export const DoctorDashboardPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();
  const [queue, setQueue] = useState<ConsultationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.role !== 'doctor') {
      if (!authLoading) setLoading(false);
      return;
    }
    let active = true;
    api
      .getConsultations()
      .then((res) => {
        if (active) setQueue(res.consultations);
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
    return <Navigate to="/login?next=/doctor" replace />;
  }
  if (user.role !== 'doctor') {
    return (
      <section className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6 sm:p-8">
        <h1 className="text-2xl font-bold">{t('consultations.unauthorizedTitle')}</h1>
        <p className="mt-2 text-base">{t('consultations.doctorQueueSubtitle')}</p>
        <Link
          to="/login?next=/doctor"
          className="mt-4 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {t('accountBar.switchOrSignIn')}
        </Link>
      </section>
    );
  }

  const profile = user.doctorProfile;

  return (
    <section aria-labelledby="doc-queue-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 id="doc-queue-heading" className="text-3xl font-bold text-[#10231F]">
            {t('consultations.doctorQueueTitle')}
          </h1>
          <p className="mt-1 text-base text-[#4B635E]">{t('consultations.doctorQueueSubtitle')}</p>
        </div>

        {profile && (
          <div className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] px-4 py-3 text-sm">
            <p className="font-bold text-[#0B6B5D]">
              {profile.verificationStatus === 'VERIFIED'
                ? t('consultations.verifiedBadge')
                : t(`admin.statuses.${profile.verificationStatus}`)}
            </p>
            <p className="text-[#10231F]">
              {t('doctors.regLabel')} {profile.registrationNumber}
            </p>
          </div>
        )}
      </div>

      {profile && profile.verificationStatus !== 'VERIFIED' && (
        <div
          role="alert"
          className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-base text-[#10231F]"
        >
          {t('consultations.verificationPendingWarn', { status: profile.verificationStatus })}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm">
          {error}
        </div>
      )}

      {queue.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 text-base text-[#4B635E]">
          {t('consultations.emptyCalls')}
        </div>
      ) : (
        <div className="space-y-4">
          {queue.map((c) => (
            <article key={c.id} className="rounded-2xl border border-[#DCE6E3] bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#10231F]">
                    {c.family_member_name} ({c.family_member_age} {t('family.yearsUnit')},{' '}
                    {c.family_member_sex})
                  </h2>
                  <p className="mt-1 text-sm text-[#4B635E]">
                    {t('consultations.roomCodeLabel')}: <strong>{c.room_code}</strong> ·{' '}
                    {c.call_mode === 'AUDIO_ONLY' ? t('booking.audioOption') : t('booking.videoOption')}
                  </p>
                  {c.intake_note && (
                    <p className="mt-2 text-sm text-[#10231F]">
                      <strong>{t('consultations.reasonLabel')}:</strong> {c.intake_note}
                    </p>
                  )}
                  {c.family_member_allergies && (
                    <p className="mt-1 text-sm text-[#4B635E]">
                      <strong>{t('consultations.allergyLabel')}:</strong> {c.family_member_allergies}
                    </p>
                  )}
                </div>

                <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-sm font-semibold text-[#0B6B5D]">
                  {t(`consultations.statuses.${c.status}`)}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <Link
                  to={`/consultations/${c.id}`}
                  className="inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
                >
                  {t('consultations.joinCallBtn')}
                </Link>
                {user.doctorProfile?.verificationStatus === 'VERIFIED' && (
                  <Link
                    to={`/consultations/${c.id}/prescribe`}
                    className="inline-flex min-h-[48px] items-center rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
                  >
                    {c.latest_prescription_id ? t('rx.issueCorrectionBtn') : t('rx.writeRxBtn')}
                  </Link>
                )}
                {c.latest_prescription_id && (
                  <Link
                    to={`/prescriptions/${c.latest_prescription_id}`}
                    className="inline-flex min-h-[48px] items-center rounded-xl border border-[#DCE6E3] bg-white px-5 py-3 text-base font-semibold text-[#10231F] hover:border-[#0B6B5D]"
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
