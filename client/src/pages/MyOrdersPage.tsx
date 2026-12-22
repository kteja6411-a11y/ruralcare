import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, type OrderSummary } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

export const MyOrdersPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user || user.role !== 'patient') {
      if (!authLoading) setLoading(false);
      return;
    }
    api
      .getOrders()
      .then((res) => setOrders(res.orders))
      .finally(() => setLoading(false));
  }, [user, authLoading]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }
  if (!user) {
    return <Navigate to="/login?next=/orders" replace />;
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-[#10231F]">{t('medicines.ordersTitle')}</h1>
        <Link
          to="/medicines"
          className="inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white"
        >
          {t('medicines.browseMedicinesBtn')}
        </Link>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 text-base text-[#4B635E]">
          {t('medicines.ordersEmpty')}
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <Link
              key={o.id}
              to={`/orders/${o.id}`}
              className="block rounded-2xl border border-[#DCE6E3] bg-white p-6 hover:border-[#0B6B5D]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-bold text-[#10231F]">
                  {t('medicines.orderNumberLabel')} #{o.order_number}
                </h2>
                <span className="rounded-xl bg-[#EAF3F1] px-3 py-1 text-sm font-semibold text-[#0B6B5D]">
                  {o.status}
                </span>
              </div>
              <p className="mt-2 text-sm text-[#4B635E]">
                ₹{o.total_inr} · {o.payment_method} ({o.payment_status})
              </p>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
};
