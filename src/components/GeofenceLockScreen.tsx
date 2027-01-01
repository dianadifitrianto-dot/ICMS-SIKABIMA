import {
  MapPinOff,
  RefreshCw,
  LogOut,
  Loader2,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';
import { SikabimaLogo } from './SikabimaLogo';
import type { OfficeSettings } from '../types/attendance';
import { formatDistance } from '../utils/format';

interface GeofenceLockScreenProps {
  userName: string;
  userEmail: string;
  officeSettings: OfficeSettings;
  checking: boolean;
  distanceMeters: number | null;
  errorMessage: string | null;
  onRetryLocation: () => void;
  onLogout: () => void;
}

export function GeofenceLockScreen({
  userName,
  userEmail,
  officeSettings,
  checking,
  distanceMeters,
  errorMessage,
  onRetryLocation,
  onLogout,
}: GeofenceLockScreenProps) {
  const exceedsRadius =
    distanceMeters !== null && distanceMeters > officeSettings.radiusMeters;

  return (
    <div className="min-h-screen bg-[#050504] text-[#f5f3ee] flex items-center justify-center p-4 sm:p-6">
      <div className="sikabima-card w-full max-w-lg p-7 sm:p-9 text-center space-y-6">
        <div className="flex flex-col items-center">
          <SikabimaLogo size={72} />
          <div className="mt-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/40 bg-red-500/10 text-red-400">
            {checking ? (
              <Loader2 className="h-6 w-6 animate-spin text-gold-400" />
            ) : exceedsRadius ? (
              <MapPinOff className="h-6 w-6" />
            ) : (
              <ShieldAlert className="h-6 w-6 text-amber-400" />
            )}
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[#f5f3ee]">
            {checking
              ? 'Memverifikasi Lokasi Kerja...'
              : exceedsRadius
                ? 'Akses Ditolak — Di Luar Radius'
                : 'Lokasi GPS Diperlukan'}
          </h1>
          <p className="mt-1.5 text-sm text-[#a39e93]">
            {checking
              ? `Memeriksa jarak GPS Anda ke ${officeSettings.officeName} (batas maksimal ${officeSettings.radiusMeters} m).`
              : exceedsRadius
                ? `Halo ${userName}, posisi Anda melebihi batas radius ${officeSettings.radiusMeters} meter dari lokasi kerja sehingga tidak dapat login ke Portal Karyawan.`
                : errorMessage ||
                  `Akun karyawan wajib mengaktifkan izin lokasi GPS untuk memastikan Anda berada dalam radius ${officeSettings.radiusMeters} meter dari tempat kerja.`}
          </p>
        </div>

        {!checking && (
          <div className="grid grid-cols-2 gap-3 text-left">
            <div className="rounded-xl border border-gold-500/20 bg-obsidian-950 p-3.5">
              <span className="text-xs text-[#9c9689]">Jarak Anda</span>
              <p
                className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                  exceedsRadius ? 'text-red-400' : 'text-amber-300'
                }`}
              >
                {distanceMeters !== null ? formatDistance(distanceMeters) : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-gold-500/20 bg-obsidian-950 p-3.5">
              <span className="text-xs text-[#9c9689]">Batas Maksimal</span>
              <p className="mt-1 font-mono text-lg font-bold text-gold-300 tabular-nums">
                {officeSettings.radiusMeters} m
              </p>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-gold-500/15 bg-obsidian-950/70 p-3.5 text-xs text-[#c9c3b6] space-y-1">
          <p className="font-semibold text-[#f5f3ee]">{officeSettings.officeName}</p>
          <p className="font-mono text-[11px] text-[#9c9689] tabular-nums">
            {officeSettings.latitude.toFixed(6)}, {officeSettings.longitude.toFixed(6)}
          </p>
          <a
            href={`https://www.google.com/maps?q=${officeSettings.latitude},${officeSettings.longitude}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 pt-1 font-semibold text-gold-400 hover:text-gold-300"
          >
            <span>Lihat Lokasi Kantor di Google Maps</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onRetryLocation}
            disabled={checking}
            className="sikabima-gold-button flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm whitespace-nowrap"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Memeriksa GPS...' : 'Periksa Ulang Lokasi GPS'}</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-gold-500/25 bg-obsidian-850 px-4 py-2.5 text-sm font-semibold text-[#c9c3b6] transition-colors hover:border-red-500/45 hover:bg-red-500/10 hover:text-red-200 whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" />
            <span>Keluar ({userEmail})</span>
          </button>
        </div>
      </div>
    </div>
  );
}
