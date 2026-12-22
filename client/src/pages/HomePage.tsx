import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';

export const HomePage: React.FC = () => {
  const { t } = useI18n();

  return (
    <section aria-labelledby="home-heading" className="space-y-6">
      <h1
        id="home-heading"
        className="text-3xl font-bold tracking-tight text-[#10231F] sm:text-4xl"
      >
        {t('home.title')}
      </h1>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Link
          to="/doctors"
          className="group rounded-2xl border border-[#DCE6E3] bg-white p-6 transition-colors hover:border-[#0B6B5D]"
        >
          <h2 className="text-xl font-bold text-[#10231F] group-hover:text-[#0B6B5D]">
            {t('home.cardDoctorTitle')}
          </h2>
          <p className="mt-2 text-base leading-relaxed text-[#4B635E]">
            {t('home.cardDoctorDesc')}
          </p>
        </Link>

        <Link
          to="/medicines"
          className="group rounded-2xl border border-[#DCE6E3] bg-white p-6 transition-colors hover:border-[#0B6B5D]"
        >
          <h2 className="text-xl font-bold text-[#10231F] group-hover:text-[#0B6B5D]">
            {t('home.cardOrderTitle')}
          </h2>
          <p className="mt-2 text-base leading-relaxed text-[#4B635E]">
            {t('home.cardOrderDesc')}
          </p>
        </Link>

        <Link
          to="/scan"
          className="group rounded-2xl border border-[#DCE6E3] bg-white p-6 transition-colors hover:border-[#0B6B5D]"
        >
          <h2 className="text-xl font-bold text-[#10231F] group-hover:text-[#0B6B5D]">
            {t('home.cardScanTitle')}
          </h2>
          <p className="mt-2 text-base leading-relaxed text-[#4B635E]">
            {t('home.cardScanDesc')}
          </p>
        </Link>
      </div>

      <Link
        to="/family"
        className="group block rounded-2xl border border-[#DCE6E3] bg-white p-6 transition-colors hover:border-[#0B6B5D]"
      >
        <h2 className="text-xl font-bold text-[#10231F] group-hover:text-[#0B6B5D]">
          {t('home.cardFamilyTitle')}
        </h2>
        <p className="mt-2 text-base leading-relaxed text-[#4B635E]">
          {t('home.cardFamilyDesc')}
        </p>
      </Link>

      <div className="flex flex-wrap gap-3 pt-1">
        <Link
          to="/doctors"
          className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-[#09584C]"
        >
          {t('home.ctaDoctor')}
        </Link>
        <Link
          to="/medicines"
          className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[#0B6B5D] bg-white px-6 py-3 text-base font-semibold text-[#0B6B5D] transition-colors hover:bg-[#EAF3F1]"
        >
          {t('home.ctaOrder')}
        </Link>
      </div>
    </section>
  );
};
