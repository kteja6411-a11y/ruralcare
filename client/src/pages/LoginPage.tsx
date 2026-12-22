import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { LANGUAGE_OPTIONS, type LanguageCode, useI18n } from '../i18n';

const DEMO_LOGINS_ENABLED = import.meta.env.DEV;

const DEMO_ACCOUNTS = DEMO_LOGINS_ENABLED
  ? [
      { key: 'auth.demoPatient', email: 'patient@ruralcare.demo' },
      { key: 'auth.demoDoctorVerified', email: 'doctor.a@ruralcare.demo' },
      { key: 'auth.demoDoctorPending', email: 'doctor.c@ruralcare.demo' },
      { key: 'auth.demoPharmacist', email: 'pharmacist@ruralcare.demo' },
      { key: 'auth.demoRider', email: 'rider@ruralcare.demo' },
      { key: 'auth.demoAdmin', email: 'admin@ruralcare.demo' }
    ]
  : [];

export const LoginPage: React.FC = () => {
  const { t, language } = useI18n();
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [ageYears, setAgeYears] = useState(30);
  const [sex, setSex] = useState<'female' | 'male' | 'other'>('female');
  const [prefLang, setPrefLang] = useState<LanguageCode>(language);
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const redirectAfterAuth = (role: string) => {
    const nextPath = searchParams.get('next');
    if (nextPath && nextPath.startsWith('/')) {
      navigate(nextPath);
      return;
    }
    if (role === 'admin') {
      navigate('/admin');
      return;
    }
    if (role === 'doctor') {
      navigate('/doctor');
      return;
    }
    if (role === 'pharmacist') {
      navigate('/pharmacist');
      return;
    }
    if (role === 'rider') {
      navigate('/rider');
      return;
    }
    navigate('/');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(identifier, password);
      redirectAfterAuth(user.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!consentAccepted) {
      setError(t('family.consentNeeded'));
      return;
    }
    setSubmitting(true);
    try {
      const user = await register({
        fullName,
        phone,
        email: email.trim() || undefined,
        password,
        ageYears: Number(ageYears),
        sex,
        preferredLanguage: prefLang,
        acceptPrivacyConsent: true
      });
      redirectAfterAuth(user.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (demoEmail: string) => {
    if (!DEMO_LOGINS_ENABLED) return;
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(demoEmail, 'Demo@RuralCare1');
      redirectAfterAuth(user.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="auth-heading"
      className={
        DEMO_LOGINS_ENABLED
          ? 'grid grid-cols-1 gap-6 lg:grid-cols-2'
          : 'mx-auto max-w-xl'
      }
    >
      <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 sm:p-8">
        <div className="mb-6 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`min-h-[44px] flex-1 rounded-xl px-4 py-2 text-base font-semibold ${
              mode === 'login'
                ? 'bg-[#0B6B5D] text-white'
                : 'border border-[#DCE6E3] bg-[#F6FAF9] text-[#10231F]'
            }`}
          >
            {t('auth.tabSignIn')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`min-h-[44px] flex-1 rounded-xl px-4 py-2 text-base font-semibold ${
              mode === 'register'
                ? 'bg-[#0B6B5D] text-white'
                : 'border border-[#DCE6E3] bg-[#F6FAF9] text-[#10231F]'
            }`}
          >
            {t('auth.tabRegister')}
          </button>
        </div>

        <h1 id="auth-heading" className="text-2xl font-bold text-[#10231F]">
          {mode === 'login' ? t('auth.signInTitle') : t('auth.registerTitle')}
        </h1>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-3 text-sm font-medium text-[#10231F]"
          >
            {error}
          </div>
        )}

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="login-identifier" className="block text-sm font-semibold text-[#10231F]">
                {t('auth.identifier')}
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-sm font-semibold text-[#10231F]">
                {t('auth.password')}
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] w-full rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C] disabled:opacity-60"
            >
              {t('auth.submitSignIn')}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="mt-5 space-y-4">
            <div>
              <label htmlFor="reg-name" className="block text-sm font-semibold">
                {t('auth.fullName')}
              </label>
              <input
                id="reg-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="reg-phone" className="block text-sm font-semibold">
                  {t('auth.phone')}
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
                />
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-sm font-semibold">
                  {t('auth.emailOptional')}
                </label>
                <input
                  id="reg-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="reg-age" className="block text-sm font-semibold">
                  {t('auth.age')}
                </label>
                <input
                  id="reg-age"
                  type="number"
                  min={0}
                  max={120}
                  required
                  value={ageYears}
                  onChange={(e) => setAgeYears(Number(e.target.value))}
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
                />
              </div>
              <div>
                <label htmlFor="reg-sex" className="block text-sm font-semibold">
                  {t('auth.sex')}
                </label>
                <select
                  id="reg-sex"
                  value={sex}
                  onChange={(e) => setSex(e.target.value as 'female' | 'male' | 'other')}
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-base"
                >
                  <option value="female">{t('family.sexes.female')}</option>
                  <option value="male">{t('family.sexes.male')}</option>
                  <option value="other">{t('family.sexes.other')}</option>
                </select>
              </div>
              <div>
                <label htmlFor="reg-lang" className="block text-sm font-semibold">
                  {t('auth.preferredLanguage')}
                </label>
                <select
                  id="reg-lang"
                  value={prefLang}
                  onChange={(e) => setPrefLang(e.target.value as LanguageCode)}
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] bg-white px-3 py-2 text-base"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="reg-password" className="block text-sm font-semibold">
                {t('auth.password')}
              </label>
              <input
                id="reg-password"
                type="password"
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
              />
            </div>

            <label className="flex items-start gap-3 rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] p-3 text-sm">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-1 h-5 w-5 accent-[#0B6B5D]"
              />
              <span>{t('auth.consentCheckbox')}</span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] w-full rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C] disabled:opacity-60"
            >
              {t('auth.submitRegister')}
            </button>
          </form>
        )}
      </div>

      {DEMO_LOGINS_ENABLED && (
        <aside className="rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-6 sm:p-8">
          <h2 className="text-xl font-bold text-[#10231F]">{t('auth.demoQuickTitle')}</h2>
          <p className="mt-2 text-sm text-[#4B635E]">
            {t('auth.demoQuickSubtitle')} (Demo@RuralCare1)
          </p>

          <div className="mt-5 space-y-3">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                disabled={submitting}
                onClick={() => void handleDemoLogin(acc.email)}
                className="flex min-h-[48px] w-full items-center justify-between rounded-xl border border-[#B8CEC9] bg-white px-4 py-3 text-left text-base font-semibold text-[#10231F] transition-colors hover:border-[#0B6B5D] hover:text-[#0B6B5D]"
              >
                <span>{t(acc.key)}</span>
                <span className="text-xs font-normal text-[#4B635E]">{acc.email}</span>
              </button>
            ))}
          </div>
        </aside>
      )}
    </section>
  );
};
