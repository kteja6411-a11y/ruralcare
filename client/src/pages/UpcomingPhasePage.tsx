import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';

interface UpcomingPhasePageProps {
  titleKey: string;
  descKey: string;
}

export const UpcomingPhasePage: React.FC<UpcomingPhasePageProps> = ({ titleKey, descKey }) => {
  const { t } = useI18n();

  return (
    <section className="rounded-2xl border border-[#DCE6E3] bg-white p-6 sm:p-8">
      <h1 className="text-3xl font-bold text-[#10231F]">{t(titleKey)}</h1>
      <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#4B635E]">{t(descKey)}</p>
      <Link
        to="/"
        className="mt-6 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
      >
        {t('upcoming.backHome')}
      </Link>
    </section>
  );
};
