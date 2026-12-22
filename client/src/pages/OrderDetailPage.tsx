import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { PhoneCall, X } from 'lucide-react';
import {
  api,
  ApiError,
  type OrderAlertItem,
  type OrderDetail,
  type OrderLineItem
} from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useCart } from '../cart/CartContext';
import { useI18n } from '../i18n';

const STEP_INDEX: Record<string, number> = {
  ORDER_PLACED: 1,
  PHARMACIST_APPROVED: 2,
  OUT_FOR_DELIVERY: 3,
  DELIVERED: 4
};

export const OrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { loadFromPrescription } = useCart();
  const { t } = useI18n();

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [items, setItems] = useState<OrderLineItem[]>([]);
  const [alerts, setAlerts] = useState<OrderAlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [riderModalOpen, setRiderModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const loadOrder = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getOrder(id);
      setOrder(res.order);
      setItems(res.items);
      setAlerts(res.alerts ?? []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    if (user && id) {
      void loadOrder();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, id, loadOrder]);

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

  const currentStep = STEP_INDEX[order.status] ?? 1;
  const steps = [
    { num: 1, label: t('tracking.step1') },
    { num: 2, label: t('tracking.step2') },
    { num: 3, label: t('tracking.step3') },
    { num: 4, label: t('tracking.step4') }
  ];

  const pageHeading =
    order.status === 'OUT_FOR_DELIVERY'
      ? t('tracking.titleOnTheWay')
      : order.status === 'DELIVERED'
        ? t('tracking.titleDelivered')
        : order.status === 'PHARMACIST_APPROVED'
          ? t('tracking.titleApproved')
          : order.status === 'PHARMACIST_REJECTED'
            ? t('tracking.titleRejected')
            : order.status === 'CANCELLED'
              ? t('tracking.titleCancelled')
              : t('tracking.titlePlaced');

  const handleSubDecision = async (orderItemId: string, decision: 'ACCEPT' | 'DECLINE') => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await api.respondOrderSubstitution(order.id, { orderItemId, decision });
      await loadOrder();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const canCancelHeld =
    order.is_rx_on_hold &&
    order.status !== 'DELIVERED' &&
    order.status !== 'CANCELLED' &&
    order.status !== 'PHARMACIST_REJECTED';

  const handleCancelOrder = async () => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await api.cancelOrder(order.id, 'Cancelled held order to reorder using updated prescription');
      setNotice(t('tracking.cancelledSuccess'));
      await loadOrder();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReorderLatestRx = async () => {
    if (!order.latest_prescription_id) return;
    setError(null);
    setSubmitting(true);
    try {
      const rxRes = await api.getPrescription(order.latest_prescription_id);
      loadFromPrescription(rxRes.prescription.id, rxRes.items);
      navigate('/cart');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="order-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="order-heading" className="text-3xl font-bold tracking-tight text-[#10231F] sm:text-4xl">
            {pageHeading}
          </h1>
          <p className="mt-1 text-sm text-[#4B635E]">
            {t('medicines.orderNumberLabel')} #{order.order_number}
          </p>
        </div>
        <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-sm font-semibold text-[#0B6B5D]">
          {order.status}
        </span>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm font-semibold text-[#0B6B5D]"
        >
          {notice}
        </div>
      )}

      {alerts.map((al) => (
        <div
          key={al.id}
          role="alert"
          className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-5 space-y-1"
        >
          <p className="text-base font-bold text-[#10231F]">{al.title}</p>
          <p className="text-sm text-[#10231F]">{al.message}</p>
        </div>
      ))}

      {(order.is_rx_on_hold || order.status === 'CANCELLED' || order.status === 'PHARMACIST_REJECTED') &&
        (order.rx_hold_reason || order.latest_prescription_id) && (
          <div
            role="alert"
            className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-5 space-y-3"
          >
            <h2 className="text-lg font-bold text-[#10231F]">{t('tracking.holdWarningTitle')}</h2>
            {order.rx_hold_reason && (
              <p className="text-sm text-[#10231F]">{order.rx_hold_reason}</p>
            )}
            <div className="flex flex-wrap gap-3">
              {canCancelHeld && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCancelOrder()}
                  className="min-h-[44px] rounded-xl border border-[#10231F] bg-white px-4 py-2 text-sm font-semibold text-[#10231F] hover:bg-[#F6FAF9] disabled:opacity-50"
                >
                  {t('tracking.cancelHeldBtn')}
                </button>
              )}
              {order.latest_prescription_id && (
                <>
                  <Link
                    to={`/prescriptions/${order.latest_prescription_id}`}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#0B6B5D] bg-white px-4 py-2 text-sm font-semibold text-[#0B6B5D]"
                  >
                    {t('tracking.viewLatestRxBtn')}
                  </Link>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleReorderLatestRx()}
                    className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#09584C] disabled:opacity-50"
                  >
                    {t('tracking.reorderNewRxBtn')}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

      {order.status === 'PHARMACIST_REJECTED' && order.pharmacist_note && (
        <div role="alert" className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-5">
          <p className="text-base font-bold text-[#10231F]">{order.pharmacist_note}</p>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm font-semibold">
          {error}
        </div>
      )}

      {/* Pending generic substitute decision cards */}
      {items
        .filter((item) => item.substitution_status === 'PROPOSED_BY_PHARMACIST')
        .map((item) => (
          <div
            key={`sub-${item.id}`}
            className="rounded-2xl border-2 border-[#0B6B5D] bg-white p-6 space-y-4"
          >
            <div>
              <h2 className="text-xl font-bold text-[#0B6B5D]">{t('tracking.subProposedTitle')}</h2>
              <p className="mt-1 text-sm text-[#4B635E]">
                {t('tracking.subConfirmedBy', {
                  name: item.substitution_confirmed_by_name ?? 'Pharmacist'
                })}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[#DCE6E3] bg-[#F6FAF9] p-4">
                <p className="text-xs font-semibold text-[#4B635E]">{t('tracking.subOriginalLabel')}</p>
                <p className="mt-1 font-bold text-[#10231F]">{item.brand_name}</p>
                <p className="text-sm text-[#4B635E]">
                  {item.salt_composition} · {item.strength} · {item.dosage_form} · ₹{item.unit_price_inr}
                </p>
              </div>
              <div className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] p-4">
                <p className="text-xs font-semibold text-[#0B6B5D]">{t('tracking.subSuggestedLabel')}</p>
                <p className="mt-1 font-bold text-[#10231F]">{item.substitute_brand_name}</p>
                <p className="text-sm text-[#4B635E]">
                  {item.substitute_salt} · {item.substitute_strength} · {item.substitute_form} · ₹
                  {item.substitute_price_inr}
                </p>
              </div>
            </div>

            {item.substitution_reason && (
              <p className="text-sm text-[#4B635E]">{item.substitution_reason}</p>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubDecision(item.id, 'ACCEPT')}
                className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C] disabled:opacity-60"
              >
                {t('tracking.subAcceptBtn')}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubDecision(item.id, 'DECLINE')}
                className="min-h-[48px] rounded-xl border border-[#DCE6E3] bg-white px-6 py-3 text-base font-semibold text-[#4B635E] hover:bg-[#F6FAF9]"
              >
                {t('tracking.subDeclineBtn')}
              </button>
            </div>
          </div>
        ))}

      {/* Page 4 layout: 4-step tracker + Delivery code card */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6">
          <ol className="space-y-4">
            {steps.map((step) => {
              const reached =
                order.status !== 'PHARMACIST_REJECTED' &&
                order.status !== 'CANCELLED' &&
                currentStep >= step.num;
              return (
                <li key={step.num} className="flex items-center gap-4">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                      reached
                        ? 'bg-[#0B6B5D] text-white'
                        : 'bg-[#EAF3F1] text-[#4B635E]'
                    }`}
                  >
                    {step.num}
                  </span>
                  <span
                    className={`text-base ${
                      reached ? 'font-semibold text-[#10231F]' : 'text-[#4B635E]'
                    }`}
                  >
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        <aside className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-6">
          <h2 className="text-base font-bold text-[#10231F]">{t('tracking.deliveryCodeTitle')}</h2>
          {order.otp_used ? (
            <p className="mt-4 text-lg font-bold text-[#0B6B5D]">{t('tracking.deliveryCodeUsed')}</p>
          ) : (
            <>
              <p
                data-testid="delivery-otp-code"
                className="mt-4 text-4xl font-bold tracking-[0.35em] text-[#10231F]"
              >
                {order.delivery_code ?? '----'}
              </p>
              <p className="mt-3 text-sm text-[#4B635E]">{t('tracking.deliveryCodeHint')}</p>
            </>
          )}
        </aside>
      </div>

      {/* Action buttons matching Page 4 */}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => setRiderModalOpen(true)}
          className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
        >
          {t('tracking.callRiderBtn')}
        </button>
        <button
          type="button"
          onClick={() => setHelpModalOpen(true)}
          className="min-h-[48px] rounded-xl border border-[#0B6B5D] bg-white px-6 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
        >
          {t('tracking.getHelpBtn')}
        </button>
      </div>

      {/* Items & totals */}
      <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-3">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F1] pb-2"
          >
            <div>
              <p className="font-semibold text-[#10231F]">
                {item.substitution_status === 'ACCEPTED_BY_PATIENT' && item.substitute_brand_name
                  ? item.substitute_brand_name
                  : item.brand_name}{' '}
                ({item.strength}) × {item.quantity}
              </p>
              {item.substitution_status === 'ACCEPTED_BY_PATIENT' && (
                <p className="text-xs font-semibold text-[#0B6B5D]">
                  {t('tracking.subAcceptedBadge')} ({t('tracking.subOriginalLabel')}: {item.brand_name})
                </p>
              )}
              {item.substitution_status === 'DECLINED_BY_PATIENT' && (
                <p className="text-xs font-semibold text-[#4B635E]">{t('tracking.subDeclinedBadge')}</p>
              )}
            </div>
            <span className="font-semibold">
              ₹{(Number(item.unit_price_inr) * item.quantity).toFixed(2)}
            </span>
          </div>
        ))}
        <div className="flex justify-between pt-2 text-lg font-bold">
          <span>{t('medicines.totalLabel')}</span>
          <span className="text-[#0B6B5D]">₹{order.total_inr}</span>
        </div>
        <p className="text-sm text-[#4B635E]">
          {t('medicines.paymentLabel')}: <strong>{order.payment_method}</strong> ·{' '}
          {t('medicines.paymentStatusLabel')}: <strong>{order.payment_status}</strong>
        </p>
      </div>

      {riderModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#CBE0DC] bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-[#10231F]">{t('tracking.callRiderModalTitle')}</h2>
              <button
                type="button"
                onClick={() => setRiderModalOpen(false)}
                className="rounded-lg p-1 text-[#4B635E]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {order.rider_name ? (
              <>
                <p className="text-base font-semibold text-[#10231F]">
                  {order.rider_name} · {order.rider_phone}
                </p>
                <div className="rounded-xl bg-[#EAF3F1] p-3 text-sm text-[#10231F]">
                  {t('tracking.callRiderSimulated')}
                </div>
                <a
                  href={`tel:${order.rider_phone}`}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white"
                >
                  <PhoneCall className="h-5 w-5" />
                  {t('tracking.callRiderBtn')}
                </a>
              </>
            ) : (
              <p className="text-base text-[#4B635E]">{t('tracking.callRiderUnassigned')}</p>
            )}
          </div>
        </div>
      )}

      {helpModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-[#10231F]">{t('tracking.helpModalTitle')}</h2>
              <button
                type="button"
                onClick={() => setHelpModalOpen(false)}
                className="rounded-lg p-1 text-[#4B635E]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-base leading-relaxed text-[#4B635E]">{t('tracking.helpModalBody')}</p>
            <button
              type="button"
              onClick={() => setHelpModalOpen(false)}
              className="min-h-[48px] w-full rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white"
            >
              {t('emergency.close')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
