import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  api,
  ApiError,
  type MedicineItem,
  type OrderAlertItem,
  type PharmacistOrderItem,
  type RiderUserSummary
} from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

export const PharmacistDashboardPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();

  const [orders, setOrders] = useState<PharmacistOrderItem[]>([]);
  const [alerts, setAlerts] = useState<OrderAlertItem[]>([]);
  const [riders, setRiders] = useState<RiderUserSummary[]>([]);
  const [selectedRiders, setSelectedRiders] = useState<Record<string, string>>({});
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const [holdReviewNotes, setHoldReviewNotes] = useState<Record<string, string>>({});
  const [reissueReasons, setReissueReasons] = useState<Record<string, string>>({});

  const [openSubItem, setOpenSubItem] = useState<{ orderId: string; orderItemId: string } | null>(
    null
  );
  const [subOptions, setSubOptions] = useState<MedicineItem[]>([]);
  const [selectedSubMed, setSelectedSubMed] = useState('');
  const [subConfirmed, setSubConfirmed] = useState(false);

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordRes, ridRes] = await Promise.all([
        api.getPharmacistOrders(),
        api.getPharmacistRiders()
      ]);
      setOrders(ordRes.orders);
      setAlerts((ordRes.alerts ?? []).filter((a) => !a.is_acknowledged));
      setRiders(ridRes.riders);

      if (ridRes.riders[0]) {
        const defaults: Record<string, string> = {};
        for (const o of ordRes.orders) {
          defaults[o.id] = o.rider_user_id || ridRes.riders[0].id;
        }
        setSelectedRiders((prev) => ({ ...defaults, ...prev }));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (user?.role === 'pharmacist') {
      void loadQueue();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadQueue]);

  if (authLoading || loading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }
  if (!user) {
    return <Navigate to="/login?next=/pharmacist" replace />;
  }
  if (user.role !== 'pharmacist') {
    return (
      <section className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6">
        <h1 className="text-2xl font-bold">{t('consultations.unauthorizedTitle')}</h1>
        <Link
          to="/login?next=/pharmacist"
          className="mt-4 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {t('accountBar.switchOrSignIn')}
        </Link>
      </section>
    );
  }

  const openSubstituteFinder = async (orderId: string, orderItemId: string) => {
    setError(null);
    setSubConfirmed(false);
    try {
      const res = await api.getOrderSubstitutes(orderId);
      const matches = res.substitutesByItem[orderItemId] ?? [];
      setSubOptions(matches);
      setSelectedSubMed(matches[0]?.id ?? '');
      setOpenSubItem({ orderId, orderItemId });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const handleProposeSubstitute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openSubItem || !selectedSubMed || !subConfirmed) return;
    setError(null);
    setNotice(null);
    try {
      await api.proposeSubstitute(openSubItem.orderId, {
        orderItemId: openSubItem.orderItemId,
        substituteMedicineId: selectedSubMed,
        pharmacistConfirmed: true
      });
      setOpenSubItem(null);
      setNotice(t('pharmacist.waitingPatientSub'));
      await loadQueue();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const handleDecision = async (orderId: string, decision: 'APPROVE' | 'REJECT') => {
    setError(null);
    setNotice(null);
    try {
      await api.decidePharmacistOrder(orderId, {
        decision,
        riderUserId: decision === 'APPROVE' ? selectedRiders[orderId] : undefined,
        note: decision === 'REJECT' ? rejectNotes[orderId] : undefined
      });
      if (decision === 'APPROVE') setNotice(t('pharmacist.approvedNotice'));
      await loadQueue();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const handleReviewHold = async (
    orderId: string,
    decision: 'CLEAR_FOR_DELIVERY' | 'RECALL_REJECT'
  ) => {
    setError(null);
    setNotice(null);
    try {
      await api.reviewPostDispatchHold(orderId, {
        decision,
        note: (holdReviewNotes[orderId] ?? '').trim()
      });
      setNotice(
        decision === 'CLEAR_FOR_DELIVERY'
          ? t('pharmacist.clearedHoldNotice')
          : t('pharmacist.recalledHoldNotice')
      );
      await loadQueue();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const handleReissueOtp = async (orderId: string) => {
    setError(null);
    setNotice(null);
    try {
      await api.reissuePharmacistOtp(orderId, (reissueReasons[orderId] ?? '').trim());
      setReissueReasons((prev) => ({ ...prev, [orderId]: '' }));
      setNotice(t('pharmacist.reissueOtpSuccess'));
      await loadQueue();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  return (
    <section aria-labelledby="pharm-heading" className="space-y-6">
      <div>
        <h1 id="pharm-heading" className="text-3xl font-bold text-[#10231F]">
          {t('pharmacist.title')}
        </h1>
        <p className="mt-2 text-base text-[#4B635E]">{t('pharmacist.subtitle')}</p>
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

      {alerts.map((al) => (
        <div
          key={al.id}
          role="alert"
          className="rounded-2xl border-2 border-[#E5C98B] bg-[#FDF0D5] p-4 space-y-1"
        >
          <p className="text-base font-bold text-[#10231F]">{al.title}</p>
          <p className="text-sm text-[#10231F]">{al.message}</p>
        </div>
      ))}

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 text-base text-[#4B635E]">
          {t('pharmacist.empty')}
        </div>
      ) : (
        <div className="space-y-5">
          {orders.map((order) => {
            const hasPendingSub = order.items.some(
              (i) =>
                i.substitution_status === 'PROPOSED_BY_PHARMACIST' ||
                i.substitution_status === 'DECLINED_BY_PATIENT'
            );
            const canApprove =
              order.status === 'ORDER_PLACED' &&
              !order.is_rx_on_hold &&
              order.rx_is_latest !== false &&
              !hasPendingSub;

            return (
              <article key={order.id} className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-[#10231F]">
                      {t('medicines.orderNumberLabel')} #{order.order_number} · {order.patient_name}
                    </h2>
                    <p className="mt-1 text-sm text-[#4B635E]">
                      ₹{order.total_inr} · {order.payment_method} ({order.payment_status}) ·{' '}
                      {order.delivery_address}
                    </p>
                  </div>
                  <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-sm font-semibold text-[#0B6B5D]">
                    {order.status}
                  </span>
                </div>

                {order.is_rx_on_hold && (
                  <div className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-3 text-sm font-semibold">
                    {t('pharmacist.holdAlert', { reason: order.rx_hold_reason ?? '' })}
                  </div>
                )}

                <div className="flex flex-wrap gap-3">
                  {order.prescription_id && (
                    <Link
                      to={`/prescriptions/${order.prescription_id}`}
                      className="rounded-xl border border-[#0B6B5D] px-4 py-2 text-sm font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
                    >
                      {t('pharmacist.viewDigitalRx', { version: order.rx_version ?? 1 })}
                      {order.rx_doctor_reg ? ` · ${order.rx_doctor_reg}` : ''}
                    </Link>
                  )}
                  {order.latest_prescription_id &&
                    order.latest_prescription_id !== order.prescription_id && (
                      <Link
                        to={`/prescriptions/${order.latest_prescription_id}`}
                        className="rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
                      >
                        {t('pharmacist.viewLatestRx', { version: order.latest_rx_version ?? '' })}
                      </Link>
                    )}
                  {order.uploaded_rx_id && (
                    <a
                      href={`/api/orders/${order.id}/uploaded-prescription`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-xl border border-[#0B6B5D] px-4 py-2 text-sm font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
                    >
                      {t('pharmacist.viewUploadedRx')}
                    </a>
                  )}
                </div>

                <div className="space-y-3">
                  {order.items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#EDF3F1] bg-[#F6FAF9] p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#10231F]">
                            {item.brand_name} ({item.salt_composition} {item.strength},{' '}
                            {item.dosage_form}) × {item.quantity}
                          </p>
                          {item.substitution_status === 'PROPOSED_BY_PHARMACIST' && (
                            <p className="text-xs font-semibold text-[#0B6B5D]">
                              {t('pharmacist.waitingPatientSub')}: {item.substitute_brand_name}
                            </p>
                          )}
                          {item.substitution_status === 'ACCEPTED_BY_PATIENT' && (
                            <p className="text-xs font-semibold text-[#0B6B5D]">
                              {t('tracking.subAcceptedBadge')}: {item.substitute_brand_name}
                            </p>
                          )}
                          {item.substitution_status === 'DECLINED_BY_PATIENT' && (
                            <p className="text-xs font-semibold text-[#4B635E]">
                              {t('pharmacist.declinedPatientSub')}: {item.substitute_brand_name}
                            </p>
                          )}
                        </div>

                        {order.status === 'ORDER_PLACED' && !order.is_rx_on_hold && (
                          <button
                            type="button"
                            onClick={() => void openSubstituteFinder(order.id, item.id)}
                            className="min-h-[40px] rounded-xl border border-[#0B6B5D] bg-white px-3 py-1.5 text-sm font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
                          >
                            {t('pharmacist.suggestSubBtn')}
                          </button>
                        )}
                      </div>

                      {openSubItem?.orderId === order.id && openSubItem.orderItemId === item.id && (
                        <form
                          onSubmit={handleProposeSubstitute}
                          className="mt-3 rounded-xl border border-[#CBE0DC] bg-white p-4 space-y-3"
                        >
                          {subOptions.length === 0 ? (
                            <p className="text-sm text-[#4B635E]">{t('pharmacist.noExactSub')}</p>
                          ) : (
                            <>
                              <select
                                value={selectedSubMed}
                                onChange={(e) => setSelectedSubMed(e.target.value)}
                                className="min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                              >
                                {subOptions.map((sub) => (
                                  <option key={sub.id} value={sub.id}>
                                    {sub.brand_name} — {sub.salt_composition} {sub.strength} (
                                    {sub.dosage_form}) · ₹{sub.price_inr}
                                  </option>
                                ))}
                              </select>
                              <label className="flex items-start gap-2 text-sm">
                                <input
                                  type="checkbox"
                                  checked={subConfirmed}
                                  onChange={(e) => setSubConfirmed(e.target.checked)}
                                  className="mt-1 h-4 w-4 accent-[#0B6B5D]"
                                />
                                <span>{t('pharmacist.confirmSameSalt')}</span>
                              </label>
                              <button
                                type="submit"
                                disabled={!subConfirmed}
                                className="min-h-[42px] rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                              >
                                {t('pharmacist.sendSubBtn')}
                              </button>
                            </>
                          )}
                        </form>
                      )}
                    </div>
                  ))}
                </div>

                {order.status === 'ORDER_PLACED' && (
                  <div className="flex flex-col gap-3 border-t border-[#EDF3F1] pt-4 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <label
                        htmlFor={`rider-${order.id}`}
                        className="block text-xs font-semibold text-[#4B635E]"
                      >
                        {t('pharmacist.assignRiderLabel')}
                      </label>
                      <select
                        id={`rider-${order.id}`}
                        value={selectedRiders[order.id] ?? ''}
                        onChange={(e) =>
                          setSelectedRiders((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                      >
                        {riders.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.full_name} ({r.phone})
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={!canApprove}
                      onClick={() => void handleDecision(order.id, 'APPROVE')}
                      className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#09584C] disabled:opacity-50"
                    >
                      {t('pharmacist.approveBtn')}
                    </button>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder={t('pharmacist.rejectPlaceholder')}
                        value={rejectNotes[order.id] ?? ''}
                        onChange={(e) =>
                          setRejectNotes((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        className="min-h-[44px] rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => void handleDecision(order.id, 'REJECT')}
                        className="min-h-[44px] rounded-xl border border-[#E5C98B] bg-[#FDF0D5] px-4 py-2 text-sm font-semibold text-[#10231F]"
                      >
                        {t('pharmacist.rejectBtn')}
                      </button>
                    </div>
                  </div>
                )}

                {order.status === 'OUT_FOR_DELIVERY' && order.is_rx_on_hold && (
                  <div className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 space-y-3">
                    <p className="text-sm font-bold text-[#10231F]">
                      {t('pharmacist.postDispatchReviewTitle')}
                    </p>
                    <input
                      type="text"
                      placeholder={t('pharmacist.postDispatchNotePlaceholder')}
                      value={holdReviewNotes[order.id] ?? ''}
                      onChange={(e) =>
                        setHoldReviewNotes((prev) => ({ ...prev, [order.id]: e.target.value }))
                      }
                      className="min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                    />
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => void handleReviewHold(order.id, 'CLEAR_FOR_DELIVERY')}
                        className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
                      >
                        {t('pharmacist.clearHoldBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReviewHold(order.id, 'RECALL_REJECT')}
                        className="min-h-[44px] rounded-xl border border-[#10231F] bg-white px-4 py-2 text-sm font-semibold text-[#10231F]"
                      >
                        {t('pharmacist.recallHoldBtn')}
                      </button>
                    </div>
                  </div>
                )}

                {order.status === 'OUT_FOR_DELIVERY' &&
                  !order.is_rx_on_hold &&
                  order.otp_attempts >= 5 && (
                    <div className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 space-y-3">
                      <p className="text-sm font-bold text-[#10231F]">
                        {t('pharmacist.otpLockedTitle')}
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          placeholder={t('pharmacist.reissueReasonPlaceholder')}
                          value={reissueReasons[order.id] ?? ''}
                          onChange={(e) =>
                            setReissueReasons((prev) => ({ ...prev, [order.id]: e.target.value }))
                          }
                          className="min-h-[44px] flex-1 rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => void handleReissueOtp(order.id)}
                          className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
                        >
                          {t('pharmacist.reissueOtpBtn')}
                        </button>
                      </div>
                    </div>
                  )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
