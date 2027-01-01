import { useMemo, useState } from 'react';
import {
  Search,
  Download,
  ExternalLink,
  RefreshCw,
  MapPin,
  Trash2,
  ClipboardList,
  Users,
} from 'lucide-react';
import type { AttendanceRecord, SheetConnection } from '../types/attendance';
import {
  buildEmployeeRecap,
  exportRecordsToCsv,
  formatDistance,
  formatShortDate,
  getLocalDateString,
} from '../utils/format';

interface RekapViewProps {
  records: AttendanceRecord[];
  isLoading: boolean;
  connection: SheetConnection;
  appsScriptNote?: string | null;
  isAdmin?: boolean;
  onRefresh: () => void;
  onViewOnMap: (record: AttendanceRecord) => void;
  onRequestDeleteRow: (record: AttendanceRecord) => void;
}

type DateRangePreset = 'all' | 'today' | '7d' | 'month' | 'custom';
type TypeFilter = 'all' | 'IN' | 'OUT' | 'Terlambat';

export function RekapView({
  records,
  isLoading,
  connection,
  appsScriptNote,
  isAdmin = true,
  onRefresh,
  onViewOnMap,
  onRequestDeleteRow,
}: RekapViewProps) {
  const [viewMode, setViewMode] = useState<'log' | 'summary'>('log');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [customDate, setCustomDate] = useState(getLocalDateString());

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const today = getLocalDateString();
    const now = new Date();
    const monthPrefix = today.slice(0, 7);
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(now.getDate() - 6);
    const sevenDaysAgoStr = getLocalDateString(sevenDaysAgo);

    return records.filter((rec) => {
      if (typeFilter === 'IN' && rec.tipe !== 'IN') return false;
      if (typeFilter === 'OUT' && rec.tipe !== 'OUT') return false;
      if (typeFilter === 'Terlambat' && rec.status !== 'Terlambat') return false;

      if (datePreset === 'today' && rec.tanggal !== today) return false;
      if (datePreset === '7d' && rec.tanggal < sevenDaysAgoStr) return false;
      if (datePreset === 'month' && !rec.tanggal.startsWith(monthPrefix)) return false;
      if (datePreset === 'custom' && customDate && rec.tanggal !== customDate) return false;

      if (q) {
        const hay = `${rec.nama} ${rec.email} ${rec.alamat} ${rec.catatan} ${rec.status} ${rec.metodeVerifikasi}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [records, search, typeFilter, datePreset, customDate]);

  const employeeRecap = useMemo(
    () => buildEmployeeRecap(filteredRecords),
    [filteredRecords]
  );

  const summaryCounts = useMemo(() => {
    const totalIn = filteredRecords.filter((r) => r.tipe === 'IN').length;
    const totalOut = filteredRecords.filter((r) => r.tipe === 'OUT').length;
    const late = filteredRecords.filter((r) => r.status === 'Terlambat').length;
    const withBio = filteredRecords.filter(
      (r) => r.metodeVerifikasi === 'Email + Sidik Jari'
    ).length;
    return { totalIn, totalOut, late, withBio };
  }, [filteredRecords]);

  const isAppsScript = connection.mode === 'apps_script' && Boolean(connection.webhookUrl);
  const sheetUrl = isAppsScript
    ? connection.webhookUrl || '#'
    : `https://docs.google.com/spreadsheets/d/${connection.spreadsheetId}`;

  return (
    <div className="space-y-6">
      {appsScriptNote && (
        <div className="rounded-xl border border-gold-500/30 bg-gold-500/10 px-4 py-3 text-xs leading-relaxed text-gold-100">
          {appsScriptNote}
        </div>
      )}

      {/* Header toolbar card */}
      <section className="sikabima-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#f5f3ee]">
              {isAdmin ? 'Rekap Absensi Karyawan' : 'Riwayat Absensi Saya'}
            </h2>
            <p className="text-xs text-[#a39e93]">
              {isAdmin
                ? `${connection.spreadsheetTitle} · ${connection.sheetName}`
                : 'Hanya menampilkan catatan absensi milik email Anda'}{' '}
              ·{' '}
              <span className="tabular-nums text-gold-300">
                {filteredRecords.length} baris ditampilkan
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-gold-300 transition-colors hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
            {isAdmin && (
              <a
                href={sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-[#e5e1d8] transition-colors hover:border-gold-400 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5 text-gold-400" />
                <span>{isAppsScript ? 'Buka Endpoint' : 'Buka Sheet'}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => exportRecordsToCsv(filteredRecords)}
              disabled={filteredRecords.length === 0}
              className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 px-3.5 py-2.5">
            <span className="text-xs text-[#9c9689]">Total Masuk (IN)</span>
            <p className="mt-0.5 text-xl font-bold text-gold-300 tabular-nums">
              {summaryCounts.totalIn}
            </p>
          </div>
          <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 px-3.5 py-2.5">
            <span className="text-xs text-[#9c9689]">Total Keluar (OUT)</span>
            <p className="mt-0.5 text-xl font-bold text-[#f5f3ee] tabular-nums">
              {summaryCounts.totalOut}
            </p>
          </div>
          <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 px-3.5 py-2.5">
            <span className="text-xs text-[#9c9689]">Terlambat</span>
            <p className="mt-0.5 text-xl font-bold text-amber-400 tabular-nums">
              {summaryCounts.late}
            </p>
          </div>
          <div className="rounded-lg border border-gold-500/15 bg-obsidian-950 px-3.5 py-2.5">
            <span className="text-xs text-[#9c9689]">Via Sidik Jari</span>
            <p className="mt-0.5 text-xl font-bold text-emerald-300 tabular-nums">
              {summaryCounts.withBio}
            </p>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col xl:flex-row xl:items-center gap-3 pt-1">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9c9689]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, email, lokasi, status, atau catatan..."
              className="w-full rounded-lg border border-gold-500/25 bg-obsidian-950 py-2 pl-9 pr-3.5 text-sm text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View toggle (Admin only) */}
            {isAdmin && (
              <div className="flex items-center gap-1 rounded-lg border border-gold-500/20 bg-obsidian-950 p-1">
                <button
                  type="button"
                  onClick={() => setViewMode('log')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    viewMode === 'log'
                      ? 'sikabima-gold-button'
                      : 'text-[#a39e93] hover:text-[#f5f3ee]'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  <span>Log Transaksi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('summary')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    viewMode === 'summary'
                      ? 'sikabima-gold-button'
                      : 'text-[#a39e93] hover:text-[#f5f3ee]'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Per Karyawan</span>
                </button>
              </div>
            )}

            {/* Type filter */}
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
              aria-label="Filter tipe absen"
              className="rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs font-medium text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
            >
              <option value="all">Semua Tipe</option>
              <option value="IN">Hanya Masuk (IN)</option>
              <option value="OUT">Hanya Keluar (OUT)</option>
              <option value="Terlambat">Terlambat</option>
            </select>

            {/* Date preset */}
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as DateRangePreset)}
              aria-label="Filter rentang tanggal"
              className="rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs font-medium text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
            >
              <option value="all">Semua Tanggal</option>
              <option value="today">Hari Ini</option>
              <option value="7d">7 Hari Terakhir</option>
              <option value="month">Bulan Ini</option>
              <option value="custom">Pilih Tanggal...</option>
            </select>

            {datePreset === 'custom' && (
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-1.5 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            )}
          </div>
        </div>
      </section>

      {/* Data table card */}
      <section className="sikabima-card overflow-hidden">
        {isLoading && records.length === 0 ? (
          <div className="p-6 space-y-3 animate-pulse">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 w-full rounded-lg bg-obsidian-850" />
            ))}
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <ClipboardList className="h-8 w-8 text-gold-500/70" />
            <h3 className="mt-3 text-base font-bold text-[#f5f3ee]">
              Tidak ada data absensi ditemukan
            </h3>
            <p className="mt-1 max-w-sm text-xs text-[#a39e93]">
              Coba ubah filter pencarian/tanggal atau catat transaksi absensi baru pada menu Absen.
            </p>
          </div>
        ) : (!isAdmin || viewMode === 'log') ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gold-500/20 bg-obsidian-950/90 text-[#c9c3b6]">
                  <th className="px-4 py-3 font-semibold">Tanggal / Waktu</th>
                  <th className="px-4 py-3 font-semibold">Karyawan</th>
                  <th className="px-4 py-3 font-semibold">Tipe & Status</th>
                  <th className="px-4 py-3 font-semibold">Lokasi / Jarak</th>
                  <th className="px-4 py-3 font-semibold">Verifikasi</th>
                  <th className="px-4 py-3 font-semibold">Catatan</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gold-500/12">
                {filteredRecords.map((rec) => (
                  <tr
                    key={rec.id}
                    className="transition-colors hover:bg-gold-500/[0.04]"
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="font-medium text-[#f5f3ee]">
                        {formatShortDate(rec.tanggal)}
                      </p>
                      <p className="font-mono text-gold-300 tabular-nums mt-0.5">
                        {rec.waktu}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#f5f3ee]">{rec.nama}</p>
                      <p className="text-[#9c9689]">{rec.email}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          rec.tipe === 'IN' ? 'text-gold-300' : 'text-slate-300'
                        }`}
                      >
                        {rec.tipe}
                      </span>
                      <span className="mx-1.5 text-[#6e695f]">·</span>
                      <span
                        className={
                          rec.status === 'Terlambat' || rec.status === 'Pulang Awal'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }
                      >
                        {rec.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="max-w-[210px] truncate text-[#e5e1d8]" title={rec.alamat}>
                        {rec.alamat}
                      </p>
                      <p className="font-mono text-[#9c9689] tabular-nums mt-0.5">
                        {rec.jarakKantor !== null
                          ? `Jarak: ${formatDistance(rec.jarakKantor)}`
                          : 'Tanpa koordinat'}
                      </p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#c9c3b6]">
                      {rec.metodeVerifikasi}
                    </td>
                    <td className="px-4 py-3 max-w-[180px] truncate text-[#a39e93]">
                      {rec.catatan || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {rec.latitude !== null && rec.longitude !== null && (
                          <button
                            type="button"
                            onClick={() => onViewOnMap(rec)}
                            className="rounded-lg border border-gold-500/25 bg-obsidian-850 p-1.5 text-gold-300 transition-colors hover:border-gold-400 hover:bg-gold-500/10"
                            title="Lihat di Peta"
                            aria-label={`Lihat lokasi ${rec.nama} di peta`}
                          >
                            <MapPin className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => onRequestDeleteRow(rec)}
                            className="rounded-lg border border-red-500/25 bg-obsidian-850 p-1.5 text-red-300 transition-colors hover:border-red-400 hover:bg-red-500/10"
                            title="Hapus baris dari Google Sheets"
                            aria-label={`Hapus log absen ${rec.nama}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-gold-500/20 bg-obsidian-950/90 text-[#c9c3b6]">
                  <th className="px-4 py-3 font-semibold">Karyawan</th>
                  <th className="px-4 py-3 font-semibold text-right">Hari Unik</th>
                  <th className="px-4 py-3 font-semibold text-right">Total IN</th>
                  <th className="px-4 py-3 font-semibold text-right">Total OUT</th>
                  <th className="px-4 py-3 font-semibold text-right">Tepat Waktu</th>
                  <th className="px-4 py-3 font-semibold text-right">Terlambat</th>
                  <th className="px-4 py-3 font-semibold text-right">Aktivitas Terakhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gold-500/12">
                {employeeRecap.map((row) => (
                  <tr
                    key={row.email}
                    className="transition-colors hover:bg-gold-500/[0.04]"
                  >
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#f5f3ee]">{row.nama}</p>
                      <p className="text-[#9c9689]">{row.email}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#f5f3ee]">
                      {row.hariUnik}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-gold-300">
                      {row.totalIn}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#f5f3ee]">
                      {row.totalOut}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-300">
                      {row.tepatWaktu}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-300">
                      {row.terlambat}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#a39e93] whitespace-nowrap">
                      {row.lastActivity || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
