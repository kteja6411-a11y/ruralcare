import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useCart } from '../cart/CartContext';
import { useI18n } from '../i18n';

export const CartCheckoutPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    items,
    linkedPrescriptionId,
    estimatedSubtotal,
    hasRxItem,
    updateQuantity,
    removeItem,
    clearCart
  } = useCart();
  const { t, language } = useI18n();

  const [deliveryAddress, setDeliveryAddress] = useState('Main Street, Demo Village');
  const [deliveryPhone, setDeliveryPhone] = useState(user?.phone ?? '+919000000001');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'TEST_ONLINE'>('COD');
  const [uploadedRxId, setUploadedRxId] = useState<string | null>(null);
  const [uploadedFilename, setUploadedFilename] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (items.length === 0) {
    return (
      <section className="rounded-2xl border border-[#DCE6E3] bg-white p-6 sm:p-8">
        <h1 className="text-3xl font-bold text-[#10231F]">{t('medicines.cartTitle')}</h1>
        <p className="mt-2 text-base text-[#4B635E]">{t('medicines.cartEmpty')}</p>
        <Link
          to="/medicines"
          className="mt-5 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {t('medicines.browseMedicinesBtn')}
        </Link>
      </section>
    );
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const res = await api.uploadPrescriptionFile(file);
      setUploadedRxId(res.uploadedRx.id);
      setUploadedFilename(res.uploadedRx.original_filename);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setUploading(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/login?next=/cart');
      return;
    }
    setError(null);
    if (!consentAccepted) {
      setError(t('medicines.orderConsent'));
      return;
    }
    if (hasRxItem && !linkedPrescriptionId && !uploadedRxId) {
      setError(t('medicines.uploadRxHint'));
      return;
    }

    setSubmitting(true);
    try {
      const consentRes = await api.recordConsent('PRESCRIPTION_ORDER', language);
      const res = await api.createOrder({
        items: items.map((i) => ({ medicineId: i.medicineId, quantity: i.quantity })),
        prescriptionId: linkedPrescriptionId,
        uploadedRxId,
        consentId: consentRes.consent.id,
        paymentMethod,
        deliveryAddress,
        deliveryPhone
      });
      if (paymentMethod === 'TEST_ONLINE') {
        await api.payTestOrder(res.order.id);
      }
      clearCart();
      navigate(`/orders/${res.order.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="cart-heading" className="mx-auto max-w-3xl space-y-6">
      <h1 id="cart-heading" className="text-3xl font-bold text-[#10231F]">
        {t('medicines.cartTitle')}
      </h1>

      {linkedPrescriptionId && (
        <div className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm font-semibold text-[#0B6B5D]">
          {t('medicines.linkedRxBadge')} ·{' '}
          <Link to={`/prescriptions/${linkedPrescriptionId}`} className="underline">
            {t('rx.viewRxBtn')}
          </Link>
        </div>
      )}

      <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-4">
        {items.map((item) => (
          <div
            key={item.medicineId}
            className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF3F1] pb-4 last:border-b-0 last:pb-0"
          >
            <div>
              <h2 className="text-lg font-bold text-[#10231F]">{item.brandName}</h2>
              <p className="text-sm text-[#4B635E]">
                {item.saltComposition} · {item.strength} · ₹{item.priceInr.toFixed(2)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => updateQuantity(item.medicineId, item.quantity - 1)}
                className="min-h-[40px] min-w-[40px] rounded-xl border border-[#DCE6E3] font-bold"
              >
                -
              </button>
              <span className="w-8 text-center font-semibold">{item.quantity}</span>
              <button
                type="button"
                onClick={() => updateQuantity(item.medicineId, item.quantity + 1)}
                className="min-h-[40px] min-w-[40px] rounded-xl border border-[#DCE6E3] font-bold"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => removeItem(item.medicineId)}
                className="ml-2 text-sm text-[#4B635E] hover:underline"
              >
                {t('family.remove')}
              </button>
            </div>
          </div>
        ))}

        <div className="border-t border-[#DCE6E3] pt-4">
          <p className="text-xl font-bold text-[#10231F]">₹{estimatedSubtotal.toFixed(2)}</p>
          <p className="mt-1 text-xs text-[#4B635E]">{t('medicines.serverTotalNote')}</p>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm font-semibold">
          {error}
        </div>
      )}

      {!user ? (
        <Link
          to="/login?next=/cart"
          className="inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white"
        >
          {t('nav.signIn')}
        </Link>
      ) : (
        <form onSubmit={handlePlaceOrder} className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-5">
          {hasRxItem && !linkedPrescriptionId && (
            <div className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 space-y-3">
              <h2 className="text-base font-bold text-[#10231F]">{t('medicines.uploadRxTitle')}</h2>
              <p className="text-sm text-[#4B635E]">{t('medicines.uploadRxHint')}</p>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                disabled={uploading}
                onChange={(e) => void handleFileUpload(e)}
                className="block w-full text-sm"
              />
              {uploadedFilename && (
                <p className="text-sm font-semibold text-[#0B6B5D]">
                  {t('medicines.uploadedDone', { name: uploadedFilename })}
                </p>
              )}
            </div>
          )}

          <div>
            <label htmlFor="ord-address" className="block text-sm font-semibold">
              {t('medicines.addressLabel')}
            </label>
            <input
              id="ord-address"
              type="text"
              required
              minLength={5}
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
            />
          </div>

          <div>
            <label htmlFor="ord-phone" className="block text-sm font-semibold">
              {t('medicines.phoneLabel')}
            </label>
            <input
              id="ord-phone"
              type="tel"
              required
              value={deliveryPhone}
              onChange={(e) => setDeliveryPhone(e.target.value)}
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
            />
          </div>

          <div>
            <span className="block text-sm font-semibold">{t('medicines.paymentLabel')}</span>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('COD')}
                className={`min-h-[48px] rounded-xl border px-4 py-3 text-left text-base font-semibold ${
                  paymentMethod === 'COD'
                    ? 'border-2 border-[#0B6B5D] bg-[#EAF3F1] text-[#0B6B5D]'
                    : 'border-[#DCE6E3] bg-white'
                }`}
              >
                {t('medicines.paymentCod')}
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('TEST_ONLINE')}
                className={`min-h-[48px] rounded-xl border px-4 py-3 text-left text-base font-semibold ${
                  paymentMethod === 'TEST_ONLINE'
                    ? 'border-2 border-[#0B6B5D] bg-[#EAF3F1] text-[#0B6B5D]'
                    : 'border-[#DCE6E3] bg-white'
                }`}
              >
                {t('medicines.paymentTestOnline')}
              </button>
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-[#CBE0DC] bg-[#F6FAF9] p-4 text-sm">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-1 h-5 w-5 accent-[#0B6B5D]"
            />
            <span>{t('medicines.orderConsent')}</span>
          </label>

          <button
            type="submit"
            disabled={submitting || uploading}
            className="min-h-[48px] w-full rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C] disabled:opacity-60"
          >
            {t('medicines.placeOrderBtn')}
          </button>
        </form>
      )}
    </section>
  );
};
