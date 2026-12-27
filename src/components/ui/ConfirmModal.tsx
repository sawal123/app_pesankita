"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";

export type ConfirmModalTone = "primary" | "success" | "danger";

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmModalTone;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Ya, Lanjutkan",
  cancelLabel = "Batal",
  tone = "primary",
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  const iconStyle =
    tone === "danger"
      ? "bg-rose-100 text-rose-600"
      : tone === "success"
        ? "bg-emerald-100 text-emerald-600"
        : "bg-amber-100 text-amber-600";

  const confirmBtnStyle =
    tone === "danger"
      ? "bg-rose-600 hover:bg-rose-700 text-white"
      : tone === "success"
        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
        : "bg-slate-900 hover:bg-slate-800 text-white";

  const Icon =
    tone === "danger"
      ? AlertTriangle
      : tone === "success"
        ? CheckCircle2
        : Info;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl max-w-md w-full p-6 flex flex-col gap-4 shadow-xl border border-slate-200/80">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconStyle}`}
            >
              <Icon className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 leading-snug">
                {title}
              </h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Tutup"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white text-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60 transition-colors ${confirmBtnStyle}`}
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            <span>{loading ? "Memproses..." : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
