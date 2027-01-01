import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Loader2,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  EmployeeProfile,
  GeoTagLocation,
  LeaveRequest,
  OfficeSettings,
  ShiftSchedule,
} from '../types/attendance';
import {
  formatShortDate,
  getAllGeoTags,
  getShiftsForSite,
  isShiftGlobal,
  isShiftOvernight,
  resolveEmployeeSchedule,
  shiftMatchesSite,
} from '../utils/format';

interface ShiftsViewProps {
  userName: string;
  userEmail: string;
  isAdmin: boolean;
  employees: EmployeeProfile[];
  leaves: LeaveRequest[];
  officeSettings: OfficeSettings;
  isLoading: boolean;
  onRefresh: () => void;
  onSaveOfficeSettings: (next: OfficeSettings) => void;
  onUpsertEmployee: (emp: EmployeeProfile) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const DEFAULT_FALLBACK_SHIFT = (settings: OfficeSettings): ShiftSchedule => ({
  id: 'shift-default',
  name: 'Shift Reguler',
  shiftStart: settings.shiftStart || '08:00',
  shiftEnd: settings.shiftEnd || '17:00',
  lateToleranceMinutes: settings.lateToleranceMinutes ?? 15,
});

function formatDurationHours(start: string, end: string): string {
  const [sh = 8, sm = 0] = (start || '08:00').split(':').map(Number);
  const [eh = 17, em = 0] = (end || '17:00').split(':').map(Number);
  let startMin = (Number.isFinite(sh) ? sh : 8) * 60 + (Number.isFinite(sm) ? sm : 0);
  let endMin = (Number.isFinite(eh) ? eh : 17) * 60 + (Number.isFinite(em) ? em : 0);
  if (endMin <= startMin) endMin += 1440;
  const diff = endMin - startMin;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  return mins > 0 ? `${hrs} jam ${mins} mnt` : `${hrs} jam`;
}

function employeeMatchesSite(emp: EmployeeProfile, site: GeoTagLocation): boolean {
  const eId = (emp.geoTagId || '').trim().toLowerCase();
  const eName = (emp.geoTagName || '').trim().toLowerCase();
  const sId = site.id.trim().toLowerCase();
  const sName = site.name.trim().toLowerCase();
  if (eId && eId === sId) return true;
  if (eName && eName === sName) return true;
  return false;
}

function employeeUsesShift(emp: EmployeeProfile, shift: ShiftSchedule): boolean {
  if (emp.shiftId && emp.shiftId === shift.id) return true;
  if (!emp.shiftId && emp.shiftName && emp.shiftName.trim().toLowerCase() === shift.name.trim().toLowerCase()) {
    if (isShiftGlobal(shift)) return true;
    return shiftMatchesSite(shift, emp.geoTagName, emp.geoTagId);
  }
  return false;
}

export function ShiftsView({
  userName,
  userEmail,
  isAdmin,
  employees,
  leaves,
  officeSettings,
  isLoading,
  onRefresh,
  onSaveOfficeSettings,
  onUpsertEmployee,
  onNotify,
}: ShiftsViewProps) {
  const geoTags = useMemo(() => getAllGeoTags(officeSettings), [officeSettings]);
  const shifts = useMemo<ShiftSchedule[]>(
    () =>
      officeSettings.shifts && officeSettings.shifts.length > 0
        ? officeSettings.shifts
        : [DEFAULT_FALLBACK_SHIFT(officeSettings)],
    [officeSettings]
  );

  // Admin filter & form state
  const [siteFilter, setSiteFilter] = useState<string>('all'); // 'all' | 'global' | geoTag.id
  const [showForm, setShowForm] = useState(false);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [siteIdInput, setSiteIdInput] = useState(''); // '' = Global
  const [startInput, setStartInput] = useState('08:00');
  const [endInput, setEndInput] = useState('17:00');
  const [tolInput, setTolInput] = useState('15');
  const [assigningEmail, setAssigningEmail] = useState<string | null>(null);

  const formRef = useRef<HTMLFormElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);

  // Current employee profile & active schedule (used in Karyawan view)
  const myProfile = useMemo(
    () =>
      employees.find(
        (e) => e.email.trim().toLowerCase() === userEmail.trim().toLowerCase()
      ) || null,
    [employees, userEmail]
  );

  const mySchedule = useMemo(
    () => resolveEmployeeSchedule(userEmail, employees, officeSettings),
    [userEmail, employees, officeSettings]
  );

  const mySiteLabel = myProfile?.geoTagName || mySchedule.siteName || 'Semua Site / Kantor Pusat';

  const myAvailableShifts = useMemo(() => {
    if (!myProfile?.geoTagName && !myProfile?.geoTagId) {
      return shifts;
    }
    return getShiftsForSite(officeSettings, myProfile.geoTagName, myProfile.geoTagId);
  }, [officeSettings, shifts, myProfile]);

  const mySwapRequests = useMemo(() => {
    const emailLower = userEmail.trim().toLowerCase();
    return leaves
      .filter((lv) => {
        if (lv.kategori !== 'Tukar Jaga') return false;
        const owner = (lv.email || '').trim().toLowerCase();
        const sub = (lv.penggantiEmail || '').trim().toLowerCase();
        return owner === emailLower || sub === emailLower;
      })
      .sort((a, b) => b.tanggalMulai.localeCompare(a.tanggalMulai));
  }, [leaves, userEmail]);

  // Admin grouped shifts & stats
  const globalShifts = useMemo(() => shifts.filter((s) => isShiftGlobal(s)), [shifts]);
  const siteSpecificShiftsCount = shifts.length - globalShifts.length;

  const groupedShifts = useMemo(() => {
    const groups: Array<{
      key: string;
      label: string;
      site?: GeoTagLocation;
      isGlobal: boolean;
      items: ShiftSchedule[];
      employeeCount: number;
    }> = [];

    if (siteFilter === 'all' || siteFilter === 'global') {
      groups.push({
        key: 'global',
        label: 'Semua Site (Global)',
        isGlobal: true,
        items: globalShifts,
        employeeCount: employees.filter((e) => !e.geoTagName && !e.geoTagId).length,
      });
    }

    for (const site of geoTags) {
      if (siteFilter !== 'all' && siteFilter !== site.id) continue;
      const items = shifts.filter((s) => shiftMatchesSite(s, site.name, site.id));
      const empCount = employees.filter((e) => employeeMatchesSite(e, site)).length;
      groups.push({
        key: site.id,
        label: site.name,
        site,
        isGlobal: false,
        items,
        employeeCount: empCount,
      });
    }

    return groups;
  }, [siteFilter, globalShifts, geoTags, shifts, employees]);

  const filteredEmployeesForAssignment = useMemo(() => {
    if (siteFilter === 'all') return employees;
    if (siteFilter === 'global') {
      return employees.filter((e) => !e.geoTagName && !e.geoTagId);
    }
    const targetSite = geoTags.find((g) => g.id === siteFilter);
    if (!targetSite) return employees;
    return employees.filter((e) => employeeMatchesSite(e, targetSite));
  }, [employees, siteFilter, geoTags]);

  const openAddForm = (presetSiteId?: string) => {
    setEditingShiftId(null);
    setNameInput('');
    const nextSite =
      presetSiteId !== undefined
        ? presetSiteId
        : siteFilter !== 'all' && siteFilter !== 'global'
          ? siteFilter
          : '';
    setSiteIdInput(nextSite);
    setStartInput('08:00');
    setEndInput('17:00');
    setTolInput(String(officeSettings.lateToleranceMinutes ?? 15));
    setShowForm(true);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      nameRef.current?.focus();
    }, 60);
  };

  const openEditForm = (s: ShiftSchedule) => {
    setEditingShiftId(s.id);
    setNameInput(s.name);
    let resolvedSiteId = '';
    if (s.siteId && geoTags.some((g) => g.id === s.siteId)) {
      resolvedSiteId = s.siteId;
    } else if (s.siteName) {
      const found = geoTags.find(
        (g) => g.name.trim().toLowerCase() === s.siteName!.trim().toLowerCase()
      );
      resolvedSiteId = found?.id || '';
    }
    setSiteIdInput(resolvedSiteId);
    setStartInput(s.shiftStart || '08:00');
    setEndInput(s.shiftEnd || '17:00');
    setTolInput(String(s.lateToleranceMinutes ?? 15));
    setShowForm(true);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      nameRef.current?.focus();
    }, 60);
  };

  const resetForm = () => {
    setEditingShiftId(null);
    setNameInput('');
    setSiteIdInput('');
    setStartInput('08:00');
    setEndInput('17:00');
    setTolInput('15');
    setShowForm(false);
  };

  const handleSaveShift = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameInput.trim();
    if (!cleanName) {
      onNotify('error', 'Nama shift wajib diisi');
      return;
    }
    const chosenSite = siteIdInput ? geoTags.find((g) => g.id === siteIdInput) : undefined;
    const tolParsed = parseInt(tolInput, 10);
    const tolValue = Number.isFinite(tolParsed) ? Math.max(0, tolParsed) : 15;

    const duplicate = shifts.find((s) => {
      if (editingShiftId && s.id === editingShiftId) return false;
      const sameName = s.name.trim().toLowerCase() === cleanName.toLowerCase();
      const sameSite = chosenSite
        ? shiftMatchesSite(s, chosenSite.name, chosenSite.id)
        : isShiftGlobal(s);
      return sameName && sameSite;
    });
    if (duplicate) {
      onNotify(
        'error',
        'Nama shift sudah ada di lokasi ini',
        `Shift "${cleanName}" sudah terdaftar untuk ${chosenSite ? chosenSite.name : 'Semua Site (Global)'}.`
      );
      return;
    }

    const id =
      editingShiftId ||
      `shift-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now()
        .toString(36)
        .slice(-4)}`;

    const nextItem: ShiftSchedule = {
      id,
      name: cleanName,
      shiftStart: startInput || '08:00',
      shiftEnd: endInput || '17:00',
      lateToleranceMinutes: tolValue,
      siteId: chosenSite?.id || undefined,
      siteName: chosenSite?.name || undefined,
    };

    const nextShifts = editingShiftId
      ? shifts.map((s) => (s.id === editingShiftId ? nextItem : s))
      : [...shifts, nextItem];

    onSaveOfficeSettings({ ...officeSettings, shifts: nextShifts });
    resetForm();
  };

  const handleDeleteShift = (shift: ShiftSchedule) => {
    if (shifts.length <= 1) {
      onNotify('error', 'Minimal harus ada 1 jadwal shift');
      return;
    }
    const nextShifts = shifts.filter((s) => s.id !== shift.id);
    onSaveOfficeSettings({ ...officeSettings, shifts: nextShifts });
  };

  const handleSetDefaultShift = (s: ShiftSchedule) => {
    onSaveOfficeSettings({
      ...officeSettings,
      shiftStart: s.shiftStart,
      shiftEnd: s.shiftEnd,
      lateToleranceMinutes: s.lateToleranceMinutes,
    });
  };

  const handleAssignEmployeeShift = async (emp: EmployeeProfile, shiftId: string) => {
    setAssigningEmail(emp.email);
    try {
      if (!shiftId) {
        await onUpsertEmployee({
          ...emp,
          shiftId: undefined,
          shiftName: undefined,
          shiftStart: undefined,
          shiftEnd: undefined,
          lateToleranceMinutes: undefined,
          updatedAt: new Date().toISOString(),
        });
        return;
      }
      const chosen = shifts.find((s) => s.id === shiftId);
      if (!chosen) return;
      await onUpsertEmployee({
        ...emp,
        shiftId: chosen.id,
        shiftName: chosen.name,
        shiftStart: chosen.shiftStart,
        shiftEnd: chosen.shiftEnd,
        lateToleranceMinutes: chosen.lateToleranceMinutes,
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setAssigningEmail(null);
    }
  };

  const previewOvernight = isShiftOvernight(startInput, endInput);
  const previewDuration = formatDurationHours(startInput, endInput);

  // =========================================================================
  // KARYAWAN VIEW (READ-ONLY)
  // =========================================================================
  if (!isAdmin) {
    const activeOvernight = isShiftOvernight(mySchedule.shiftStart, mySchedule.shiftEnd);
    return (
      <div className="space-y-6">
        {/* Highlight: Active Shift Card */}
        <section className="sikabima-card overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6 bg-gradient-to-br from-gold-500/12 via-obsidian-900 to-obsidian-950 border-b border-gold-500/15">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold-300">
                <CalendarClock className="h-4 w-4" />
                <span>Shift Aktif Anda</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#f5f3ee]">
                {mySchedule.shiftName}
              </h2>
              <p className="inline-flex items-center gap-1.5 text-xs text-[#c9c3b6]">
                <Building2 className="h-3.5 w-3.5 text-gold-400" />
                <span>Site Penempatan: {mySiteLabel}</span>
              </p>
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/30 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-gold-500/15">
            <div className="p-4 sm:p-5">
              <p className="text-[11px] font-medium text-[#9c9689]">Jam Masuk (IN)</p>
              <p className="mt-1 font-mono text-xl font-extrabold text-emerald-300 tabular-nums">
                {mySchedule.shiftStart}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-[11px] font-medium text-[#9c9689]">Jam Pulang (OUT)</p>
              <p className="mt-1 font-mono text-xl font-extrabold text-gold-300 tabular-nums">
                {mySchedule.shiftEnd}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-[11px] font-medium text-[#9c9689]">Toleransi Terlambat</p>
              <p className="mt-1 font-mono text-xl font-extrabold text-[#f5f3ee] tabular-nums">
                +{mySchedule.lateToleranceMinutes} <span className="text-xs font-semibold text-[#a39e93]">mnt</span>
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-[11px] font-medium text-[#9c9689]">Durasi &amp; Jenis</p>
              <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-bold text-[#f5f3ee]">
                {activeOvernight ? (
                  <>
                    <Moon className="h-4 w-4 text-sky-300 shrink-0" />
                    <span>Lintas Hari</span>
                  </>
                ) : (
                  <>
                    <Sun className="h-4 w-4 text-gold-400 shrink-0" />
                    <span>Reguler</span>
                  </>
                )}
              </p>
              <p className="text-[11px] text-[#a39e93]">
                {formatDurationHours(mySchedule.shiftStart, mySchedule.shiftEnd)}
              </p>
            </div>
          </div>

          <div className="border-t border-gold-500/15 bg-obsidian-950/60 px-5 py-3 text-xs text-[#a39e93]">
            Karyawan: <span className="font-semibold text-[#f5f3ee]">{myProfile?.nama || userName}</span>
            {myProfile?.nik ? ` · NIK ${myProfile.nik}` : ''}
            {myProfile?.jabatan ? ` · ${myProfile.jabatan}` : ''}
            {myProfile?.unit ? ` · ${myProfile.unit}` : ''}
          </div>
        </section>

        {/* Table: Shift schedule for employee's site */}
        <section className="sikabima-card overflow-hidden">
          <div className="border-b border-gold-500/15 p-5">
            <h3 className="text-base font-bold text-[#f5f3ee]">
              Jadwal Shift di {myProfile?.geoTagName || 'Site Anda'}
            </h3>
            <p className="mt-0.5 text-xs text-[#a39e93]">
              Daftar shift yang berlaku di lokasi penempatan Anda beserta shift global perusahaan.
            </p>
          </div>

          <div className="divide-y divide-gold-500/12">
            {myAvailableShifts.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#9c9689]">
                Belum ada jadwal shift terdaftar untuk site Anda.
              </div>
            ) : (
              myAvailableShifts.map((s) => {
                const overnight = isShiftOvernight(s.shiftStart, s.shiftEnd);
                const isActive =
                  (myProfile?.shiftId && myProfile.shiftId === s.id) ||
                  (!myProfile?.shiftId &&
                    mySchedule.shiftName.trim().toLowerCase() === s.name.trim().toLowerCase() &&
                    mySchedule.shiftStart === s.shiftStart &&
                    mySchedule.shiftEnd === s.shiftEnd);
                return (
                  <div
                    key={s.id}
                    className={`flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5 transition-colors ${
                      isActive ? 'bg-gold-500/10' : 'hover:bg-obsidian-900/60'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#f5f3ee]">{s.name}</span>
                        {isActive && (
                          <span className="rounded bg-gold-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold-300 border border-gold-500/35">
                            Shift Anda
                          </span>
                        )}
                        <span className="rounded bg-obsidian-850 px-2 py-0.5 text-[10px] font-semibold text-[#c9c3b6] border border-gold-500/15">
                          {isShiftGlobal(s) ? 'Semua Site' : s.siteName || 'Khusus Site'}
                        </span>
                      </div>
                      <p className="inline-flex items-center gap-1.5 text-xs text-[#a39e93]">
                        {overnight ? (
                          <Moon className="h-3.5 w-3.5 text-sky-300" />
                        ) : (
                          <Sun className="h-3.5 w-3.5 text-gold-400" />
                        )}
                        <span>
                          {overnight ? 'Shift Malam (Lintas Hari)' : 'Shift Reguler'} ·{' '}
                          {formatDurationHours(s.shiftStart, s.shiftEnd)} · Toleransi +{s.lateToleranceMinutes} mnt
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-3 font-mono text-sm tabular-nums shrink-0">
                      <div className="text-right">
                        <p className="text-[10px] font-sans text-[#9c9689]">IN</p>
                        <p className="font-bold text-emerald-300">{s.shiftStart}</p>
                      </div>
                      <span className="text-[#6f6a5f]">–</span>
                      <div className="text-right">
                        <p className="text-[10px] font-sans text-[#9c9689]">OUT</p>
                        <p className="font-bold text-gold-300">{s.shiftEnd}</p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Related Tukar Jaga requests */}
        <section className="sikabima-card overflow-hidden">
          <div className="border-b border-gold-500/15 p-5 flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-gold-400 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-[#f5f3ee]">Jadwal Tukar Jaga Terkait</h3>
              <p className="text-xs text-[#a39e93]">
                Riwayat tukar shift yang melibatkan akun Anda (baik sebagai pengaju maupun pengganti).
              </p>
            </div>
          </div>

          {mySwapRequests.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#9c9689]">
              Belum ada pengajuan tukar jaga yang melibatkan akun Anda.
            </div>
          ) : (
            <div className="divide-y divide-gold-500/12">
              {mySwapRequests.map((lv) => {
                const isOwner = lv.email.trim().toLowerCase() === userEmail.trim().toLowerCase();
                const statusColor =
                  lv.status === 'Disetujui'
                    ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                    : lv.status === 'Ditolak'
                      ? 'border-red-500/35 bg-red-500/12 text-red-300'
                      : 'border-gold-500/35 bg-gold-500/12 text-gold-300';
                return (
                  <div
                    key={lv.id}
                    className="flex flex-wrap items-start justify-between gap-3 p-4 sm:px-5 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#f5f3ee]">
                          {formatShortDate(lv.tanggalMulai)}
                          {lv.tanggalSelesai !== lv.tanggalMulai
                            ? ` s.d. ${formatShortDate(lv.tanggalSelesai)}`
                            : ''}
                        </span>
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${statusColor}`}>
                          {lv.status}
                        </span>
                      </div>
                      <p className="text-[#c9c3b6]">
                        {isOwner ? (
                          <>
                            Anda bertukar jaga dengan{' '}
                            <span className="font-semibold text-[#f5f3ee]">
                              {lv.penggantiNama || lv.penggantiEmail || '—'}
                            </span>
                            {lv.penggantiShift ? ` (${lv.penggantiShift})` : ''}
                          </>
                        ) : (
                          <>
                            Anda menggantikan{' '}
                            <span className="font-semibold text-[#f5f3ee]">{lv.nama}</span>
                            {lv.penggantiShift ? ` · ${lv.penggantiShift}` : ''}
                          </>
                        )}
                      </p>
                      {lv.alasan && <p className="text-[#9c9689]">Alasan: {lv.alasan}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // ADMIN VIEW (FULL CRUD PER SITE + EMPLOYEE ASSIGNMENT)
  // =========================================================================
  return (
    <div className="space-y-6">
      {/* Top summary metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="sikabima-card p-4">
          <p className="text-[11px] font-medium text-[#9c9689]">Total Site / Cabang</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#f5f3ee] tabular-nums">
            {geoTags.length}
          </p>
        </div>
        <div className="sikabima-card p-4">
          <p className="text-[11px] font-medium text-[#9c9689]">Total Jadwal Shift</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-gold-300 tabular-nums">
            {shifts.length}
          </p>
        </div>
        <div className="sikabima-card p-4">
          <p className="text-[11px] font-medium text-[#9c9689]">Shift Khusus Site</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-300 tabular-nums">
            {siteSpecificShiftsCount}
          </p>
        </div>
        <div className="sikabima-card p-4">
          <p className="text-[11px] font-medium text-[#9c9689]">Shift Global</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#c9c3b6] tabular-nums">
            {globalShifts.length}
          </p>
        </div>
      </div>

      {/* Action bar & Site filter tabs */}
      <div className="sikabima-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#f5f3ee]">
              Jadwal Shift per Site / Cabang
            </h2>
            <p className="text-xs text-[#a39e93]">
              Atur jam masuk/pulang khusus untuk tiap site atau gunakan shift global. Perubahan tersinkron ke tab Shift di Google Sheets.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/30 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sinkron</span>
            </button>
            <button
              type="button"
              onClick={() => openAddForm()}
              className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tambah Shift</span>
            </button>
          </div>
        </div>

        {/* Site filter bar */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSiteFilter('all')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              siteFilter === 'all'
                ? 'border-gold-400 bg-gold-500/18 text-gold-200'
                : 'border-gold-500/20 bg-obsidian-950 text-[#c9c3b6] hover:border-gold-500/40'
            }`}
          >
            Semua Site ({shifts.length})
          </button>
          <button
            type="button"
            onClick={() => setSiteFilter('global')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              siteFilter === 'global'
                ? 'border-gold-400 bg-gold-500/18 text-gold-200'
                : 'border-gold-500/20 bg-obsidian-950 text-[#c9c3b6] hover:border-gold-500/40'
            }`}
          >
            Global ({globalShifts.length})
          </button>
          {geoTags.map((site) => {
            const count = shifts.filter((s) => shiftMatchesSite(s, site.name, site.id)).length;
            return (
              <button
                key={site.id}
                type="button"
                onClick={() => setSiteFilter(site.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  siteFilter === site.id
                    ? 'border-gold-400 bg-gold-500/18 text-gold-200'
                    : 'border-gold-500/20 bg-obsidian-950 text-[#c9c3b6] hover:border-gold-500/40'
                }`}
              >
                <Building2 className="h-3 w-3 shrink-0" />
                <span>
                  {site.name} ({count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Add / Edit Shift Form */}
      {showForm && (
        <form
          ref={formRef}
          onSubmit={handleSaveShift}
          className="sikabima-card p-5 sm:p-6 space-y-4 border-gold-500/35"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-gold-300">
                {editingShiftId ? 'Edit Jadwal Shift' : 'Tambah Jadwal Shift Baru'}
              </h3>
              <p className="text-xs text-[#a39e93]">
                Pilih site / cabang tertentu agar karyawan di lokasi tersebut otomatis melihat dan memakai jadwal ini.
              </p>
            </div>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-gold-500/25 bg-obsidian-850 p-1.5 text-[#a39e93] hover:text-[#f5f3ee]"
              aria-label="Tutup form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-[#c9c3b6]">Nama Shift *</label>
              <input
                ref={nameRef}
                type="text"
                required
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Contoh: Shift Pagi, Shift Malam, Non-Shift"
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div className="lg:col-span-1">
              <label className="block text-xs font-medium text-[#c9c3b6]">Site / Cabang</label>
              <select
                value={siteIdInput}
                onChange={(e) => setSiteIdInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              >
                <option value="">Semua Site (Global)</option>
                {geoTags.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-300">Jam Masuk (IN) *</label>
              <input
                type="time"
                required
                value={startInput}
                onChange={(e) => setStartInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-emerald-500/30 bg-obsidian-950 px-3 py-2.5 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gold-300">Jam Pulang (OUT) *</label>
              <input
                type="time"
                required
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-gold-500/30 bg-obsidian-950 px-3 py-2.5 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <div className="w-40">
                <label className="block text-xs font-medium text-[#c9c3b6]">
                  Toleransi (Menit)
                </label>
                <input
                  type="number"
                  min={0}
                  value={tolInput}
                  onChange={(e) => setTolInput(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 font-mono text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                />
              </div>

              <div className="inline-flex items-center gap-2 rounded-lg border border-gold-500/20 bg-obsidian-950 px-3 py-2 text-xs">
                {previewOvernight ? (
                  <>
                    <Moon className="h-3.5 w-3.5 text-sky-300" />
                    <span className="font-semibold text-sky-200">
                      Shift Malam / Lintas Hari ({previewDuration})
                    </span>
                  </>
                ) : (
                  <>
                    <Sun className="h-3.5 w-3.5 text-gold-400" />
                    <span className="font-semibold text-[#c9c3b6]">
                      Shift Reguler ({previewDuration})
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-gold-500/25 bg-obsidian-850 px-4 py-2 text-xs font-semibold text-[#c9c3b6] hover:text-[#f5f3ee]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{editingShiftId ? 'Perbarui Shift' : 'Simpan Shift'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Grouped shift lists */}
      <div className="space-y-4">
        {groupedShifts.map((group) => (
          <section key={group.key} className="sikabima-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gold-500/15 bg-obsidian-950/60 px-5 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gold-500/25 bg-gold-500/10 text-gold-300">
                  {group.isGlobal ? (
                    <Clock className="h-4 w-4" />
                  ) : (
                    <Building2 className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold text-[#f5f3ee]">{group.label}</h3>
                  <p className="text-[11px] text-[#9c9689]">
                    {group.items.length} jadwal shift · {group.employeeCount} karyawan{' '}
                    {group.isGlobal ? 'belum ditentukan site' : 'di site ini'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openAddForm(group.isGlobal ? '' : group.site?.id || '')}
                className="inline-flex items-center gap-1 rounded-lg border border-gold-500/30 bg-obsidian-900 px-2.5 py-1.5 text-[11px] font-semibold text-gold-300 hover:border-gold-400"
              >
                <Plus className="h-3 w-3" />
                <span>Tambah di {group.isGlobal ? 'Global' : group.label}</span>
              </button>
            </div>

            {group.items.length === 0 ? (
              <div className="p-5 text-xs text-[#9c9689]">
                Belum ada shift khusus untuk <span className="font-semibold text-[#c9c3b6]">{group.label}</span>. Karyawan di site ini akan menggunakan shift Global ({globalShifts.length} tersedia) atau jam default kantor ({officeSettings.shiftStart}–{officeSettings.shiftEnd}).
              </div>
            ) : (
              <div className="divide-y divide-gold-500/12">
                {group.items.map((s) => {
                  const overnight = isShiftOvernight(s.shiftStart, s.shiftEnd);
                  const isDefault =
                    isShiftGlobal(s) &&
                    s.shiftStart === officeSettings.shiftStart &&
                    s.shiftEnd === officeSettings.shiftEnd &&
                    s.lateToleranceMinutes === officeSettings.lateToleranceMinutes;
                  const assignedCount = employees.filter((e) => employeeUsesShift(e, s)).length;

                  return (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs hover:bg-obsidian-900/40 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#f5f3ee]">{s.name}</span>
                          {isDefault && (
                            <span className="rounded bg-gold-500/18 border border-gold-500/35 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
                              Default Kantor
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 rounded bg-obsidian-850 border border-gold-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#c9c3b6]">
                            {overnight ? (
                              <>
                                <Moon className="h-2.5 w-2.5 text-sky-300" />
                                <span>Lintas Hari</span>
                              </>
                            ) : (
                              <>
                                <Sun className="h-2.5 w-2.5 text-gold-400" />
                                <span>Reguler</span>
                              </>
                            )}
                          </span>
                        </div>
                        <p className="font-mono text-[#c9c3b6] tabular-nums">
                          IN <span className="font-bold text-emerald-300">{s.shiftStart}</span> · OUT{' '}
                          <span className="font-bold text-gold-300">{s.shiftEnd}</span> ·{' '}
                          {formatDurationHours(s.shiftStart, s.shiftEnd)} · Toleransi +{s.lateToleranceMinutes} mnt ·{' '}
                          <span className="text-[#f5f3ee]">{assignedCount} karyawan</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isShiftGlobal(s) && !isDefault && (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultShift(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-gold-500/25 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-semibold text-gold-300 hover:border-gold-400"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            <span className="hidden sm:inline">Jadikan Default</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditForm(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-gold-500/25 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-semibold text-[#f5f3ee] hover:border-gold-400"
                        >
                          <Pencil className="h-3 w-3" />
                          <span className="hidden sm:inline">Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteShift(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-200 hover:bg-red-500/20"
                          aria-label={`Hapus ${s.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Quick employee shift assignment per site */}
      <section className="sikabima-card overflow-hidden">
        <div className="border-b border-gold-500/15 p-5 flex items-center gap-2.5">
          <Users className="h-4 w-4 text-gold-400 shrink-0" />
          <div>
            <h3 className="text-base font-bold text-[#f5f3ee]">
              Penugasan Shift Karyawan ({filteredEmployeesForAssignment.length})
            </h3>
            <p className="text-xs text-[#a39e93]">
              Ubah shift karyawan secara langsung sesuai site penempatan mereka. Perubahan otomatis tersimpan ke tab Karyawan.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredEmployeesForAssignment.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#9c9689]">
              Belum ada karyawan pada filter site ini.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-gold-500/15 bg-obsidian-950/70 text-[11px] uppercase tracking-wider text-[#9c9689]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Karyawan</th>
                  <th className="px-4 py-3 font-semibold">Site / Cabang</th>
                  <th className="px-4 py-3 font-semibold">Jadwal Aktif</th>
                  <th className="px-4 py-3 font-semibold">Pilih Shift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gold-500/12">
                {filteredEmployeesForAssignment.map((emp) => {
                  const resolved = resolveEmployeeSchedule(emp.email, employees, officeSettings);
                  const siteShifts = getShiftsForSite(officeSettings, emp.geoTagName, emp.geoTagId);
                  const matchedShift =
                    (emp.shiftId ? shifts.find((s) => s.id === emp.shiftId) : undefined) ||
                    (emp.shiftName
                      ? siteShifts.find(
                          (s) => s.name.trim().toLowerCase() === emp.shiftName!.trim().toLowerCase()
                        )
                      : undefined);
                  const selectVal = matchedShift?.id || '';
                  const isBusy = assigningEmail === emp.email;

                  return (
                    <tr key={emp.email} className="hover:bg-obsidian-900/45 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-bold text-[#f5f3ee]">{emp.nama}</p>
                        <p className="text-[11px] text-[#9c9689]">
                          {emp.email}
                          {emp.jabatan ? ` · ${emp.jabatan}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-[#c9c3b6]">
                        {emp.geoTagName || <span className="text-[#7c776b]">Belum diset</span>}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#c9c3b6]">
                        <span className="font-sans font-semibold text-[#f5f3ee]">
                          {resolved.shiftName}
                        </span>
                        <div className="text-[11px] text-gold-300">
                          {resolved.shiftStart} – {resolved.shiftEnd} (+{resolved.lateToleranceMinutes}m)
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 min-w-[210px]">
                          <select
                            disabled={isBusy}
                            value={selectVal}
                            onChange={(e) => handleAssignEmployeeShift(emp, e.target.value)}
                            className="w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-2.5 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none disabled:opacity-60"
                          >
                            <option value="">
                              Otomatis Site / Default
                            </option>
                            {siteShifts.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                                {s.siteName ? ` [${s.siteName}]` : ' [Global]'} ({s.shiftStart}–{s.shiftEnd})
                              </option>
                            ))}
                          </select>
                          {isBusy && (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gold-400" />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
