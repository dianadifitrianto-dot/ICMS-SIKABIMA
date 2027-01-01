import { useMemo, useState } from 'react';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Users,
  Download,
  RefreshCw,
  ClipboardList,
  MapPin,
  Fingerprint,
  ArrowUpRight,
  Calendar,
} from 'lucide-react';
import type {
  AttendanceRecord,
  NavView,
  OfficeSettings,
  SheetConnection,
} from '../types/attendance';
import { HeroGeometricPattern, SikabimaLogo } from './SikabimaLogo';
import {
  exportRecordsToCsv,
  formatIndonesianDate,
  formatShortDate,
  getLocalDateString,
} from '../utils/format';

interface DashboardViewProps {
  userName: string;
  userEmail: string;
  records: AttendanceRecord[];
  isLoading: boolean;
  connection: SheetConnection;
  officeSettings: OfficeSettings;
  hasFingerprint: boolean;
  onRefresh: () => void;
  onNavigate: (view: NavView) => void;
}

export function DashboardView({
  userName,
  userEmail,
  records,
  isLoading,
  connection,
  officeSettings,
  hasFingerprint,
  onRefresh,
  onNavigate,
}: DashboardViewProps) {
  const [chartMode, setChartMode] = useState<'7hari' | 'bulanan'>('7hari');

  const today = getLocalDateString();

  const metrics = useMemo(() => {
    const todayRecords = records.filter((r) => r.tanggal === today);
    const todayIn = todayRecords.filter((r) => r.tipe === 'IN');
    const todayOut = todayRecords.filter((r) => r.tipe === 'OUT');
    const todayOnTime = todayIn.filter((r) => r.status === 'Tepat Waktu');
    const todayLate = todayIn.filter((r) => r.status === 'Terlambat');
    const uniqueUsersToday = new Set(todayIn.map((r) => r.email.toLowerCase())).size;
    const uniqueUsersAll = new Set(records.map((r) => r.email.toLowerCase())).size;
    const allIn = records.filter((r) => r.tipe === 'IN');
    const allOnTime = allIn.filter((r) => r.status === 'Tepat Waktu');

    const myTodayIn = todayIn.find((r) => r.email.toLowerCase() === userEmail.toLowerCase());
    const myTodayOut = todayOut.find((r) => r.email.toLowerCase() === userEmail.toLowerCase());

    const onTimeRate =
      allIn.length > 0 ? Math.round((allOnTime.length / allIn.length) * 100) : 0;
    const checkoutRate =
      todayIn.length > 0
        ? Math.min(100, Math.round((todayOut.length / todayIn.length) * 100))
        : 0;
    const activeRate =
      uniqueUsersAll > 0 ? Math.round((uniqueUsersToday / uniqueUsersAll) * 100) : 0;
    const geoVerified = records.filter(
      (r) => r.latitude !== null && r.longitude !== null
    ).length;
    const geoRate = records.length > 0 ? Math.round((geoVerified / records.length) * 100) : 0;

    return {
      todayRecordsCount: todayRecords.length,
      todayInCount: todayIn.length,
      todayOutCount: todayOut.length,
      todayOnTimeCount: todayOnTime.length,
      todayLateCount: todayLate.length,
      uniqueUsersToday,
      uniqueUsersAll,
      totalRecords: records.length,
      onTimeRate,
      checkoutRate,
      activeRate,
      geoVerified,
      geoRate,
      myTodayIn,
      myTodayOut,
    };
  }, [records, today, userEmail]);

  const chartData = useMemo(() => {
    if (chartMode === '7hari') {
      const items: Array<{ label: string; totalIn: number; totalOut: number; total: number }> = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = getLocalDateString(d);
        const dayRecs = records.filter((r) => r.tanggal === key);
        const totalIn = dayRecs.filter((r) => r.tipe === 'IN').length;
        const totalOut = dayRecs.filter((r) => r.tipe === 'OUT').length;
        const shortLabel = new Intl.DateTimeFormat('id-ID', {
          weekday: 'short',
          day: 'numeric',
        }).format(d);
        items.push({ label: shortLabel, totalIn, totalOut, total: totalIn + totalOut });
      }
      const maxVal = Math.max(1, ...items.map((x) => x.total));
      return items.map((x) => ({
        ...x,
        pct: Math.round((x.total / maxVal) * 100),
      }));
    }

    // Monthly mode (last 4 months)
    const buckets = new Map<string, { label: string; totalIn: number; totalOut: number }>();
    for (let i = 3; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = new Intl.DateTimeFormat('id-ID', {
        month: 'long',
        year: 'numeric',
      }).format(d);
      buckets.set(key, { label, totalIn: 0, totalOut: 0 });
    }

    for (const r of records) {
      const key = r.tanggal.slice(0, 7);
      const bucket = buckets.get(key);
      if (!bucket) continue;
      if (r.tipe === 'IN') bucket.totalIn += 1;
      else bucket.totalOut += 1;
    }

    const list = Array.from(buckets.values()).map((b) => ({
      ...b,
      total: b.totalIn + b.totalOut,
    }));
    const maxVal = Math.max(1, ...list.map((x) => x.total));
    return list.map((x) => ({
      ...x,
      pct: Math.round((x.total / maxVal) * 100),
    }));
  }, [records, chartMode]);

  const recentRecords = records.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Hero welcome banner inspired by SIKABIMA reference */}
      <section className="sikabima-hero-surface relative overflow-hidden p-5 sm:p-7">
        <HeroGeometricPattern />
        <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="hidden sm:block shrink-0">
              <SikabimaLogo size={96} />
            </div>
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-medium text-gold-300">
                <Calendar className="h-3.5 w-3.5 text-gold-400" />
                <span>{formatIndonesianDate()}</span>
              </div>
              <h2 className="mt-1.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#f5f3ee]">
                Selamat datang, {userName}
              </h2>
              <p className="mt-1 text-sm text-[#c9c3b6]">
                Ringkasan kehadiran real-time dari{' '}
                <span className="font-semibold text-gold-300">
                  {connection.spreadsheetTitle}
                </span>{' '}
                · {connection.mode === 'apps_script' ? connection.sheetName : `Tab ${connection.sheetName}`}
              </p>

              {/* Today quick status strip */}
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-gold-500/25 bg-obsidian-950/70 px-3.5 py-2.5">
                  <span className="text-xs text-[#a39e93]">Absen Hari Ini</span>
                  <p className="mt-1 text-xl font-bold text-[#f5f3ee] tabular-nums">
                    {metrics.todayRecordsCount}
                  </p>
                </div>
                <div className="rounded-xl border border-gold-500/25 bg-obsidian-950/70 px-3.5 py-2.5">
                  <span className="text-xs text-[#a39e93]">Masuk (IN)</span>
                  <p className="mt-1 text-xl font-bold text-gold-300 tabular-nums">
                    {metrics.todayInCount}
                  </p>
                </div>
                <div className="rounded-xl border border-gold-500/25 bg-obsidian-950/70 px-3.5 py-2.5">
                  <span className="text-xs text-[#a39e93]">Keluar (OUT)</span>
                  <p className="mt-1 text-xl font-bold text-[#f5f3ee] tabular-nums">
                    {metrics.todayOutCount}
                  </p>
                </div>
                <div className="rounded-xl border border-gold-500/25 bg-obsidian-950/70 px-3.5 py-2.5">
                  <span className="text-xs text-[#a39e93]">Terlambat</span>
                  <p className="mt-1 text-xl font-bold text-amber-400 tabular-nums">
                    {metrics.todayLateCount}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0 lg:flex-col lg:items-stretch">
            <button
              type="button"
              onClick={() => onNavigate('absen')}
              className="sikabima-gold-button inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm whitespace-nowrap"
            >
              <Clock className="h-4 w-4" />
              <span>
                {!metrics.myTodayIn
                  ? 'Absen Masuk Sekarang'
                  : !metrics.myTodayOut
                    ? 'Absen Keluar Sekarang'
                    : 'Buka Menu Absen'}
              </span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportRecordsToCsv(records)}
                disabled={records.length === 0}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-gold-500/35 bg-obsidian-900/90 px-3.5 py-2 text-xs font-semibold text-gold-300 transition-colors hover:border-gold-400 hover:bg-obsidian-800 disabled:opacity-45 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading}
                className="inline-flex items-center justify-center rounded-lg border border-gold-500/35 bg-obsidian-900/90 p-2 text-gold-300 transition-colors hover:border-gold-400 hover:bg-obsidian-800 disabled:opacity-50"
                title="Sinkronkan ulang dari Google Sheets"
                aria-label="Sinkronkan ulang dari Google Sheets"
              >
                <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Progress KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricProgressCard
          icon={<Users className="h-5 w-5" />}
          value={String(metrics.uniqueUsersToday)}
          label="Karyawan Hadir Hari Ini"
          sublabel={`Dari ${metrics.uniqueUsersAll} email tercatat`}
          percent={metrics.activeRate}
          progressLabel="Tingkat aktif"
        />
        <MetricProgressCard
          icon={<CheckCircle2 className="h-5 w-5" />}
          value={`${metrics.onTimeRate}%`}
          label="Ketepatan Waktu"
          sublabel={`Masuk ≤ ${officeSettings.shiftStart} (+${officeSettings.lateToleranceMinutes} mnt)`}
          percent={metrics.onTimeRate}
          progressLabel="Rasio tepat waktu"
        />
        <MetricProgressCard
          icon={<LogOut className="h-5 w-5" />}
          value={String(metrics.todayOutCount)}
          label="Sudah Absen Keluar"
          sublabel={`Shift pulang ${officeSettings.shiftEnd}`}
          percent={metrics.checkoutRate}
          progressLabel="Rasio check-out"
        />
        <MetricProgressCard
          icon={<MapPin className="h-5 w-5" />}
          value={String(metrics.totalRecords)}
          label="Total Log Google Sheets"
          sublabel={`${metrics.geoVerified} log memiliki koordinat GPS`}
          percent={metrics.geoRate}
          progressLabel="Kelengkapan GPS"
        />
      </section>

      {/* Main Analytics + Live Activity Split */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Horizontal gold bar chart */}
        <div className="sikabima-card xl:col-span-7 p-5 sm:p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-[#f5f3ee]">Analisis Kehadiran</h3>
              <p className="text-xs text-[#a39e93]">
                Jumlah transaksi IN/OUT aktual yang tercatat di Google Sheets
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-gold-500/20 bg-obsidian-950 p-1">
              <button
                type="button"
                onClick={() => setChartMode('7hari')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  chartMode === '7hari'
                    ? 'sikabima-gold-button'
                    : 'text-[#a39e93] hover:text-[#f5f3ee]'
                }`}
              >
                7 Hari
              </button>
              <button
                type="button"
                onClick={() => setChartMode('bulanan')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  chartMode === 'bulanan'
                    ? 'sikabima-gold-button'
                    : 'text-[#a39e93] hover:text-[#f5f3ee]'
                }`}
              >
                Bulanan
              </button>
            </div>
          </div>

          <div className="mt-6 space-y-4 flex-1">
            {chartData.every((d) => d.total === 0) ? (
              <div className="flex h-full min-h-[190px] flex-col items-center justify-center rounded-xl border border-dashed border-gold-500/25 bg-obsidian-950/60 p-6 text-center">
                <ClipboardList className="h-7 w-7 text-gold-500/70" />
                <p className="mt-3 text-sm font-semibold text-[#f5f3ee]">
                  Belum ada data absensi pada rentang ini
                </p>
                <p className="mt-1 max-w-sm text-xs text-[#a39e93]">
                  Mulai lakukan Absen Masuk (IN) atau Absen Keluar (OUT) untuk melihat grafik kehadiran langsung dari Google Sheets.
                </p>
              </div>
            ) : (
              chartData.map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#f5f3ee]">{item.label}</span>
                    <div className="flex items-center gap-2 text-[#a39e93] tabular-nums">
                      <span>{item.totalIn} IN</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.totalOut} OUT</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-gold-300">{item.total} total</span>
                    </div>
                  </div>
                  <div className="h-7 w-full overflow-hidden rounded-lg border border-gold-500/15 bg-obsidian-950">
                    <div
                      className="flex h-full items-center justify-end pr-2.5 text-xs font-bold text-[#0b0a07] transition-all duration-300"
                      style={{
                        width: item.total > 0 ? `${Math.max(12, item.pct)}%` : '0%',
                        backgroundImage:
                          'linear-gradient(90deg, #b87b0a 0%, #f0b418 65%, #facc15 100%)',
                      }}
                    >
                      {item.total > 0 && <span className="tabular-nums">{item.total}</span>}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Live Activity feed */}
        <div className="sikabima-card xl:col-span-5 p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-[#f5f3ee]">Aktivitas Terbaru</h3>
              <p className="text-xs text-[#a39e93]">
                Log terakhir dari spreadsheet Anda
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rekap')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-gold-400 transition-colors hover:text-gold-300 whitespace-nowrap"
            >
              <span>Lihat Rekap</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-5 flex-1 divide-y divide-gold-500/15">
            {isLoading && recentRecords.length === 0 ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 py-3 animate-pulse">
                  <div className="h-9 w-9 rounded-lg bg-obsidian-800" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-3/4 rounded bg-obsidian-800" />
                    <div className="h-2.5 w-1/2 rounded bg-obsidian-800" />
                  </div>
                </div>
              ))
            ) : recentRecords.length === 0 ? (
              <div className="flex h-full min-h-[190px] flex-col items-center justify-center text-center py-6">
                <Clock className="h-7 w-7 text-gold-500/70" />
                <p className="mt-3 text-sm font-semibold text-[#f5f3ee]">
                  Spreadsheet masih kosong
                </p>
                <p className="mt-1 text-xs text-[#a39e93]">
                  Data absen pertama Anda akan langsung muncul di sini.
                </p>
              </div>
            ) : (
              recentRecords.map((rec) => (
                <div key={rec.id} className="flex items-start gap-3 py-3">
                  <div
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-xs font-bold ${
                      rec.tipe === 'IN'
                        ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                        : 'border-slate-500/35 bg-slate-500/10 text-slate-300'
                    }`}
                  >
                    {rec.tipe}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-[#f5f3ee]">
                        {rec.nama}
                      </p>
                      <span className="font-mono text-xs font-semibold text-gold-300 tabular-nums shrink-0">
                        {rec.waktu.slice(0, 5)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[#a39e93]">
                      {formatShortDate(rec.tanggal)} · {rec.status} · {rec.metodeVerifikasi}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Quick Actions */}
      <section className="sikabima-card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[#f5f3ee]">Aksi Cepat</h3>
            <p className="text-xs text-[#a39e93]">
              Akses fitur utama portal absensi SIKABIMA
            </p>
          </div>
          {!hasFingerprint && (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200 whitespace-nowrap"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Sidik jari belum terdaftar</span>
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <QuickActionCard
            icon={<Clock className="h-5 w-5" />}
            title="Absen Masuk / Keluar"
            description="Catat IN/OUT dengan GPS & sidik jari"
            onClick={() => onNavigate('absen')}
          />
          <QuickActionCard
            icon={<ClipboardList className="h-5 w-5" />}
            title="Rekap Absen"
            description="Filter, cari, dan export CSV dari Sheets"
            onClick={() => onNavigate('rekap')}
          />
          <QuickActionCard
            icon={<MapPin className="h-5 w-5" />}
            title="Peta Lokasi"
            description="Lihat sebaran titik GPS karyawan"
            onClick={() => onNavigate('map')}
          />
          <QuickActionCard
            icon={<Fingerprint className="h-5 w-5" />}
            title="Sidik Jari & Pengaturan"
            description={
              hasFingerprint
                ? 'Biometrik aktif pada perangkat ini'
                : 'Daftarkan biometrik ke email Anda'
            }
            onClick={() => onNavigate('settings')}
          />
        </div>
      </section>
    </div>
  );
}

function MetricProgressCard({
  icon,
  value,
  label,
  sublabel,
  percent,
  progressLabel,
}: {
  icon: React.ReactNode;
  value: string;
  label: string;
  sublabel: string;
  percent: number;
  progressLabel: string;
}) {
  return (
    <div className="sikabima-card p-5 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-2">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold-500/30 bg-gold-500/10 text-gold-400">
          {icon}
        </div>
        <span className="font-mono text-xs font-semibold text-gold-300 tabular-nums">
          {percent}%
        </span>
      </div>

      <div className="mt-4">
        <p className="text-3xl font-extrabold tracking-tight text-[#f5f3ee] tabular-nums">
          {value}
        </p>
        <p className="mt-1 text-sm font-semibold text-[#e5e1d8]">{label}</p>
        <p className="mt-0.5 text-xs text-[#9c9689]">{sublabel}</p>
      </div>

      <div className="mt-4 space-y-1.5">
        <div className="flex items-center justify-between text-xs text-[#a39e93]">
          <span>{progressLabel}</span>
          <span className="font-mono tabular-nums text-[#f5f3ee]">{percent}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-obsidian-950 border border-gold-500/15">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${Math.max(0, Math.min(100, percent))}%`,
              backgroundImage: 'linear-gradient(90deg, #b87b0a 0%, #facc15 100%)',
            }}
          />
        </div>
      </div>
    </div>
  );
}

function QuickActionCard({
  icon,
  title,
  description,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="sikabima-card-interactive flex items-start gap-3.5 p-4 text-left"
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-400">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-sm font-bold text-[#f5f3ee]">{title}</p>
        <p className="mt-0.5 text-xs text-[#a39e93]">{description}</p>
      </div>
    </button>
  );
}
