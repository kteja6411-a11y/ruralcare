import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  api,
  ApiError,
  type AdminDoctorItem,
  type AdminOrderSummary,
  type AdminUserItem,
  type AuditLogItem
} from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

export const AdminDashboardPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();

  const [tab, setTab] = useState<'doctors' | 'users' | 'orders' | 'audit'>('doctors');
  const [doctors, setDoctors] = useState<AdminDoctorItem[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [adminOrders, setAdminOrders] = useState<AdminOrderSummary[]>([]);
  const [reissueReasons, setReissueReasons] = useState<Record<string, string>>({});
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [regEdits, setRegEdits] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [docRes, userRes, ordRes, logRes] = await Promise.all([
        api.getAdminDoctors(),
        api.getAdminUsers(),
        api.getAdminOrders(),
        api.getAdminAuditLogs()
      ]);
      setDoctors(docRes.doctors);
      setUsers(userRes.users);
      setAdminOrders(ordRes.orders);
      setLogs(logRes.logs);
      const initialReg: Record<string, string> = {};
      for (const d of docRes.doctors) {
        initialReg[d.id] = d.registration_number;
      }
      setRegEdits(initialReg);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [t]);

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
        {(['doctors', 'users', 'orders', 'audit'] as const).map((tabKey) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setTab(tabKey)}
            className={`min-h-[44px] rounded-xl px-5 py-2 text-sm font-semibold sm:text-base ${
              tab === tabKey
                ? 'bg-[#0B6B5D] text-white'
                : 'border border-[#DCE6E3] bg-white text-[#10231F] hover:border-[#0B6B5D]'
            }`}
          >
            {tabKey === 'doctors'
              ? t('admin.tabDoctors')
              : tabKey === 'users'
                ? t('admin.tabUsers')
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
                    {u.verification_status ? t(`admin.statuses.${u.verification_status}`) : 'Active'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
        <div className="space-y-3">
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
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
