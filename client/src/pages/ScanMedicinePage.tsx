import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Camera, CheckCircle2, ScanLine, ShieldAlert, Upload } from 'lucide-react';
import { createWorker } from 'tesseract.js';
import { api, ApiError, type OcrScanHistoryItem } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n';

interface OcrPresetSpec {
  id: string;
  label: string;
  lines: string[];
  blurry?: boolean;
}

const DEMO_PRESETS: OcrPresetSpec[] = [
  {
    id: 'paracare',
    label: 'Paracare 500 (Demo)',
    lines: ['Paracare 500 (Demo)', 'Paracetamol 500 mg Tablet', 'Fever & Pain Relief (OTC)']
  },
  {
    id: 'amoxirural',
    label: 'Amoxirural 500 (Demo)',
    lines: ['Amoxirural 500 (Demo)', 'Amoxicillin 500 mg Capsule', 'Schedule H Rx Required']
  },
  {
    id: 'low-conf-demo',
    label: 'Faded / Blurry Strip (Demo)',
    lines: ['G1uc0rural  5OO mg', 'M3tf0rm1n  Tab1et'],
    blurry: true
  }
];

function renderPresetDataUrl(preset: OcrPresetSpec): string {
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = preset.blurry ? '#DFDFDA' : '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (preset.blurry) {
    ctx.filter = 'blur(3px) contrast(68%)';
    ctx.fillStyle = '#55605D';
    ctx.font = 'bold 26px monospace';
    ctx.fillText('FAKE DEMO BLURRY LABEL', 28, 44);
  } else {
    ctx.fillStyle = '#0B6B5D';
    ctx.fillRect(0, 0, canvas.width, 46);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('DEMO LABEL IMAGE (FAKE DATA ONLY)', 24, 30);
    ctx.fillStyle = '#10231F';
    ctx.font = 'bold 34px sans-serif';
  }

  preset.lines.forEach((line, idx) => {
    ctx.fillText(line, 28, 108 + idx * 54);
  });

  return canvas.toDataURL('image/png');
}

export const ScanMedicinePage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sourceType, setSourceType] = useState<'UPLOAD' | 'CAMERA' | 'DEMO_PRESET'>('UPLOAD');
  const [recognizing, setRecognizing] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [rawText, setRawText] = useState('');
  const [reviewedText, setReviewedText] = useState('');
  const [confidence, setConfidence] = useState<number | null>(null);
  const [hasOcrRun, setHasOcrRun] = useState(false);
  const [userConfirmed, setUserConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmedResult, setConfirmedResult] = useState<{
    confirmedText: string;
    safetyNotice: string;
    lowConfidence: boolean;
  } | null>(null);
  const [history, setHistory] = useState<OcrScanHistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.getOcrScans();
      setHistory(res.scans);
    } catch {
      // ignore initial history load issue
    }
  }, []);

  useEffect(() => {
    if (user) {
      void loadHistory();
    }
  }, [user, loadHistory]);

  if (authLoading) {
    return <p className="text-base text-[#4B635E]">{t('common.loading')}</p>;
  }
  if (!user) {
    return <Navigate to="/login?next=/scan" replace />;
  }

  const runBrowserOcr = async (
    imageSource: File | string,
    srcType: 'UPLOAD' | 'CAMERA' | 'DEMO_PRESET'
  ) => {
    setError(null);
    setConfirmedResult(null);
    setUserConfirmed(false);
    setHasOcrRun(false);
    setRecognizing(true);
    setOcrProgress(5);
    setSourceType(srcType);

    if (typeof imageSource === 'string') {
      setPreviewUrl(imageSource);
    } else {
      const objectUrl = URL.createObjectURL(imageSource);
      setPreviewUrl(objectUrl);
    }

    const worker = await createWorker('eng', 1, {
      workerPath: '/ocr/worker.min.js',
      corePath: '/ocr',
      langPath: '/ocr',
      workerBlobURL: false,
      gzip: true,
      logger: (m) => {
        if (typeof m.progress === 'number') {
          setOcrProgress(Math.max(10, Math.round(m.progress * 100)));
        }
      }
    });

    try {
      const out = await worker.recognize(imageSource);
      const extracted = (out.data.text || '').trim();
      const confScore = Number.isFinite(out.data.confidence)
        ? Math.round(out.data.confidence * 10) / 10
        : 0;
      setRawText(extracted);
      setReviewedText(extracted);
      setConfidence(confScore);
      setHasOcrRun(true);
      setOcrProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.errorGeneric'));
    } finally {
      await worker.terminate();
      setRecognizing(false);
    }
  };

  const handleFileChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    srcType: 'UPLOAD' | 'CAMERA'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void runBrowserOcr(file, srcType);
    e.target.value = '';
  };

  const handleDemoPreset = (preset: OcrPresetSpec) => {
    const dataUrl = renderPresetDataUrl(preset);
    if (!dataUrl) return;
    void runBrowserOcr(dataUrl, 'DEMO_PRESET');
  };

  const handleConfirmLabelText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userConfirmed || reviewedText.trim().length < 2) return;
    setError(null);
    setSaving(true);
    try {
      const res = await api.confirmOcrScan({
        rawText: rawText || reviewedText,
        confirmedText: reviewedText.trim(),
        userConfirmed: true,
        confidence: confidence ?? undefined,
        sourceType
      });
      setConfirmedResult({
        confirmedText: res.scan.confirmedText,
        safetyNotice: res.safetyNotice,
        lowConfidence: res.scan.lowConfidence
      });
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setSaving(false);
    }
  };

  const isLowConfidence =
    hasOcrRun && ((confidence !== null && confidence < 75) || reviewedText.trim().length < 6);

  return (
    <section aria-labelledby="scan-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 id="scan-heading" className="text-3xl font-bold text-[#10231F] sm:text-4xl">
            {t('scan.title')}
          </h1>
          <p className="mt-2 text-base text-[#4B635E]">{t('scan.subtitle')}</p>
        </div>

        <Link
          to="/medicines"
          className="inline-flex min-h-[48px] items-center rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
        >
          {t('medicines.browseMedicinesBtn')}
        </Link>
      </div>

      {/* Mandatory Browser-Only & No-Dosage Safety Banner */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-sm text-[#10231F]"
      >
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#0B6B5D]" aria-hidden="true" />
        <p className="font-medium leading-relaxed">{t('scan.noDosageBanner')}</p>
      </div>

      {/* Step 1: Pick photo, camera, or Demo preset */}
      <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-5">
        <h2 className="text-xl font-bold text-[#10231F]">{t('scan.step1Title')}</h2>

        <div className="flex flex-wrap gap-3">
          <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl bg-[#0B6B5D] px-5 py-3 text-base font-semibold text-white hover:bg-[#09584C]">
            <Upload className="h-5 w-5" aria-hidden="true" />
            <span>{t('scan.uploadBtn')}</span>
            <input
              data-testid="ocr-file-input"
              type="file"
              accept="image/*"
              onChange={(e) => handleFileChange(e, 'UPLOAD')}
              className="sr-only"
            />
          </label>

          <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border border-[#0B6B5D] bg-white px-5 py-3 text-base font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]">
            <Camera className="h-5 w-5" aria-hidden="true" />
            <span>{t('scan.cameraBtn')}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => handleFileChange(e, 'CAMERA')}
              className="sr-only"
            />
          </label>
        </div>

        <div>
          <p className="text-sm font-semibold text-[#4B635E]">{t('scan.presetsLabel')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {DEMO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={recognizing}
                onClick={() => handleDemoPreset(preset)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE6E3] bg-[#F6FAF9] px-4 py-2 text-sm font-semibold text-[#10231F] hover:border-[#0B6B5D] disabled:opacity-50"
              >
                <ScanLine className="h-4 w-4 text-[#0B6B5D]" aria-hidden="true" />
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {recognizing && (
          <div role="status" className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 space-y-2">
            <p className="text-sm font-semibold text-[#0B6B5D]">
              {t('scan.runningLocalOcr', { progress: ocrProgress })}
            </p>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white">
              <div
                className="h-full bg-[#0B6B5D] transition-all"
                style={{ width: `${ocrProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm font-semibold">
          {error}
        </div>
      )}

      {/* Step 2: Review & Confirm Extracted Text BEFORE Saving */}
      {hasOcrRun && (
        <form
          onSubmit={handleConfirmLabelText}
          className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold text-[#10231F]">{t('scan.step2Title')}</h2>
            {confidence !== null && (
              <span
                data-testid="ocr-confidence-badge"
                className={`rounded-xl border px-3 py-1 text-sm font-semibold ${
                  isLowConfidence
                    ? 'border-[#E5C98B] bg-[#FDF0D5] text-[#10231F]'
                    : 'border-[#CBE0DC] bg-[#EAF3F1] text-[#0B6B5D]'
                }`}
              >
                {t('scan.confidenceLabel', { score: confidence })}
              </span>
            )}
          </div>

          {isLowConfidence && (
            <div
              role="alert"
              data-testid="ocr-low-confidence-warning"
              className="rounded-xl border border-[#E5C98B] bg-[#FDF0D5] p-4 text-sm font-semibold text-[#10231F]"
            >
              {t('scan.lowConfidenceWarn', { score: confidence ?? 0 })}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {previewUrl && (
              <div className="rounded-xl border border-[#DCE6E3] bg-[#F6FAF9] p-3">
                <p className="mb-2 text-xs font-semibold text-[#4B635E]">{t('scan.previewTitle')}</p>
                <img
                  src={previewUrl}
                  alt={t('scan.previewTitle')}
                  className="max-h-72 w-full rounded-lg object-contain bg-white"
                />
              </div>
            )}

            <div className="space-y-3">
              <label htmlFor="ocr-reviewed-text" className="block text-sm font-semibold text-[#10231F]">
                {t('scan.reviewTextLabel')}
              </label>
              <textarea
                id="ocr-reviewed-text"
                data-testid="ocr-reviewed-textarea"
                rows={6}
                required
                value={reviewedText}
                onChange={(e) => setReviewedText(e.target.value)}
                className="w-full rounded-xl border border-[#C6D8D4] p-3 text-base text-[#10231F]"
              />
              <p className="text-xs text-[#4B635E]">{t('scan.rawTextHint')}</p>
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-[#DCE6E3] bg-[#F6FAF9] p-4 text-sm font-medium text-[#10231F]">
            <input
              data-testid="ocr-confirm-checkbox"
              type="checkbox"
              checked={userConfirmed}
              onChange={(e) => setUserConfirmed(e.target.checked)}
              className="mt-1 h-5 w-5 accent-[#0B6B5D]"
            />
            <span>{t('scan.confirmCheckbox')}</span>
          </label>

          <button
            type="submit"
            disabled={!userConfirmed || reviewedText.trim().length < 2 || saving}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#0B6B5D] px-6 py-3 text-base font-semibold text-white hover:bg-[#09584C] disabled:opacity-50"
          >
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            {saving ? t('common.loading') : t('scan.confirmSearchBtn')}
          </button>
        </form>
      )}

      {/* Step 3: Confirmed Text Read-Out Only (No product matches, generic claims, or Add to cart) */}
      {confirmedResult && (
        <div
          data-testid="ocr-confirmed-result"
          className="rounded-2xl border border-[#CBE0DC] bg-white p-6 space-y-4"
        >
          <div
            role="status"
            className="rounded-xl border border-[#CBE0DC] bg-[#EAF3F1] p-4 text-base font-bold text-[#0B6B5D]"
          >
            {t('scan.confirmedBanner')}
          </div>

          <div>
            <h2 className="text-lg font-bold text-[#10231F]">{t('scan.resultsTitle')}</h2>
            <pre className="mt-2 whitespace-pre-wrap rounded-xl border border-[#DCE6E3] bg-[#F6FAF9] p-4 font-sans text-sm text-[#10231F]">
              {confirmedResult.confirmedText}
            </pre>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              to="/doctors"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-[#0B6B5D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#09584C]"
            >
              {t('home.ctaDoctor')}
            </Link>
            <Link
              to="/medicines"
              className="inline-flex min-h-[44px] items-center rounded-xl border border-[#0B6B5D] bg-white px-4 py-2 text-sm font-semibold text-[#0B6B5D] hover:bg-[#EAF3F1]"
            >
              {t('medicines.browseMedicinesBtn')}
            </Link>
          </div>
        </div>
      )}

      {/* Confirmed scan history */}
      {history.length > 0 && (
        <div className="rounded-2xl border border-[#DCE6E3] bg-white p-6 space-y-3">
          <h2 className="text-lg font-bold text-[#10231F]">{t('scan.historyTitle')}</h2>
          <div className="space-y-2">
            {history.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[#EDF3F1] bg-[#F6FAF9] p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#10231F]">{item.confirmed_text}</span>
                  <span className="text-xs text-[#4B635E]">
                    {item.source_type}
                    {item.confidence_score ? ` · ${item.confidence_score}%` : ''} ·{' '}
                    {new Date(item.confirmed_at).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
