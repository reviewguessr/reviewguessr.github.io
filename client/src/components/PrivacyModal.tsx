import React, { useEffect } from 'react';
import type { SupportedLang } from '../types';
import { getStrings } from '../i18n';
import { CloseIcon } from './Icons';

interface PrivacyModalProps {
  open: boolean;
  lang: SupportedLang;
  onClose: () => void;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({ open, lang, onClose }) => {
  const t = getStrings(lang);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.privacyTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#0d1117]/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-[480px] max-h-[85dvh] flex flex-col bg-[#1b2838] border border-[#2a475e] rounded-[4px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2a475e] flex items-center justify-between shrink-0">
          <h2 className="m-0 text-[15px] font-semibold text-[#e6edf3]">{t.privacyTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="w-7 h-7 flex items-center justify-center rounded-[2px] border border-[#2a475e] bg-[#213042] text-[#8f98a0] hover:text-[#e6edf3]"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto text-[13px] leading-relaxed text-[#e6edf3]">
          <div className="space-y-2">
            <div className="font-mono-meta text-[11px] text-[#8f98a0] uppercase tracking-wide">
              {t.privacyDataHeading}
            </div>
            <ul className="m-0 pl-4 space-y-1.5 text-[#e6edf3]">
              {t.privacyDataItems.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-2 pt-3 border-t border-[#2a475e]">
            <div className="font-mono-meta text-[11px] text-[#8f98a0] uppercase tracking-wide">
              {t.privacyLegalHeading}
            </div>
            <p className="m-0 text-[#8f98a0]">{t.privacyWarranty}</p>
            <p className="m-0 text-[#8f98a0]">{t.privacyLiability}</p>
            <p className="m-0 pt-1 font-mono-meta text-[11px] text-[#8f98a0]">
              {t.privacyTrademark}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
