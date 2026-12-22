import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Download, Volume2, VolumeX } from 'lucide-react';
import {
  api,
  ApiError,
  type PrescriptionDetail,
  type PrescriptionItemRow,
  type PrescriptionVersionSummary
} from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useCart } from '../cart/CartContext';
import { LANGUAGE_OPTIONS, type LanguageCode, useI18n } from '../i18n';

const SPEECH_LANG_MAP: Record<LanguageCode, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  te: 'te-IN',
  ta: 'ta-IN',
  ml: 'ml-IN',
  kn: 'kn-IN'
};

export const PrescriptionPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { loadFromPrescription } = useCart();
  const { t, language } = useI18n();

  const [rx, setRx] = useState<PrescriptionDetail | null>(null);
  const [items, setItems] = useState<PrescriptionItemRow[]>([]);
  const [versions, setVersions] = useState<PrescriptionVersionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [speechNote, setSpeechNote] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !id) {
      if (!authLoading) setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setForbidden(false);
    setError(null);

    api
      .getPrescription(id)
      .then((res) => {
        if (!active) return;
        setRx(res.prescription);
        setItems(res.items);
        setVersions(res.versions);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setForbidden(true);
        } else {
          setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      window.speechSynthesis?.cancel();
    };
  }, [user, authLoading, id, t]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }

  if (!user) {
    return <Navigate to={`/login?next=/prescriptions/${id ?? ''}`} replace />;
  }

  if (forbidden) {
    return (
      <section role="alert" className="mx-auto max-w-xl rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-[#10231F]">{t('consultations.unauthorizedTitle')}</h1>
        <p className="mt-2 text-base text-[#10231F]">
          Only the patient and authorised care staff can open this prescription.
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {t('upcoming.backHome')}
        </Link>
      </section>
    );
  }

  if (!rx) {
    return (
      <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm">
        {error ?? t('common.errorGeneric')}
      </div>
    );
  }

  const latestVersion = versions.find((v) => v.is_latest);

  const handleReadAloud = () => {
    setSpeechNote(null);
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setSpeechNote(t('rx.speechUnsupported'));
      return;
    }

    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    const langLabel =
      LANGUAGE_OPTIONS.find((opt) => opt.code === language)?.label ?? language.toUpperCase();
    const voices = window.speechSynthesis.getVoices();
    const matchingVoice = voices.find((v) =>
      v.lang.toLowerCase().startsWith(language.toLowerCase())
    );

    if (voices.length === 0 || !matchingVoice) {
      setSpeechNote(t('rx.noVoiceForLanguage', { lang: langLabel }));
      return;
    }

    const linesText = items
      .map(
        (item) =>
          `${item.medicine_name_snapshot} ${item.strength_snapshot}. ${item.schedule_pattern}, ${item.food_instruction}, for ${item.duration_days} days.`
      )
      .join(' ');
    const fullText = `${t('rx.title')}. ${linesText} ${t('rx.prescribedBy', {
      name: rx.doctor_name
    })}. ${t('rx.pharmacistCheckTitle')}. ${t('rx.pharmacistCheckBody')}`;

    const utterance = new SpeechSynthesisUtterance(fullText);
    utterance.lang = SPEECH_LANG_MAP[language];
    utterance.voice = matchingVoice;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => {
      setSpeaking(false);
      setSpeechNote(t('rx.noVoiceForLanguage', { lang: langLabel }));
    };
    window.speechSynthesis.cancel();
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleOrderMedicines = () => {
    loadFromPrescription(rx.id, items);
    navigate('/cart');
  };

  return (
    <section aria-labelledby="rx-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="rx-heading" className="text-3xl font-bold tracking-tight text-[#10231F] sm:text-4xl">
            {t('rx.title')}
          </h1>
          <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-sm font-semibold text-[#0B6B5D]">
            {t('rx.versionLabel', { version: rx.version })}
            {rx.version > 1 ? ` · ${t('rx.correctedBadge')}` : ''}
          </span>
        </div>
      </div>

      {!rx.is_latest && latestVersion && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-4"
        >
          <p className="text-sm font-semibold text-[#10231F]">{t('rx.supersededWarning')}</p>
          <Link
            to={`/prescriptions/${latestVersion.id}`}
            className="rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white"
          >
            {t('rx.viewLatestBtn')}
          </Link>
        </div>
      )}

      {rx.correction_reason && (
        <div className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm text-[#10231F]">
          <strong>{t('rx.correctionReasonLabel')}:</strong> {rx.correction_reason}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-5">
          <div className="space-y-4">
            {items.map((item) => (
              <div key={item.id} className="border-b border-[#EDF3F1] pb-4 last:border-b-0 last:pb-0">
                <h2 className="text-xl font-bold text-[#10231F]">
                  {item.medicine_name_snapshot} {item.strength_snapshot}
                </h2>
                <p className="mt-1 text-base text-[#4B635E]">
                  {item.schedule_pattern} · {item.food_instruction}
                </p>
                <p className="text-base text-[#4B635E]">
                  {t('rx.daysText', { days: item.duration_days })}
                </p>
              </div>
            ))}
          </div>

          {rx.general_advice && (
            <p className="rounded-xl bg-[#F6FAF9] p-3 text-sm text-[#10231F]">{rx.general_advice}</p>
          )}

          <div className="pt-1 text-sm text-[#4B635E]">
            <p className="font-medium text-[#10231F]">{t('rx.prescribedBy', { name: rx.doctor_name })}</p>
            <p>
              {t('doctors.regLabel')} <span className="text-[#10231F]">{rx.doctor_reg_snapshot}</span>
            </p>
          </div>
        </article>

        <aside className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6">
          <h2 className="text-xl font-bold text-[#10231F]">{t('rx.pharmacistCheckTitle')}</h2>
          <p className="mt-2 text-base text-[#4B635E]">{t('rx.pharmacistCheckBody')}</p>
        </aside>
      </div>

      {speechNote && (
        <div
          role="status"
          className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-3 text-sm font-medium text-[#10231F]"
        >
          {speechNote}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        {user.role === 'patient' && (
          <button
            type="button"
            onClick={handleOrderMedicines}
            className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
          >
            {t('rx.orderMedicinesBtn')}
          </button>
        )}

        <button
          type="button"
          onClick={handleReadAloud}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
        >
          {speaking ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          {speaking ? t('rx.stopReadAloudBtn') : t('rx.readAloudBtn')}
        </button>

        <a
          href={`/api/prescriptions/${rx.id}/pdf`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
        >
          <Download className="h-5 w-5" />
          {t('rx.downloadPdfBtn')}
        </a>

        {user.role === 'doctor' && user.id === rx.doctor_user_id && rx.is_latest && (
          <Link
            to={`/consultations/${rx.consultation_id}/prescribe`}
            className="inline-flex min-h-[48px] items-center rounded-xl border border-[#DCE6E3] bg-white px-5 py-3 text-base font-semibold text-[#10231F] hover:border-[#0B6B5D]"
          >
            {t('rx.issueCorrectionBtn')}
          </Link>
        )}
      </div>

      {versions.length > 1 && (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-5">
          <h2 className="text-base font-bold text-[#10231F]">{t('rx.versionHistory')}</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {versions.map((v) => (
              <Link
                key={v.id}
                to={`/prescriptions/${v.id}`}
                className={`rounded-xl border px-3 py-1.5 text-sm font-semibold ${
                  v.id === rx.id
                    ? 'border-[#0B6B5D] bg-[#EAF3F1] text-[#0B6B5D]'
                    : 'border-[#DCE6E3] bg-[#F6FAF9] text-[#4B635E]'
                }`}
              >
                {t('rx.versionLabel', { version: v.version })}
                {v.is_latest ? ' (Latest)' : ''}
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
