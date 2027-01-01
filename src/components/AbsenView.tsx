import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Fingerprint,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ShieldCheck,
  Navigation,
  Lock,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceType,
  EmployeeProfile,
  GeoSnapshot,
  NavView,
  OfficeSettings,
  VerificationMethod,
} from '../types/attendance';
import {
  calculateDurationLabel,
  evaluateAttendanceStatus,
  findNearestGeoTarget,
  formatDistance,
  formatIndonesianDate,
  getLocalDateString,
  getLocalTimeString,
  resolveEmployeeGeoTargets,
  resolveEmployeeSchedule,
} from '../utils/format';
import {
  checkBiometricSupport,
  formatWebAuthnError,
  verifyFingerprintForEmail,
} from '../services/webauthn';

interface AbsenViewProps {
  userName: string;
  userEmail: string;
  records: AttendanceRecord[];
  employees?: EmployeeProfile[];
  officeSettings: OfficeSettings;
  hasFingerprint: boolean;
  isAdmin?: boolean;
  onSubmitAttendance: (record: Omit<AttendanceRecord, 'rowNumber'>) => Promise<void>;
  onNavigate: (view: NavView) => void;
}

export function AbsenView({
  userName,
  userEmail,
  records,
  employees = [],
  officeSettings,
  hasFingerprint,
  isAdmin = true,
  onSubmitAttendance,
  onNavigate,
}: AbsenViewProps) {
  const employeeProfile = useMemo(
    () =>
      employees.find((e) => e.email.trim().toLowerCase() === userEmail.trim().toLowerCase()) ||
      null,
    [employees, userEmail]
  );
  const resolvedName = employeeProfile?.nama || userName;
  const activeSchedule = useMemo(
    () => resolveEmployeeSchedule(userEmail, employees, officeSettings),
    [userEmail, employees, officeSettings]
  );
  const allowedGeoTargets = useMemo(
    () => resolveEmployeeGeoTargets(userEmail, employees, officeSettings),
    [userEmail, employees, officeSettings]
  );
  const [now, setNow] = useState<Date>(() => new Date());
  const [geo, setGeo] = useState<GeoSnapshot | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState<AttendanceType | null>(null);
  const [useFingerprintCheck, setUseFingerprintCheck] = useState<boolean>(
    officeSettings.requireFingerprint && hasFingerprint
  );
  const [bioSupported, setBioSupported] = useState<boolean>(false);
  const [verifiedViaBio, setVerifiedViaBio] = useState(false);
  const [bioMessage, setBioMessage] = useState<string | null>(null);
  const [bioError, setBioError] = useState<string | null>(null);
  const [isScanningBio, setIsScanningBio] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setUseFingerprintCheck(officeSettings.requireFingerprint || hasFingerprint);
  }, [officeSettings.requireFingerprint, hasFingerprint]);

  useEffect(() => {
    checkBiometricSupport().then((res) => setBioSupported(res.supported));
  }, []);

  const captureLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoError('Browser ini tidak mendukung fitur lokasi GPS.');
      return;
    }

    setGeoLoading(true);
    setGeoError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        const nearest = findNearestGeoTarget(latitude, longitude, allowedGeoTargets);
        setGeo({
          latitude,
          longitude,
          accuracy,
          distanceMeters: nearest.distanceMeters,
          insideGeofence: nearest.inside,
          label: nearest.inside
            ? `Area ${nearest.target.name}`
            : `Di luar radius ${nearest.target.name} (${formatDistance(nearest.distanceMeters)})`,
          capturedAt: getLocalTimeString(new Date()),
        });
        setGeoLoading(false);
      },
      (err) => {
        setGeoLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(
            'Izin lokasi GPS ditolak. Aktifkan izin lokasi di browser agar titik koordinat absensi tercatat akurat.'
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoError('Sinyal lokasi GPS tidak tersedia saat ini.');
        } else {
          setGeoError('Waktu pencarian sinyal lokasi habis. Silakan coba muat ulang GPS.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 15000,
      }
    );
  }, [allowedGeoTargets]);

  useEffect(() => {
    captureLocation();
  }, [captureLocation]);

  const today = getLocalDateString(now);

  const todayPersonal = useMemo(() => {
    const emailLower = userEmail.trim().toLowerCase();
    const mine = records.filter(
      (r) =>
        r.tanggal.trim() === today &&
        r.email.trim().toLowerCase() === emailLower
    );
    const inRec = [...mine].reverse().find((r) => r.tipe === 'IN');
    const outRec = mine.find((r) => r.tipe === 'OUT');
    return { inRec, outRec, allToday: mine };
  }, [records, today, userEmail]);

  const alreadyClockedIn = Boolean(todayPersonal.inRec);
  const alreadyClockedOut = Boolean(todayPersonal.outRec);

  const handleScanFingerprint = async (): Promise<boolean> => {
    setBioError(null);
    setBioMessage(null);
    setIsScanningBio(true);
    try {
      await verifyFingerprintForEmail(userEmail);
      setVerifiedViaBio(true);
      setBioMessage('Sidik jari terverifikasi dan cocok dengan email aktif Anda.');
      return true;
    } catch (err) {
      setBioError(formatWebAuthnError(err));
      return false;
    } finally {
      setIsScanningBio(false);
    }
  };

  const isKaryawanBlockedByRadius = !isAdmin && (!geo || !geo.insideGeofence);

  const handleClock = async (type: AttendanceType) => {
    if (isSubmitting !== null) return;
    if (type === 'IN' && todayPersonal.inRec) {
      setBioError(
        `Absen Masuk (IN) hari ini sudah tercatat pukul ${todayPersonal.inRec.waktu}. Tombol dikunci agar tidak terjadi data ganda di Google Sheet.`
      );
      return;
    }
    if (type === 'OUT' && todayPersonal.outRec) {
      setBioError(
        `Absen Keluar (OUT) hari ini sudah tercatat pukul ${todayPersonal.outRec.waktu}. Tombol dikunci agar tidak terjadi data ganda di Google Sheet.`
      );
      return;
    }
    if (isKaryawanBlockedByRadius) {
      setBioError(
        `Absensi hanya dapat dilakukan di dalam radius ${officeSettings.radiusMeters} m dari ${officeSettings.officeName}.`
      );
      return;
    }
    setBioError(null);

    let verificationMethod: VerificationMethod = 'Email Google';
    const mustVerifyBio = officeSettings.requireFingerprint && hasFingerprint;

    if (verifiedViaBio) {
      verificationMethod = 'Email + Sidik Jari';
    } else if ((mustVerifyBio || (useFingerprintCheck && hasFingerprint)) && bioSupported) {
      const ok = await handleScanFingerprint();
      if (!ok) {
        if (mustVerifyBio) return;
      } else {
        verificationMethod = 'Email + Sidik Jari';
      }
    } else if (mustVerifyBio && !bioSupported) {
      setBioError(
        'Pengaturan mewajibkan sidik jari, tetapi perangkat ini tidak mendukung sensor biometrik.'
      );
      return;
    }

    const stamp = new Date();
    const status = evaluateAttendanceStatus(type, stamp, activeSchedule);
    const dateStr = getLocalDateString(stamp);
    const timeStr = getLocalTimeString(stamp);

    const newRecord: Omit<AttendanceRecord, 'rowNumber'> = {
      id: `ABS-${dateStr.replace(/-/g, '')}-${timeStr.replace(/:/g, '')}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`,
      tanggal: dateStr,
      email: userEmail,
      nama: resolvedName,
      tipe: type,
      waktu: timeStr,
      status,
      latitude: geo ? Number(geo.latitude.toFixed(6)) : null,
      longitude: geo ? Number(geo.longitude.toFixed(6)) : null,
      akurasi: geo ? Math.round(geo.accuracy) : null,
      alamat: geo ? geo.label : 'Lokasi GPS tidak tersedia',
      jarakKantor: geo ? Math.round(geo.distanceMeters) : null,
      metodeVerifikasi: verificationMethod,
      catatan: note.trim(),
    };

    setIsSubmitting(type);
    try {
      await onSubmitAttendance(newRecord);
      setNote('');
      setVerifiedViaBio(false);
      setBioMessage(null);
    } finally {
      setIsSubmitting(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Clock Hero */}
      <section className="sikabima-hero-surface p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div>
            <p className="text-xs font-semibold tracking-[0.18em] text-gold-400">
              PENCATATAN KEHADIRAN REAL-TIME
            </p>
            <p className="mt-2 font-mono text-4xl sm:text-5xl font-extrabold tracking-tight text-[#f5f3ee] tabular-nums">
              {getLocalTimeString(now)}
            </p>
            <p className="mt-1.5 text-sm text-[#c9c3b6]">
              {formatIndonesianDate(today)} · {activeSchedule.shiftName} ({activeSchedule.shiftStart} –{' '}
              {activeSchedule.shiftEnd}, toleransi +{activeSchedule.lateToleranceMinutes} menit)
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-4 shrink-0">
            <div className="rounded-xl border border-gold-500/25 bg-obsidian-950/75 px-4 py-3">
              <span className="text-xs text-[#a39e93]">Masuk (IN)</span>
              <p className="mt-1 font-mono text-lg font-bold text-gold-300 tabular-nums">
                {todayPersonal.inRec ? todayPersonal.inRec.waktu.slice(0, 5) : '--:--'}
              </p>
            </div>
            <div className="rounded-xl border border-gold-500/25 bg-obsidian-950/75 px-4 py-3">
              <span className="text-xs text-[#a39e93]">Keluar (OUT)</span>
              <p className="mt-1 font-mono text-lg font-bold text-[#f5f3ee] tabular-nums">
                {todayPersonal.outRec ? todayPersonal.outRec.waktu.slice(0, 5) : '--:--'}
              </p>
            </div>
            <div className="rounded-xl border border-gold-500/25 bg-obsidian-950/75 px-4 py-3">
              <span className="text-xs text-[#a39e93]">Durasi</span>
              <p className="mt-1 text-sm font-bold text-[#f5f3ee] tabular-nums">
                {calculateDurationLabel(
                  todayPersonal.inRec?.waktu,
                  todayPersonal.outRec?.waktu
                )}
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Primary IN/OUT actions */}
        <section className="sikabima-card lg:col-span-7 p-6 space-y-6">
          <div>
            <h3 className="text-lg font-bold text-[#f5f3ee]">Form Absensi</h3>
            <p className="mt-1 text-xs text-[#a39e93]">
              Tercatat sebagai <strong className="text-[#f5f3ee]">{resolvedName}</strong>
              {employeeProfile?.jabatan ? ` · ${employeeProfile.jabatan}` : ''}
              {employeeProfile?.unit ? ` (${employeeProfile.unit})` : ''} · {userEmail}
            </p>
          </div>

          {/* Fingerprint check block */}
          <div className="rounded-xl border border-gold-500/25 bg-obsidian-950/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Fingerprint className="h-5 w-5 text-gold-400 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-[#f5f3ee]">
                    Verifikasi Sidik Jari Email
                  </p>
                  <p className="text-xs text-[#a39e93]">
                    {hasFingerprint
                      ? officeSettings.requireFingerprint
                        ? 'Diwajibkan oleh pengaturan sebelum IN/OUT'
                        : 'Opsional — aktifkan untuk bukti verifikasi ganda'
                      : 'Belum terdaftar untuk email ini'}
                  </p>
                </div>
              </div>

              {hasFingerprint ? (
                <label className="inline-flex items-center gap-2 text-xs text-[#c9c3b6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useFingerprintCheck || officeSettings.requireFingerprint}
                    disabled={officeSettings.requireFingerprint}
                    onChange={(e) => setUseFingerprintCheck(e.target.checked)}
                    className="h-4 w-4 accent-[#f0b418]"
                  />
                  <span>Gunakan Sidik Jari</span>
                </label>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="text-xs font-semibold text-gold-400 hover:text-gold-300 whitespace-nowrap"
                >
                  Daftarkan sekarang
                </button>
              )}
            </div>

            {hasFingerprint && bioSupported && !verifiedViaBio && (
              <button
                type="button"
                onClick={handleScanFingerprint}
                disabled={isScanningBio}
                className="inline-flex items-center gap-2 rounded-lg border border-gold-500/40 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-gold-300 transition-colors hover:border-gold-400 hover:bg-gold-500/10 disabled:opacity-50"
              >
                {isScanningBio ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Fingerprint className="h-3.5 w-3.5" />
                )}
                <span>{isScanningBio ? 'Memindai...' : 'Verifikasi Sidik Jari Duluan'}</span>
              </button>
            )}

            {verifiedViaBio && bioMessage && (
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>{bioMessage}</span>
              </div>
            )}

            {bioError && (
              <p className="text-xs leading-relaxed text-red-300">{bioError}</p>
            )}
          </div>

          {/* Note input */}
          <div>
            <label htmlFor="absen-note" className="block text-xs font-medium text-[#c9c3b6]">
              Catatan Shift / Keterangan (Opsional)
            </label>
            <input
              id="absen-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contoh: Shift Pagi, Pos Marunda Gate 1, atau dinas luar"
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 text-sm text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
            />
          </div>

          {alreadyClockedIn && alreadyClockedOut ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs leading-relaxed text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
              <span>
                <strong className="text-emerald-100">Absensi hari ini lengkap &amp; terkunci.</strong>{' '}
                Masuk tercatat pukul{' '}
                <strong className="font-mono">{todayPersonal.inRec?.waktu}</strong> dan Keluar pukul{' '}
                <strong className="font-mono">{todayPersonal.outRec?.waktu}</strong>. Anda tidak dapat absen ulang hari ini agar tidak terjadi data ganda di Google Sheet.
              </span>
            </div>
          ) : alreadyClockedIn ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-gold-500/35 bg-gold-500/10 p-3.5 text-xs leading-relaxed text-gold-200">
              <Lock className="h-4 w-4 shrink-0 text-gold-400 mt-0.5" />
              <span>
                Absen Masuk (IN) sudah tercatat pukul{' '}
                <strong className="font-mono text-gold-100">{todayPersonal.inRec?.waktu}</strong> — tombol{' '}
                <strong>IN dikunci</strong> agar tidak ganda. Silakan gunakan tombol <strong>OUT</strong> saat jam pulang.
              </span>
            </div>
          ) : alreadyClockedOut ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-gold-500/35 bg-gold-500/10 p-3.5 text-xs leading-relaxed text-gold-200">
              <Lock className="h-4 w-4 shrink-0 text-gold-400 mt-0.5" />
              <span>
                Absen Keluar (OUT) sudah tercatat pukul{' '}
                <strong className="font-mono text-gold-100">{todayPersonal.outRec?.waktu}</strong> — tombol{' '}
                <strong>OUT dikunci</strong> agar tidak ganda di Google Sheet.
              </span>
            </div>
          ) : null}

          {isKaryawanBlockedByRadius && !(alreadyClockedIn && alreadyClockedOut) && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-xs leading-relaxed text-red-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
              <span>
                {geo
                  ? `Posisi Anda ${formatDistance(geo.distanceMeters)} dari kantor (maksimal ${officeSettings.radiusMeters} m). Mendekat ke lokasi kerja untuk mengaktifkan tombol absen.`
                  : `Sinyal GPS wajib aktif dan berada dalam radius ${officeSettings.radiusMeters} m dari tempat kerja.`}
              </span>
            </div>
          )}

          {/* IN / OUT primary buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <button
              type="button"
              onClick={() => handleClock('IN')}
              disabled={isSubmitting !== null || isKaryawanBlockedByRadius || alreadyClockedIn}
              className={
                alreadyClockedIn
                  ? 'flex flex-col items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-5 py-6 text-center text-emerald-200 cursor-not-allowed opacity-90'
                  : 'sikabima-gold-button flex flex-col items-center justify-center gap-2 rounded-xl px-5 py-6 text-center shadow-lg'
              }
            >
              {isSubmitting === 'IN' ? (
                <Loader2 className="h-7 w-7 animate-spin" />
              ) : alreadyClockedIn ? (
                <Lock className="h-7 w-7 text-emerald-400" />
              ) : (
                <LogIn className="h-7 w-7" />
              )}
              <span className="text-base font-extrabold tracking-wide">
                {isSubmitting === 'IN'
                  ? 'Menyimpan...'
                  : alreadyClockedIn
                    ? 'SUDAH ABSEN MASUK'
                    : 'ABSEN MASUK (IN)'}
              </span>
              <span className={`text-xs font-medium ${alreadyClockedIn ? 'text-emerald-300/90 font-mono' : 'opacity-80'}`}>
                {alreadyClockedIn
                  ? `${todayPersonal.inRec?.waktu} · Terkunci`
                  : 'Simpan jam masuk ke Google Sheets'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleClock('OUT')}
              disabled={isSubmitting !== null || isKaryawanBlockedByRadius || alreadyClockedOut}
              className={
                alreadyClockedOut
                  ? 'flex flex-col items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-5 py-6 text-center text-emerald-200 cursor-not-allowed opacity-90'
                  : 'flex flex-col items-center justify-center gap-2 rounded-xl border border-gold-500/45 bg-obsidian-850 px-5 py-6 text-center text-[#f5f3ee] transition-colors hover:border-gold-400 hover:bg-obsidian-800 disabled:opacity-50'
              }
            >
              {isSubmitting === 'OUT' ? (
                <Loader2 className="h-7 w-7 animate-spin text-gold-400" />
              ) : alreadyClockedOut ? (
                <Lock className="h-7 w-7 text-emerald-400" />
              ) : (
                <LogOut className="h-7 w-7 text-gold-400" />
              )}
              <span className="text-base font-extrabold tracking-wide">
                {isSubmitting === 'OUT'
                  ? 'Menyimpan...'
                  : alreadyClockedOut
                    ? 'SUDAH ABSEN KELUAR'
                    : 'ABSEN KELUAR (OUT)'}
              </span>
              <span className={`text-xs font-medium ${alreadyClockedOut ? 'text-emerald-300/90 font-mono' : 'text-[#a39e93]'}`}>
                {alreadyClockedOut
                  ? `${todayPersonal.outRec?.waktu} · Terkunci`
                  : 'Simpan jam pulang ke Google Sheets'}
              </span>
            </button>
          </div>
        </section>

        {/* Right: GPS & Geofence status + Today logs */}
        <section className="space-y-6 lg:col-span-5">
          <div className="sikabima-card p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <MapPin className="h-5 w-5 text-gold-400" />
                <h3 className="text-base font-bold text-[#f5f3ee]">Lokasi GPS Anda</h3>
              </div>
              <button
                type="button"
                onClick={captureLocation}
                disabled={geoLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/30 bg-obsidian-850 px-3 py-1.5 text-xs font-semibold text-gold-300 transition-colors hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${geoLoading ? 'animate-spin' : ''}`} />
                <span>Perbarui</span>
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {geoLoading && !geo ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-gold-500/20 bg-obsidian-950 p-4 text-xs text-[#c9c3b6]">
                  <Loader2 className="h-4 w-4 animate-spin text-gold-400" />
                  <span>Mengambil titik koordinat GPS perangkat...</span>
                </div>
              ) : geoError ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                  <span>{geoError}</span>
                </div>
              ) : geo ? (
                <>
                  <div
                    className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-semibold ${
                      geo.insideGeofence
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {geo.insideGeofence ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                    )}
                    <span>
                      {geo.insideGeofence
                        ? `Di dalam radius kantor (${formatDistance(geo.distanceMeters)})`
                        : `Di luar radius kantor (${formatDistance(geo.distanceMeters)} / maks ${officeSettings.radiusMeters} m)`}
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 text-xs pt-1">
                    <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 p-3">
                      <dt className="text-[#9c9689]">Latitude</dt>
                      <dd className="mt-1 font-mono font-semibold text-[#f5f3ee] tabular-nums">
                        {geo.latitude.toFixed(6)}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 p-3">
                      <dt className="text-[#9c9689]">Longitude</dt>
                      <dd className="mt-1 font-mono font-semibold text-[#f5f3ee] tabular-nums">
                        {geo.longitude.toFixed(6)}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 p-3">
                      <dt className="text-[#9c9689]">Akurasi</dt>
                      <dd className="mt-1 font-mono font-semibold text-[#f5f3ee] tabular-nums">
                        ±{Math.round(geo.accuracy)} m
                      </dd>
                    </div>
                    <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 p-3">
                      <dt className="text-[#9c9689]">Pembaruan</dt>
                      <dd className="mt-1 font-mono font-semibold text-gold-300 tabular-nums">
                        {geo.capturedAt}
                      </dd>
                    </div>
                  </dl>

                  <button
                    type="button"
                    onClick={() => onNavigate('map')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-gold-500/30 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-gold-300 transition-colors hover:border-gold-400"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>Lihat Titik Lokasi di Peta</span>
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div className="sikabima-card p-6">
            <div className="flex items-center gap-2.5">
              <Clock className="h-5 w-5 text-gold-400" />
              <h3 className="text-base font-bold text-[#f5f3ee]">Riwayat Hari Ini</h3>
            </div>
            <div className="mt-4 divide-y divide-gold-500/15">
              {todayPersonal.allToday.length === 0 ? (
                <p className="py-4 text-xs text-[#9c9689]">
                  Anda belum mencatat absen hari ini.
                </p>
              ) : (
                todayPersonal.allToday.map((rec) => (
                  <div key={rec.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <span className="font-bold text-gold-300">{rec.tipe}</span>
                      <span className="mx-1.5 text-[#6e695f]">·</span>
                      <span className="text-[#e5e1d8]">{rec.status}</span>
                      <p className="mt-0.5 text-[#9c9689]">{rec.metodeVerifikasi}</p>
                    </div>
                    <span className="font-mono font-semibold text-[#f5f3ee] tabular-nums">
                      {rec.waktu}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
