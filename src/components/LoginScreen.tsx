import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
  FileSpreadsheet,
  MapPin,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { HeroGeometricPattern, SikabimaLogo } from './SikabimaLogo';
import type { BiometricCredential } from '../types/attendance';
import {
  checkBiometricSupport,
  formatWebAuthnError,
  getRegisteredCredentials,
  verifyFingerprintForEmail,
} from '../services/webauthn';

interface LoginScreenProps {
  onGoogleSignIn: (loginHint?: string) => Promise<void>;
  isSigningIn: boolean;
  notice: string | null;
}

export function LoginScreen({
  onGoogleSignIn,
  isSigningIn,
  notice,
}: LoginScreenProps) {
  const [registered, setRegistered] = useState<BiometricCredential[]>([]);
  const [selectedEmail, setSelectedEmail] = useState('');
  const [bioSupported, setBioSupported] = useState<boolean | null>(null);
  const [bioReason, setBioReason] = useState<string>('');
  const [isScanning, setIsScanning] = useState(false);
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [bioError, setBioError] = useState<string | null>(null);

  useEffect(() => {
    const creds = getRegisteredCredentials();
    setRegistered(creds);
    if (creds.length > 0) {
      setSelectedEmail(creds[0].email);
    }

    checkBiometricSupport().then((res) => {
      setBioSupported(res.supported);
      setBioReason(res.reason || '');
    });
  }, []);

  const handleFingerprintLogin = async () => {
    const targetEmail = selectedEmail.trim().toLowerCase();
    if (!targetEmail) {
      setBioError('Pilih atau masukkan email yang sudah terdaftar sidik jari.');
      return;
    }

    setBioError(null);
    setVerifiedEmail(null);
    setIsScanning(true);
    try {
      const cred = await verifyFingerprintForEmail(targetEmail);
      setVerifiedEmail(cred.email);
    } catch (err) {
      setBioError(formatWebAuthnError(err));
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050504] text-[#f5f3ee] flex items-center justify-center p-4 sm:p-6 lg:p-10">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left brand showcase */}
        <section className="sikabima-hero-surface relative overflow-hidden lg:col-span-7 p-7 sm:p-10 flex flex-col justify-between">
          <HeroGeometricPattern />
          <div className="relative z-10">
            <div className="flex items-center gap-4">
              <SikabimaLogo size={76} />
              <div>
                <p className="text-xs font-semibold tracking-[0.2em] text-gold-400">
                  PT SIGAP KARYA BINTANG MARUNDA
                </p>
                <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#f5f3ee] [text-wrap:balance]">
                  Portal Absensi SIKABIMA
                </h1>
              </div>
            </div>

            <p className="mt-6 max-w-xl text-sm sm:text-base leading-relaxed text-[#c9c3b6]">
              Hubungkan akun email Google Anda untuk mencatat kehadiran masuk dan keluar
              langsung ke Google Sheets perusahaan, memantau rekap absensi secara
              real-time, serta memverifikasi lokasi dan sidik jari perangkat.
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-gold-500/20 pt-6">
              <div>
                <div className="flex items-center gap-2 text-gold-400">
                  <FileSpreadsheet className="h-4 w-4 shrink-0" />
                  <span className="text-sm font-semibold text-[#f5f3ee]">
                    Google Sheets
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#a39e93]">
                  Otomatis mencatat baris IN/OUT dan membaca rekap langsung dari spreadsheet Anda.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-gold-400">
                  <Fingerprint className="h-4 w-4 shrink-0" />
                  <span className="text-sm font-semibold text-[#f5f3ee]">
                    Email & Sidik Jari
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#a39e93]">
                  Autentikasi biometrik perangkat (Touch ID, Windows Hello, Android) terhubung ke masing-masing email.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-gold-400">
                  <MapPin className="h-4 w-4 shrink-0" />
                  <span className="text-sm font-semibold text-[#f5f3ee]">
                    Peta Geofence
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#a39e93]">
                  Pantau koordinat GPS dan radius area kantor untuk setiap transaksi absen.
                </p>
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-8 flex items-center gap-2 text-xs text-[#9c9689]">
            <ShieldCheck className="h-4 w-4 text-gold-500 shrink-0" />
            <span>
              Token akses Google disimpan sementara di memori sesi dan tidak disimpan di penyimpanan perangkat.
            </span>
          </div>
        </section>

        {/* Right authentication panel */}
        <section className="sikabima-card lg:col-span-5 p-7 sm:p-8 flex flex-col justify-between">
          <div>
            <h2 className="text-xl font-bold text-[#f5f3ee]">Masuk ke Portal</h2>
            <p className="mt-1.5 text-sm text-[#a39e93]">
              Gunakan akun Google resmi Anda. Sistem otomatis memisahkan tampilan{' '}
              <strong className="text-gold-300">Admin</strong> dan{' '}
              <strong className="text-[#f5f3ee]">Karyawan</strong> (Karyawan wajib berada dalam radius lokasi kerja).
            </p>

            {notice && (
              <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 p-3.5 text-xs leading-relaxed text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            <div className="mt-6">
              <button
                type="button"
                className="gsi-material-button"
                onClick={() => onGoogleSignIn()}
                disabled={isSigningIn}
              >
                <div className="gsi-material-button-content-wrapper">
                  {isSigningIn ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[#444]" />
                  ) : (
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        className="block h-full w-full"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                    </div>
                  )}
                  <span className="whitespace-nowrap">
                    {isSigningIn ? 'Menghubungkan akun...' : 'Masuk dengan Google'}
                  </span>
                </div>
              </button>
              <p className="mt-2.5 text-center text-xs leading-relaxed text-[#9c9689]">
                Hanya email Admin atau karyawan yang sudah terdaftar aktif di tab <strong className="text-gold-300">Karyawan</strong> Google Sheet yang dapat masuk ke portal.
              </p>
            </div>

            {/* Divider */}
            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-gold-500/20" />
              <span className="text-xs font-medium text-[#9c9689]">atau</span>
              <div className="h-px flex-1 bg-gold-500/20" />
            </div>

            {/* Fingerprint login panel */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="biometric-email-select"
                  className="text-sm font-semibold text-[#f5f3ee] flex items-center gap-2"
                >
                  <Fingerprint className="h-4 w-4 text-gold-400" />
                  Verifikasi Sidik Jari
                </label>
                {registered.length > 0 && (
                  <span className="text-xs text-[#a39e93] tabular-nums">
                    {registered.length} terdaftar
                  </span>
                )}
              </div>

              {registered.length > 0 ? (
                <>
                  <select
                    id="biometric-email-select"
                    value={selectedEmail}
                    onChange={(e) => {
                      setSelectedEmail(e.target.value);
                      setBioError(null);
                      setVerifiedEmail(null);
                    }}
                    className="w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  >
                    {registered.map((item) => (
                      <option key={item.email} value={item.email}>
                        {item.displayName} — {item.email}
                      </option>
                    ))}
                  </select>

                  {verifiedEmail ? (
                    <div className="space-y-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>Sidik jari terverifikasi untuk {verifiedEmail}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onGoogleSignIn(verifiedEmail)}
                        disabled={isSigningIn}
                        className="sikabima-gold-button flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm whitespace-nowrap"
                      >
                        <span>Lanjutkan ke Google Sheets</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleFingerprintLogin}
                      disabled={isScanning || bioSupported === false}
                      className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-gold-500/45 bg-obsidian-850 px-4 py-3 text-sm font-semibold text-gold-300 transition-colors hover:border-gold-400 hover:bg-gold-500/10 disabled:opacity-50"
                    >
                      {isScanning ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Fingerprint className="h-4 w-4" />
                      )}
                      <span>
                        {isScanning ? 'Memindai sidik jari...' : 'Pindai Sidik Jari Sekarang'}
                      </span>
                    </button>
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-gold-500/20 bg-obsidian-850/70 p-3.5 text-xs leading-relaxed text-[#a39e93]">
                  Belum ada sidik jari terdaftar di perangkat ini. Masuk terlebih dahulu
                  menggunakan <strong className="text-[#f5f3ee]">Google</strong>, lalu
                  daftarkan sidik jari Anda pada menu <strong className="text-gold-400">Pengaturan</strong>.
                </div>
              )}

              {bioSupported === false && bioReason && (
                <p className="text-xs leading-relaxed text-amber-300/90">{bioReason}</p>
              )}

              {bioError && (
                <p className="text-xs leading-relaxed text-red-300">{bioError}</p>
              )}
            </div>
          </div>

          <p className="mt-6 border-t border-gold-500/15 pt-4 text-center text-xs text-[#8f8a7f]">
            © {new Date().getFullYear()} PT Sigap Karya Bintang Marunda
          </p>
        </section>
      </div>
    </div>
  );
}
