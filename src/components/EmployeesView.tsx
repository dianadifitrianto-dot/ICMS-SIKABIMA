import { useMemo, useState } from 'react';
import {
  Users,
  UserPlus,
  Clock,
  MapPin,
  Pencil,
  Trash2,
  Search,
  Download,
  RefreshCw,
  Plus,
  Save,
  X,
  Crosshair,
  Loader2,
  Upload,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import type {
  AttendanceRecord,
  EmployeeProfile,
  GeoTagLocation,
  OfficeSettings,
  SheetConnection,
  ShiftSchedule,
} from '../types/attendance';
import { getAllGeoTags, getLocalDateString, getShiftsForSite, isShiftGlobal } from '../utils/format';
import { DEFAULT_SHIFTS } from '../services/storage';

type SubTab = 'employees' | 'shifts' | 'geotags';

interface EmployeesViewProps {
  employees: EmployeeProfile[];
  records: AttendanceRecord[];
  officeSettings: OfficeSettings;
  connection: SheetConnection;
  isLoading: boolean;
  onRefresh: () => void;
  onUpsertEmployee: (emp: EmployeeProfile) => Promise<void>;
  onBulkUpsertEmployees: (emps: EmployeeProfile[]) => Promise<void>;
  onRequestDeleteEmployee: (emp: EmployeeProfile) => void;
  onSaveOfficeSettings: (next: OfficeSettings) => void;
  onFocusGeoTagOnMap: (geoTag: GeoTagLocation) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const EMPTY_EMP_FORM: EmployeeProfile = {
  email: '',
  nama: '',
  nik: '',
  jabatan: '',
  unit: '',
  noHp: '',
  shiftId: '',
  shiftName: '',
  shiftStart: '',
  shiftEnd: '',
  lateToleranceMinutes: undefined,
  geoTagId: '',
  geoTagName: '',
  status: 'Aktif',
  catatan: '',
};

function exportEmployeesCsv(employees: EmployeeProfile[]) {
  const headers = [
    'Email',
    'Nama',
    'NIK',
    'Jabatan',
    'Unit / Pos',
    'No HP',
    'Shift',
    'Jam IN',
    'Jam OUT',
    'Toleransi (mnt)',
    'Geo Tag',
    'Status',
    'Catatan',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const lines = employees.map((e) =>
    [
      e.email,
      e.nama,
      e.nik || '',
      e.jabatan || '',
      e.unit || '',
      e.noHp || '',
      e.shiftName || '',
      e.shiftStart || '',
      e.shiftEnd || '',
      e.lateToleranceMinutes ?? '',
      e.geoTagName || '',
      e.status,
      e.catatan || '',
    ]
      .map(esc)
      .join(',')
  );
  const blob = new Blob([`\uFEFF${[headers.join(','), ...lines].join('\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SIKABIMA_Data_Karyawan_${getLocalDateString()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function EmployeesView({
  employees,
  records,
  officeSettings,
  connection,
  isLoading,
  onRefresh,
  onUpsertEmployee,
  onBulkUpsertEmployees,
  onRequestDeleteEmployee,
  onSaveOfficeSettings,
  onFocusGeoTagOnMap,
  onNotify,
}: EmployeesViewProps) {
  const [activeTab, setActiveTab] = useState<SubTab>('employees');

  const shifts = useMemo(
    () => (officeSettings.shifts && officeSettings.shifts.length > 0 ? officeSettings.shifts : DEFAULT_SHIFTS),
    [officeSettings.shifts]
  );
  const geoTags = useMemo(() => getAllGeoTags(officeSettings), [officeSettings]);

  // --- Employee tab state ---
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Aktif' | 'Nonaktif'>('all');
  const [shiftFilter, setShiftFilter] = useState<string>('all');
  const [geoFilter, setGeoFilter] = useState<string>('all');
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [showEmpForm, setShowEmpForm] = useState(false);
  const [empForm, setEmpForm] = useState<EmployeeProfile>(EMPTY_EMP_FORM);
  const [savingEmp, setSavingEmp] = useState(false);

  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [savingBulk, setSavingBulk] = useState(false);

  // Quick-add branch office (Geo Tag) directly inside Add/Edit Employee form
  const [showQuickBranch, setShowQuickBranch] = useState(false);
  const [quickBranch, setQuickBranch] = useState<{
    name: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
  }>({
    name: '',
    latitude: officeSettings.latitude,
    longitude: officeSettings.longitude,
    radiusMeters: 150,
  });
  const [locatingQuickBranch, setLocatingQuickBranch] = useState(false);

  // --- Shift tab state ---
  const [shiftForm, setShiftForm] = useState<ShiftSchedule>({
    id: '',
    name: '',
    shiftStart: '08:00',
    shiftEnd: '17:00',
    lateToleranceMinutes: 15,
  });
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);

  // --- Geo Tag tab state ---
  const [geoForm, setGeoForm] = useState<GeoTagLocation>({
    id: '',
    name: '',
    latitude: officeSettings.latitude,
    longitude: officeSettings.longitude,
    radiusMeters: 150,
  });
  const [editingGeoId, setEditingGeoId] = useState<string | null>(null);
  const [locatingGeo, setLocatingGeo] = useState(false);

  // Derived stats
  const stats = useMemo(() => {
    const aktif = employees.filter((e) => e.status === 'Aktif').length;
    const withShift = employees.filter((e) => e.shiftStart || e.shiftName || e.shiftId).length;
    const withGeo = employees.filter((e) => e.geoTagId || e.geoTagName).length;
    return { total: employees.length, aktif, withShift, withGeo };
  }, [employees]);

  const unimportedFromRecap = useMemo(() => {
    const existing = new Set(employees.map((e) => e.email.toLowerCase()));
    const map = new Map<string, { email: string; nama: string }>();
    for (const r of records) {
      const em = (r.email || '').trim().toLowerCase();
      if (em && em.includes('@') && !existing.has(em) && !map.has(em)) {
        map.set(em, { email: em, nama: r.nama || em.split('@')[0] });
      }
    }
    return Array.from(map.values());
  }, [records, employees]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (statusFilter !== 'all' && emp.status !== statusFilter) return false;
      if (shiftFilter !== 'all') {
        const label = (emp.shiftName || emp.shiftId || '').toLowerCase();
        if (!label.includes(shiftFilter.toLowerCase())) return false;
      }
      if (geoFilter !== 'all') {
        const gLabel = (emp.geoTagName || emp.geoTagId || '').toLowerCase();
        if (!gLabel.includes(geoFilter.toLowerCase())) return false;
      }
      if (!q) return true;
      return (
        emp.email.toLowerCase().includes(q) ||
        emp.nama.toLowerCase().includes(q) ||
        (emp.nik || '').toLowerCase().includes(q) ||
        (emp.jabatan || '').toLowerCase().includes(q) ||
        (emp.unit || '').toLowerCase().includes(q) ||
        (emp.geoTagName || '').toLowerCase().includes(q)
      );
    });
  }, [employees, search, statusFilter, shiftFilter, geoFilter]);

  const openAddEmployee = () => {
    setEditingEmail(null);
    setShowQuickBranch(false);
    setEmpForm({
      ...EMPTY_EMP_FORM,
      status: 'Aktif',
      shiftId: '__custom__',
      shiftName: 'Jadwal Khusus',
      shiftStart: officeSettings.shiftStart,
      shiftEnd: officeSettings.shiftEnd,
      lateToleranceMinutes: officeSettings.lateToleranceMinutes,
    });
    setShowEmpForm(true);
  };

  const openEditEmployee = (emp: EmployeeProfile) => {
    setEditingEmail(emp.email);
    setShowQuickBranch(false);
    const matchedShift =
      shifts.find((s) => s.id === emp.shiftId) ||
      shifts.find((s) => s.name.toLowerCase() === (emp.shiftName || '').toLowerCase());
    const matchedGeo =
      geoTags.find((g) => g.id === emp.geoTagId) ||
      geoTags.find((g) => g.name.toLowerCase() === (emp.geoTagName || '').toLowerCase());
    const hasCustomTimes = Boolean(emp.shiftStart || emp.shiftEnd);
    setEmpForm({
      ...EMPTY_EMP_FORM,
      ...emp,
      shiftId: matchedShift?.id || (hasCustomTimes ? '__custom__' : ''),
      shiftName: emp.shiftName || matchedShift?.name || (hasCustomTimes ? 'Jadwal Khusus' : ''),
      shiftStart: emp.shiftStart || matchedShift?.shiftStart || officeSettings.shiftStart,
      shiftEnd: emp.shiftEnd || matchedShift?.shiftEnd || officeSettings.shiftEnd,
      lateToleranceMinutes:
        emp.lateToleranceMinutes ??
        matchedShift?.lateToleranceMinutes ??
        officeSettings.lateToleranceMinutes,
      geoTagId: matchedGeo?.id || emp.geoTagId || '',
      geoTagName: emp.geoTagName || matchedGeo?.name || '',
    });
    setShowEmpForm(true);
  };

  const handleSelectShiftPreset = (shiftId: string) => {
    if (!shiftId) {
      setEmpForm((prev) => ({
        ...prev,
        shiftId: '',
        shiftName: '',
        shiftStart: officeSettings.shiftStart,
        shiftEnd: officeSettings.shiftEnd,
        lateToleranceMinutes: officeSettings.lateToleranceMinutes,
      }));
      return;
    }
    if (shiftId === '__custom__') {
      setEmpForm((prev) => ({
        ...prev,
        shiftId: '__custom__',
        shiftName:
          prev.shiftName && !shifts.some((s) => s.name === prev.shiftName)
            ? prev.shiftName
            : 'Jadwal Khusus',
        shiftStart: prev.shiftStart || officeSettings.shiftStart,
        shiftEnd: prev.shiftEnd || officeSettings.shiftEnd,
        lateToleranceMinutes:
          prev.lateToleranceMinutes ?? officeSettings.lateToleranceMinutes,
      }));
      return;
    }
    const found = shifts.find((s) => s.id === shiftId);
    if (found) {
      setEmpForm((prev) => ({
        ...prev,
        shiftId: found.id,
        shiftName: found.name,
        shiftStart: found.shiftStart,
        shiftEnd: found.shiftEnd,
        lateToleranceMinutes: found.lateToleranceMinutes,
      }));
    }
  };

  const handleCustomTimeChange = (field: 'shiftStart' | 'shiftEnd', value: string) => {
    setEmpForm((prev) => ({
      ...prev,
      [field]: value,
      shiftId: '__custom__',
      shiftName:
        prev.shiftId === '__custom__' && prev.shiftName
          ? prev.shiftName
          : 'Jadwal Khusus',
    }));
  };

  const handleSelectGeoPreset = (geoId: string) => {
    if (!geoId) {
      setEmpForm((prev) => ({ ...prev, geoTagId: '', geoTagName: '' }));
      return;
    }
    const found = geoTags.find((g) => g.id === geoId);
    if (found) {
      setEmpForm((prev) => ({ ...prev, geoTagId: found.id, geoTagName: found.name }));
    }
  };

  const handleLocateQuickBranch = () => {
    if (!navigator.geolocation) {
      onNotify('error', 'GPS tidak didukung browser ini');
      return;
    }
    setLocatingQuickBranch(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setQuickBranch((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        }));
        setLocatingQuickBranch(false);
        onNotify('info', 'Koordinat GPS kantor cabang berhasil diambil');
      },
      () => {
        setLocatingQuickBranch(false);
        onNotify('error', 'Gagal mengambil GPS perangkat');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleAddQuickBranch = () => {
    const cleanName = quickBranch.name.trim();
    if (!cleanName) {
      onNotify('error', 'Nama kantor cabang wajib diisi');
      return;
    }
    const id = `cabang-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()
      .toString(36)
      .slice(-3)}`;
    const newBranch: GeoTagLocation = {
      id,
      name: cleanName,
      latitude: Number(quickBranch.latitude) || officeSettings.latitude,
      longitude: Number(quickBranch.longitude) || officeSettings.longitude,
      radiusMeters: Math.max(50, Math.min(5000, Number(quickBranch.radiusMeters) || 150)),
    };
    const nextGeoTags = [...geoTags, newBranch];
    onSaveOfficeSettings({
      ...officeSettings,
      geoTags: nextGeoTags,
    });
    setEmpForm((prev) => ({
      ...prev,
      geoTagId: newBranch.id,
      geoTagName: newBranch.name,
    }));
    setQuickBranch({
      name: '',
      latitude: officeSettings.latitude,
      longitude: officeSettings.longitude,
      radiusMeters: 150,
    });
    setShowQuickBranch(false);
    onNotify('success', 'Kantor cabang ditambahkan & dipilih', `${newBranch.name} (${newBranch.radiusMeters} m)`);
  };

  const handleSubmitEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = empForm.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      onNotify('error', 'Email tidak valid', 'Masukkan alamat email Google karyawan yang benar.');
      return;
    }
    if (!empForm.nama.trim()) {
      onNotify('error', 'Nama wajib diisi', 'Masukkan nama lengkap karyawan.');
      return;
    }
    setSavingEmp(true);
    try {
      const payload: EmployeeProfile = {
        ...empForm,
        email: cleanEmail,
        nama: empForm.nama.trim(),
        nik: empForm.nik?.trim() || undefined,
        jabatan: empForm.jabatan?.trim() || undefined,
        unit: empForm.unit?.trim() || undefined,
        noHp: empForm.noHp?.trim() || undefined,
        shiftId: empForm.shiftId === '__custom__' ? undefined : empForm.shiftId || undefined,
        shiftName:
          empForm.shiftName?.trim() ||
          (empForm.shiftStart || empForm.shiftEnd ? 'Jadwal Khusus' : undefined),
        shiftStart: empForm.shiftStart?.trim() || undefined,
        shiftEnd: empForm.shiftEnd?.trim() || undefined,
        lateToleranceMinutes:
          empForm.lateToleranceMinutes !== undefined &&
          !Number.isNaN(Number(empForm.lateToleranceMinutes))
            ? Math.max(0, Number(empForm.lateToleranceMinutes))
            : undefined,
        geoTagName: empForm.geoTagName?.trim() || undefined,
        catatan: empForm.catatan?.trim() || undefined,
        status: empForm.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
        updatedAt: new Date().toISOString(),
      };
      await onUpsertEmployee(payload);
      setShowEmpForm(false);
      setEditingEmail(null);
      setShowQuickBranch(false);
    } finally {
      setSavingEmp(false);
    }
  };

  const handleImportFromRecap = async () => {
    if (unimportedFromRecap.length === 0) {
      onNotify('info', 'Semua karyawan dari rekap sudah terdaftar');
      return;
    }
    setSavingBulk(true);
    try {
      const toAdd: EmployeeProfile[] = unimportedFromRecap.map((item) => ({
        email: item.email,
        nama: item.nama,
        status: 'Aktif',
        updatedAt: new Date().toISOString(),
      }));
      await onBulkUpsertEmployees(toAdd);
    } finally {
      setSavingBulk(false);
    }
  };

  const handleBulkPasteSubmit = async () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed: EmployeeProfile[] = [];
    for (const line of lines) {
      const parts = line.split(/[,\t;]+/).map((p) => p.trim());
      const email = (parts[0] || '').toLowerCase();
      if (!email || !email.includes('@')) continue;
      parsed.push({
        email,
        nama: parts[1] || email.split('@')[0],
        nik: parts[2] || undefined,
        jabatan: parts[3] || undefined,
        unit: parts[4] || undefined,
        status: 'Aktif',
        updatedAt: new Date().toISOString(),
      });
    }
    if (parsed.length === 0) {
      onNotify(
        'error',
        'Format belum valid',
        'Gunakan format per baris: email, nama, nik, jabatan, unit'
      );
      return;
    }
    setSavingBulk(true);
    try {
      await onBulkUpsertEmployees(parsed);
      setBulkText('');
      setShowBulkModal(false);
    } finally {
      setSavingBulk(false);
    }
  };

  // --- Shift CRUD ---
  const handleSaveShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftForm.name.trim()) {
      onNotify('error', 'Nama shift wajib diisi');
      return;
    }
    const id =
      editingShiftId ||
      `shift-${shiftForm.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()
        .toString(36)
        .slice(-3)}`;
    const chosenSite = shiftForm.siteId
      ? geoTags.find((g) => g.id === shiftForm.siteId)
      : shiftForm.siteName
        ? geoTags.find((g) => g.name.toLowerCase() === shiftForm.siteName!.toLowerCase())
        : undefined;
    const nextItem: ShiftSchedule = {
      id,
      name: shiftForm.name.trim(),
      shiftStart: shiftForm.shiftStart || '08:00',
      shiftEnd: shiftForm.shiftEnd || '17:00',
      lateToleranceMinutes: Math.max(0, Number(shiftForm.lateToleranceMinutes) || 0),
      siteId: chosenSite?.id || undefined,
      siteName: chosenSite?.name || undefined,
    };
    const nextShifts = editingShiftId
      ? shifts.map((s) => (s.id === editingShiftId ? nextItem : s))
      : [...shifts, nextItem];
    onSaveOfficeSettings({ ...officeSettings, shifts: nextShifts });
    setShiftForm({
      id: '',
      name: '',
      shiftStart: '08:00',
      shiftEnd: '17:00',
      lateToleranceMinutes: 15,
      siteId: undefined,
      siteName: undefined,
    });
    setEditingShiftId(null);
  };

  const handleDeleteShift = (id: string) => {
    if (shifts.length <= 1) {
      onNotify('error', 'Minimal harus ada 1 jadwal shift');
      return;
    }
    onSaveOfficeSettings({
      ...officeSettings,
      shifts: shifts.filter((s) => s.id !== id),
    });
  };

  const handleSetDefaultShift = (s: ShiftSchedule) => {
    onSaveOfficeSettings({
      ...officeSettings,
      shiftStart: s.shiftStart,
      shiftEnd: s.shiftEnd,
      lateToleranceMinutes: s.lateToleranceMinutes,
    });
  };

  // --- Geo Tag CRUD ---
  const handleLocateForGeoTag = () => {
    if (!navigator.geolocation) {
      onNotify('error', 'GPS tidak didukung browser ini');
      return;
    }
    setLocatingGeo(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoForm((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        }));
        setLocatingGeo(false);
        onNotify('info', 'Koordinat GPS berhasil diambil');
      },
      () => {
        setLocatingGeo(false);
        onNotify('error', 'Gagal membaca GPS perangkat');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveGeoTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!geoForm.name.trim()) {
      onNotify('error', 'Nama lokasi geo tag wajib diisi');
      return;
    }
    const cleanRadius = Math.max(50, Math.min(5000, Number(geoForm.radiusMeters) || 150));
    const id =
      editingGeoId ||
      `tag-${geoForm.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()
        .toString(36)
        .slice(-3)}`;
    const nextItem: GeoTagLocation = {
      id,
      name: geoForm.name.trim(),
      latitude: Number(geoForm.latitude) || 0,
      longitude: Number(geoForm.longitude) || 0,
      radiusMeters: cleanRadius,
    };
    const nextGeoTags = editingGeoId
      ? geoTags.map((g) => (g.id === editingGeoId ? nextItem : g))
      : [...geoTags, nextItem];

    // Keep primary office coords in sync if editing first/HQ tag
    const isPrimary = editingGeoId === geoTags[0]?.id || (!editingGeoId && geoTags.length === 0);
    onSaveOfficeSettings({
      ...officeSettings,
      geoTags: nextGeoTags,
      ...(isPrimary
        ? {
            officeName: nextItem.name,
            latitude: nextItem.latitude,
            longitude: nextItem.longitude,
            radiusMeters: nextItem.radiusMeters,
          }
        : {}),
    });
    setGeoForm({
      id: '',
      name: '',
      latitude: officeSettings.latitude,
      longitude: officeSettings.longitude,
      radiusMeters: 150,
    });
    setEditingGeoId(null);
  };

  const handleDeleteGeoTag = (id: string) => {
    if (geoTags.length <= 1) {
      onNotify('error', 'Minimal harus ada 1 lokasi geo tag utama');
      return;
    }
    const nextTags = geoTags.filter((g) => g.id !== id);
    const primary = nextTags[0];
    onSaveOfficeSettings({
      ...officeSettings,
      geoTags: nextTags,
      officeName: primary.name,
      latitude: primary.latitude,
      longitude: primary.longitude,
      radiusMeters: primary.radiusMeters,
    });
  };

  const handleSetPrimaryGeoTag = (tag: GeoTagLocation) => {
    const others = geoTags.filter((g) => g.id !== tag.id);
    onSaveOfficeSettings({
      ...officeSettings,
      officeName: tag.name,
      latitude: tag.latitude,
      longitude: tag.longitude,
      radiusMeters: tag.radiusMeters,
      geoTags: [tag, ...others],
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & tab switcher */}
      <section className="sikabima-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#f5f3ee]">
              Manajemen Karyawan, Jadwal IN/OUT & Geo Tag
            </h2>
            <p className="text-xs text-[#a39e93]">
              Tersinkron langsung ke tab <strong className="text-gold-300">Karyawan</strong> &amp;{' '}
              <strong className="text-gold-300">Pengaturan</strong> pada Google Sheet{' '}
              <span className="text-[#f5f3ee]">{connection.spreadsheetTitle}</span>. Hanya email karyawan berstatus <strong className="text-emerald-300">Aktif</strong> di daftar ini yang dapat login ke Portal Karyawan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-gold-500/25 bg-obsidian-950 p-1">
              {(
                [
                  ['employees', 'Data Karyawan', Users],
                  ['shifts', 'Jadwal IN/OUT', Clock],
                  ['geotags', 'Geo Tag / Cabang', MapPin],
                ] as Array<[SubTab, string, typeof Users]>
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === key
                      ? 'sikabima-gold-button'
                      : 'text-[#a39e93] hover:text-[#f5f3ee]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 px-4 py-3">
            <span className="text-xs text-[#a39e93]">Total Karyawan</span>
            <p className="mt-1 font-mono text-2xl font-extrabold text-gold-300 tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 px-4 py-3">
            <span className="text-xs text-[#a39e93]">Status Aktif</span>
            <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-300 tabular-nums">
              {stats.aktif}
            </p>
          </div>
          <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 px-4 py-3">
            <span className="text-xs text-[#a39e93]">Template Jadwal Shift</span>
            <p className="mt-1 font-mono text-2xl font-extrabold text-[#f5f3ee] tabular-nums">
              {shifts.length}
            </p>
          </div>
          <div className="rounded-xl border border-gold-500/18 bg-obsidian-950/75 px-4 py-3">
            <span className="text-xs text-[#a39e93]">Kantor Cabang / Geo Tag</span>
            <p className="mt-1 font-mono text-2xl font-extrabold text-[#f5f3ee] tabular-nums">
              {geoTags.length}
            </p>
          </div>
        </div>
      </section>

      {/* TAB 1: DATA KARYAWAN */}
      {activeTab === 'employees' && (
        <section className="sikabima-card p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8c867a]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, email, NIK, unit..."
                  className="w-full rounded-lg border border-gold-500/25 bg-obsidian-950 pl-9 pr-3 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'Aktif' | 'Nonaktif')}
                className="rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              >
                <option value="all">Semua Status</option>
                <option value="Aktif">Aktif</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>

              <select
                value={shiftFilter}
                onChange={(e) => setShiftFilter(e.target.value)}
                className="rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              >
                <option value="all">Semua Shift</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                value={geoFilter}
                onChange={(e) => setGeoFilter(e.target.value)}
                className="rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              >
                <option value="all">Semua Kantor Cabang</option>
                {geoTags.map((g) => (
                  <option key={g.id} value={g.name}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {unimportedFromRecap.length > 0 && (
                <button
                  type="button"
                  onClick={handleImportFromRecap}
                  disabled={savingBulk}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Impor dari Rekap ({unimportedFromRecap.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowBulkModal((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-[#e5e1d8] hover:border-gold-400 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Input Massal</span>
              </button>

              {employees.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportEmployeesCsv(filteredEmployees)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-[#e5e1d8] hover:border-gold-400 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>CSV</span>
                </button>
              )}

              <button
                type="button"
                onClick={openAddEmployee}
                className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Tambah Karyawan</span>
              </button>
            </div>
          </div>

          {/* Bulk paste panel */}
          {showBulkModal && (
            <div className="rounded-xl border border-gold-500/30 bg-obsidian-950 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-gold-300">
                  Tambah Banyak Karyawan Sekaligus (Format CSV / Baris Baru)
                </p>
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="text-[#a39e93] hover:text-[#f5f3ee]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-[11px] text-[#a39e93]">
                Format: <code className="text-gold-300">email, nama, nik, jabatan, unit</code> (cukup email &amp; nama minimal).
              </p>
              <textarea
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={`budi@gmail.com, Budi Santoso, SKB-001, Anggota, Gate 1\nsiti@gmail.com, Siti Aminah, SKB-002, Staff HRD, Kantor Pusat`}
                className="w-full rounded-lg border border-gold-500/25 bg-obsidian-900 p-3 font-mono text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleBulkPasteSubmit}
                  disabled={savingBulk}
                  className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs disabled:opacity-50"
                >
                  {savingBulk ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  <span>Simpan ke Google Sheet</span>
                </button>
              </div>
            </div>
          )}

          {/* Add / Edit Employee inline form */}
          {showEmpForm && (
            <form
              onSubmit={handleSubmitEmployee}
              className="rounded-xl border border-gold-400/45 bg-[#12100a] p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-gold-300">
                    {editingEmail ? `Edit Data Karyawan (${editingEmail})` : 'Tambah Karyawan Baru'}
                  </h3>
                  <p className="text-xs text-[#a39e93]">
                    Perubahan langsung tersimpan ke tab <strong className="text-[#f5f3ee]">Karyawan</strong> di Google Sheet Anda.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowEmpForm(false);
                    setEditingEmail(null);
                  }}
                  className="rounded-lg border border-gold-500/25 p-1.5 text-[#a39e93] hover:text-[#f5f3ee]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#c9c3b6]">
                    Email Google Karyawan *
                  </label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingEmail)}
                    value={empForm.email}
                    onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                    placeholder="nama.karyawan@gmail.com"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] disabled:opacity-60 focus:border-gold-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#c9c3b6]">
                    Nama Lengkap *
                  </label>
                  <input
                    type="text"
                    required
                    value={empForm.nama}
                    onChange={(e) => setEmpForm({ ...empForm, nama: e.target.value })}
                    placeholder="Contoh: Budi Santoso"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#c9c3b6]">NIK / NIP</label>
                  <input
                    type="text"
                    value={empForm.nik || ''}
                    onChange={(e) => setEmpForm({ ...empForm, nik: e.target.value })}
                    placeholder="Contoh: SKB-2026-001"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 font-mono text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#c9c3b6]">Jabatan / Posisi</label>
                  <input
                    type="text"
                    value={empForm.jabatan || ''}
                    onChange={(e) => setEmpForm({ ...empForm, jabatan: e.target.value })}
                    placeholder="Contoh: Anggota, Danru, Staff"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#c9c3b6]">Unit / Pos Tugas</label>
                  <input
                    type="text"
                    value={empForm.unit || ''}
                    onChange={(e) => setEmpForm({ ...empForm, unit: e.target.value })}
                    placeholder="Contoh: Gate 1 Marunda"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#c9c3b6]">No. HP / WhatsApp</label>
                  <input
                    type="text"
                    value={empForm.noHp || ''}
                    onChange={(e) => setEmpForm({ ...empForm, noHp: e.target.value })}
                    placeholder="0812xxxxxxxx"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 font-mono text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  />
                </div>

                {/* Editable Shift Schedule & Clock-In / Clock-Out Box */}
                <div className="md:col-span-2 lg:col-span-3 rounded-xl border border-gold-500/25 bg-obsidian-950/75 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-gold-400 shrink-0" />
                      <p className="text-xs font-bold text-gold-300">
                        Pengaturan Jadwal Shift (Jam Masuk &amp; Jam Pulang Bisa Diedit Sendiri)
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="sm:col-span-2 lg:col-span-1">
                      <label className="block text-[11px] font-medium text-[#c9c3b6]">
                        Pilih Template Shift
                      </label>
                      <select
                        value={empForm.shiftId || ''}
                        onChange={(e) => handleSelectShiftPreset(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-gold-500/25 bg-obsidian-900 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                      >
                        <option value="">Default ({officeSettings.shiftStart}–{officeSettings.shiftEnd})</option>
                        <option value="__custom__">Atur Jam Sendiri (Custom)</option>
                        {getShiftsForSite(
                          { ...officeSettings, shifts },
                          empForm.geoTagName,
                          empForm.geoTagId
                        ).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                            {s.siteName ? ` [${s.siteName}]` : ' [Global]'} ({s.shiftStart}–{s.shiftEnd})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#c9c3b6]">
                        Label / Nama Shift
                      </label>
                      <input
                        type="text"
                        value={empForm.shiftName || ''}
                        onChange={(e) =>
                          setEmpForm({
                            ...empForm,
                            shiftName: e.target.value,
                            shiftId: empForm.shiftId || '__custom__',
                          })
                        }
                        placeholder="Contoh: Shift Pagi Khusus"
                        className="mt-1 w-full rounded-lg border border-gold-500/25 bg-obsidian-900 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-gold-300">
                        Jam Masuk (IN) *
                      </label>
                      <input
                        type="time"
                        value={empForm.shiftStart || ''}
                        onChange={(e) => handleCustomTimeChange('shiftStart', e.target.value)}
                        className="mt-1 w-full rounded-lg border border-gold-500/35 bg-obsidian-900 px-3 py-2 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-gold-300">
                        Jam Pulang (OUT) *
                      </label>
                      <input
                        type="time"
                        value={empForm.shiftEnd || ''}
                        onChange={(e) => handleCustomTimeChange('shiftEnd', e.target.value)}
                        className="mt-1 w-full rounded-lg border border-gold-500/35 bg-obsidian-900 px-3 py-2 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#c9c3b6]">
                        Toleransi (Menit)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={empForm.lateToleranceMinutes ?? ''}
                        onChange={(e) =>
                          setEmpForm({
                            ...empForm,
                            lateToleranceMinutes:
                              e.target.value === '' ? undefined : parseInt(e.target.value, 10) || 0,
                          })
                        }
                        placeholder={`${officeSettings.lateToleranceMinutes}`}
                        className="mt-1 w-full rounded-lg border border-gold-500/25 bg-obsidian-900 px-3 py-2 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Branch Office / Geo Tag Selection with Inline Quick Add */}
                <div className="md:col-span-2 lg:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-[#c9c3b6]">
                      Geo Tag / Kantor Cabang Penugasan
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowQuickBranch((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-gold-400 hover:text-gold-300"
                    >
                      <Plus className="h-3 w-3" />
                      <span>{showQuickBranch ? 'Tutup Form Cabang' : 'Tambah Kantor Cabang'}</span>
                    </button>
                  </div>
                  <select
                    value={empForm.geoTagId || ''}
                    onChange={(e) => handleSelectGeoPreset(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  >
                    <option value="">Semua Kantor Cabang ({geoTags.length} lokasi)</option>
                    {geoTags.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} — Radius {g.radiusMeters} m
                      </option>
                    ))}
                  </select>

                  {showQuickBranch && (
                    <div className="mt-2.5 rounded-xl border border-gold-500/35 bg-obsidian-950 p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold text-gold-300">
                          Tambah Kantor Cabang Baru (Otomatis Tersimpan &amp; Dipilih)
                        </p>
                        <button
                          type="button"
                          onClick={handleLocateQuickBranch}
                          disabled={locatingQuickBranch}
                          className="inline-flex items-center gap-1 rounded border border-gold-500/30 bg-obsidian-900 px-2 py-1 text-[10px] font-semibold text-gold-300 hover:border-gold-400"
                        >
                          {locatingQuickBranch ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Crosshair className="h-3 w-3" />
                          )}
                          <span>Ambil GPS Saya</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <input
                          type="text"
                          value={quickBranch.name}
                          onChange={(e) => setQuickBranch({ ...quickBranch, name: e.target.value })}
                          placeholder="Nama Cabang (cth: Cabang Bekasi)"
                          className="sm:col-span-2 rounded-lg border border-gold-500/25 bg-obsidian-900 px-2.5 py-1.5 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                        />
                        <input
                          type="number"
                          step="0.000001"
                          value={quickBranch.latitude}
                          onChange={(e) =>
                            setQuickBranch({
                              ...quickBranch,
                              latitude: parseFloat(e.target.value) || 0,
                            })
                          }
                          placeholder="Latitude"
                          className="rounded-lg border border-gold-500/25 bg-obsidian-900 px-2.5 py-1.5 font-mono text-[11px] text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                        />
                        <input
                          type="number"
                          step="0.000001"
                          value={quickBranch.longitude}
                          onChange={(e) =>
                            setQuickBranch({
                              ...quickBranch,
                              longitude: parseFloat(e.target.value) || 0,
                            })
                          }
                          placeholder="Longitude"
                          className="rounded-lg border border-gold-500/25 bg-obsidian-900 px-2.5 py-1.5 font-mono text-[11px] text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span className="text-[#a39e93]">Radius:</span>
                          <input
                            type="number"
                            min={50}
                            max={5000}
                            value={quickBranch.radiusMeters}
                            onChange={(e) =>
                              setQuickBranch({
                                ...quickBranch,
                                radiusMeters: parseInt(e.target.value, 10) || 150,
                              })
                            }
                            className="w-20 rounded border border-gold-500/25 bg-obsidian-900 px-2 py-1 font-mono text-[11px] text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                          />
                          <span className="text-[#9c9689]">meter</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleAddQuickBranch}
                          className="sikabima-gold-button inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px]"
                        >
                          <Save className="h-3 w-3" />
                          <span>Simpan &amp; Pilih Cabang</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#c9c3b6]">Status Karyawan</label>
                  <select
                    value={empForm.status}
                    onChange={(e) =>
                      setEmpForm({
                        ...empForm,
                        status: e.target.value === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
                      })
                    }
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Nonaktif">Nonaktif</option>
                  </select>
                </div>

                <div className="md:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-medium text-[#c9c3b6]">Catatan</label>
                  <input
                    type="text"
                    value={empForm.catatan || ''}
                    onChange={(e) => setEmpForm({ ...empForm, catatan: e.target.value })}
                    placeholder="Keterangan tambahan (misal: rolling shift, penugasan sementara)"
                    className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-gold-500/15 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowEmpForm(false);
                    setEditingEmail(null);
                  }}
                  className="rounded-lg border border-gold-500/25 bg-obsidian-850 px-4 py-2 text-xs font-semibold text-[#c9c3b6] hover:text-[#f5f3ee]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEmp}
                  className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs disabled:opacity-50"
                >
                  {savingEmp ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>{editingEmail ? 'Simpan Perubahan' : 'Tambahkan Karyawan'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Employee table */}
          <div className="overflow-x-auto rounded-xl border border-gold-500/15 bg-obsidian-950/60">
            {filteredEmployees.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-10 text-center">
                <Users className="h-8 w-8 text-gold-500/60" />
                <p className="mt-3 text-sm font-semibold text-[#f5f3ee]">
                  {employees.length === 0
                    ? 'Belum ada data karyawan terdaftar'
                    : 'Tidak ada karyawan sesuai filter'}
                </p>
                <p className="mt-1 max-w-md text-xs text-[#a39e93]">
                  {employees.length === 0
                    ? 'Tambahkan karyawan secara manual, tempel massal, atau klik "Impor dari Rekap" untuk menarik data email karyawan yang sudah pernah absen di Google Sheet.'
                    : 'Ubah kata kunci pencarian atau filter untuk menampilkan karyawan lain.'}
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="border-b border-gold-500/20 bg-obsidian-900/90 text-[11px] font-bold uppercase tracking-wider text-gold-300">
                  <tr>
                    <th className="px-4 py-3">Karyawan</th>
                    <th className="px-4 py-3">NIK / Jabatan / Unit</th>
                    <th className="px-4 py-3">Jadwal IN / OUT</th>
                    <th className="px-4 py-3">Geo Tag / Kantor Cabang</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gold-500/12">
                  {filteredEmployees.map((emp) => (
                    <tr key={emp.email} className="hover:bg-white/[0.025]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#f5f3ee]">{emp.nama}</p>
                        <p className="text-[11px] text-[#9c9689]">{emp.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-[#e5e1d8]">
                          {emp.jabatan || '—'}
                          {emp.unit ? ` · ${emp.unit}` : ''}
                        </p>
                        <p className="font-mono text-[11px] text-[#9c9689]">
                          {emp.nik || 'Tanpa NIK'}
                          {emp.noHp ? ` · ${emp.noHp}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-gold-300">
                          {emp.shiftName || 'Default Kantor'}
                        </p>
                        <p className="font-mono text-[11px] text-[#c9c3b6] tabular-nums">
                          {emp.shiftStart || officeSettings.shiftStart} –{' '}
                          {emp.shiftEnd || officeSettings.shiftEnd} (+
                          {emp.lateToleranceMinutes ?? officeSettings.lateToleranceMinutes} mnt)
                        </p>
                      </td>
                      <td className="px-4 py-3 text-[#c9c3b6]">
                        {emp.geoTagName || 'Semua Titik Kantor'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            emp.status === 'Aktif'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-red-500/15 text-red-300'
                          }`}
                        >
                          {emp.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditEmployee(emp)}
                            className="inline-flex items-center gap-1 rounded-lg border border-gold-500/30 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-semibold text-gold-300 hover:border-gold-400"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeleteEmployee(emp)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/25 bg-obsidian-850 px-2 py-1.5 text-[11px] font-semibold text-red-300 hover:border-red-400"
                            aria-label={`Hapus ${emp.nama}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: JADWAL IN / OUT */}
      {activeTab === 'shifts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleSaveShift} className="sikabima-card lg:col-span-5 p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-[#f5f3ee]">
                {editingShiftId ? 'Edit Jadwal Shift' : 'Tambah Jadwal IN / OUT'}
              </h3>
              <p className="text-xs text-[#a39e93]">
                Jadwal dapat dipilih untuk masing-masing karyawan dan mendukung shift malam lintas hari.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Nama Shift / Jadwal</label>
              <input
                type="text"
                required
                value={shiftForm.name}
                onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })}
                placeholder="Contoh: Shift Pagi Pos Marunda"
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Site / Cabang</label>
              <select
                value={
                  shiftForm.siteId ||
                  (shiftForm.siteName
                    ? geoTags.find(
                        (g) => g.name.toLowerCase() === shiftForm.siteName!.toLowerCase()
                      )?.id || ''
                    : '')
                }
                onChange={(e) => {
                  const chosen = geoTags.find((g) => g.id === e.target.value);
                  setShiftForm({
                    ...shiftForm,
                    siteId: chosen?.id || undefined,
                    siteName: chosen?.name || undefined,
                  });
                }}
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              >
                <option value="">Semua Site (Global)</option>
                {geoTags.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#c9c3b6]">Jam Masuk (IN)</label>
                <input
                  type="time"
                  required
                  value={shiftForm.shiftStart}
                  onChange={(e) => setShiftForm({ ...shiftForm, shiftStart: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 font-mono text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#c9c3b6]">Jam Pulang (OUT)</label>
                <input
                  type="time"
                  required
                  value={shiftForm.shiftEnd}
                  onChange={(e) => setShiftForm({ ...shiftForm, shiftEnd: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 font-mono text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">
                Toleransi Terlambat (Menit)
              </label>
              <input
                type="number"
                min={0}
                value={shiftForm.lateToleranceMinutes}
                onChange={(e) =>
                  setShiftForm({
                    ...shiftForm,
                    lateToleranceMinutes: parseInt(e.target.value, 10) || 0,
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 font-mono text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              {editingShiftId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingShiftId(null);
                    setShiftForm({
                      id: '',
                      name: '',
                      shiftStart: '08:00',
                      shiftEnd: '17:00',
                      lateToleranceMinutes: 15,
                    });
                  }}
                  className="rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-[#c9c3b6]"
                >
                  Batal
                </button>
              )}
              <button
                type="submit"
                className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{editingShiftId ? 'Perbarui Shift' : 'Tambah Shift'}</span>
              </button>
            </div>
          </form>

          <section className="sikabima-card lg:col-span-7 p-5 space-y-3">
            <h3 className="text-base font-bold text-[#f5f3ee]">
              Daftar Jadwal IN / OUT ({shifts.length})
            </h3>
            <div className="divide-y divide-gold-500/15 rounded-xl border border-gold-500/15 bg-obsidian-950/60">
              {shifts.map((s) => {
                const isDefault =
                  s.shiftStart === officeSettings.shiftStart &&
                  s.shiftEnd === officeSettings.shiftEnd &&
                  s.lateToleranceMinutes === officeSettings.lateToleranceMinutes;
                const assignedCount = employees.filter(
                  (e) =>
                    e.shiftId === s.id ||
                    (e.shiftName || '').toLowerCase() === s.name.toLowerCase()
                ).length;
                return (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#f5f3ee]">
                        {s.name}{' '}
                        <span className="ml-1 rounded bg-obsidian-850 border border-gold-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#c9c3b6]">
                          {isShiftGlobal(s) ? 'Semua Site' : s.siteName || 'Khusus Site'}
                        </span>
                        {isDefault && (
                          <span className="ml-1.5 text-[11px] font-semibold text-gold-300">
                            · Default Kantor
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 font-mono text-[#c9c3b6] tabular-nums">
                        IN {s.shiftStart} · OUT {s.shiftEnd} · Toleransi +{s.lateToleranceMinutes}{' '}
                        mnt · {assignedCount} karyawan
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!isDefault && (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultShift(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-gold-500/30 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-semibold text-gold-300 hover:border-gold-400"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Jadikan Default</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingShiftId(s.id);
                          setShiftForm(s);
                        }}
                        className="rounded-lg border border-gold-500/25 bg-obsidian-850 p-1.5 text-gold-300 hover:border-gold-400"
                        aria-label={`Edit ${s.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteShift(s.id)}
                        className="rounded-lg border border-red-500/25 bg-obsidian-850 p-1.5 text-red-300 hover:border-red-400"
                        aria-label={`Hapus ${s.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: GEO TAG LOKASI */}
      {activeTab === 'geotags' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleSaveGeoTag} className="sikabima-card lg:col-span-5 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#f5f3ee]">
                  {editingGeoId ? 'Edit Kantor Cabang / Geo Tag' : 'Tambah Kantor Cabang / Geo Tag'}
                </h3>
                <p className="text-xs text-[#a39e93]">
                  Daftarkan semua kantor cabang atau pos kerja dengan koordinat &amp; radius masing-masing (default 150 m).
                </p>
              </div>
              <button
                type="button"
                onClick={handleLocateForGeoTag}
                disabled={locatingGeo}
                className="inline-flex items-center gap-1 rounded-lg border border-gold-500/35 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-semibold text-gold-300 hover:border-gold-400 shrink-0"
              >
                {locatingGeo ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Crosshair className="h-3 w-3" />
                )}
                <span>GPS Saya</span>
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">Nama Kantor Cabang / Pos</label>
              <input
                type="text"
                required
                value={geoForm.name}
                onChange={(e) => setGeoForm({ ...geoForm, name: e.target.value })}
                placeholder="Contoh: Kantor Cabang Bekasi / Pos Gate 1"
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 text-sm text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#c9c3b6]">Latitude</label>
                <input
                  type="number"
                  step="0.000001"
                  required
                  value={geoForm.latitude}
                  onChange={(e) =>
                    setGeoForm({ ...geoForm, latitude: parseFloat(e.target.value) || 0 })
                  }
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#c9c3b6]">Longitude</label>
                <input
                  type="number"
                  step="0.000001"
                  required
                  value={geoForm.longitude}
                  onChange={(e) =>
                    setGeoForm({ ...geoForm, longitude: parseFloat(e.target.value) || 0 })
                  }
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-[#c9c3b6]">Radius Geofence (Meter)</label>
                <span className="font-mono font-bold text-gold-300 tabular-nums">
                  {geoForm.radiusMeters} m
                </span>
              </div>
              <input
                type="number"
                min={50}
                max={5000}
                value={geoForm.radiusMeters}
                onChange={(e) =>
                  setGeoForm({ ...geoForm, radiusMeters: parseInt(e.target.value, 10) || 150 })
                }
                className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-950 px-3 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {[100, 150, 200, 300, 500].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setGeoForm({ ...geoForm, radiusMeters: r })}
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                      geoForm.radiusMeters === r
                        ? 'bg-gold-500 text-[#090805]'
                        : 'bg-obsidian-900 text-[#a39e93] hover:text-[#f5f3ee]'
                    }`}
                  >
                    {r} m
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              {editingGeoId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingGeoId(null);
                    setGeoForm({
                      id: '',
                      name: '',
                      latitude: officeSettings.latitude,
                      longitude: officeSettings.longitude,
                      radiusMeters: 150,
                    });
                  }}
                  className="rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2 text-xs font-semibold text-[#c9c3b6]"
                >
                  Batal
                </button>
              )}
              <button
                type="submit"
                className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{editingGeoId ? 'Perbarui Cabang' : 'Tambah Cabang'}</span>
              </button>
            </div>
          </form>

          <section className="sikabima-card lg:col-span-7 p-5 space-y-3">
            <h3 className="text-base font-bold text-[#f5f3ee]">
              Daftar Kantor Cabang / Geo Tag ({geoTags.length})
            </h3>
            <div className="divide-y divide-gold-500/15 rounded-xl border border-gold-500/15 bg-obsidian-950/60">
              {geoTags.map((tag, idx) => {
                const isPrimary = idx === 0;
                const assignedCount = employees.filter(
                  (e) =>
                    e.geoTagId === tag.id ||
                    (e.geoTagName || '').toLowerCase() === tag.name.toLowerCase()
                ).length;
                return (
                  <div
                    key={tag.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#f5f3ee]">
                        {tag.name}{' '}
                        {isPrimary && (
                          <span className="ml-1.5 text-[11px] font-semibold text-gold-300">
                            · Lokasi Utama
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#c9c3b6] tabular-nums">
                        {tag.latitude.toFixed(6)}, {tag.longitude.toFixed(6)} · Radius{' '}
                        {tag.radiusMeters} m · {assignedCount} karyawan
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onFocusGeoTagOnMap(tag)}
                        className="inline-flex items-center gap-1 rounded-lg border border-gold-500/25 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-semibold text-gold-300 hover:border-gold-400"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Peta</span>
                      </button>
                      {!isPrimary && (
                        <button
                          type="button"
                          onClick={() => handleSetPrimaryGeoTag(tag)}
                          className="rounded-lg border border-gold-500/25 bg-obsidian-850 px-2.5 py-1.5 text-[11px] font-semibold text-[#e5e1d8] hover:border-gold-400"
                        >
                          Jadikan Utama
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingGeoId(tag.id);
                          setGeoForm(tag);
                        }}
                        className="rounded-lg border border-gold-500/25 bg-obsidian-850 p-1.5 text-gold-300 hover:border-gold-400"
                        aria-label={`Edit ${tag.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGeoTag(tag.id)}
                        className="rounded-lg border border-red-500/25 bg-obsidian-850 p-1.5 text-red-300 hover:border-red-400"
                        aria-label={`Hapus ${tag.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
