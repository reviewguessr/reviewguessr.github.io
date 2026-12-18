import React, { useEffect, useState } from 'react';
import type { SupportedLang } from '../types';
import { getStrings } from '../i18n';
import { CloseIcon } from './Icons';

interface PrivacyModalProps {
  open: boolean;
  lang: SupportedLang;
  onClose: () => void;
  onDeleteMyData: () => Promise<void>;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({
  open,
  lang,
  onClose,
  onDeleteMyData,
}) => {
  const t = getStrings(lang);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirming(false);
      setDeleted(false);
      setDeleteError(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleConfirmDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteMyData();
      setConfirming(false);
      setDeleted(true);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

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

          <div className="pt-3 border-t border-[#2a475e]">
            {deleted ? (
              <p className="m-0 font-mono-meta text-[12px] text-[#a4d007]">{t.deleteSuccess}</p>
            ) : !confirming ? (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="h-8 px-3 rounded-[2px] bg-[#213042] border border-[#2a475e] text-[12px] text-[#c94a4a] hover:border-[#c94a4a] transition-colors"
              >
                {t.deleteMyDataBtn}
              </button>
            ) : (
              <div className="space-y-2">
                <p className="m-0 text-[12px] text-[#e6edf3]">{t.deleteConfirmPrompt}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleConfirmDelete()}
                    className="h-8 px-3 rounded-[2px] bg-[#c94a4a] text-[#e6edf3] font-medium text-[12px] disabled:opacity-50"
                  >
                    {t.deleteConfirmYes}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => {
                      setConfirming(false);
                      setDeleteError(null);
                    }}
                    className="h-8 px-3 rounded-[2px] bg-[#213042] border border-[#2a475e] text-[12px] text-[#8f98a0] hover:text-[#e6edf3]"
                  >
                    {t.deleteConfirmCancel}
                  </button>
                </div>
                {deleteError && (
                  <p className="m-0 font-mono-meta text-[11px] text-[#c94a4a]">{deleteError}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
