import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useCart } from '../../cart/CartContext';
import { LANGUAGE_OPTIONS, type LanguageCode, useI18n } from '../../i18n';
import { Emergency108Modal } from '../common/Emergency108Modal';

export const Header: React.FC = () => {
  const { language, t } = useI18n();
  const { user, logout, changeLanguage } = useAuth();
  const { itemCount } = useCart();
  const [emergencyOpen, setEmergencyOpen] = useState(false);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-[42px] items-center justify-center rounded-lg px-1.5 py-2 text-center text-xs leading-tight font-medium transition-colors md:whitespace-nowrap md:px-3 md:text-base ${
      isActive ? 'text-[#0B6B5D] font-bold bg-[#EAF3F1]' : 'text-[#10231F] hover:text-[#0B6B5D]'
    }`;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[#DCE6E3] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-6 md:flex-nowrap md:gap-3">
          <Link
            to="/"
            className="shrink-0 text-lg font-bold tracking-tight text-[#0B6B5D] sm:text-2xl"
          >
            {t('brand')}
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:gap-2 md:flex">
            <NavLink to="/" end className={navLinkClass}>
              {t('nav.home')}
            </NavLink>
            <NavLink to="/doctors" className={navLinkClass}>
              {t('nav.doctors')}
            </NavLink>
            <NavLink to="/medicines" className={navLinkClass}>
              {t('nav.medicines')}
            </NavLink>
            <NavLink to="/family" className={navLinkClass}>
              {t('nav.myFamily')}
            </NavLink>
          </nav>

          <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-3">
            <label
              htmlFor="language-select"
              className="hidden whitespace-nowrap text-sm font-medium text-[#4B635E] lg:inline"
            >
              {t('nav.language')}
            </label>
            <select
              id="language-select"
              aria-label={t('nav.language')}
              value={language}
              onChange={(e) => void changeLanguage(e.target.value as LanguageCode)}
              className="min-h-[42px] max-w-[122px] truncate rounded-xl border border-[#B8CEC9] bg-[#F6FAF9] px-2 py-1.5 text-xs font-medium text-[#10231F] hover:border-[#0B6B5D] sm:max-w-none sm:px-3 sm:text-sm"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setEmergencyOpen(true)}
              className="min-h-[42px] shrink-0 whitespace-nowrap rounded-xl bg-[#B3261E] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#931E17] sm:px-4 sm:text-base"
            >
              {t('nav.call108')}
            </button>
          </div>

          <nav
            aria-label="Mobile navigation"
            className="grid w-full grid-cols-4 gap-1 border-t border-[#EDF3F1] pt-2 md:hidden"
          >
            <NavLink to="/" end className={navLinkClass}>
              {t('nav.home')}
            </NavLink>
            <NavLink to="/doctors" className={navLinkClass}>
              {t('nav.doctors')}
            </NavLink>
            <NavLink to="/medicines" className={navLinkClass}>
              {t('nav.medicines')}
            </NavLink>
            <NavLink to="/family" className={navLinkClass}>
              {t('nav.myFamily')}
            </NavLink>
          </nav>
        </div>

        <div className="border-t border-[#EDF3F1] bg-[#F6FAF9]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-xs text-[#4B635E] sm:px-6 sm:text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[#EAF3F1] px-2 py-0.5 font-semibold text-[#0B6B5D]">
                {t('demoBadge')}
              </span>
              {user ? (
                <span>
                  {t('accountBar.signedInAs', { name: user.fullName })} ·{' '}
                  <strong className="text-[#10231F]">{t(`roles.${user.role}`)}</strong>
                </span>
              ) : (
                <span>
                  {import.meta.env.DEV ? t('accountBar.notSignedIn') : t('accountBar.notSignedInProd')}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {user?.role === 'patient' && (
                <>
                  <Link
                    to="/consultations"
                    className="font-semibold text-[#0B6B5D] hover:underline"
                  >
                    {t('nav.myCalls')}
                  </Link>
                  <Link
                    to="/orders"
                    className="font-semibold text-[#0B6B5D] hover:underline"
                  >
                    {t('nav.myOrders')}
                  </Link>
                  <Link
                    to="/cart"
                    className="font-semibold text-[#0B6B5D] hover:underline"
                  >
                    {t('nav.cart')} ({itemCount})
                  </Link>
                </>
              )}
              {user?.role === 'doctor' && (
                <Link
                  to="/doctor"
                  className="font-semibold text-[#0B6B5D] hover:underline"
                >
                  {t('nav.doctorQueue')}
                </Link>
              )}
              {user?.role === 'pharmacist' && (
                <Link
                  to="/pharmacist"
                  className="font-semibold text-[#0B6B5D] hover:underline"
                >
                  {t('nav.pharmacistQueue')}
                </Link>
              )}
              {user?.role === 'rider' && (
                <Link
                  to="/rider"
                  className="font-semibold text-[#0B6B5D] hover:underline"
                >
                  {t('nav.riderDeliveries')}
                </Link>
              )}
              {user?.role === 'admin' && (
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-1 font-semibold text-[#0B6B5D] hover:underline"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {t('nav.adminPanel')}
                </Link>
              )}
              <Link to="/login" className="font-semibold text-[#0B6B5D] hover:underline">
                {user ? t('accountBar.switchOrSignIn') : t('nav.signIn')}
              </Link>
              {user && (
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="font-semibold text-[#4B635E] hover:text-[#10231F] hover:underline"
                >
                  {t('nav.signOut')}
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      <Emergency108Modal open={emergencyOpen} onClose={() => setEmergencyOpen(false)} />
    </>
  );
};
