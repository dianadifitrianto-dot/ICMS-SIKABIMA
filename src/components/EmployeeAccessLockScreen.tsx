import { UserX, RefreshCw, LogOut, Loader2, ShieldAlert, FileSpreadsheet } from 'lucide-react';
import { SikabimaLogo } from './SikabimaLogo';

export type EmployeeAccessReason =
  | 'checking'
  | 'not_registered'
  | 'inactive'
  | 'sync_error';

interface EmployeeAccessLockScreenProps {
  userName: string;
  userEmail: string;
  reason: EmployeeAccessReason;
  onRetry: () => void;
  onLogout: () => void;
}

export function EmployeeAccessLockScreen({
  userName,
  userEmail,
  reason,
  onRetry,
  onLogout,
}: EmployeeAccessLockScreenProps) {
  const isChecking = reason === 'checking';
  const isInactive = reason === 'inactive';
  const isSyncError = reason === 'sync_error';

  const title = isChecking
    ? 'Memeriksa Pendaftaran Karyawan...'
    : isInactive
      ? 'Akun Karyawan Nonaktif'
      : isSyncError
        ? 'Gagal Memverifikasi Data Karyawan'
        : 'Email Belum Terdaftar di Google Sheet';

  const description = isChecking
    ? `Memastikan email ${userEmail} sudah terdaftar aktif pada tab Karyawan di Google Sheet perusahaan.`
    : isInactive
      ? `Halo ${userName}, email Anda terdaftar dengan status Nonaktif pada data Karyawan di Google Sheet. Silakan hubungi Admin untuk mengaktifkan kembali akses.`
      : isSyncError
        ? 'Portal tidak dapat menghubungi Google Sheet untuk memverifikasi status pendaftaran Anda saat ini. Periksa koneksi internet lalu coba ulang.'
        : `Halo ${userName}, email Anda belum didaftarkan oleh Admin ke tab Karyawan di Google Sheet. Pendaftaran karyawan baru wajib dimasukkan ke Google Sheet terlebih dahulu agar dapat menggunakan portal ini.`;

  return (
    <div className="min-h-screen bg-[#050504] text-[#f5f3ee] flex items-center justify-center p-4 sm:p-6">
      <div className="sikabima-card w-full max-w-lg p-7 sm:p-9 text-center space-y-6">
        <div className="flex flex-col items-center">
          <SikabimaLogo size={72} />
          <div
            className={`mt-5 flex h-12 w-12 items-center justify-center rounded-2xl border ${
              isChecking
                ? 'border-gold-500/40 bg-gold-500/10 text-gold-400'
                : isSyncError
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
                  : 'border-red-500/40 bg-red-500/10 text-red-400'
            }`}
          >
            {isChecking ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : isSyncError ? (
              <ShieldAlert className="h-6 w-6" />
            ) : (
              <UserX className="h-6 w-6" />
            )}
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[#f5f3ee]">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#a39e93]">{description}</p>
        </div>

        <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 p-4 text-left text-xs space-y-1.5">
          <div className="flex items-center gap-2 text-gold-300 font-semibold">
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            <span>Akun Google yang Digunakan</span>
          </div>
          <p className="font-bold text-[#f5f3ee]">{userName}</p>
          <p className="font-mono text-[#a39e93] break-all">{userEmail}</p>
          {!isChecking && !isSyncError && (
            <p className="pt-1.5 text-[11px] leading-relaxed text-[#9c9689]">
              Minta Admin menambahkan email di atas ke menu <strong className="text-[#f5f3ee]">Karyawan</strong> (tab <strong className="text-gold-300">Karyawan</strong> pada Google Sheet) dengan status <strong className="text-emerald-300">Aktif</strong>, lalu klik <strong className="text-[#f5f3ee]">Periksa Ulang Data</strong>.
            </p>
          )}
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onRetry}
            disabled={isChecking}
            className="sikabima-gold-button flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isChecking ? 'animate-spin' : ''}`} />
            <span>{isChecking ? 'Memeriksa Google Sheet...' : 'Periksa Ulang Data'}</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-gold-500/25 bg-obsidian-850 px-4 py-2.5 text-sm font-semibold text-[#c9c3b6] transition-colors hover:border-red-500/45 hover:bg-red-500/10 hover:text-red-200 whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" />
            <span>Keluar Akun</span>
          </button>
        </div>
      </div>
    </div>
  );
}
