import { useMemo, useState } from 'react';
import {
  CalendarOff,
  Stethoscope,
  Home,
  ArrowLeftRight,
  Plus,
  Search,
  Download,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Trash2,
  Loader2,
  AlertCircle,
  Send,
  X,
} from 'lucide-react';
import type {
  EmployeeProfile,
  LeaveCategory,
  LeaveRequest,
  LeaveStatus,
  OfficeSettings,
  SheetConnection,
} from '../types/attendance';
import { formatShortDate, getLocalDateString } from '../utils/format';
import { DEFAULT_SHIFTS } from '../services/storage';

interface LeaveViewProps {
  userName: string;
  userEmail: string;
  isAdmin: boolean;
  leaves: LeaveRequest[];
  employees: EmployeeProfile[];
  officeSettings: OfficeSettings;
  connection: SheetConnection;
  isLoading: boolean;
  leavesSheetSynced: boolean;
  onRefresh: () => void;
  onSubmitLeave: (req: LeaveRequest) => Promise<void>;
  onUpdateLeaveStatus: (req: LeaveRequest, nextStatus: LeaveStatus, catatanAdmin?: string) => Promise<void>;
  onRequestDeleteLeave: (req: LeaveRequest) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const CATEGORIES: Array<{ id: LeaveCategory; label: string; desc: string; icon: typeof Stethoscope }> = [
  { id: 'Sakit', label: 'Sakit', desc: 'Izin tidak masuk karena kondisi kesehatan', icon: Stethoscope },
  { id: 'Keperluan Keluarga', label: 'Keperluan Keluarga', desc: 'Izin urusan atau acara keluarga', icon: Home },
  { id: 'Tukar Jaga', label: 'Tukar Jaga', desc: 'Wajib mencantumkan email, nama & shift pengganti', icon: ArrowLeftRight },
];

function exportLeavesCsv(leaves: LeaveRequest[]) {
  const headers = [
    'ID',
    'Tanggal Pengajuan',
    'Email',
    'Nama',
    'Kategori',
    'Tanggal Mulai',
    'Tanggal Selesai',
    'Alasan',
    'Email Pengganti',
    'Nama Pengganti',
    'Shift Pengganti',
    'Status',
    'Catatan Admin',
    'Diproses Oleh',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const rows = leaves.map((lv) =>
    [
      lv.id,
      lv.tanggalPengajuan,
      lv.email,
      lv.nama,
      lv.kategori,
      lv.tanggalMulai,
      lv.tanggalSelesai,
      lv.alasan,
      lv.penggantiEmail || '',
      lv.penggantiNama || '',
      lv.penggantiShift || '',
      lv.status,
      lv.catatanAdmin || '',
      lv.diprosesOleh || '',
    ]
      .map(esc)
      .join(',')
  );
  const blob = new Blob([`\uFEFF${[headers.join(','), ...rows].join('\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SIKABIMA_Data_Cuti_${getLocalDateString()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function LeaveView({
  userName,
  userEmail,
  isAdmin,
  leaves,
  employees,
  officeSettings,
  connection,
  isLoading,
  leavesSheetSynced,
  onRefresh,
  onSubmitLeave,
  onUpdateLeaveStatus,
  onRequestDeleteLeave,
  onNotify,
}: LeaveViewProps) {
  const today = getLocalDateString();
  const shifts = useMemo(
    () => (officeSettings.shifts && officeSettings.shifts.length > 0 ? officeSettings.shifts : DEFAULT_SHIFTS),
    [officeSettings.shifts]
  );

  // Form state
  const [showForm, setShowForm] = useState(!isAdmin);
  const [applicantEmail, setApplicantEmail] = useState(userEmail);
  const [applicantName, setApplicantName] = useState(userName);
  const [kategori, setKategori] = useState<LeaveCategory>('Sakit');
  const [tanggalMulai, setTanggalMulai] = useState(today);
  const [tanggalSelesai, setTanggalSelesai] = useState(today);
  const [alasan, setAlasan] = useState('');
  const [penggantiEmail, setPenggantiEmail] = useState('');
  const [penggantiNama, setPenggantiNama] = useState('');
  const [penggantiShift, setPenggantiShift] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | LeaveCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LeaveStatus>('all');
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const visibleLeaves = useMemo(() => {
    const me = userEmail.trim().toLowerCase();
    return leaves.filter((lv) => {
      if (isAdmin) return true;
      return (
        lv.email.toLowerCase() === me ||
        (lv.penggantiEmail || '').toLowerCase() === me
      );
    });
  }, [leaves, isAdmin, userEmail]);

  const filteredLeaves = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleLeaves.filter((lv) => {
      if (categoryFilter !== 'all' && lv.kategori !== categoryFilter) return false;
      if (statusFilter !== 'all' && lv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        lv.nama.toLowerCase().includes(q) ||
        lv.email.toLowerCase().includes(q) ||
        lv.alasan.toLowerCase().includes(q) ||
        (lv.penggantiNama || '').toLowerCase().includes(q) ||
        (lv.penggantiEmail || '').toLowerCase().includes(q) ||
        (lv.penggantiShift || '').toLowerCase().includes(q)
      );
    });
  }, [visibleLeaves, search, categoryFilter, statusFilter]);

  const stats = useMemo(() => {
    return {
      total: visibleLeaves.length,
      menunggu: visibleLeaves.filter((l) => l.status === 'Menunggu').length,
      disetujui: visibleLeaves.filter((l) => l.status === 'Disetujui').length,
      tukarJaga: visibleLeaves.filter((l) => l.kategori === 'Tukar Jaga').length,
    };
  }, [visibleLeaves]);

  const handleSelectApplicantFromList = (email: string) => {
    if (!email) {
      setApplicantEmail(userEmail);
      setApplicantName(userName);
      return;
    }
    const found = employees.find((e) => e.email.toLowerCase() === email.toLowerCase());
    if (found) {
      setApplicantEmail(found.email);
      setApplicantName(found.nama);
    }
  };

  const handleSelectReplacementFromList = (email: string) => {
    if (!email) return;
    const found = employees.find((e) => e.email.toLowerCase() === email.toLowerCase());
    if (found) {
      setPenggantiEmail(found.email);
      setPenggantiNama(found.nama);
      const shiftLabel = found.shiftName
        ? `${found.shiftName}${found.shiftStart && found.shiftEnd ? ` (${found.shiftStart}–${found.shiftEnd})` : ''}`
        : found.shiftStart && found.shiftEnd
          ? `${found.shiftStart}–${found.shiftEnd}`
          : '';
      if (shiftLabel) setPenggantiShift(shiftLabel);
    }
  };

  const resetForm = () => {
    setApplicantEmail(userEmail);
    setApplicantName(userName);
    setKategori('Sakit');
    setTanggalMulai(today);
    setTanggalSelesai(today);
    setAlasan('');
    setPenggantiEmail('');
    setPenggantiNama('');
    setPenggantiShift('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tanggalMulai || !tanggalSelesai) {
      onNotify('error', 'Tanggal wajib diisi', 'Pilih tanggal mulai dan tanggal selesai.');
      return;
    }
    if (tanggalSelesai < tanggalMulai) {
      onNotify('error', 'Rentang tanggal tidak valid', 'Tanggal selesai tidak boleh sebelum tanggal mulai.');
      return;
    }
    if (!alasan.trim()) {
      onNotify('error', 'Alasan wajib diisi', 'Tuliskan alasan atau keterangan pengajuan.');
      return;
    }

    if (kategori === 'Tukar Jaga') {
      const cleanRepEmail = penggantiEmail.trim().toLowerCase();
      if (!cleanRepEmail || !cleanRepEmail.includes('@')) {
        onNotify(
          'error',
          'Email pengganti wajib diisi',
          'Masukkan alamat email Google karyawan yang menggantikan jaga.'
        );
        return;
      }
      if (!penggantiNama.trim()) {
        onNotify(
          'error',
          'Nama karyawan pengganti wajib diisi',
          'Tuliskan nama lengkap karyawan yang menggantikan jaga.'
        );
        return;
      }
      if (!penggantiShift.trim()) {
        onNotify(
          'error',
          'Shift pengganti wajib diisi',
          'Pilih atau ketik shift karyawan yang menggantikan jaga.'
        );
        return;
      }
    }

    const reqEmail = (isAdmin ? applicantEmail : userEmail).trim().toLowerCase();
    const myProfile = employees.find((emp) => emp.email.toLowerCase() === reqEmail);
    const reqName = isAdmin
      ? applicantName.trim() || myProfile?.nama || reqEmail.split('@')[0]
      : myProfile?.nama || userName;

    const payload: LeaveRequest = {
      id: `CTI-${today.replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      tanggalPengajuan: today,
      email: reqEmail,
      nama: reqName,
      kategori,
      tanggalMulai,
      tanggalSelesai,
      alasan: alasan.trim(),
      ...(kategori === 'Tukar Jaga'
        ? {
            penggantiEmail: penggantiEmail.trim().toLowerCase(),
            penggantiNama: penggantiNama.trim(),
            penggantiShift: penggantiShift.trim(),
          }
        : {}),
      status: isAdmin ? 'Disetujui' : 'Menunggu',
      diprosesOleh: isAdmin ? userEmail : undefined,
    };

    setSubmitting(true);
    try {
      await onSubmitLeave(payload);
      resetForm();
      if (isAdmin) setShowForm(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (req: LeaveRequest, nextStatus: LeaveStatus) => {
    setBusyId(req.id);
    try {
      await onUpdateLeaveStatus(req, nextStatus, reviewNote.trim() || undefined);
      setReviewingId(null);
      setReviewNote('');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="sikabima-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#f5f3ee]">
              Pengajuan Cuti, Izin &amp; Tukar Jaga
            </h2>
            <p className="text-xs text-[#a39e93]">
              Kategori: <strong className="text-[#f5f3ee]">Sakit</strong>,{' '}
              <strong className="text-[#f5f3ee]">Keperluan Keluarga</strong>, dan{' '}
              <strong className="text-gold-300">Tukar Jaga</strong> (wajib email, nama &amp; shift pengganti).
              Terhubung ke tab <strong className="text-gold-300">Cuti</strong> di {connection.spreadsheetTitle}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
            {isAdmin && filteredLeaves.length > 0 && (
              <button
                type="button"
                onClick={() => exportLeavesCsv(filteredLeaves)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-[#e5e1d8] hover:border-gold-400 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs whitespace-nowrap"
            >
              {showForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{showForm ? 'Tutup Form' : 'Ajukan Cuti / Tukar Jaga'}</span>
            </button>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 px-4 py-3">
            <span className="text-xs text-[#a39e93]">Total Pengajuan</span>
            <p className="mt-1 font-mono text-2xl font-extrabold text-gold-300 tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 px-4 py-3">
            <span className="text-xs text-[#a39e93]">Menunggu</span>
            <p className="mt-1 font-mono text-2xl font-extrabold text-amber-300 tabular-nums">
              {stats.menunggu}
            </p>
          </div>
          <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 px-4 py-3">
            <span className="text-xs text-[#a39e93]">Disetujui</span>
            <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-300 tabular-nums">
              {stats.disetujui}
            </p>
          </div>
          <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 px-4 py-3">
            <span className="text-xs text-[#a39e93]">Tukar Jaga</span>
            <p className="mt-1 font-mono text-2xl font-extrabold text-[#f5f3ee] tabular-nums">
              {stats.tukarJaga}
            </p>
          </div>
        </div>

        {connection.mode === 'apps_script' && !leavesSheetSynced && isAdmin && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <span>
              Endpoint Apps Script Anda saat ini belum mengirim field <code>leaves</code> (tab <strong>Cuti</strong>). Pengajuan tetap tersimpan lokal sementara — untuk sinkron dua arah ke Google Sheet, salin ulang <strong>Code.gs</strong> terbaru dari menu <strong>Pengaturan</strong> lalu deploy <strong>New version</strong> pada Web App (<code>/exec</code>).
            </span>
          </div>
        )}
      </section>

      {/* Submission Form */}
      {showForm && (
        <form onSubmit={handleSubmit} className="sikabima-card border-gold-400/40 p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="text-base font-bold text-gold-300">
              Form Pengajuan Cuti / Tukar Jaga
            </h3>
            <p className="text-xs text-[#a39e93]">
              Pilih kategori pengajuan di bawah ini. Untuk <strong className="text-[#f5f3ee]">Tukar Jaga</strong>, data karyawan pengganti wajib diisi lengkap.
            </p>
          </div>

          {/* Category selector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const active = kategori === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setKategori(cat.id)}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
                    active
                      ? 'border-gold-400 bg-gold-500/12 text-[#f5f3ee]'
                      : 'border-gold-500/20 bg-obsidian-950/70 text-[#a39e93] hover:border-gold-500/40'
                  }`}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                      active
                        ? 'border-gold-400 bg-gold-500 text-[#090805]'
                        : 'border-gold-500/25 bg-obsidian-900 text-gold-400'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className={`text-sm font-bold ${active ? 'text-gold-300' : 'text-[#f5f3ee]'}`}>
                      {cat.label}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#9c9689]">{cat.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {isAdmin && employees.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-[#c9c3b6]">
                  Atas Nama Karyawan
                </label>
                <select
                  value={applicantEmail}
                  onChange={(e) => handleSelectApplicantFromList(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                >
                  <option value={userEmail}>{userName} (Saya sendiri)</option>
                  {employees
                    .filter((emp) => emp.email.toLowerCase() !== userEmail.toLowerCase())
                    .map((emp) => (
                      <option key={emp.email} value={emp.email}>
                        {emp.nama} — {emp.email}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Tanggal Mulai *</label>
              <input
                type="date"
                required
                value={tanggalMulai}
                onChange={(e) => {
                  setTanggalMulai(e.target.value);
                  if (e.target.value > tanggalSelesai) setTanggalSelesai(e.target.value);
                }}
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 font-mono text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Tanggal Selesai *</label>
              <input
                type="date"
                required
                min={tanggalMulai}
                value={tanggalSelesai}
                onChange={(e) => setTanggalSelesai(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 font-mono text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Required Replacement Employee section for Tukar Jaga */}
          {kategori === 'Tukar Jaga' && (
            <div className="rounded-xl border border-gold-400/40 bg-[#141108] p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="h-4 w-4 text-gold-400 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-gold-300">
                      Data Karyawan Pengganti (Wajib untuk Tukar Jaga)
                    </p>
                    <p className="text-[11px] text-[#a39e93]">
                      Masukkan email, nama lengkap, dan shift karyawan yang menggantikan tugas Anda.
                    </p>
                  </div>
                </div>

                {employees.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      handleSelectReplacementFromList(e.target.value);
                      e.target.value = '';
                    }}
                    className="rounded-lg border border-gold-500/35 bg-obsidian-950 px-3 py-1.5 text-xs text-gold-300 focus:border-gold-400 focus:outline-none"
                  >
                    <option value="">Isi cepat dari Data Karyawan...</option>
                    {employees
                      .filter((emp) => emp.email.toLowerCase() !== (isAdmin ? applicantEmail : userEmail).toLowerCase())
                      .map((emp) => (
                        <option key={emp.email} value={emp.email}>
                          {emp.nama} ({emp.shiftName || emp.shiftStart || 'Default'})
                        </option>
                      ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gold-300">
                    Email Karyawan Pengganti *
                  </label>
                  <input
                    type="email"
                    required
                    value={penggantiEmail}
                    onChange={(e) => setPenggantiEmail(e.target.value)}
                    placeholder="pengganti@gmail.com"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/35 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gold-300">
                    Nama Karyawan Pengganti *
                  </label>
                  <input
                    type="text"
                    required
                    value={penggantiNama}
                    onChange={(e) => setPenggantiNama(e.target.value)}
                    placeholder="Nama lengkap pengganti"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/35 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gold-300">
                    Shift Pengganti *
                  </label>
                  <input
                    type="text"
                    required
                    list="sikabima-shift-options"
                    value={penggantiShift}
                    onChange={(e) => setPenggantiShift(e.target.value)}
                    placeholder="Contoh: Shift Pagi (07:00–15:00)"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/35 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                  />
                  <datalist id="sikabima-shift-options">
                    {shifts.map((s) => (
                      <option
                        key={s.id}
                        value={`${s.name} (${s.shiftStart}–${s.shiftEnd})`}
                      />
                    ))}
                  </datalist>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#c9c3b6]">
              Alasan / Keterangan *
            </label>
            <textarea
              required
              rows={3}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder={
                kategori === 'Sakit'
                  ? 'Contoh: Demam dan istirahat sesuai anjuran dokter.'
                  : kategori === 'Keperluan Keluarga'
                    ? 'Contoh: Menghadiri acara keluarga / urusan mendesak.'
                    : 'Contoh: Tukar jadwal jaga Pos Gate 1 untuk tanggal tersebut.'
              }
              className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 p-3 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-gold-500/15 pt-4">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-gold-500/25 bg-obsidian-850 px-4 py-2 text-xs font-semibold text-[#c9c3b6] hover:text-[#f5f3ee]"
            >
              Reset
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{isAdmin ? 'Simpan Pengajuan' : 'Kirim Pengajuan'}</span>
            </button>
          </div>
        </form>
      )}

      {/* List & Filters */}
      <section className="sikabima-card p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8c867a]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, email, alasan, atau pengganti..."
              className="w-full rounded-lg border border-gold-500/25 bg-obsidian-950 pl-9 pr-3 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | LeaveCategory)}
            className="rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
          >
            <option value="all">Semua Kategori</option>
            <option value="Sakit">Sakit</option>
            <option value="Keperluan Keluarga">Keperluan Keluarga</option>
            <option value="Tukar Jaga">Tukar Jaga</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | LeaveStatus)}
            className="rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
          >
            <option value="all">Semua Status</option>
            <option value="Menunggu">Menunggu</option>
            <option value="Disetujui">Disetujui</option>
            <option value="Ditolak">Ditolak</option>
          </select>
        </div>

        <div className="space-y-3">
          {filteredLeaves.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-gold-500/15 bg-obsidian-950/60 p-10 text-center">
              <CalendarOff className="h-8 w-8 text-gold-500/60" />
              <p className="mt-3 text-sm font-semibold text-[#f5f3ee]">
                Belum ada pengajuan cuti atau tukar jaga
              </p>
              <p className="mt-1 text-xs text-[#a39e93]">
                Pengajuan kategori Sakit, Keperluan Keluarga, dan Tukar Jaga akan tampil di sini.
              </p>
            </div>
          ) : (
            filteredLeaves.map((lv) => {
              const isReplacementMe =
                !isAdmin &&
                (lv.penggantiEmail || '').toLowerCase() === userEmail.trim().toLowerCase() &&
                lv.email.toLowerCase() !== userEmail.trim().toLowerCase();
              const isReviewing = reviewingId === lv.id;
              return (
                <article
                  key={lv.id}
                  className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-[#f5f3ee]">{lv.nama}</span>
                        <span className="text-xs font-semibold text-gold-300">
                          · {lv.kategori}
                        </span>
                        {isReplacementMe && (
                          <span className="rounded bg-gold-500/20 px-2 py-0.5 text-[10px] font-bold text-gold-300">
                            Anda sebagai Pengganti
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#9c9689]">{lv.email}</p>
                      <p className="font-mono text-xs text-[#c9c3b6] tabular-nums">
                        {formatShortDate(lv.tanggalMulai)}
                        {lv.tanggalSelesai !== lv.tanggalMulai
                          ? ` s/d ${formatShortDate(lv.tanggalSelesai)}`
                          : ''}
                        <span className="text-[#787266]"> · Diajukan {formatShortDate(lv.tanggalPengajuan)}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold ${
                          lv.status === 'Disetujui'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : lv.status === 'Ditolak'
                              ? 'bg-red-500/15 text-red-300'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {lv.status === 'Disetujui' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : lv.status === 'Ditolak' ? (
                          <XCircle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        <span>{lv.status}</span>
                      </span>

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => onRequestDeleteLeave(lv)}
                          className="rounded-lg border border-red-500/25 bg-obsidian-850 p-1.5 text-red-300 hover:border-red-400"
                          aria-label={`Hapus pengajuan ${lv.nama}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-[#e5e1d8]">{lv.alasan}</p>

                  {lv.kategori === 'Tukar Jaga' && (
                    <div className="rounded-lg border border-gold-500/25 bg-[#12100a] px-3.5 py-2.5 text-xs">
                      <p className="font-semibold text-gold-300">Karyawan Pengganti:</p>
                      <p className="mt-0.5 text-[#e5e1d8]">
                        <strong>{lv.penggantiNama || '—'}</strong> ({lv.penggantiEmail || '—'})
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#c9c3b6]">
                        Shift Pengganti: {lv.penggantiShift || '—'}
                      </p>
                    </div>
                  )}

                  {lv.catatanAdmin && (
                    <p className="text-xs text-[#a39e93] italic">
                      Catatan Admin: &ldquo;{lv.catatanAdmin}&rdquo;
                      {lv.diprosesOleh ? ` — ${lv.diprosesOleh}` : ''}
                    </p>
                  )}

                  {isAdmin && lv.status === 'Menunggu' && (
                    <div className="border-t border-gold-500/15 pt-3">
                      {isReviewing ? (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={reviewNote}
                            onChange={(e) => setReviewNote(e.target.value)}
                            placeholder="Catatan keputusan Admin (opsional)"
                            className="flex-1 rounded-lg border border-gold-500/25 bg-obsidian-900 px-3 py-1.5 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busyId === lv.id}
                              onClick={() => handleDecision(lv, 'Disetujui')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Setujui</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === lv.id}
                              onClick={() => handleDecision(lv, 'Ditolak')}
                              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Tolak</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewingId(null);
                                setReviewNote('');
                              }}
                              className="rounded-lg border border-gold-500/25 px-2.5 py-1.5 text-xs text-[#a39e93] hover:text-[#f5f3ee]"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setReviewingId(lv.id);
                              setReviewNote('');
                            }}
                            className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs"
                          >
                            <span>Proses Persetujuan</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
