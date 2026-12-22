import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ScanLine, ShoppingCart } from 'lucide-react';
import { api, type MedicineItem } from '../api/client';
import { useCart } from '../cart/CartContext';
import { useI18n } from '../i18n';

export const MedicinesPage: React.FC = () => {
  const { t } = useI18n();
  const { addMedicine, itemCount } = useCart();

  const [medicines, setMedicines] = useState<MedicineItem[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'otc' | 'rx'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getMedicines({ q: query || undefined, filter })
      .then((res) => {
        if (active) setMedicines(res.medicines);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, filter]);

  return (
    <section aria-labelledby="meds-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 id="meds-heading" className="text-3xl font-bold text-[#10231F] sm:text-4xl">
            {t('medicines.title')}
          </h1>
          <p className="mt-2 text-base text-[#4B635E]">{t('medicines.subtitle')}</p>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            to="/scan"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
          >
            <ScanLine className="h-5 w-5" aria-hidden="true" />
            {t('scan.title')}
          </Link>
          <Link
            to="/cart"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
          >
            <ShoppingCart className="h-5 w-5" />
            {t('medicines.goToCartBtn', { count: itemCount })}
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('medicines.searchPlaceholder')}
          aria-label={t('medicines.searchPlaceholder')}
          className="min-h-[48px] flex-1 rounded-xl border border-[#C6D8D4] bg-white px-4 py-2 text-base"
        />
        <div className="flex gap-2">
          {(['all', 'otc', 'rx'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[48px] rounded-xl px-4 py-2 text-sm font-semibold ${
                filter === key
                  ? 'bg-[#0B6B5D] text-white'
                  : 'border border-[#DCE6E3] bg-white text-[#10231F]'
              }`}
            >
              {key === 'all'
                ? t('medicines.filterAll')
                : key === 'otc'
                  ? t('medicines.filterOtc')
                  : t('medicines.filterRx')}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="text-base text-[#4B635E]">{t('common.loading')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {medicines.map((med) => (
            <article
              key={med.id}
              className={`rounded-2xl border p-6 flex flex-col justify-between gap-4 ${
                med.is_blocked_controlled
                  ? 'border-[#E5C98B] bg-[#FDF0D5]/60'
                  : 'border-[#DCE6E3] bg-white'
              }`}
            >
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-xl font-bold text-[#10231F]">{med.brand_name}</h2>
                  <span className="text-lg font-bold text-[#0B6B5D]">
                    {med.is_blocked_controlled ? '—' : `₹${med.price_inr}`}
                  </span>
                </div>
                <p className="mt-1 text-sm text-[#4B635E]">
                  {med.salt_composition} · {med.strength} · {med.dosage_form}
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  {med.is_generic && (
                    <span className="rounded-lg bg-[#EAF3F1] px-2.5 py-1 text-xs font-semibold text-[#0B6B5D]">
                      {t('medicines.genericBadge')}
                    </span>
                  )}
                  {med.is_blocked_controlled ? (
                    <span className="rounded-lg border border-[#E5C98B] bg-[#FDF0D5] px-2.5 py-1 text-xs font-semibold text-[#10231F]">
                      {t('medicines.blockedBadge')} ({med.schedule_class})
                    </span>
                  ) : med.requires_prescription ? (
                    <span className="rounded-lg border border-[#E5C98B] bg-[#FDF0D5] px-2.5 py-1 text-xs font-semibold text-[#10231F]">
                      {t('medicines.rxRequiredBadge')}
                    </span>
                  ) : (
                    <span className="rounded-lg bg-[#EAF3F1] px-2.5 py-1 text-xs font-semibold text-[#0B6B5D]">
                      {t('medicines.otcBadge')}
                    </span>
                  )}
                </div>
              </div>

              {!med.is_blocked_controlled && (
                <button
                  type="button"
                  onClick={() => addMedicine(med)}
                  className="min-h-[44px] w-full rounded-xl bg-[#0B6B5D] px-4 py-2 text-base font-semibold text-white hover:bg-[#09584C]"
                >
                  {t('medicines.addToCartBtn')}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
