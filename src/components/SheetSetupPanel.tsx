import { useState } from 'react';
import {
  FileSpreadsheet,
  Link2,
  Plus,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Globe,
} from 'lucide-react';
import type { SheetConnection, SheetMetadata } from '../types/attendance';
import {
  createAttendanceSpreadsheet,
  ensureSheetHeaders,
  fetchSpreadsheetMetadata,
  UnauthorizedError,
} from '../services/sheets';
import { DEFAULT_APPS_SCRIPT_URL, isValidAppsScriptUrl } from '../services/appsScript';
import { requestSheetsAccessToken } from '../services/auth';
import { extractSpreadsheetId } from '../utils/format';

interface SheetSetupPanelProps {
  accessToken: string;
  onConnected: (connection: SheetConnection) => void;
  onUnauthorized: () => void;
  compact?: boolean;
}

export function SheetSetupPanel({
  accessToken,
  onConnected,
  onUnauthorized,
  compact = false,
}: SheetSetupPanelProps) {
  const [newTitle, setNewTitle] = useState('SIKABIMA - Portal Absensi');
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [webhookInput, setWebhookInput] = useState(DEFAULT_APPS_SCRIPT_URL);
  const [isCreating, setIsCreating] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [isLinking, setIsLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewMeta, setPreviewMeta] = useState<SheetMetadata | null>(null);
  const [selectedTab, setSelectedTab] = useState<string>('');

  const handleConnectWebhook = () => {
    setError(null);
    const trimmed = webhookInput.trim();
    if (!isValidAppsScriptUrl(trimmed)) {
      setError('Masukkan URL Web App Google Apps Script yang valid (https://script.google.com/macros/s/.../exec).');
      return;
    }
    onConnected({
      mode: 'apps_script',
      spreadsheetId: 'apps-script',
      spreadsheetTitle: 'SIKABIMA Google Sheet (Apps Script)',
      sheetName: 'Webhook /exec',
      sheetId: 0,
      webhookUrl: trimmed,
      connectedAt: new Date().toISOString(),
    });
  };

  const resolveSheetsToken = async (): Promise<string> => {
    if (accessToken) return accessToken;
    return requestSheetsAccessToken();
  };

  const handleCreateNew = async () => {
    setError(null);
    setIsCreating(true);
    try {
      const sheetsToken = await resolveSheetsToken();
      const connection = await createAttendanceSpreadsheet(
        sheetsToken,
        newTitle.trim() || 'SIKABIMA - Portal Absensi'
      );
      onConnected(connection);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setError(
        err instanceof Error ? err.message : 'Gagal membuat spreadsheet baru di Google Sheets.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleInspectExisting = async () => {
    setError(null);
    setPreviewMeta(null);
    const id = extractSpreadsheetId(sheetUrlInput);
    if (!id) {
      setError('Masukkan URL lengkap Google Sheets atau Spreadsheet ID yang valid.');
      return;
    }

    setIsChecking(true);
    try {
      const sheetsToken = await resolveSheetsToken();
      const meta = await fetchSpreadsheetMetadata(sheetsToken, id);
      if (!meta.sheets.length) {
        setError('Spreadsheet ini tidak memiliki tab/sheet yang terbaca.');
        return;
      }
      setPreviewMeta(meta);
      const absensiTab = meta.sheets.find((s) => s.title.toLowerCase() === 'absensi');
      setSelectedTab(absensiTab ? absensiTab.title : meta.sheets[0].title);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Tidak dapat mengakses spreadsheet tersebut. Pastikan akun Google Anda memiliki izin edit.'
      );
    } finally {
      setIsChecking(false);
    }
  };

  const handleConfirmExisting = async () => {
    if (!previewMeta || !selectedTab) return;
    const chosen = previewMeta.sheets.find((s) => s.title === selectedTab);
    if (!chosen) return;

    setIsLinking(true);
    setError(null);
    try {
      const sheetsToken = await resolveSheetsToken();
      await ensureSheetHeaders(sheetsToken, previewMeta.spreadsheetId, chosen.title);
      onConnected({
        spreadsheetId: previewMeta.spreadsheetId,
        spreadsheetTitle: previewMeta.title,
        sheetName: chosen.title,
        sheetId: chosen.sheetId,
        connectedAt: new Date().toISOString(),
      });
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : 'Gagal menyiapkan header tab Google Sheets.');
    } finally {
      setIsLinking(false);
    }
  };

  return (
    <div className={compact ? 'space-y-5' : 'mx-auto max-w-4xl space-y-6'}>
      {!compact && (
        <div className="sikabima-card p-6 sm:p-8">
          <div className="flex items-center gap-3 text-gold-400">
            <FileSpreadsheet className="h-6 w-6" />
            <h2 className="text-xl font-bold text-[#f5f3ee]">
              Hubungkan Google Sheets Absensi
            </h2>
          </div>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#a39e93]">
            Pilih untuk membuat spreadsheet absensi baru secara otomatis atau hubungkan
            Google Sheets yang sudah ada. Semua data masuk/keluar, lokasi GPS, dan
            metode verifikasi akan tersimpan langsung di Google Sheets Anda.
          </p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 p-3.5 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Apps Script Web App (/exec) option */}
      <div className="sikabima-card p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/40 bg-gold-500/10 text-gold-400">
            <Globe className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#f5f3ee]">
              Google Apps Script Web App (/exec)
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-[#a39e93]">
              Kirim absensi masuk/keluar langsung ke endpoint Google Apps Script yang sudah terpasang pada Google Sheet Anda.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            value={webhookInput}
            onChange={(e) => setWebhookInput(e.target.value)}
            placeholder="https://script.google.com/macros/s/.../exec"
            className="min-w-0 flex-1 rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleConnectWebhook}
            className="sikabima-gold-button inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs whitespace-nowrap shrink-0"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>Hubungkan Apps Script</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Auto create option */}
        <div className="sikabima-card p-6 flex flex-col justify-between">
          <div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-400">
              <Plus className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-base font-bold text-[#f5f3ee]">
              Buat Spreadsheet Baru
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#a39e93]">
              Sistem akan membuat file baru lengkap dengan tab <strong className="text-[#f5f3ee]">Absensi</strong> dan header kolom berwarna hitam-emas siap pakai.
            </p>

            <label className="mt-5 block text-xs font-medium text-[#c9c3b6]">
              Nama File Spreadsheet
            </label>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="SIKABIMA - Portal Absensi"
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 text-sm text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={handleCreateNew}
            disabled={isCreating || isLinking}
            className="sikabima-gold-button mt-5 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm whitespace-nowrap"
          >
            {isCreating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4 w-4" />
            )}
            <span>{isCreating ? 'Membuat Google Sheet...' : 'Buat & Hubungkan'}</span>
          </button>
        </div>

        {/* Connect existing option */}
        <div className="sikabima-card p-6 flex flex-col justify-between">
          <div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-400">
              <Link2 className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-base font-bold text-[#f5f3ee]">
              Hubungkan Sheet yang Ada
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#a39e93]">
              Tempel URL atau ID spreadsheet Google Sheets Anda. Nama tab akan dideteksi otomatis agar data tetap akurat.
            </p>

            <label className="mt-5 block text-xs font-medium text-[#c9c3b6]">
              URL atau Spreadsheet ID
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                type="text"
                value={sheetUrlInput}
                onChange={(e) => {
                  setSheetUrlInput(e.target.value);
                  setPreviewMeta(null);
                }}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="min-w-0 flex-1 rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 text-sm text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleInspectExisting}
                disabled={isChecking}
                className="rounded-lg border border-gold-500/40 bg-obsidian-850 px-3.5 py-2.5 text-sm font-semibold text-gold-300 transition-colors hover:border-gold-400 hover:bg-gold-500/10 whitespace-nowrap shrink-0"
              >
                {isChecking ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cek'}
              </button>
            </div>

            {previewMeta && (
              <div className="mt-4 space-y-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span className="truncate">{previewMeta.title}</span>
                </div>
                <label className="block text-xs text-[#c9c3b6]">
                  Pilih Tab / Sheet
                </label>
                <select
                  value={selectedTab}
                  onChange={(e) => setSelectedTab(e.target.value)}
                  className="w-full rounded-lg border border-gold-500/25 bg-obsidian-900 px-3 py-2 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                >
                  {previewMeta.sheets.map((s) => (
                    <option key={s.sheetId} value={s.title}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleConfirmExisting}
            disabled={!previewMeta || isLinking || isCreating}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-gold-500/45 bg-obsidian-850 px-4 py-2.5 text-sm font-semibold text-gold-300 transition-colors hover:border-gold-400 hover:bg-gold-500/10 disabled:opacity-45 whitespace-nowrap"
          >
            {isLinking ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            <span>{isLinking ? 'Menghubungkan...' : 'Gunakan Spreadsheet Ini'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
