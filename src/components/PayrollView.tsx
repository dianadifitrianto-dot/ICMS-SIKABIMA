import { useMemo, useState } from 'react';
import {
  Wallet,
  Plus,
  Search,
  Download,
  RefreshCw,
  Printer,
  Send,
  Pencil,
  Trash2,
  Eye,
  X,
  CheckCircle2,
  FileText,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type {
  EmployeeProfile,
  OfficeSettings,
  PayrollDeductionItem,
  PayrollSlip,
  PayrollStatus,
  SheetConnection,
} from '../types/attendance';
import { getAllGeoTags, getLocalDateString } from '../utils/format';
import { SikabimaLogo } from './SikabimaLogo';

interface PayrollViewProps {
  userName: string;
  userEmail: string;
  isAdmin: boolean;
  payrolls: PayrollSlip[];
  employees: EmployeeProfile[];
  officeSettings: OfficeSettings;
  connection: SheetConnection;
  isLoading: boolean;
  payrollSheetSynced: boolean;
  onRefresh: () => void;
  onUpsertPayroll: (slip: PayrollSlip) => Promise<void>;
  onRequestDeletePayroll: (slip: PayrollSlip) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

function formatRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

function formatPeriodeLabel(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym || '—';
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  const idx = parseInt(m[2], 10) - 1;
  return `${months[idx] || m[2]} ${m[1]}`;
}

function getCurrentPeriode(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function formatCustomDeductionsSummary(items?: PayrollDeductionItem[]): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .filter((i) => i.label.trim() && Number(i.amount) > 0)
    .map((i) => `${i.label.trim()}: ${i.amount}`)
    .join('; ');
}

function getEffectiveBpjsSplit(slip: PayrollSlip): { kesehatan: number; ketenagakerjaan: number } {
  const hasSplit =
    slip.potonganBpjsKesehatan !== undefined || slip.potonganBpjsKetenagakerjaan !== undefined;
  if (hasSplit) {
    return {
      kesehatan: Number(slip.potonganBpjsKesehatan) || 0,
      ketenagakerjaan: Number(slip.potonganBpjsKetenagakerjaan) || 0,
    };
  }
  return {
    kesehatan: Number(slip.potonganBpjs) || 0,
    ketenagakerjaan: 0,
  };
}

function exportPayrollCsv(slips: PayrollSlip[]) {
  const headers = [
    'ID', 'Periode', 'Tanggal Terbit', 'Email', 'Nama', 'NIK', 'Jabatan', 'Site',
    'Gaji Pokok', 'Tunjangan Jabatan', 'Transport & Makan', 'Lembur', 'Bonus / Insentif',
    'Potongan BPJS', 'Potongan BPJS Kesehatan', 'Potongan BPJS Ketenagakerjaan',
    'Potongan Terlambat', 'Potongan Lain', 'Potongan Tambahan',
    'Total Pendapatan', 'Total Potongan', 'Gaji Bersih', 'Status', 'Catatan',
  ];
  const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = slips.map((s) => {
    const bpjs = getEffectiveBpjsSplit(s);
    return [
      s.id, s.periode, s.tanggalTerbit, s.email, s.nama, s.nik || '', s.jabatan || '', s.site || '',
      s.gajiPokok, s.tunjanganJabatan, s.tunjanganTransportMakan, s.lembur, s.bonusInsentif,
      s.potonganBpjs, bpjs.kesehatan, bpjs.ketenagakerjaan,
      s.potonganTerlambat, s.potonganLain, formatCustomDeductionsSummary(s.potonganTambahan),
      s.totalPendapatan, s.totalPotongan, s.gajiBersih, s.status, s.catatan || '',
    ].map(escape).join(',');
  });
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `slip-gaji-sikabima-${getLocalDateString(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

interface SlipFormState {
  id: string;
  periode: string;
  tanggalTerbit: string;
  email: string;
  nama: string;
  nik: string;
  jabatan: string;
  site: string;
  gajiPokok: number;
  tunjanganJabatan: number;
  tunjanganTransportMakan: number;
  lembur: number;
  bonusInsentif: number;
  potonganBpjsKesehatan: number;
  potonganBpjsKetenagakerjaan: number;
  potonganTerlambat: number;
  potonganLain: number;
  potonganTambahan: PayrollDeductionItem[];
  status: PayrollStatus;
  catatan: string;
}

function createEmptyForm(defaultSite = ''): SlipFormState {
  return {
    id: '',
    periode: getCurrentPeriode(),
    tanggalTerbit: getLocalDateString(new Date()),
    email: '',
    nama: '',
    nik: '',
    jabatan: '',
    site: defaultSite,
    gajiPokok: 0,
    tunjanganJabatan: 0,
    tunjanganTransportMakan: 0,
    lembur: 0,
    bonusInsentif: 0,
    potonganBpjsKesehatan: 0,
    potonganBpjsKetenagakerjaan: 0,
    potonganTerlambat: 0,
    potonganLain: 0,
    potonganTambahan: [],
    status: 'Terkirim',
    catatan: '',
  };
}

export function PayrollView({
  userEmail,
  isAdmin,
  payrolls,
  employees,
  officeSettings,
  connection,
  isLoading,
  payrollSheetSynced,
  onRefresh,
  onUpsertPayroll,
  onRequestDeletePayroll,
  onNotify,
}: PayrollViewProps) {
  const sites = useMemo(() => getAllGeoTags(officeSettings), [officeSettings]);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [periodeFilter, setPeriodeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | PayrollStatus>('all');
  const [previewSlip, setPreviewSlip] = useState<PayrollSlip | null>(null);
  const [form, setForm] = useState<SlipFormState>(() => createEmptyForm(sites[0]?.name || ''));

  const totalPendapatan =
    (Number(form.gajiPokok) || 0) +
    (Number(form.tunjanganJabatan) || 0) +
    (Number(form.tunjanganTransportMakan) || 0) +
    (Number(form.lembur) || 0) +
    (Number(form.bonusInsentif) || 0);
  const totalBpjs =
    (Number(form.potonganBpjsKesehatan) || 0) +
    (Number(form.potonganBpjsKetenagakerjaan) || 0);
  const totalPotonganTambahan = form.potonganTambahan.reduce(
    (acc, item) => acc + (Number(item.amount) || 0),
    0
  );
  const totalPotongan =
    totalBpjs +
    (Number(form.potonganTerlambat) || 0) +
    (Number(form.potonganLain) || 0) +
    totalPotonganTambahan;
  const gajiBersih = totalPendapatan - totalPotongan;

  const userEmailLower = userEmail.trim().toLowerCase();

  // Karyawan strictly only sees their own PUBLISHED ('Terkirim') slips
  const roleScopedSlips = useMemo(() => {
    if (isAdmin) return payrolls;
    return payrolls.filter(
      (s) => s.email.trim().toLowerCase() === userEmailLower && s.status === 'Terkirim'
    );
  }, [isAdmin, payrolls, userEmailLower]);

  const availablePeriodes = useMemo(() => {
    const set = new Set<string>();
    roleScopedSlips.forEach((s) => {
      if (s.periode) set.add(s.periode);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [roleScopedSlips]);

  const filteredSlips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roleScopedSlips.filter((s) => {
      if (periodeFilter !== 'all' && s.periode !== periodeFilter) return false;
      if (isAdmin && statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.nama.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.nik || '').toLowerCase().includes(q) ||
        (s.site || '').toLowerCase().includes(q) ||
        s.periode.toLowerCase().includes(q)
      );
    });
  }, [roleScopedSlips, periodeFilter, statusFilter, search, isAdmin]);

  const stats = useMemo(() => {
    const total = filteredSlips.length;
    const terkirim = filteredSlips.filter((s) => s.status === 'Terkirim').length;
    const draft = filteredSlips.filter((s) => s.status === 'Draft').length;
    const sumBersih = filteredSlips.reduce((acc, s) => acc + (s.gajiBersih || 0), 0);
    return { total, terkirim, draft, sumBersih };
  }, [filteredSlips]);

  const handleSelectEmployeePreset = (email: string) => {
    const emp = employees.find((e) => e.email.toLowerCase() === email.toLowerCase());
    if (!emp) {
      setForm((prev) => ({ ...prev, email }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      email: emp.email,
      nama: emp.nama,
      nik: emp.nik || '',
      jabatan: emp.jabatan || '',
      site: emp.geoTagName || emp.unit || prev.site,
    }));
  };

  const handleStartCreate = () => {
    setEditingId(null);
    setForm(createEmptyForm(sites[0]?.name || ''));
    setShowForm(true);
  };

  const handleStartEdit = (slip: PayrollSlip) => {
    const bpjs = getEffectiveBpjsSplit(slip);
    setEditingId(slip.id);
    setForm({
      id: slip.id,
      periode: slip.periode,
      tanggalTerbit: slip.tanggalTerbit,
      email: slip.email,
      nama: slip.nama,
      nik: slip.nik || '',
      jabatan: slip.jabatan || '',
      site: slip.site || '',
      gajiPokok: slip.gajiPokok,
      tunjanganJabatan: slip.tunjanganJabatan,
      tunjanganTransportMakan: slip.tunjanganTransportMakan,
      lembur: slip.lembur,
      bonusInsentif: slip.bonusInsentif,
      potonganBpjsKesehatan: bpjs.kesehatan,
      potonganBpjsKetenagakerjaan: bpjs.ketenagakerjaan,
      potonganTerlambat: slip.potonganTerlambat,
      potonganLain: slip.potonganLain,
      potonganTambahan: Array.isArray(slip.potonganTambahan)
        ? slip.potonganTambahan.map((item) => ({ ...item }))
        : [],
      status: slip.status,
      catatan: slip.catatan || '',
    });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddCustomDeduction = () => {
    setForm((prev) => ({
      ...prev,
      potonganTambahan: [
        ...prev.potonganTambahan,
        {
          id: `pot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          label: '',
          amount: 0,
        },
      ],
    }));
  };

  const handleUpdateCustomDeduction = (
    id: string,
    patch: Partial<Pick<PayrollDeductionItem, 'label' | 'amount'>>
  ) => {
    setForm((prev) => ({
      ...prev,
      potonganTambahan: prev.potonganTambahan.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  const handleRemoveCustomDeduction = (id: string) => {
    setForm((prev) => ({
      ...prev,
      potonganTambahan: prev.potonganTambahan.filter((item) => item.id !== id),
    }));
  };

  const handleSave = async (statusOverride?: PayrollStatus) => {
    if (!isAdmin) return;
    const cleanEmail = form.email.trim().toLowerCase();
    const cleanNama = form.nama.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      onNotify('error', 'Email karyawan tidak valid');
      return;
    }
    if (!cleanNama) {
      onNotify('error', 'Nama karyawan wajib diisi');
      return;
    }
    if (!form.periode) {
      onNotify('error', 'Periode bulan gaji wajib dipilih');
      return;
    }

    const cleanTambahan = form.potonganTambahan
      .map((item) => ({
        id: item.id,
        label: item.label.trim(),
        amount: Math.max(0, Number(item.amount) || 0),
      }))
      .filter((item) => item.label !== '' && item.amount > 0);

    const bpjsKes = Math.max(0, Number(form.potonganBpjsKesehatan) || 0);
    const bpjsTk = Math.max(0, Number(form.potonganBpjsKetenagakerjaan) || 0);
    const bpjsSum = bpjsKes + bpjsTk;
    const tambahanSum = cleanTambahan.reduce((acc, item) => acc + item.amount, 0);
    const computedPotongan =
      bpjsSum +
      Math.max(0, Number(form.potonganTerlambat) || 0) +
      Math.max(0, Number(form.potonganLain) || 0) +
      tambahanSum;

    const slip: PayrollSlip = {
      id:
        editingId ||
        `SLIP-${form.periode.replace('-', '')}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      periode: form.periode,
      tanggalTerbit: form.tanggalTerbit || getLocalDateString(new Date()),
      email: cleanEmail,
      nama: cleanNama,
      nik: form.nik.trim() || undefined,
      jabatan: form.jabatan.trim() || undefined,
      site: form.site.trim() || undefined,
      gajiPokok: Number(form.gajiPokok) || 0,
      tunjanganJabatan: Number(form.tunjanganJabatan) || 0,
      tunjanganTransportMakan: Number(form.tunjanganTransportMakan) || 0,
      lembur: Number(form.lembur) || 0,
      bonusInsentif: Number(form.bonusInsentif) || 0,
      potonganBpjs: bpjsSum,
      potonganBpjsKesehatan: bpjsKes,
      potonganBpjsKetenagakerjaan: bpjsTk,
      potonganTerlambat: Math.max(0, Number(form.potonganTerlambat) || 0),
      potonganLain: Math.max(0, Number(form.potonganLain) || 0),
      potonganTambahan: cleanTambahan,
      totalPendapatan,
      totalPotongan: computedPotongan,
      gajiBersih: totalPendapatan - computedPotongan,
      status: statusOverride || form.status,
      catatan: form.catatan.trim() || undefined,
      dibuatOleh: userEmail,
    };

    setSaving(true);
    try {
      await onUpsertPayroll(slip);
      setShowForm(false);
      setEditingId(null);
      setForm(createEmptyForm(sites[0]?.name || ''));
    } finally {
      setSaving(false);
    }
  };

  const handlePublishSlip = async (slip: PayrollSlip) => {
    await onUpsertPayroll({ ...slip, status: 'Terkirim', dibuatOleh: userEmail });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 print:hidden">
        <div>
          <h2 className="text-xl font-extrabold text-[#f5f3ee]">
            {isAdmin ? 'Input & Kelola Slip Gaji (Payroll)' : 'Slip Gaji Saya'}
          </h2>
          <p className="mt-1 text-xs text-[#a39e93]">
            {isAdmin
              ? 'Input rincian gaji karyawan, terbitkan ke akun karyawan, dan sinkronkan ke tab SlipGaji Google Sheet.'
              : 'Daftar slip gaji resmi yang telah diterbitkan oleh Admin (hanya lihat & cetak PDF).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/30 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => exportPayrollCsv(filteredSlips)}
                disabled={filteredSlips.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/30 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-[#e5e1d8] hover:border-gold-400 disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Ekspor CSV</span>
              </button>
              <button
                type="button"
                onClick={() => (showForm ? setShowForm(false) : handleStartCreate())}
                className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs whitespace-nowrap"
              >
                {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                <span>{showForm ? 'Tutup Form' : 'Input Slip Gaji'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sync note for Admin when Apps Script hasn't been redeployed with SlipGaji tab */}
      {isAdmin && connection.mode === 'apps_script' && !payrollSheetSynced && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200 print:hidden">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <span>
            Tab <strong className="text-amber-100">SlipGaji</strong> belum aktif di endpoint Apps Script Anda — saat ini data tersimpan lokal di perangkat ini. Salin <code className="text-gold-300">Code.gs</code> terbaru dari menu <strong>Pengaturan</strong> lalu <strong>Deploy → New version</strong> agar slip gaji tersinkron dua arah ke akun karyawan di semua HP.
          </span>
        </div>
      )}

      {/* KPIs */}
      <div className={`grid gap-4 print:hidden ${isAdmin ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2'}`}>
        <div className="sikabima-card p-4">
          <p className="text-xs text-[#a39e93]">{isAdmin ? 'Total Slip' : 'Slip Tersedia'}</p>
          <p className="mt-1 text-2xl font-extrabold text-[#f5f3ee] tabular-nums">{stats.total}</p>
        </div>
        {isAdmin && (
          <>
            <div className="sikabima-card p-4">
              <p className="text-xs text-[#a39e93]">Sudah Terkirim</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-400 tabular-nums">{stats.terkirim}</p>
            </div>
            <div className="sikabima-card p-4">
              <p className="text-xs text-[#a39e93]">Masih Draft</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-400 tabular-nums">{stats.draft}</p>
            </div>
          </>
        )}
        <div className="sikabima-card p-4">
          <p className="text-xs text-[#a39e93]">{isAdmin ? 'Total Gaji Bersih' : 'Total Diterima (Filter)'}</p>
          <p className="mt-1 text-lg sm:text-xl font-extrabold text-gold-300 tabular-nums truncate">
            {formatRupiah(stats.sumBersih)}
          </p>
        </div>
      </div>

      {/* Admin Input Form */}
      {isAdmin && showForm && (
        <section className="sikabima-card p-5 sm:p-6 space-y-5 print:hidden">
          <div className="flex items-center justify-between gap-2 border-b border-gold-500/15 pb-3">
            <div className="flex items-center gap-2.5">
              <Wallet className="h-5 w-5 text-gold-400" />
              <h3 className="text-base font-bold text-[#f5f3ee]">
                {editingId ? `Edit Slip Gaji (${editingId})` : 'Form Input Slip Gaji Baru'}
              </h3>
            </div>
          </div>

          {/* Employee selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#c9c3b6]">Pilih Cepat dari Data Karyawan</label>
              <select
                value={employees.some((e) => e.email.toLowerCase() === form.email.toLowerCase()) ? form.email : ''}
                onChange={(e) => handleSelectEmployeePreset(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3 py-2.5 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              >
                <option value="">-- Pilih Karyawan --</option>
                {employees.map((emp) => (
                  <option key={emp.email} value={emp.email}>
                    {emp.nama} ({emp.email}){emp.geoTagName ? ` · ${emp.geoTagName}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Periode Bulan *</label>
              <input
                type="month"
                value={form.periode}
                onChange={(e) => setForm({ ...form, periode: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3 py-2.5 font-mono text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Tanggal Terbit</label>
              <input
                type="date"
                value={form.tanggalTerbit}
                onChange={(e) => setForm({ ...form, tanggalTerbit: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3 py-2.5 font-mono text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Email Karyawan *</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="karyawan@gmail.com"
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3 py-2 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Nama Karyawan *</label>
              <input
                type="text"
                value={form.nama}
                onChange={(e) => setForm({ ...form, nama: e.target.value })}
                placeholder="Nama lengkap"
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3 py-2 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">NIK / Jabatan</label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={form.nik}
                  onChange={(e) => setForm({ ...form, nik: e.target.value })}
                  placeholder="NIK"
                  className="w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-2.5 py-2 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                />
                <input
                  type="text"
                  value={form.jabatan}
                  onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                  placeholder="Jabatan"
                  className="w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-2.5 py-2 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Site / Penempatan</label>
              <input
                list="sikabima-payroll-sites"
                type="text"
                value={form.site}
                onChange={(e) => setForm({ ...form, site: e.target.value })}
                placeholder="Pilih / ketik site"
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3 py-2 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
              <datalist id="sikabima-payroll-sites">
                {sites.map((s) => (
                  <option key={s.id} value={s.name} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Earnings & Deductions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-1">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4 space-y-3">
              <p className="text-xs font-bold tracking-wide text-emerald-300">PENDAPATAN (IDR)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: 'gajiPokok', label: 'Gaji Pokok' },
                  { key: 'tunjanganJabatan', label: 'Tunjangan Jabatan' },
                  { key: 'tunjanganTransportMakan', label: 'Transport & Makan' },
                  { key: 'lembur', label: 'Lembur' },
                  { key: 'bonusInsentif', label: 'Bonus / Insentif' },
                ].map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-medium text-[#c9c3b6]">{field.label}</label>
                    <input
                      type="number"
                      min={0}
                      value={form[field.key as keyof SlipFormState] as number}
                      onChange={(e) =>
                        setForm({ ...form, [field.key]: Math.max(0, parseInt(e.target.value, 10) || 0) })
                      }
                      className="mt-1 w-full rounded-lg border border-emerald-500/25 bg-obsidian-950 px-3 py-2 font-mono text-sm text-[#f5f3ee] tabular-nums focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-emerald-500/20 pt-2.5 text-xs">
                <span className="text-[#c9c3b6]">Total Pendapatan</span>
                <span className="font-mono font-bold text-emerald-300 tabular-nums">{formatRupiah(totalPendapatan)}</span>
              </div>
            </div>

            <div className="rounded-xl border border-red-500/25 bg-red-500/[0.04] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold tracking-wide text-red-300">POTONGAN (IDR)</p>
                <button
                  type="button"
                  onClick={handleAddCustomDeduction}
                  className="inline-flex items-center gap-1 rounded-md border border-red-500/35 bg-obsidian-950 px-2.5 py-1 text-[11px] font-semibold text-red-200 hover:border-red-400 hover:bg-red-500/10 whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  <span>Tambah Potongan</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: 'potonganBpjsKesehatan', label: 'Potongan BPJS Kesehatan' },
                  { key: 'potonganBpjsKetenagakerjaan', label: 'Potongan BPJS Ketenagakerjaan' },
                  { key: 'potonganTerlambat', label: 'Potongan Terlambat / Absen' },
                  { key: 'potonganLain', label: 'Potongan Lain / Kasbon' },
                ].map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-medium text-[#c9c3b6]">{field.label}</label>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={(form[field.key as keyof SlipFormState] as number) || ''}
                      placeholder="0"
                      onChange={(e) =>
                        setForm({ ...form, [field.key]: Math.max(0, parseInt(e.target.value, 10) || 0) })
                      }
                      className="mt-1 w-full rounded-lg border border-red-500/25 bg-obsidian-950 px-3 py-2 font-mono text-sm text-[#f5f3ee] tabular-nums placeholder:text-[#6e695f] focus:border-red-400 focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              {form.potonganTambahan.length > 0 && (
                <div className="space-y-2 border-t border-red-500/15 pt-3">
                  <p className="text-[11px] font-semibold text-red-200/90">Potongan Tambahan</p>
                  {form.potonganTambahan.map((item) => (
                    <div key={item.id} className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={item.label}
                        onChange={(e) =>
                          handleUpdateCustomDeduction(item.id, { label: e.target.value })
                        }
                        placeholder="Nama potongan (mis. Koperasi, PPh 21, Seragam)"
                        className="flex-1 rounded-lg border border-red-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-red-400 focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min={0}
                          inputMode="numeric"
                          value={item.amount || ''}
                          placeholder="0"
                          onChange={(e) =>
                            handleUpdateCustomDeduction(item.id, {
                              amount: Math.max(0, parseInt(e.target.value, 10) || 0),
                            })
                          }
                          className="w-full sm:w-36 rounded-lg border border-red-500/25 bg-obsidian-950 px-3 py-2 font-mono text-xs text-[#f5f3ee] tabular-nums placeholder:text-[#6e695f] focus:border-red-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomDeduction(item.id)}
                          className="shrink-0 rounded-lg border border-red-500/30 bg-obsidian-950 px-2.5 py-2 text-red-300 hover:border-red-400 hover:bg-red-500/15"
                          aria-label="Hapus baris potongan"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-red-500/20 pt-2.5 text-xs">
                <span className="text-[#c9c3b6]">Total Potongan</span>
                <span className="font-mono font-bold text-red-300 tabular-nums">{formatRupiah(totalPotongan)}</span>
              </div>
            </div>
          </div>

          {/* Net Pay Summary & Notes */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-7">
              <label className="block text-xs font-medium text-[#c9c3b6]">Catatan Slip (Opsional)</label>
              <input
                type="text"
                value={form.catatan}
                onChange={(e) => setForm({ ...form, catatan: e.target.value })}
                placeholder="Contoh: Transfer via Mandiri tgl 25, termasuk lembur akhir pekan"
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-5 rounded-xl border border-gold-500/40 bg-gold-500/10 px-4 py-3 text-right">
              <p className="text-[11px] font-semibold tracking-wider text-gold-300">GAJI BERSIH (TAKE HOME PAY)</p>
              <p className="mt-0.5 font-mono text-2xl font-extrabold text-gold-200 tabular-nums">
                {formatRupiah(gajiBersih)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-gold-500/15 pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('Draft')}
              className="inline-flex items-center gap-2 rounded-lg border border-gold-500/35 bg-obsidian-850 px-4 py-2.5 text-xs font-semibold text-[#e5e1d8] hover:border-gold-400 disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              <span>Simpan sebagai Draft</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('Terkirim')}
              className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span>Simpan &amp; Kirim ke Karyawan</span>
            </button>
          </div>
        </section>
      )}

      {/* Filter Bar */}
      <div className="sikabima-card p-4 flex flex-col sm:flex-row sm:items-center gap-3 print:hidden">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9c9689]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isAdmin ? 'Cari nama, email, NIK, atau site...' : 'Cari periode atau site...'}
            className="w-full rounded-lg border border-gold-500/20 bg-obsidian-950 pl-9 pr-3 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
          />
        </div>

        <select
          value={periodeFilter}
          onChange={(e) => setPeriodeFilter(e.target.value)}
          className="rounded-lg border border-gold-500/20 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
        >
          <option value="all">Semua Periode</option>
          {availablePeriodes.map((p) => (
            <option key={p} value={p}>{formatPeriodeLabel(p)}</option>
          ))}
        </select>

        {isAdmin && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | PayrollStatus)}
            className="rounded-lg border border-gold-500/20 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
          >
            <option value="all">Semua Status</option>
            <option value="Terkirim">Terkirim</option>
            <option value="Draft">Draft</option>
          </select>
        )}
      </div>

      {/* Slips list */}
      <div className="space-y-3 print:hidden">
        {filteredSlips.length === 0 ? (
          <div className="sikabima-card p-10 text-center space-y-2">
            <Wallet className="mx-auto h-8 w-8 text-gold-500/60" />
            <p className="text-sm font-bold text-[#f5f3ee]">
              {isAdmin ? 'Belum ada slip gaji yang tercatat' : 'Belum ada slip gaji yang diterbitkan untuk akun Anda'}
            </p>
            <p className="text-xs text-[#9c9689]">
              {isAdmin
                ? 'Klik tombol "Input Slip Gaji" di atas untuk membuat slip gaji pertama.'
                : 'Slip gaji akan muncul otomatis setelah Admin menerbitkannya.'}
            </p>
          </div>
        ) : (
          filteredSlips.map((slip) => (
            <div
              key={slip.id}
              className="sikabima-card p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#f5f3ee]">{slip.nama}</span>
                  <span className="rounded-md border border-gold-500/30 bg-gold-500/10 px-2 py-0.5 text-[11px] font-semibold text-gold-300">
                    {formatPeriodeLabel(slip.periode)}
                  </span>
                  {isAdmin && (
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        slip.status === 'Terkirim'
                          ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {slip.status}
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-[#9c9689]">
                  {slip.email}
                  {slip.nik ? ` · NIK ${slip.nik}` : ''}
                  {slip.jabatan ? ` · ${slip.jabatan}` : ''}
                  {slip.site ? ` · ${slip.site}` : ''}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] tabular-nums">
                  <span className="text-emerald-300">Pendapatan: {formatRupiah(slip.totalPendapatan)}</span>
                  <span className="text-red-300">Potongan: {formatRupiah(slip.totalPotongan)}</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
                <div className="text-left md:text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#9c9689]">Gaji Bersih</p>
                  <p className="font-mono text-lg font-extrabold text-gold-300 tabular-nums">
                    {formatRupiah(slip.gajiBersih)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewSlip(slip)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Lihat Slip</span>
                  </button>

                  {isAdmin && (
                    <>
                      {slip.status === 'Draft' && (
                        <button
                          type="button"
                          onClick={() => handlePublishSlip(slip)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:border-emerald-400 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Kirim</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleStartEdit(slip)}
                        className="rounded-lg border border-gold-500/25 bg-obsidian-850 p-2 text-[#e5e1d8] hover:border-gold-400"
                        aria-label="Edit slip gaji"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestDeletePayroll(slip)}
                        className="rounded-lg border border-red-500/30 bg-obsidian-850 p-2 text-red-300 hover:border-red-400 hover:bg-red-500/10"
                        aria-label="Hapus slip gaji"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Printable Slip Preview Modal */}
      {previewSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm print:static print:bg-white print:p-0">
          <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-gold-500/40 bg-[#0b0a07] p-6 sm:p-8 text-[#f5f3ee] shadow-2xl print:max-h-none print:rounded-none print:border-0 print:bg-white print:text-black print:shadow-none">
            <div className="flex items-start justify-between gap-4 border-b border-gold-500/25 pb-4 print:border-gray-300">
              <div className="flex items-center gap-3.5">
                <SikabimaLogo size={54} />
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold tracking-wide text-gold-300 print:text-black">
                    PT SIGAP KARYA BINTANG MARUNDA
                  </h3>
                  <p className="text-xs font-semibold text-[#c9c3b6] print:text-gray-600">
                    SLIP GAJI KARYAWAN — {formatPeriodeLabel(previewSlip.periode).toUpperCase()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSlip(null)}
                className="rounded-lg border border-gold-500/30 bg-obsidian-900 p-2 text-gold-300 hover:border-gold-400 print:hidden"
                aria-label="Tutup pratinjau"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
              <div>
                <dt className="text-[#9c9689] print:text-gray-500">Nama Karyawan</dt>
                <dd className="font-bold text-[#f5f3ee] print:text-black">{previewSlip.nama}</dd>
              </div>
              <div>
                <dt className="text-[#9c9689] print:text-gray-500">Email</dt>
                <dd className="font-semibold text-[#e5e1d8] print:text-black break-all">{previewSlip.email}</dd>
              </div>
              <div>
                <dt className="text-[#9c9689] print:text-gray-500">NIK / Jabatan</dt>
                <dd className="font-semibold text-[#e5e1d8] print:text-black">
                  {previewSlip.nik || '—'} / {previewSlip.jabatan || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[#9c9689] print:text-gray-500">Site / Tanggal Terbit</dt>
                <dd className="font-semibold text-[#e5e1d8] print:text-black">
                  {previewSlip.site || '—'} · {previewSlip.tanggalTerbit || '—'}
                </dd>
              </div>
            </dl>

            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
              <div className="space-y-2 rounded-xl border border-gold-500/20 bg-obsidian-950/70 p-4 print:border-gray-300 print:bg-gray-50">
                <p className="font-bold text-emerald-300 print:text-emerald-800 border-b border-gold-500/15 pb-1.5 print:border-gray-300">
                  PENDAPATAN
                </p>
                {[
                  ['Gaji Pokok', previewSlip.gajiPokok],
                  ['Tunjangan Jabatan', previewSlip.tunjanganJabatan],
                  ['Transport & Makan', previewSlip.tunjanganTransportMakan],
                  ['Lembur', previewSlip.lembur],
                  ['Bonus / Insentif', previewSlip.bonusInsentif],
                ].map(([lbl, val]) => (
                  <div key={lbl as string} className="flex items-center justify-between">
                    <span className="text-[#c9c3b6] print:text-gray-700">{lbl as string}</span>
                    <span className="font-mono tabular-nums">{formatRupiah(val as number)}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between border-t border-gold-500/20 pt-2 font-bold text-emerald-300 print:border-gray-300 print:text-emerald-800">
                  <span>Total Pendapatan</span>
                  <span className="font-mono tabular-nums">{formatRupiah(previewSlip.totalPendapatan)}</span>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-gold-500/20 bg-obsidian-950/70 p-4 print:border-gray-300 print:bg-gray-50">
                <p className="font-bold text-red-300 print:text-red-800 border-b border-gold-500/15 pb-1.5 print:border-gray-300">
                  POTONGAN
                </p>
                {(() => {
                  const bpjs = getEffectiveBpjsSplit(previewSlip);
                  const rows: Array<[string, number]> = [
                    ['Potongan BPJS Kesehatan', bpjs.kesehatan],
                    ['Potongan BPJS Ketenagakerjaan', bpjs.ketenagakerjaan],
                    ['Potongan Terlambat / Absen', previewSlip.potonganTerlambat],
                    ['Potongan Lain / Kasbon', previewSlip.potonganLain],
                    ...(Array.isArray(previewSlip.potonganTambahan)
                      ? previewSlip.potonganTambahan
                          .filter((item) => item.label.trim() && Number(item.amount) > 0)
                          .map((item): [string, number] => [item.label.trim(), Number(item.amount) || 0])
                      : []),
                  ];
                  return rows.map(([lbl, val], idx) => (
                    <div key={`${lbl}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="text-[#c9c3b6] print:text-gray-700">{lbl}</span>
                      <span className="font-mono tabular-nums shrink-0">{formatRupiah(val)}</span>
                    </div>
                  ));
                })()}
                <div className="flex items-center justify-between border-t border-gold-500/20 pt-2 font-bold text-red-300 print:border-gray-300 print:text-red-800">
                  <span>Total Potongan</span>
                  <span className="font-mono tabular-nums">{formatRupiah(previewSlip.totalPotongan)}</span>
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between rounded-xl border border-gold-500/45 bg-gold-500/15 px-5 py-4 print:border-black print:bg-gray-100">
              <span className="text-xs sm:text-sm font-extrabold tracking-wide text-gold-200 print:text-black">
                GAJI BERSIH (TAKE HOME PAY)
              </span>
              <span className="font-mono text-xl sm:text-2xl font-extrabold text-gold-300 tabular-nums print:text-black">
                {formatRupiah(previewSlip.gajiBersih)}
              </span>
            </div>

            {previewSlip.catatan && (
              <p className="mt-4 text-xs text-[#c9c3b6] print:text-gray-700">
                <strong>Catatan:</strong> {previewSlip.catatan}
              </p>
            )}

            <div className="mt-6 flex items-center justify-between border-t border-gold-500/15 pt-4 print:hidden">
              <span className="font-mono text-[11px] text-[#9c9689]">{previewSlip.id}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewSlip(null)}
                  className="rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-[#e5e1d8]"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Cetak / Simpan PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
