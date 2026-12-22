import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, ApiError, type ConsentRecord, type FamilyMember } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { LANGUAGE_OPTIONS, type LanguageCode, useI18n } from '../i18n';

export const FamilyPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t, language } = useI18n();

  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [relation, setRelation] = useState<'spouse' | 'child' | 'parent' | 'other'>('child');
  const [ageYears, setAgeYears] = useState(8);
  const [sex, setSex] = useState<'female' | 'male' | 'other'>('female');
  const [prefLang, setPrefLang] = useState<LanguageCode>(language);
  const [allergies, setAllergies] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [famRes, conRes] = await Promise.all([api.getFamily(), api.getConsents()]);
      setMembers(famRes.members);
      setConsents(conRes.consents);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (user?.role === 'patient') {
      void loadData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadData]);

  if (authLoading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }

  if (!user) {
    return <Navigate to="/login?next=/family" replace />;
  }

  if (user.role !== 'patient') {
    return (
      <section className="rounded-2xl border border-[#DCE6E3] bg-white p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-[#10231F]">{t('family.patientOnlyTitle')}</h1>
        <p className="mt-2 text-base text-[#4B635E]">{t('family.patientOnlyDesc')}</p>
        <Link
          to="/login?next=/family"
          className="mt-5 inline-flex min-h-[48px] items-center rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
        >
          {t('accountBar.switchOrSignIn')}
        </Link>
      </section>
    );
  }

  const latestPrivacyConsent = consents.find((c) => c.consent_type === 'DATA_PRIVACY' && c.accepted);

  const handleAcceptConsent = async () => {
    try {
      await api.recordConsent('DATA_PRIVACY', language);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setFullName('');
    setRelation('child');
    setAgeYears(8);
    setSex('female');
    setPrefLang(language);
    setAllergies('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (editingId) {
        const target = members.find((m) => m.id === editingId);
        await api.updateFamilyMember(editingId, {
          fullName,
          relation: target?.relation === 'self' ? 'self' : relation,
          ageYears: Number(ageYears),
          sex,
          preferredLanguage: prefLang,
          allergiesNotes: allergies.trim() || null
        });
      } else {
        await api.addFamilyMember({
          fullName,
          relation,
          ageYears: Number(ageYears),
          sex,
          preferredLanguage: prefLang,
          allergiesNotes: allergies.trim() || null
        });
      }
      resetForm();
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  const startEdit = (m: FamilyMember) => {
    setEditingId(m.id);
    setFullName(m.full_name);
    setRelation(m.relation === 'self' ? 'other' : m.relation);
    setAgeYears(m.age_years);
    setSex(m.sex);
    setPrefLang(m.preferred_language);
    setAllergies(m.allergies_notes ?? '');
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await api.deleteFamilyMember(id);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    }
  };

  return (
    <section aria-labelledby="family-heading" className="space-y-6">
      <div>
        <h1 id="family-heading" className="text-3xl font-bold text-[#10231F] sm:text-4xl">
          {t('family.title')}
        </h1>
        <p className="mt-2 text-base text-[#4B635E]">{t('family.subtitle')}</p>
      </div>

      <div
        className={`rounded-2xl border p-5 ${
          latestPrivacyConsent
            ? 'border-[#CBE0DC] bg-[#EAF3F1]'
            : 'border-[#E5C98B] bg-[#FDF0D5]'
        }`}
      >
        <h2 className="text-lg font-bold text-[#10231F]">{t('family.consentTitle')}</h2>
        {latestPrivacyConsent ? (
          <p className="mt-1 text-sm text-[#4B635E]">
            {t('family.consentRecorded', {
              date: new Date(latestPrivacyConsent.accepted_at).toLocaleDateString()
            })}
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[#10231F]">{t('family.consentNeeded')}</p>
            <button
              type="button"
              onClick={() => void handleAcceptConsent()}
              className="min-h-[44px] rounded-xl bg-[#0B6B5D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
            >
              {t('family.consentAcceptBtn')}
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-3 text-sm font-medium"
        >
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-base text-[#4B635E]">{t('common.loading')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {members.map((m) => (
            <article key={m.id} className="rounded-2xl border border-[#DCE6E3] bg-white p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-[#10231F]">{m.full_name}</h2>
                  <p className="mt-1 text-sm text-[#4B635E]">
                    {t(`family.relations.${m.relation}`)} · {m.age_years} {t('family.yearsUnit')} ·{' '}
                    {t(`family.sexes.${m.sex}`)}
                  </p>
                </div>
                <span className="rounded-lg bg-[#EAF3F1] px-2.5 py-1 text-xs font-semibold text-[#0B6B5D]">
                  {m.preferred_language.toUpperCase()}
                </span>
              </div>

              {m.allergies_notes && (
                <p className="mt-3 rounded-xl bg-[#F6FAF9] px-3 py-2 text-sm text-[#10231F]">
                  {m.allergies_notes}
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => startEdit(m)}
                  className="min-h-[42px] rounded-xl border border-[#0B6B5D] px-4 py-2 text-sm font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
                >
                  {t('family.edit')}
                </button>
                {m.relation !== 'self' && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(m.id)}
                    className="min-h-[42px] rounded-xl border border-[#DCE6E3] px-4 py-2 text-sm font-semibold text-[#4B635E] hover:bg-[#F6FAF9]"
                  >
                    {t('family.remove')}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-4"
      >
        <h2 className="text-xl font-bold text-[#10231F]">
          {editingId ? t('family.updateMember') : t('family.addTitle')}
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="fam-name" className="block text-sm font-semibold">
              {t('family.fullName')}
            </label>
            <input
              id="fam-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
            />
          </div>

          <div>
            <label htmlFor="fam-relation" className="block text-sm font-semibold">
              {t('family.relation')}
            </label>
            <select
              id="fam-relation"
              value={relation}
              disabled={Boolean(
                editingId && members.find((m) => m.id === editingId)?.relation === 'self'
              )}
              onChange={(e) =>
                setRelation(e.target.value as 'spouse' | 'child' | 'parent' | 'other')
              }
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] bg-white px-4 py-2 text-base disabled:opacity-60"
            >
              <option value="spouse">{t('family.relations.spouse')}</option>
              <option value="child">{t('family.relations.child')}</option>
              <option value="parent">{t('family.relations.parent')}</option>
              <option value="other">{t('family.relations.other')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="fam-age" className="block text-sm font-semibold">
              {t('family.age')}
            </label>
            <input
              id="fam-age"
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
            <label htmlFor="fam-sex" className="block text-sm font-semibold">
              {t('family.sex')}
            </label>
            <select
              id="fam-sex"
              value={sex}
              onChange={(e) => setSex(e.target.value as 'female' | 'male' | 'other')}
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] bg-white px-4 py-2 text-base"
            >
              <option value="female">{t('family.sexes.female')}</option>
              <option value="male">{t('family.sexes.male')}</option>
              <option value="other">{t('family.sexes.other')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="fam-lang" className="block text-sm font-semibold">
              {t('family.preferredLanguage')}
            </label>
            <select
              id="fam-lang"
              value={prefLang}
              onChange={(e) => setPrefLang(e.target.value as LanguageCode)}
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] bg-white px-4 py-2 text-base"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="fam-allergies" className="block text-sm font-semibold">
              {t('family.allergies')}
            </label>
            <input
              id="fam-allergies"
              type="text"
              value={allergies}
              onChange={(e) => setAllergies(e.target.value)}
              className="mt-1 min-h-[48px] w-full rounded-xl border border-[#C6D8D4] px-4 py-2 text-base"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            className="min-h-[48px] rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C]"
          >
            {editingId ? t('family.updateMember') : t('family.saveMember')}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[48px] rounded-xl border border-[#DCE6E3] px-6 py-3 text-base font-semibold text-[#4B635E] hover:bg-[#F6FAF9]"
            >
              {t('family.cancelEdit')}
            </button>
          )}
        </div>
      </form>
    </section>
  );
};
