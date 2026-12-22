import React, { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { api, ApiError, type OrderDetail, type OrderLineItem } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

export const OrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [items, setItems] = useState<OrderLineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !id) {
      if (!authLoading) setLoading(false);
      return;
    }
    api
      .getOrder(id)
      .then((res) => {
        setOrder(res.order);
        setItems(res.items);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
      })
      .finally(() => setLoading(false));
  }, [user, authLoading, id, t]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }
  if (!user) {
    return <Navigate to={`/login?next=/orders/${id ?? ''}`} replace />;
  }
  if (!order) {
    return (
      <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4">
        {error ?? t('common.errorGeneric')}
      </div>
    );
  }

  return (
    <section aria-labelledby="order-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="order-heading" className="text-3xl font-bold text-[#10231F]">
          {t('medicines.orderNumberLabel')} #{order.order_number}
        </h1>
        <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-sm font-semibold text-[#0B6B5D]">
          {order.status}
        </span>
      </div>

      {order.requires_pharmacist_approval && (
        <div className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-5">
          <h2 className="text-lg font-bold text-[#10231F]">{t('rx.pharmacistCheckTitle')}</h2>
          <p className="mt-1 text-base text-[#4B635E]">{t('rx.pharmacistCheckBody')}</p>
        </div>
      )}

      <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-4">
        {items.map((item) => (
          <div key={item.id} className="flex justify-between text-base border-b border-[#EDF3F1] pb-2">
            <span>
              {item.brand_name} ({item.strength}) × {item.quantity}
            </span>
            <span className="font-semibold">
              ₹{(Number(item.unit_price_inr) * item.quantity).toFixed(2)}
            </span>
          </div>
        ))}
        <div className="flex justify-between text-lg font-bold pt-2">
          <span>{t('medicines.totalLabel')}</span>
          <span className="text-[#0B6B5D]">₹{order.total_inr}</span>
        </div>
        <p className="text-sm text-[#4B635E]">
          {t('medicines.paymentLabel')}: <strong>{order.payment_method}</strong> ·{' '}
          {t('medicines.paymentStatusLabel')}: <strong>{order.payment_status}</strong>
        </p>
      </div>

      <div className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-5 text-sm text-[#10231F]">
        {t('medicines.phase4Note')}
      </div>

      <Link
        to="/orders"
        className="inline-flex min-h-[48px] items-center rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D]"
      >
        {t('medicines.ordersTitle')}
      </Link>
    </section>
  );
};
