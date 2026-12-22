import React, { useEffect, useState } from 'react';
import { api, type VerifiedDoctorItem } from '../api/client';
import { useI18n } from '../i18n';

const LANG_DISPLAY: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  te: 'Telugu',
  ta: 'Tamil',
  ml: 'Malayalam',
  kn: 'Kannada'
};

export const DoctorsPage: React.FC = () => {
  const { t } = useI18n();
  const [doctors, setDoctors] = useState<VerifiedDoctorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState('');
  const [selectedNotice, setSelectedNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getVerifiedDoctors({ q: query || undefined, language: langFilter || undefined })
      .then((res) => {
        if (active) setDoctors(res.doctors);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, langFilter]);

  return (
    <section aria-labelledby="doctors-heading" className="space-y-6">
      <div>
        <h1
          id="doctors-heading"
          className="text-3xl font-bold tracking-tight text-[#10231F] sm:text-4xl"
        >
          {t('doctors.title')}
        </h1>
        <p className="mt-2 text-base text-[#4B635E]">{t('doctors.subtitle')}</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('doctors.searchPlaceholder')}
          aria-label={t('doctors.searchPlaceholder')}
          className="min-h-[48px] flex-1 rounded-xl border border-[#C6D8D4] bg-white px-4 py-2 text-base text-[#10231F]"
        />
        <select
          value={langFilter}
          onChange={(e) => setLangFilter(e.target.value)}
          aria-label={t('nav.language')}
          className="min-h-[48px] rounded-xl border border-[#C6D8D4] bg-white px-4 py-2 text-base text-[#10231F]"
        >
          <option value="">{t('doctors.allLanguages')}</option>
          {Object.entries(LANG_DISPLAY).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <p className="text-base text-[#4B635E]">{t('common.loading')}</p>
      ) : doctors.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 text-base text-[#4B635E]">
          {t('doctors.empty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {doctors.map((doc) => (
            <article
              key={doc.id}
              className="rounded-2xl border border-[#DCE6E3] bg-white p-6"
            >
              <h2 className="text-xl font-bold text-[#10231F]">{doc.full_name}</h2>
              <p className="mt-2 text-base text-[#4B635E]">
                {doc.specialty} ·{' '}
                {doc.languages.map((code) => LANG_DISPLAY[code] ?? code).join(', ')}
              </p>
              <p className="mt-1 text-sm font-medium text-[#4B635E]">
                {t('doctors.regLabel')} <span className="text-[#10231F]">{doc.registration_number}</span>
              </p>
            </article>
          ))}

          <aside className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-6">
            <h2 className="text-xl font-bold text-[#10231F]">{t('doctors.weakInternetTitle')}</h2>
            <p className="mt-2 text-base text-[#4B635E]">{t('doctors.weakInternetDesc')}</p>
          </aside>
        </div>
      )}

      {selectedNotice && (
        <div
          role="status"
          className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-base text-[#10231F]"
        >
          {selectedNotice}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => setSelectedNotice(t('doctors.phase2Notice'))}
          className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-[#09584C]"
        >
          {t('doctors.videoCall')}
        </button>
        <button
          type="button"
          onClick={() => setSelectedNotice(t('doctors.phase2Notice'))}
          className="min-h-[48px] rounded-xl border border-[#0B6B5D] bg-white px-6 py-3 text-base font-semibold text-[#0B6B5D] transition-colors hover:bg-[#EAF3F1]"
        >
          {t('doctors.audioCall')}
        </button>
      </div>
    </section>
  );
};
