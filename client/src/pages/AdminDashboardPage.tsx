import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  api,
  ApiError,
  type AdminDoctorItem,
  type AdminMedicineItem,
  type AdminOrderSummary,
  type AdminUserItem,
  type AuditLogItem,
  type SafetyEventItem
} from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

const SCHEDULE_CLASSES = ['OTC', 'H', 'H1', 'X', 'NARCOTIC', 'PSYCHOTROPIC'] as const;
type ScheduleClass = (typeof SCHEDULE_CLASSES)[number];

export const AdminDashboardPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();

  const [tab, setTab] = useState<'doctors' | 'users' | 'medicines' | 'orders' | 'audit'>('doctors');
  const [logView, setLogView] = useState<'audit' | 'safety'>('audit');

  const [doctors, setDoctors] = useState<AdminDoctorItem[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [medicines, setMedicines] = useState<AdminMedicineItem[]>([]);
  const [adminOrders, setAdminOrders] = useState<AdminOrderSummary[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [safetyEvents, setSafetyEvents] = useState<SafetyEventItem[]>([]);

  const [regEdits, setRegEdits] = useState<Record<string, string>>({});
  const [reissueReasons, setReissueReasons] = useState<Record<string, string>>({});
  const [scheduleEdits, setScheduleEdits] = useState<Record<string, ScheduleClass>>({});
  const [scheduleReasons, setScheduleReasons] = useState<Record<string, string>>({});

  const [newMed, setNewMed] = useState<{
    brandName: string;
    saltComposition: string;
    strength: string;
    dosageForm: string;
    isGeneric: boolean;
    scheduleClass: ScheduleClass;
    priceInr: string;
    stockQty: string;
  }>({
    brandName: '',
    saltComposition: '',
    strength: '500 mg',
    dosageForm: 'tablet',
    isGeneric: false,
    scheduleClass: 'OTC',
    priceInr: '35',
    stockQty: '50'
  });

  const [auditFilter, setAuditFilter] = useState('');
  const [safetyFilter, setSafetyFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [docRes, userRes, medRes, ordRes, logRes, safetyRes] = await Promise.all([
        api.getAdminDoctors(),
        api.getAdminUsers(),
        api.getAdminMedicines(),
        api.getAdminOrders(),
        api.getAdminAuditLogs(auditFilter || undefined),
        api.getAdminSafetyEvents(safetyFilter || undefined)
      ]);
      setDoctors(docRes.doctors);
      setUsers(userRes.users);
      setMedicines(medRes.medicines);
      setAdminOrders(ordRes.orders);
      setLogs(logRes.logs);
      setSafetyEvents(safetyRes.events);

      const initialReg: Record<string, string> = {};
      for (const d of docRes.doctors) {
        initialReg[d.id] = d.registration_number;
      }
      setRegEdits(initialReg);

      const initialSchedules: Record<string, ScheduleClass> = {};
      for (const m of medRes.medicines) {
        initialSchedules[m.id] = m.schedule_class;
      }
      setScheduleEdits(initialSchedules);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [t, auditFilter, safetyFilter]);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadAll();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadAll]);

  if (authLoading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }

  if (!user) {
    return <Navigate to="/login?next=/admin" replace />;
  }

  if (user.role !== 'admin') {
    return (
      <section className="rounded-2xl border border-[#E5C98B] bg-[#FDF0D5] p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-[#10231F]">{t('admin.forbiddenTitle')}</h1>
        <p className="mt-2 text-base text-[#10231F]">{t('admin.forbiddenDesc')}</p>
        <Link
          to="/login?next=/admin"
          className="mt-5 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
        >
          {t('accountBar.switchOrSignIn')}
        </Link>
      </section>
    );
  }

  const handleStatusChange = async (
    doctorId: string,
    verificationStatus: 'VERIFIED' | 'PENDING' | 'SUSPENDED'
  ) => {
    setError(null);
    setNotice(null);
    try {
      await api.verifyDoctor(doctorId, {
        verificationStatus,
        registrationNumber: regEdits[doctorId]
      });
      setNotice(t('admin.updatedSuccess'));
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const handleToggleUserActive = async (target: AdminUserItem) => {
    setError(null);
    setNotice(null);
    try {
      await api.updateAdminUserStatus(target.id, { isActive: !target.is_active });
      setNotice(t('admin.userStatusUpdated'));
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const handleUpdateSchedule = async (medId: string) => {
    setError(null);
    setNotice(null);
    const nextClass = scheduleEdits[medId];
    const reason = (scheduleReasons[medId] ?? '').trim();
    if (!nextClass) return;
    try {
      await api.updateMedicineSchedule(medId, { scheduleClass: nextClass, reason });
      setScheduleReasons((prev) => ({ ...prev, [medId]: '' }));
      setNotice(t('admin.scheduleUpdatedSuccess'));
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const handleCreateMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.createAdminMedicine({
        brandName: newMed.brandName,
        saltComposition: newMed.saltComposition,
        strength: newMed.strength,
        dosageForm: newMed.dosageForm,
        isGeneric: newMed.isGeneric,
        scheduleClass: newMed.scheduleClass,
        priceInr: Number(newMed.priceInr || 0),
        stockQty: Number(newMed.stockQty || 0)
      });
      setNewMed({
        brandName: '',
        saltComposition: '',
        strength: '500 mg',
        dosageForm: 'tablet',
        isGeneric: false,
        scheduleClass: 'OTC',
        priceInr: '35',
        stockQty: '50'
      });
      setNotice(t('admin.medicineCreatedSuccess'));
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const handleReissueOtp = async (orderId: string) => {
    setError(null);
    setNotice(null);
    try {
      await api.reissueAdminOtp(orderId, (reissueReasons[orderId] ?? '').trim());
      setReissueReasons((prev) => ({ ...prev, [orderId]: '' }));
      setNotice(t('pharmacist.reissueOtpSuccess'));
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const statusBadgeClass = (status: string) => {
    if (status === 'VERIFIED') return 'bg-[#EAF3F1] text-[#0B6B5D] border-[#CBE0DC]';
    if (status === 'PENDING') return 'bg-[#FDF0D5] text-[#10231F] border-[#E5C98B]';
    return 'bg-[#F1F4F3] text-[#4B635E] border-[#DCE6E3]';
  };

  return (
    <section aria-labelledby="admin-heading" className="space-y-6">
      <div>
        <h1 id="admin-heading" className="text-3xl font-bold text-[#10231F] sm:text-4xl">
          {t('admin.title')}
        </h1>
        <p className="mt-2 text-base text-[#4B635E]">{t('admin.subtitle')}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(['doctors', 'users', 'medicines', 'orders', 'audit'] as const).map((tabKey) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setTab(tabKey)}
            className={`min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold sm:text-base ${
              tab === tabKey
                ? 'bg-[#0B6B5D] text-white'
                : 'border border-[#DCE6E3] bg-white text-[#10231F] hover:border-[#0B6B5D]'
            }`}
          >
            {tabKey === 'doctors'
              ? t('admin.tabDoctors')
              : tabKey === 'users'
                ? t('admin.tabUsers')
                : tabKey === 'medicines'
                  ? t('admin.tabMedicines')
                  : tabKey === 'orders'
                    ? t('admin.tabOtpLocks')
                    : t('admin.tabAudit')}
          </button>
        ))}
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm font-semibold text-[#0B6B5D]"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm font-medium text-[#10231F]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-base text-[#4B635E]">{t('common.loading')}</p>
      ) : tab === 'doctors' ? (
        <div className="space-y-4">
          {doctors.map((doc) => (
            <article key={doc.id} className="rounded-2xl border border-[#DCE6E3] bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#10231F]">{doc.full_name}</h2>
                  <p className="mt-1 text-sm text-[#4B635E]">
                    {doc.specialty} · {doc.registration_council} · {doc.languages.join(', ')}
                  </p>
                </div>
                <span
                  className={`rounded-xl border px-3 py-1 text-sm font-semibold ${statusBadgeClass(
                    doc.verification_status
                  )}`}
                >
                  {t(`admin.statuses.${doc.verification_status}`)}
                </span>
              </div>

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label
                    htmlFor={`reg-${doc.id}`}
                    className="block text-sm font-semibold text-[#10231F]"
                  >
                    {t('admin.registrationNumber')}
                  </label>
                  <input
                    id={`reg-${doc.id}`}
                    type="text"
                    value={regEdits[doc.id] ?? doc.registration_number}
                    onChange={(e) =>
                      setRegEdits((prev) => ({ ...prev, [doc.id]: e.target.value }))
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C6D8D4] px-3 py-2 text-base"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleStatusChange(doc.id, 'VERIFIED')}
                    className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
                  >
                    {t('admin.verifyBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStatusChange(doc.id, 'PENDING')}
                    className="min-h-[44px] rounded-xl border border-[#DCE6E3] bg-white px-4 py-2 text-sm font-semibold text-[#10231F] hover:bg-[#F6FAF9]"
                  >
                    {t('admin.pendingBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStatusChange(doc.id, 'SUSPENDED')}
                    className="min-h-[44px] rounded-xl border border-[#E5C98B] bg-[#FDF0D5] px-4 py-2 text-sm font-semibold text-[#10231F]"
                  >
                    {t('admin.suspendBtn')}
                  </button>
                </div>
              </div>

              {doc.verified_by_name && doc.verified_at && (
                <p className="mt-3 text-xs text-[#4B635E]">
                  {t('admin.verifiedBy', { name: doc.verified_by_name })} ·{' '}
                  {new Date(doc.verified_at).toLocaleString()}
                </p>
              )}
            </article>
          ))}
        </div>
      ) : tab === 'users' ? (
        <div className="overflow-x-auto rounded-2xl border border-[#DCE6E3] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#DCE6E3] bg-[#F6FAF9] text-[#4B635E]">
              <tr>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Phone / Email</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Staff action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF3F1]">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-semibold text-[#10231F]">{u.full_name}</td>
                  <td className="px-4 py-3">{t(`roles.${u.role}`)}</td>
                  <td className="px-4 py-3 text-[#4B635E]">
                    {u.phone} {u.email ? `· ${u.email}` : ''}
                  </td>
                  <td className="px-4 py-3">
                    {u.is_active ? 'Active' : 'Inactive'}
                    {u.verification_status ? ` · ${t(`admin.statuses.${u.verification_status}`)}` : ''}
                  </td>
                  <td className="px-4 py-3">
                    {u.id !== user.id && (
                      <button
                        type="button"
                        onClick={() => void handleToggleUserActive(u)}
                        className={`min-h-[38px] rounded-lg px-3 py-1 text-xs font-semibold ${
                          u.is_active
                            ? 'border border-[#E5C98B] bg-[#FDF0D5] text-[#10231F]'
                            : 'bg-[#0B6B5D] text-white'
                        }`}
                      >
                        {u.is_active ? t('admin.deactivateBtn') : t('admin.activateBtn')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'medicines' ? (
        <div className="space-y-6">
          <div className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm font-medium text-[#10231F]">
            {t('admin.scheduleAdminOnlyNote')}
          </div>

          <form
            onSubmit={handleCreateMedicine}
            className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-[#10231F]">{t('admin.addMedicineTitle')}</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                placeholder="Brand name (Demo)"
                value={newMed.brandName}
                onChange={(e) => setNewMed((p) => ({ ...p, brandName: e.target.value }))}
                className="min-h-[44px] rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Active salt composition"
                value={newMed.saltComposition}
                onChange={(e) => setNewMed((p) => ({ ...p, saltComposition: e.target.value }))}
                className="min-h-[44px] rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Strength (e.g. 500 mg)"
                value={newMed.strength}
                onChange={(e) => setNewMed((p) => ({ ...p, strength: e.target.value }))}
                className="min-h-[44px] rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Dosage form (e.g. tablet)"
                value={newMed.dosageForm}
                onChange={(e) => setNewMed((p) => ({ ...p, dosageForm: e.target.value }))}
                className="min-h-[44px] rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
              />
              <select
                value={newMed.scheduleClass}
                onChange={(e) =>
                  setNewMed((p) => ({ ...p, scheduleClass: e.target.value as ScheduleClass }))
                }
                className="min-h-[44px] rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
              >
                {SCHEDULE_CLASSES.map((sc) => (
                  <option key={sc} value={sc}>
                    Schedule {sc}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Price INR"
                  value={newMed.priceInr}
                  onChange={(e) => setNewMed((p) => ({ ...p, priceInr: e.target.value }))}
                  className="min-h-[44px] w-1/2 rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Stock"
                  value={newMed.stockQty}
                  onChange={(e) => setNewMed((p) => ({ ...p, stockQty: e.target.value }))}
                  className="min-h-[44px] w-1/2 rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={newMed.isGeneric}
                onChange={(e) => setNewMed((p) => ({ ...p, isGeneric: e.target.checked }))}
                className="h-4 w-4 accent-[#0B6B5D]"
              />
              <span>{t('medicines.genericBadge')}</span>
            </label>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
            >
              {t('admin.addMedicineBtn')}
            </button>
          </form>

          <div className="space-y-4">
            {medicines.map((med) => (
              <article
                key={med.id}
                data-testid={`admin-med-${med.id}`}
                className="rounded-2xl border border-[#DCE6E3] bg-white p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-[#10231F]">{med.brand_name}</h3>
                    <p className="text-sm text-[#4B635E]">
                      {med.salt_composition} · {med.strength} · {med.dosage_form} · ₹{med.price_inr} ·
                      Stock {med.stock_qty}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-xs font-semibold text-[#0B6B5D]">
                      Schedule {med.schedule_class}
                    </span>
                    {med.is_blocked_controlled && (
                      <span className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] px-3 py-1 text-xs font-semibold text-[#10231F]">
                        {t('medicines.blockedBadge')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <select
                    aria-label={`Schedule class for ${med.brand_name}`}
                    value={scheduleEdits[med.id] ?? med.schedule_class}
                    onChange={(e) =>
                      setScheduleEdits((prev) => ({
                        ...prev,
                        [med.id]: e.target.value as ScheduleClass
                      }))
                    }
                    className="min-h-[44px] rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm"
                  >
                    {SCHEDULE_CLASSES.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder={t('admin.scheduleReasonPlaceholder')}
                    value={scheduleReasons[med.id] ?? ''}
                    onChange={(e) =>
                      setScheduleReasons((prev) => ({ ...prev, [med.id]: e.target.value }))
                    }
                    className="min-h-[44px] flex-1 rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void handleUpdateSchedule(med.id)}
                    className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
                  >
                    {t('admin.updateScheduleBtn')}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : tab === 'orders' ? (
        <div className="space-y-3">
          {adminOrders
            .filter((o) => o.otp_attempts >= 5 || o.otp_reissued_at)
            .map((o) => (
              <div key={o.id} className="rounded-2xl border border-[#DCE6E3] bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#10231F]">
                    Order #{o.order_number} · {o.patient_name}
                  </p>
                  <span className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] px-3 py-1 text-xs font-semibold text-[#0B6B5D]">
                    {o.status} · OTP attempts: {o.otp_attempts}/5
                  </span>
                </div>
                {o.otp_reissued_at && o.otp_reissue_reason && (
                  <p className="text-xs text-[#4B635E]">
                    Last OTP reissued: {o.otp_reissue_reason}
                  </p>
                )}
                {o.status === 'OUT_FOR_DELIVERY' && o.otp_attempts >= 5 && !o.is_rx_on_hold && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      placeholder={t('pharmacist.reissueReasonPlaceholder')}
                      value={reissueReasons[o.id] ?? ''}
                      onChange={(e) =>
                        setReissueReasons((prev) => ({ ...prev, [o.id]: e.target.value }))
                      }
                      className="min-h-[44px] flex-1 rounded-xl border border-[#C6D8D4] px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => void handleReissueOtp(o.id)}
                      className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
                    >
                      {t('pharmacist.reissueOtpBtn')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          {adminOrders.filter((o) => o.otp_attempts >= 5 || o.otp_reissued_at).length === 0 && (
            <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 text-sm text-[#4B635E]">
              {t('admin.noOtpLocks')}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm font-semibold text-[#10231F]">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0B6B5D]" aria-hidden="true" />
            <p>{t('admin.readOnlyLogsBanner')}</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setLogView('audit')}
              className={`min-h-[42px] rounded-xl px-4 py-2 text-sm font-semibold ${
                logView === 'audit'
                  ? 'bg-[#0B6B5D] text-white'
                  : 'border border-[#DCE6E3] bg-white text-[#10231F]'
              }`}
            >
              {t('admin.auditSubTab', { count: logs.length })}
            </button>
            <button
              type="button"
              onClick={() => setLogView('safety')}
              className={`min-h-[42px] rounded-xl px-4 py-2 text-sm font-semibold ${
                logView === 'safety'
                  ? 'bg-[#0B6B5D] text-white'
                  : 'border border-[#DCE6E3] bg-white text-[#10231F]'
              }`}
            >
              {t('admin.safetySubTab', { count: safetyEvents.length })}
            </button>
          </div>

          {logView === 'audit' ? (
            <div className="space-y-3">
              <input
                type="search"
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder={t('admin.filterAuditPlaceholder')}
                className="min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-4 py-2 text-sm"
              />
              {logs.map((log) => (
                <div key={log.id} className="rounded-2xl border border-[#DCE6E3] bg-white p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#0B6B5D]">{log.action}</span>
                    <span className="text-xs text-[#4B635E]">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-[#4B635E]">
                    {log.actor_name ?? 'System'} ({log.actor_role}) · {log.entity_type}
                  </p>
                  {log.metadata && Object.keys(log.metadata).length > 0 && (
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-[#F6FAF9] p-2 text-xs text-[#10231F]">
                      {JSON.stringify(log.metadata)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              <select
                value={safetyFilter}
                onChange={(e) => setSafetyFilter(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-sm sm:w-80"
              >
                <option value="">All safety event types</option>
                <option value="EMERGENCY_108_TRIGGERED">EMERGENCY_108_TRIGGERED</option>
                <option value="SCHEDULE_X_BLOCKED">SCHEDULE_X_BLOCKED</option>
                <option value="UNVERIFIED_DOCTOR_BLOCKED">UNVERIFIED_DOCTOR_BLOCKED</option>
                <option value="INVALID_SUBSTITUTE_BLOCKED">INVALID_SUBSTITUTE_BLOCKED</option>
                <option value="OTP_FAILED_ATTEMPT">OTP_FAILED_ATTEMPT</option>
              </select>

              {safetyEvents.map((ev) => (
                <div key={ev.id} className="rounded-2xl border border-[#E5C98B] bg-white p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#10231F]">
                      <ShieldAlert className="h-4 w-4 text-[#0B6B5D]" aria-hidden="true" />
                      {ev.event_type}
                    </span>
                    <span className="text-xs text-[#4B635E]">
                      {new Date(ev.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-[#4B635E]">
                    {ev.user_name ?? 'Anonymous'} ({ev.user_role ?? 'guest'})
                  </p>
                  {ev.details && Object.keys(ev.details).length > 0 && (
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-[#FDF0D5]/50 p-2 text-xs text-[#10231F]">
                      {JSON.stringify(ev.details)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
