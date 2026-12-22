import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, ApiError, type RiderOrderSummary } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

export const RiderDashboardPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();

  const [orders, setOrders] = useState<RiderOrderSummary[]>([]);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [orderErrors, setOrderErrors] = useState<Record<string, string | null>>({});

  const loadDeliveries = useCallback(
    async (options?: { preserveMessages?: boolean; silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
      }
      if (!options?.preserveMessages) {
        setError(null);
      }
      try {
        const res = await api.getRiderOrders();
        setOrders(res.orders);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [t]
  );

  useEffect(() => {
    if (user?.role === 'rider') {
      void loadDeliveries();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadDeliveries]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }
  if (!user) {
    return <Navigate to="/login?next=/rider" replace />;
  }
  if (user.role !== 'rider') {
    return (
      <section className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6">
        <h1 className="text-2xl font-bold">{t('consultations.unauthorizedTitle')}</h1>
        <Link
          to="/login?next=/rider"
          className="mt-4 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {t('accountBar.switchOrSignIn')}
        </Link>
      </section>
    );
  }

  const handleDispatch = async (orderId: string) => {
    setError(null);
    setNotice(null);
    setOrderErrors((prev) => ({ ...prev, [orderId]: null }));
    try {
      await api.dispatchRiderOrder(orderId);
      await loadDeliveries({ preserveMessages: true, silent: true });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t('common.errorGeneric');
      setError(msg);
      setOrderErrors((prev) => ({ ...prev, [orderId]: msg }));
    }
  };

  const handleConfirmOtp = async (e: React.FormEvent, orderId: string) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setOrderErrors((prev) => ({ ...prev, [orderId]: null }));
    try {
      await api.confirmRiderDelivery(orderId, otpInputs[orderId] ?? '');
      setOtpInputs((prev) => ({ ...prev, [orderId]: '' }));
      setNotice(t('rider.deliveredSuccess'));
      await loadDeliveries({ preserveMessages: true, silent: true });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t('common.errorGeneric');
      setError(msg);
      setOrderErrors((prev) => ({ ...prev, [orderId]: msg }));
      await loadDeliveries({ preserveMessages: true, silent: true });
    }
  };

  return (
    <section aria-labelledby="rider-heading" className="space-y-6">
      <div>
        <h1 id="rider-heading" className="text-3xl font-bold text-[#10231F]">
          {t('rider.title')}
        </h1>
        <p className="mt-2 text-base text-[#4B635E]">{t('rider.subtitle')}</p>
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm font-semibold text-[#0B6B5D]">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm font-semibold">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 text-base text-[#4B635E]">
          {t('rider.empty')}
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <article key={o.id} className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#10231F]">
                    {t('medicines.orderNumberLabel')} #{o.order_number} · {o.patient_name}
                  </h2>
                  <p className="mt-1 text-sm text-[#4B635E]">
                    {o.delivery_address} · {o.delivery_phone}
                  </p>
                  <p className="mt-1 text-sm text-[#10231F]">
                    {t('rider.packetCount', { count: o.packet_item_count })}
                  </p>
                </div>

                <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-sm font-semibold text-[#0B6B5D]">
                  {o.status}
                </span>
              </div>

              {o.payment_method === 'COD' && o.payment_status !== 'COD_COLLECTED' ? (
                <div className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-3 text-sm font-semibold text-[#10231F]">
                  {t('rider.codCollectAlert', { amount: o.total_inr })}
                </div>
              ) : (
                <p className="text-sm font-medium text-[#0B6B5D]">
                  {t('rider.paidBadge', { status: o.payment_status })}
                </p>
              )}

              {o.status === 'PHARMACIST_APPROVED' && (
                <button
                  type="button"
                  onClick={() => void handleDispatch(o.id)}
                  className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
                >
                  {t('rider.dispatchBtn')}
                </button>
              )}

              {orderErrors[o.id] && (
                <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-3 text-sm font-semibold text-[#10231F]">
                  {orderErrors[o.id]}
                </div>
              )}

              {o.status === 'OUT_FOR_DELIVERY' && (
                o.is_rx_on_hold ? (
                  <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-3 text-sm font-semibold">
                    {o.hold_notice ?? t('rider.holdPausedNotice')}
                  </div>
                ) : o.otp_attempts >= 5 ? (
                  <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-3 text-sm font-semibold">
                    {t('rider.lockedNotice')}
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => void handleConfirmOtp(e, o.id)}
                    className="flex flex-col gap-3 sm:flex-row sm:items-end"
                  >
                    <div className="flex-1">
                      <label htmlFor={`otp-${o.id}`} className="block text-sm font-semibold">
                        {t('rider.otpLabel')}
                      </label>
                      <input
                        id={`otp-${o.id}`}
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        pattern="\d{4}"
                        required
                        placeholder="4821"
                        value={otpInputs[o.id] ?? ''}
                        onChange={(e) =>
                          setOtpInputs((prev) => ({ ...prev, [o.id]: e.target.value }))
                        }
                        className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-lg font-bold tracking-widest"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
                    >
                      {t('rider.confirmOtpBtn')}
                    </button>
                  </form>
                )
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
