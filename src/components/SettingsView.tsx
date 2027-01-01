import { useEffect, useState } from 'react';
import {
  Fingerprint,
  FileSpreadsheet,
  MapPin,
  ExternalLink,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Crosshair,
  Unlink,
  Save,
  ShieldCheck,
  Copy,
  Check,
  Code2,
  UserPlus,
  Shield,
} from 'lucide-react';
import { APPS_SCRIPT_CODE_SNIPPET } from '../services/appsScript';
import { DEFAULT_ADMIN_EMAIL } from '../services/storage';
import type {
  BiometricCredential,
  OfficeSettings,
  SheetConnection,
} from '../types/attendance';
import {
  checkBiometricSupport,
  formatWebAuthnError,
  getRegisteredCredentials,
  registerFingerprintForEmail,
  verifyFingerprintForEmail,
} from '../services/webauthn';
import { SheetSetupPanel } from './SheetSetupPanel';
import { formatShortDate } from '../utils/format';

interface SettingsViewProps {
  userName: string;
  userEmail: string;
  accessToken: string;
  connection: SheetConnection | null;
  officeSettings: OfficeSettings;
  isAdmin?: boolean;
  onSaveOfficeSettings: (next: OfficeSettings) => void;
  onConnectedSheet: (conn: SheetConnection) => void;
  onRequestDisconnectSheet: () => void;
  onRequestDeleteCredential: (cred: BiometricCredential) => void;
  onCredentialsChanged: () => void;
  onUnauthorized: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
  credentialsVersion: number;
}

export function SettingsView({
  userName,
  userEmail,
  accessToken,
  connection,
  officeSettings,
  isAdmin = true,
  onSaveOfficeSettings,
  onConnectedSheet,
  onRequestDisconnectSheet,
  onRequestDeleteCredential,
  onCredentialsChanged,
  onUnauthorized,
  onNotify,
  credentialsVersion,
}: SettingsViewProps) {
  const [credentials, setCredentials] = useState<BiometricCredential[]>([]);
  const [bioSupported, setBioSupported] = useState<boolean | null>(null);
  const [bioReason, setBioReason] = useState('');
  const [isRegisteringBio, setIsRegisteringBio] = useState(false);
  const [isTestingBio, setIsTestingBio] = useState(false);
  const [showSheetSwitcher, setShowSheetSwitcher] = useState(!connection);
  const [showGasCode, setShowGasCode] = useState(connection?.mode === 'apps_script');
  const [copiedCode, setCopiedCode] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminNote, setNewAdminNote] = useState('');
  const [showBulkAdmin, setShowBulkAdmin] = useState(false);
  const [bulkAdminText, setBulkAdminText] = useState('');
  const [adminSearch, setAdminSearch] = useState('');

  const handleAddAdminEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const email = newAdminEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      onNotify('error', 'Email tidak valid', 'Masukkan alamat email Google yang benar.');
      return;
    }
    if (officeSettings.adminEmails.includes(email)) {
      onNotify('info', 'Email sudah terdaftar sebagai Admin');
      return;
    }
    const nextNotes = { ...(officeSettings.adminNotes || {}) };
    if (newAdminNote.trim()) {
      nextNotes[email] = newAdminNote.trim();
    }
    const next = {
      ...officeSettings,
      adminEmails: [...officeSettings.adminEmails, email],
      adminNotes: nextNotes,
    };
    onSaveOfficeSettings(next);
    setNewAdminEmail('');
    setNewAdminNote('');
    onNotify('success', 'Admin ditambahkan', `${email} sekarang memiliki akses Admin.`);
  };

  const handleAddBulkAdmins = () => {
    const tokens = bulkAdminText
      .split(/[\n,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@'));
    if (tokens.length === 0) {
      onNotify('error', 'Tidak ada email valid', 'Pisahkan email dengan baris baru atau koma.');
      return;
    }
    const existing = new Set(officeSettings.adminEmails.map((e) => e.toLowerCase()));
    const added: string[] = [];
    for (const em of tokens) {
      if (!existing.has(em)) {
        existing.add(em);
        added.push(em);
      }
    }
    if (added.length === 0) {
      onNotify('info', 'Semua email tersebut sudah menjadi Admin');
      return;
    }
    onSaveOfficeSettings({
      ...officeSettings,
      adminEmails: Array.from(existing),
    });
    setBulkAdminText('');
    setShowBulkAdmin(false);
    onNotify('success', `${added.length} Admin ditambahkan`, 'Daftar admin sudah diperbarui.');
  };

  const handleRemoveAdminEmail = (email: string) => {
    if (email.toLowerCase() === DEFAULT_ADMIN_EMAIL.toLowerCase()) {
      onNotify('error', 'Tidak dapat dihapus', 'Email pemilik utama harus tetap menjadi Admin.');
      return;
    }
    const nextNotes = { ...(officeSettings.adminNotes || {}) };
    delete nextNotes[email];
    const next = {
      ...officeSettings,
      adminEmails: officeSettings.adminEmails.filter((e) => e !== email),
      adminNotes: nextNotes,
    };
    onSaveOfficeSettings(next);
    onNotify('info', 'Akses Admin dicabut', email);
  };

  const handleCopyGasCode = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE_SNIPPET);
      setCopiedCode(true);
      onNotify('success', 'Kode Apps Script disalin', 'Tempel di Code.gs lalu Deploy ulang sebagai Web App.');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      onNotify('error', 'Gagal menyalin kode');
    }
  };

  const [form, setForm] = useState<OfficeSettings>(officeSettings);
  const [locatingOffice, setLocatingOffice] = useState(false);

  useEffect(() => {
    setForm(officeSettings);
  }, [officeSettings]);

  useEffect(() => {
    setCredentials(getRegisteredCredentials());
  }, [credentialsVersion]);

  useEffect(() => {
    checkBiometricSupport().then((res) => {
      setBioSupported(res.supported);
      setBioReason(res.reason || '');
    });
  }, []);

  const currentCred = credentials.find(
    (c) => c.email.toLowerCase() === userEmail.toLowerCase()
  );

  const handleRegisterFingerprint = async () => {
    setIsRegisteringBio(true);
    try {
      const entry = await registerFingerprintForEmail(userEmail, userName);
      setCredentials(getRegisteredCredentials());
      onCredentialsChanged();
      onNotify(
        'success',
        'Sidik jari berhasil didaftarkan',
        `Terkoneksi ke ${entry.email} (${entry.deviceLabel}).`
      );
    } catch (err) {
      onNotify('error', 'Pendaftaran sidik jari gagal', formatWebAuthnError(err));
    } finally {
      setIsRegisteringBio(false);
    }
  };

  const handleTestFingerprint = async () => {
    setIsTestingBio(true);
    try {
      await verifyFingerprintForEmail(userEmail);
      onNotify(
        'success',
        'Verifikasi sidik jari berhasil',
        `Biometrik cocok dengan akun ${userEmail}.`
      );
    } catch (err) {
      onNotify('error', 'Verifikasi gagal', formatWebAuthnError(err));
    } finally {
      setIsTestingBio(false);
    }
  };

  const handleToggleRequireBio = (checked: boolean) => {
    const next = { ...form, requireFingerprint: checked };
    setForm(next);
    onSaveOfficeSettings(next);
    onNotify(
      'info',
      checked ? 'Wajib sidik jari diaktifkan' : 'Wajib sidik jari dinonaktifkan',
      checked
        ? 'Karyawan yang sudah mendaftarkan biometrik akan diminta verifikasi saat Absen IN/OUT.'
        : 'Absensi dapat dicatat dengan verifikasi email Google.'
    );
  };

  const handleUseCurrentGpsForOffice = () => {
    if (!navigator.geolocation) {
      onNotify('error', 'GPS tidak tersedia', 'Browser ini tidak mendukung geolocation.');
      return;
    }
    setLocatingOffice(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        }));
        setLocatingOffice(false);
        onNotify(
          'info',
          'Koordinat GPS berhasil diambil',
          'Tekan Simpan Pengaturan Kantor untuk menerapkan titik baru.'
        );
      },
      () => {
        setLocatingOffice(false);
        onNotify('error', 'Gagal mengambil GPS', 'Pastikan izin lokasi browser diaktifkan.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveOffice = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveOfficeSettings({
      ...form,
      radiusMeters: Math.max(20, Number(form.radiusMeters) || 250),
      lateToleranceMinutes: Math.max(0, Number(form.lateToleranceMinutes) || 0),
    });
    onNotify('success', 'Pengaturan kantor disimpan');
  };

  return (
    <div className="space-y-6">
      {/* Biometric / Fingerprint Section */}
      <section className="sikabima-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-400">
              <Fingerprint className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#f5f3ee]">
                Login Email & Sidik Jari (Biometrik)
              </h2>
              <p className="text-xs text-[#a39e93]">
                Hubungkan sensor sidik jari / Touch ID / Windows Hello perangkat ini ke email{' '}
                <strong className="text-[#f5f3ee]">{userEmail}</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {currentCred && (
              <button
                type="button"
                onClick={handleTestFingerprint}
                disabled={isTestingBio || bioSupported === false}
                className="inline-flex items-center gap-2 rounded-lg border border-gold-500/40 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-gold-300 transition-colors hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
              >
                {isTestingBio ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                <span>Uji Pindai</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRegisterFingerprint}
              disabled={isRegisteringBio || bioSupported === false}
              className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs whitespace-nowrap"
            >
              {isRegisteringBio ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Fingerprint className="h-3.5 w-3.5" />
              )}
              <span>
                {currentCred ? 'Perbarui Sidik Jari' : 'Daftarkan Sidik Jari'}
              </span>
            </button>
          </div>
        </div>

        {bioSupported === false && bioReason && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <span>{bioReason}</span>
          </div>
        )}

        {isAdmin && (
          <label className="flex items-center justify-between gap-4 rounded-xl border border-gold-500/20 bg-obsidian-950/70 p-4 cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-[#f5f3ee]">
                Wajibkan Sidik Jari Saat Absen IN / OUT
              </p>
              <p className="mt-0.5 text-xs text-[#a39e93]">
                Aktifkan verifikasi biometrik sebelum menyimpan baris absensi baru ke Google Sheets.
              </p>
            </div>
            <input
              type="checkbox"
              checked={form.requireFingerprint}
              onChange={(e) => handleToggleRequireBio(e.target.checked)}
              className="h-5 w-5 accent-[#f0b418] shrink-0"
            />
          </label>
        )}

        <div>
          <h3 className="text-xs font-semibold tracking-wide text-[#c9c3b6]">
            {isAdmin
              ? `Kredensial Sidik Jari Terdaftar di Perangkat Ini (${credentials.length})`
              : 'Status Sidik Jari Akun Saya'}
          </h3>
          <div className="mt-2.5 divide-y divide-gold-500/15 rounded-xl border border-gold-500/15 bg-obsidian-950/60">
            {(isAdmin
              ? credentials
              : credentials.filter((c) => c.email.toLowerCase() === userEmail.toLowerCase())
            ).length === 0 ? (
              <p className="p-4 text-xs text-[#9c9689]">
                {isAdmin
                  ? 'Belum ada email yang mendaftarkan sidik jari pada perangkat ini.'
                  : 'Sidik jari Anda belum terdaftar di perangkat ini. Klik "Daftarkan Sidik Jari" di atas.'}
              </p>
            ) : (
              (isAdmin
                ? credentials
                : credentials.filter((c) => c.email.toLowerCase() === userEmail.toLowerCase())
              ).map((cred) => (
                <div
                  key={cred.email}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#f5f3ee]">
                        {cred.displayName}{' '}
                        <span className="font-normal text-[#9c9689]">· {cred.email}</span>
                      </p>
                      <p className="text-[#9c9689]">
                        {cred.deviceLabel} · Didaftarkan {formatShortDate(cred.createdAt.slice(0, 10))}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRequestDeleteCredential(cred)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-obsidian-850 px-2.5 py-1.5 text-xs font-semibold text-red-300 transition-colors hover:border-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Admin-only sections vs Karyawan read-only shift summary */}
      {isAdmin ? (
        <>
          {/* Manage Admin Emails */}
          <section className="sikabima-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-400">
                  <Shield className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#f5f3ee]">
                    Akses Admin & Karyawan{' '}
                    <span className="font-mono text-sm text-gold-300 tabular-nums">
                      ({officeSettings.adminEmails.length} Admin)
                    </span>
                  </h2>
                  <p className="text-xs text-[#a39e93]">
                    Tambahkan sebanyak mungkin Admin (HRD, Supervisor, Danru, dll.) untuk mengelola 200+ karyawan. Email lain otomatis masuk ke <strong className="text-[#f5f3ee]">Versi Karyawan</strong>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkAdmin((v) => !v)}
                className="rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 whitespace-nowrap shrink-0"
              >
                {showBulkAdmin ? 'Tutup Input Massal' : 'Tambah Banyak Sekaligus'}
              </button>
            </div>

            {showBulkAdmin ? (
              <div className="space-y-2.5 rounded-xl border border-gold-500/25 bg-obsidian-950/70 p-4">
                <label className="block text-xs font-medium text-[#c9c3b6]">
                  Tempel banyak email Admin (pisahkan dengan baris baru atau koma)
                </label>
                <textarea
                  rows={4}
                  value={bulkAdminText}
                  onChange={(e) => setBulkAdminText(e.target.value)}
                  placeholder={`hrd@sikabima.co.id\ndanru.pagi@gmail.com\nsupervisor.marunda@gmail.com`}
                  className="w-full rounded-lg border border-gold-500/25 bg-obsidian-900 p-3 font-mono text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleAddBulkAdmins}
                    className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs whitespace-nowrap"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Simpan Semua Email Admin</span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAddAdminEmail} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <input
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="Email Admin baru (contoh: hrd@sikabima.co.id)"
                  className="md:col-span-5 min-w-0 rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 text-sm text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                />
                <input
                  type="text"
                  value={newAdminNote}
                  onChange={(e) => setNewAdminNote(e.target.value)}
                  placeholder="Jabatan / Shift (opsional: HRD, Danru Shift A)"
                  className="md:col-span-4 min-w-0 rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 text-sm text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="sikabima-gold-button md:col-span-3 inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Tambah Admin</span>
                </button>
              </form>
            )}

            {officeSettings.adminEmails.length > 4 && (
              <input
                type="text"
                value={adminSearch}
                onChange={(e) => setAdminSearch(e.target.value)}
                placeholder="Cari email atau jabatan admin..."
                className="w-full rounded-lg border border-gold-500/20 bg-obsidian-950 px-3.5 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
              />
            )}

            <div className="max-h-72 overflow-y-auto divide-y divide-gold-500/15 rounded-xl border border-gold-500/15 bg-obsidian-950/60">
              {officeSettings.adminEmails
                .filter((email) => {
                  const q = adminSearch.trim().toLowerCase();
                  if (!q) return true;
                  const note = (officeSettings.adminNotes?.[email] || '').toLowerCase();
                  return email.toLowerCase().includes(q) || note.includes(q);
                })
                .map((email) => (
                  <div
                    key={email}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#f5f3ee]">{email}</p>
                      <p className="text-[#9c9689]">
                        {email.toLowerCase() === DEFAULT_ADMIN_EMAIL.toLowerCase()
                          ? 'Pemilik Utama (Admin)'
                          : officeSettings.adminNotes?.[email] || 'Admin'}
                      </p>
                    </div>
                    {email.toLowerCase() !== DEFAULT_ADMIN_EMAIL.toLowerCase() && (
                      <button
                        type="button"
                        onClick={() => handleRemoveAdminEmail(email)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/25 bg-obsidian-850 px-2.5 py-1.5 text-xs font-semibold text-red-300 hover:border-red-400 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Cabut</span>
                      </button>
                    )}
                  </div>
                ))}
            </div>

            {connection?.mode === 'apps_script' && (
              <p className="text-xs leading-relaxed text-[#a39e93]">
                Seluruh tab di Google Sheet kini berbentuk <strong className="text-[#f5f3ee]">tabel kolom biasa</strong> yang bisa diinput/edit langsung: <strong className="text-[#f5f3ee]">Absensi</strong>, <strong className="text-[#f5f3ee]">Karyawan</strong>, <strong className="text-[#f5f3ee]">Cuti</strong>, <strong className="text-[#f5f3ee]">SlipGaji</strong>, <strong className="text-[#f5f3ee]">Pengaturan</strong>, <strong className="text-[#f5f3ee]">Admin</strong>, <strong className="text-[#f5f3ee]">Shift</strong>, &amp; <strong className="text-[#f5f3ee]">GeoTag</strong>. Perbarui <code className="text-gold-300">Code.gs</code> Anda dengan contoh terbaru di bawah lalu Deploy versi baru.
              </p>
            )}
          </section>

          {/* Google Sheets Connection Section */}
          <section className="sikabima-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-400">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#f5f3ee]">
                Koneksi Google Sheets
              </h2>
              <p className="text-xs text-[#a39e93]">
                {connection
                  ? `Terhubung ke "${connection.spreadsheetTitle}" (Tab: ${connection.sheetName})`
                  : 'Belum ada spreadsheet yang terhubung.'}
              </p>
            </div>
          </div>

          {connection && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={
                  connection.mode === 'apps_script' && connection.webhookUrl
                    ? connection.webhookUrl
                    : `https://docs.google.com/spreadsheets/d/${connection.spreadsheetId}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{connection.mode === 'apps_script' ? 'Buka Endpoint' : 'Buka File'}</span>
              </a>
              <button
                type="button"
                onClick={() => setShowSheetSwitcher((v) => !v)}
                className="rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-[#e5e1d8] hover:border-gold-400 whitespace-nowrap"
              >
                {showSheetSwitcher ? 'Tutup Form Ganti' : 'Ganti Sheet'}
              </button>
              <button
                type="button"
                onClick={onRequestDisconnectSheet}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-red-300 hover:border-red-400 whitespace-nowrap"
              >
                <Unlink className="h-3.5 w-3.5" />
                <span>Putuskan</span>
              </button>
            </div>
          )}
        </div>

        {connection?.mode === 'apps_script' && connection.webhookUrl && (
          <div className="space-y-3 rounded-xl border border-gold-500/20 bg-obsidian-950/70 p-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-gold-300">
                  Endpoint Apps Script Aktif
                </p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-[#c9c3b6]">
                  {connection.webhookUrl}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGasCode((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/30 bg-obsidian-850 px-3 py-1.5 text-xs font-semibold text-gold-300 hover:border-gold-400 whitespace-nowrap shrink-0"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{showGasCode ? 'Sembunyikan Code.gs' : 'Lihat Contoh Code.gs'}</span>
              </button>
            </div>

            {showGasCode && (
              <div className="space-y-2 border-t border-gold-500/15 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-[#a39e93]">
                    Salin kode terbaru agar 8 tab (<code className="text-gold-300">Absensi</code>, <code className="text-gold-300">Karyawan</code>, <code className="text-gold-300">Cuti</code>, <code className="text-gold-300">SlipGaji</code>, <code className="text-gold-300">Pengaturan</code>, <code className="text-gold-300">Admin</code>, <code className="text-gold-300">Shift</code>, <code className="text-gold-300">GeoTag</code>) tampil sebagai tabel rapi:
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyGasCode}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-900 px-2.5 py-1.5 text-xs font-semibold text-gold-300 hover:border-gold-400 whitespace-nowrap shrink-0"
                  >
                    {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedCode ? 'Disalin' : 'Salin Kode'}</span>
                  </button>
                </div>
                <pre className="max-h-72 overflow-auto rounded-lg border border-gold-500/20 bg-[#050504] p-3 font-mono text-[11px] leading-relaxed text-[#e5e1d8]">
                  {APPS_SCRIPT_CODE_SNIPPET}
                </pre>
              </div>
            )}
          </div>
        )}

        {(showSheetSwitcher || !connection) && (
          <div className="border-t border-gold-500/15 pt-5">
            <SheetSetupPanel
              accessToken={accessToken}
              compact
              onUnauthorized={onUnauthorized}
              onConnected={(conn) => {
                onConnectedSheet(conn);
                setShowSheetSwitcher(false);
              }}
            />
          </div>
        )}
      </section>

      {/* Office Location & Shift Settings */}
      <form onSubmit={handleSaveOffice} className="sikabima-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-400">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#f5f3ee]">
                Lokasi Kantor & Jam Kerja
              </h2>
              <p className="text-xs text-[#a39e93]">
                Digunakan untuk menghitung radius geofence peta dan status tepat waktu / terlambat.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleUseCurrentGpsForOffice}
            disabled={locatingOffice}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {locatingOffice ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Crosshair className="h-3.5 w-3.5" />
            )}
            <span>Gunakan GPS Saya</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="md:col-span-2 lg:col-span-1">
            <label className="block text-xs font-medium text-[#c9c3b6]">
              Nama Lokasi / Kantor
            </label>
            <input
              type="text"
              value={form.officeName}
              onChange={(e) => setForm({ ...form, officeName: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#c9c3b6]">
              Latitude Kantor
            </label>
            <input
              type="number"
              step="0.000001"
              value={form.latitude}
              onChange={(e) =>
                setForm({ ...form, latitude: parseFloat(e.target.value) || 0 })
              }
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#c9c3b6]">
              Longitude Kantor
            </label>
            <input
              type="number"
              step="0.000001"
              value={form.longitude}
              onChange={(e) =>
                setForm({ ...form, longitude: parseFloat(e.target.value) || 0 })
              }
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#c9c3b6]">
              Radius Geofence (Meter)
            </label>
            <input
              type="number"
              min={20}
              value={form.radiusMeters}
              onChange={(e) =>
                setForm({ ...form, radiusMeters: parseInt(e.target.value, 10) || 250 })
              }
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#c9c3b6]">
              Jam Masuk (Shift Start)
            </label>
            <input
              type="time"
              value={form.shiftStart}
              onChange={(e) => setForm({ ...form, shiftStart: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#c9c3b6]">
              Toleransi Terlambat (Menit)
            </label>
            <input
              type="number"
              min={0}
              value={form.lateToleranceMinutes}
              onChange={(e) =>
                setForm({
                  ...form,
                  lateToleranceMinutes: parseInt(e.target.value, 10) || 0,
                })
              }
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#c9c3b6]">
              Jam Pulang (Shift End)
            </label>
            <input
              type="time"
              value={form.shiftEnd}
              onChange={(e) => setForm({ ...form, shiftEnd: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end border-t border-gold-500/15 pt-4">
          <button
            type="submit"
            className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm whitespace-nowrap"
          >
            <Save className="h-4 w-4" />
            <span>Simpan Pengaturan</span>
          </button>
        </div>
      </form>
        </>
      ) : (
        <section className="sikabima-card p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-400">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#f5f3ee]">
                Informasi Shift & Area Kantor
              </h2>
              <p className="text-xs text-[#a39e93]">
                Pengaturan jam kerja dan radius geofence dikelola oleh Admin.
              </p>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 p-3.5">
              <dt className="text-[#9c9689]">Lokasi Kantor</dt>
              <dd className="mt-1 font-semibold text-[#f5f3ee]">{officeSettings.officeName}</dd>
            </div>
            <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 p-3.5">
              <dt className="text-[#9c9689]">Jam Masuk</dt>
              <dd className="mt-1 font-mono font-semibold text-gold-300 tabular-nums">
                {officeSettings.shiftStart} (+{officeSettings.lateToleranceMinutes} mnt)
              </dd>
            </div>
            <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 p-3.5">
              <dt className="text-[#9c9689]">Jam Pulang</dt>
              <dd className="mt-1 font-mono font-semibold text-[#f5f3ee] tabular-nums">
                {officeSettings.shiftEnd}
              </dd>
            </div>
            <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 p-3.5">
              <dt className="text-[#9c9689]">Radius Geofence</dt>
              <dd className="mt-1 font-mono font-semibold text-[#f5f3ee] tabular-nums">
                {officeSettings.radiusMeters} meter
              </dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
