import React from 'react';
import { PhoneCall, X } from 'lucide-react';
import { useI18n } from '../../i18n';

interface Emergency108ModalProps {
  open: boolean;
  onClose: () => void;
}

export const Emergency108Modal: React.FC<Emergency108ModalProps> = ({ open, onClose }) => {
  const { t } = useI18n();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="emergency-108-title"
    >
      <div className="w-full max-w-md rounded-2xl border-2 border-[#B3261E] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#B3261E] text-white">
              <PhoneCall className="h-5 w-5" />
            </span>
            <h2 id="emergency-108-title" className="text-xl font-bold text-[#B3261E]">
              {t('emergency.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('emergency.close')}
            className="rounded-lg p-2 text-[#4B635E] hover:bg-[#F6FAF9]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-4 text-base leading-relaxed text-[#10231F]">{t('emergency.body')}</p>

        <div className="mt-4 rounded-xl bg-[#FDECEC] p-3 text-sm text-[#10231F]">
          {t('emergency.simulatedNote')}
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href="tel:108"
            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#B3261E] px-5 py-3 text-base font-semibold text-white hover:bg-[#931E17]"
          >
            <PhoneCall className="h-5 w-5" />
            {t('emergency.dialNow')}
          </a>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] rounded-xl border border-[#DCE6E3] bg-white px-5 py-3 text-base font-semibold text-[#10231F] hover:bg-[#F6FAF9]"
          >
            {t('emergency.close')}
          </button>
        </div>
      </div>
    </div>
  );
};
