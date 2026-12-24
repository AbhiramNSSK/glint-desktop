import React from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle } from 'lucide-react';
import type { ToastItem } from '../types';

export const ToastHost: React.FC<{ toasts: ToastItem[]; onDismiss: (id: string) => void }> = ({ toasts, onDismiss }) => {
  return (
    <div className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2.5 max-w-sm pointer-events-none">
      {toasts.map((t) => {
        const icon =
          t.kind === 'success' ? (
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          ) : t.kind === 'error' ? (
            <XCircle size={16} className="text-red-600 shrink-0" />
          ) : t.kind === 'warning' ? (
            <AlertTriangle size={16} className="text-amber-600 shrink-0" />
          ) : (
            <Info size={16} className="text-blue-600 shrink-0" />
          );
        return (
          <div
            key={t.id}
            onClick={() => onDismiss(t.id)}
            className="pointer-events-auto surface-card px-4 py-3 flex items-start gap-3 cursor-pointer"
            style={{ background: 'var(--surface-solid)' }}
          >
            <div className="mt-0.5">{icon}</div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-bold" style={{ color: 'var(--text)' }}>{t.title}</div>
              {t.description && (
                <div className="text-[11.5px] mt-0.5 break-words" style={{ color: 'var(--text-muted)' }}>
                  {t.description}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
