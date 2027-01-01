import type {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceType,
  EmployeeProfile,
  GeoTagLocation,
  LeaveCategory,
  LeaveRequest,
  LeaveStatus,
  MapStyle,
  OfficeSettings,
  PayrollDeductionItem,
  PayrollSlip,
  PayrollStatus,
  ShiftSchedule,
  VerificationMethod,
} from '../types/attendance';

export const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbzUFx8hRqCWZJdS-IG5rnNhJAKhsEc1H4x1EFzTw_WGC7J_h-xu8UAgisO_8n_Mec2nUQ/exec';

export function isValidAppsScriptUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.includes('/macros/s/')
    );
  } catch {
    return false;
  }
}

/**
 * Sends a single attendance record to a Google Apps Script Web App (/exec).
 * Uses exactly ONE POST request with text/plain JSON body and mode: 'no-cors'
 * so browsers skip CORS preflight and Apps Script never creates duplicate rows.
 */
export async function sendAttendanceToAppsScript(
  webhookUrl: string,
  record: Omit<AttendanceRecord, 'rowNumber'>
): Promise<void> {
  if (!isValidAppsScriptUrl(webhookUrl)) {
    throw new Error('URL Google Apps Script tidak valid (harus https://script.google.com/macros/s/.../exec).');
  }

  const payload = {
    id: record.id,
    tanggal: record.tanggal,
    email: record.email,
    nama: record.nama,
    tipe: record.tipe,
    waktu: record.waktu,
    status: record.status,
    latitude: record.latitude ?? '',
    longitude: record.longitude ?? '',
    akurasi: record.akurasi ?? '',
    alamat: record.alamat,
    jarakKantor: record.jarakKantor ?? '',
    metodeVerifikasi: record.metodeVerifikasi,
    catatan: record.catatan,
    // Common alias fields for flexibility in existing Apps Script handlers
    action: record.tipe,
    timestamp: `${record.tanggal} ${record.waktu}`,
    lokasi:
      record.latitude !== null && record.longitude !== null
        ? `${record.latitude}, ${record.longitude}`
        : record.alamat,
  };

  await fetch(webhookUrl.trim(), {
    method: 'POST',
    mode: 'no-cors',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(payload),
  });
}

/**
 * Persists shared OfficeSettings (including multi-admin email list, workplace coords,
 * 150m radius, shift hours, and map style) to the Apps Script Web App so all 200+
 * employee & admin devices stay synchronized.
 */
export async function sendConfigToAppsScript(
  webhookUrl: string,
  config: OfficeSettings
): Promise<void> {
  if (!isValidAppsScriptUrl(webhookUrl)) return;
  await fetch(webhookUrl.trim(), {
    method: 'POST',
    mode: 'no-cors',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      type: 'save_config',
      config,
    }),
  });
}

/**
 * Adds/updates/deletes employee records in the "Karyawan" tab of the existing Google Sheet
 * via the Apps Script Web App (/exec). Uses single POST with text/plain to skip CORS preflight.
 */
export async function sendEmployeeToAppsScript(
  webhookUrl: string,
  action: 'upsert_employee' | 'delete_employee' | 'bulk_employees',
  payload: EmployeeProfile | EmployeeProfile[] | { email: string }
): Promise<void> {
  if (!isValidAppsScriptUrl(webhookUrl)) return;
  const body =
    action === 'bulk_employees'
      ? { type: action, employees: payload }
      : action === 'delete_employee'
        ? { type: action, email: (payload as { email: string }).email }
        : { type: action, employee: payload };

  await fetch(webhookUrl.trim(), {
    method: 'POST',
    mode: 'no-cors',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(body),
  });
}

/**
 * Adds/updates/deletes leave & shift-swap requests in the "Cuti" tab of the existing Google Sheet.
 */
export async function sendLeaveToAppsScript(
  webhookUrl: string,
  action: 'upsert_leave' | 'delete_leave',
  payload: LeaveRequest | { id: string }
): Promise<void> {
  if (!isValidAppsScriptUrl(webhookUrl)) return;
  const body =
    action === 'delete_leave'
      ? { type: action, id: (payload as { id: string }).id }
      : { type: action, leave: payload };

  await fetch(webhookUrl.trim(), {
    method: 'POST',
    mode: 'no-cors',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(body),
  });
}

/**
 * Adds/updates/deletes payroll slips in the "SlipGaji" tab of the existing Google Sheet.
 */
export async function sendPayrollToAppsScript(
  webhookUrl: string,
  action: 'upsert_payroll' | 'delete_payroll',
  payload: PayrollSlip | { id: string }
): Promise<void> {
  if (!isValidAppsScriptUrl(webhookUrl)) return;
  const body =
    action === 'delete_payroll'
      ? { type: action, id: (payload as { id: string }).id }
      : { type: action, payroll: payload };

  await fetch(webhookUrl.trim(), {
    method: 'POST',
    mode: 'no-cors',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(body),
  });
}

function parseCustomDeductions(raw: unknown): PayrollDeductionItem[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item, idx) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const label = String(obj.label ?? obj.nama ?? '').trim();
        const amount = Number(String(obj.amount ?? obj.nominal ?? 0).replace(/[^\d.-]/g, ''));
        if (!label || !Number.isFinite(amount) || amount <= 0) return null;
        return {
          id: String(obj.id ?? `pot-${idx + 1}`),
          label,
          amount,
        };
      })
      .filter((x): x is PayrollDeductionItem => x !== null);
  }
  const str = String(raw ?? '').trim();
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      return parseCustomDeductions(JSON.parse(str));
    } catch {
      return [];
    }
  }
  // Allow manual sheet entry format like "Koperasi: 50000; Seragam: 75000"
  return str
    .split(/[;\n]/)
    .map((part, idx) => {
      const [labelPart, amtPart] = part.split(':');
      const label = (labelPart || '').trim();
      const amount = Number(String(amtPart || '').replace(/[^\d.-]/g, ''));
      if (!label || !Number.isFinite(amount) || amount <= 0) return null;
      return { id: `pot-sheet-${idx + 1}`, label, amount };
    })
    .filter((x): x is PayrollDeductionItem => x !== null);
}

function normalizePayrollRow(raw: Record<string, unknown> | unknown[], index: number): PayrollSlip | null {
  const num = (v: unknown): number => {
    const n = Number(String(v ?? '').replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  const parseStatus = (v: unknown): PayrollStatus =>
    String(v ?? '').trim().toLowerCase() === 'terkirim' ? 'Terkirim' : 'Draft';
  const cleanPeriode = (v: unknown): string => {
    const s = String(v ?? '').trim();
    const ym = s.match(/(\d{4}-\d{2})/);
    if (ym) return ym[1];
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
      return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
    }
    return s;
  };

  if (Array.isArray(raw)) {
    const id = String(raw[0] ?? '').trim();
    const email = String(raw[3] ?? '').trim().toLowerCase();
    if (!id && !email) return null;
    const gajiPokok = num(raw[8]);
    const tunjanganJabatan = num(raw[9]);
    const tunjanganTransportMakan = num(raw[10]);
    const lembur = num(raw[11]);
    const bonusInsentif = num(raw[12]);
    const potonganBpjsLegacy = num(raw[13]);
    const potonganTerlambat = num(raw[14]);
    const potonganLain = num(raw[15]);
    const hasSplit = raw[22] !== undefined && raw[22] !== '' || raw[23] !== undefined && raw[23] !== '';
    const potonganBpjsKesehatan = hasSplit ? num(raw[22]) : potonganBpjsLegacy;
    const potonganBpjsKetenagakerjaan = hasSplit ? num(raw[23]) : 0;
    const potonganTambahan = parseCustomDeductions(raw[24]);
    const tambahanSum = potonganTambahan.reduce((acc, i) => acc + i.amount, 0);
    const potonganBpjs = hasSplit ? potonganBpjsKesehatan + potonganBpjsKetenagakerjaan : potonganBpjsLegacy;
    const totalPendapatan = num(raw[16]) || (gajiPokok + tunjanganJabatan + tunjanganTransportMakan + lembur + bonusInsentif);
    const totalPotongan = num(raw[17]) || (potonganBpjs + potonganTerlambat + potonganLain + tambahanSum);
    return {
      id: id || `SLIP-${index + 2}`,
      periode: cleanPeriode(raw[1]),
      tanggalTerbit: normalizeDateString(String(raw[2] ?? '')),
      email,
      nama: String(raw[4] ?? email.split('@')[0]).trim(),
      nik: String(raw[5] ?? '').trim() || undefined,
      jabatan: String(raw[6] ?? '').trim() || undefined,
      site: String(raw[7] ?? '').trim() || undefined,
      gajiPokok,
      tunjanganJabatan,
      tunjanganTransportMakan,
      lembur,
      bonusInsentif,
      potonganBpjs,
      potonganBpjsKesehatan,
      potonganBpjsKetenagakerjaan,
      potonganTerlambat,
      potonganLain,
      potonganTambahan,
      totalPendapatan,
      totalPotongan,
      gajiBersih: num(raw[18]) || (totalPendapatan - totalPotongan),
      status: parseStatus(raw[19]),
      catatan: String(raw[20] ?? '').trim() || undefined,
      dibuatOleh: String(raw[21] ?? '').trim() || undefined,
      rowNumber: index + 2,
    };
  }

  const obj = raw as Record<string, unknown>;
  const get = (...keys: string[]) => {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
        return obj[k];
      }
    }
    return '';
  };
  const id = String(get('id', 'ID') || `SLIP-${index + 2}`).trim();
  const email = String(get('email', 'Email')).trim().toLowerCase();
  if (!email) return null;

  const gajiPokok = num(get('gajiPokok', 'Gaji Pokok'));
  const tunjanganJabatan = num(get('tunjanganJabatan', 'Tunjangan Jabatan'));
  const tunjanganTransportMakan = num(get('tunjanganTransportMakan', 'Transport & Makan'));
  const lembur = num(get('lembur', 'Lembur'));
  const bonusInsentif = num(get('bonusInsentif', 'Bonus / Insentif'));
  const potonganBpjsLegacy = num(get('potonganBpjs', 'Potongan BPJS'));
  const rawBpjsKes = get('potonganBpjsKesehatan', 'Potongan BPJS Kesehatan');
  const rawBpjsTk = get('potonganBpjsKetenagakerjaan', 'Potongan BPJS Ketenagakerjaan');
  const hasSplit = rawBpjsKes !== '' || rawBpjsTk !== '';
  const potonganBpjsKesehatan = hasSplit ? num(rawBpjsKes) : potonganBpjsLegacy;
  const potonganBpjsKetenagakerjaan = hasSplit ? num(rawBpjsTk) : 0;
  const potonganBpjs = hasSplit ? potonganBpjsKesehatan + potonganBpjsKetenagakerjaan : potonganBpjsLegacy;
  const potonganTerlambat = num(get('potonganTerlambat', 'Potongan Terlambat'));
  const potonganLain = num(get('potonganLain', 'Potongan Lain'));
  const potonganTambahan = parseCustomDeductions(get('potonganTambahan', 'Potongan Tambahan'));
  const tambahanSum = potonganTambahan.reduce((acc, i) => acc + i.amount, 0);
  const totalPendapatan = num(get('totalPendapatan', 'Total Pendapatan')) || (gajiPokok + tunjanganJabatan + tunjanganTransportMakan + lembur + bonusInsentif);
  const totalPotongan = num(get('totalPotongan', 'Total Potongan')) || (potonganBpjs + potonganTerlambat + potonganLain + tambahanSum);

  return {
    id,
    periode: cleanPeriode(get('periode', 'Periode')),
    tanggalTerbit: normalizeDateString(String(get('tanggalTerbit', 'Tanggal Terbit'))),
    email,
    nama: String(get('nama', 'Nama') || email.split('@')[0]).trim(),
    nik: String(get('nik', 'NIK')).trim() || undefined,
    jabatan: String(get('jabatan', 'Jabatan')).trim() || undefined,
    site: String(get('site', 'Site / Lokasi')).trim() || undefined,
    gajiPokok,
    tunjanganJabatan,
    tunjanganTransportMakan,
    lembur,
    bonusInsentif,
    potonganBpjs,
    potonganBpjsKesehatan,
    potonganBpjsKetenagakerjaan,
    potonganTerlambat,
    potonganLain,
    potonganTambahan,
    totalPendapatan,
    totalPotongan,
    gajiBersih: num(get('gajiBersih', 'Gaji Bersih')) || (totalPendapatan - totalPotongan),
    status: parseStatus(get('status', 'Status')),
    catatan: String(get('catatan', 'Catatan')).trim() || undefined,
    dibuatOleh: String(get('dibuatOleh', 'Dibuat Oleh')).trim() || undefined,
    rowNumber: index + 2,
  };
}

function normalizeLeaveRow(raw: Record<string, unknown> | unknown[], index: number): LeaveRequest | null {
  const parseCat = (v: string): LeaveCategory => {
    const s = v.toLowerCase();
    if (s.includes('keluarga')) return 'Keperluan Keluarga';
    if (s.includes('tukar') || s.includes('jaga') || s.includes('shift')) return 'Tukar Jaga';
    return 'Sakit';
  };
  const parseStatus = (v: string): LeaveStatus => {
    const s = v.toLowerCase();
    if (s.includes('setuju') || s === 'approved') return 'Disetujui';
    if (s.includes('tolak') || s === 'rejected') return 'Ditolak';
    return 'Menunggu';
  };

  if (Array.isArray(raw)) {
    const id = String(raw[0] ?? '').trim();
    const email = String(raw[2] ?? '').trim().toLowerCase();
    if (!id && !email) return null;
    return {
      id: id || `CTI-${index + 2}`,
      tanggalPengajuan: normalizeDateString(String(raw[1] ?? '')),
      email,
      nama: String(raw[3] ?? email.split('@')[0]).trim(),
      kategori: parseCat(String(raw[4] ?? '')),
      tanggalMulai: normalizeDateString(String(raw[5] ?? '')),
      tanggalSelesai: normalizeDateString(String(raw[6] ?? '')),
      alasan: String(raw[7] ?? '').trim(),
      penggantiEmail: String(raw[8] ?? '').trim().toLowerCase() || undefined,
      penggantiNama: String(raw[9] ?? '').trim() || undefined,
      penggantiShift: String(raw[10] ?? '').trim() || undefined,
      status: parseStatus(String(raw[11] ?? '')),
      catatanAdmin: String(raw[12] ?? '').trim() || undefined,
      diprosesOleh: String(raw[13] ?? '').trim() || undefined,
      rowNumber: index + 2,
    };
  }

  const obj = raw as Record<string, unknown>;
  const get = (...keys: string[]) => {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
        return String(obj[k]).trim();
      }
    }
    return '';
  };

  const id = get('id', 'ID') || `CTI-${index + 2}`;
  const email = get('email', 'Email').toLowerCase();
  if (!email) return null;

  return {
    id,
    tanggalPengajuan: normalizeDateString(get('tanggalPengajuan', 'Tanggal Pengajuan')),
    email,
    nama: get('nama', 'Nama') || email.split('@')[0],
    kategori: parseCat(get('kategori', 'Kategori')),
    tanggalMulai: normalizeDateString(get('tanggalMulai', 'Tanggal Mulai')),
    tanggalSelesai: normalizeDateString(get('tanggalSelesai', 'Tanggal Selesai')),
    alasan: get('alasan', 'Alasan'),
    penggantiEmail: get('penggantiEmail', 'Email Pengganti').toLowerCase() || undefined,
    penggantiNama: get('penggantiNama', 'Nama Pengganti') || undefined,
    penggantiShift: get('penggantiShift', 'Shift Pengganti') || undefined,
    status: parseStatus(get('status', 'Status')),
    catatanAdmin: get('catatanAdmin', 'Catatan Admin') || undefined,
    diprosesOleh: get('diprosesOleh', 'Diproses Oleh') || undefined,
    rowNumber: index + 2,
  };
}

function normalizeEmployeeRow(raw: Record<string, unknown> | unknown[], index: number): EmployeeProfile | null {
  const toOptNum = (v: unknown): number | undefined => {
    if (v === null || v === undefined || String(v).trim() === '') return undefined;
    const n = Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  };
  const cleanTime = (rawVal: unknown): string | undefined => {
    const s = String(rawVal ?? '').trim();
    if (!s) return undefined;
    const m = s.match(/(\d{1,2}:\d{2})/);
    if (m) {
      const [h, min] = m[1].split(':');
      return `${String(h).padStart(2, '0')}:${min}`;
    }
    return undefined;
  };

  if (Array.isArray(raw)) {
    const email = String(raw[0] ?? '').trim().toLowerCase();
    if (!email || !email.includes('@')) return null;
    const rawStatus = String(raw[11] ?? 'Aktif').trim().toLowerCase();
    return {
      email,
      nama: String(raw[1] ?? email.split('@')[0]).trim(),
      nik: String(raw[2] ?? '').trim() || undefined,
      jabatan: String(raw[3] ?? '').trim() || undefined,
      unit: String(raw[4] ?? '').trim() || undefined,
      noHp: String(raw[5] ?? '').trim() || undefined,
      shiftName: String(raw[6] ?? '').trim() || undefined,
      shiftStart: cleanTime(raw[7]),
      shiftEnd: cleanTime(raw[8]),
      lateToleranceMinutes: toOptNum(raw[9]),
      geoTagName: String(raw[10] ?? '').trim() || undefined,
      status: rawStatus === 'nonaktif' ? 'Nonaktif' : 'Aktif',
      catatan: String(raw[12] ?? '').trim() || undefined,
      updatedAt: String(raw[13] ?? '').trim() || undefined,
      rowNumber: index + 2,
    };
  }

  const obj = raw as Record<string, unknown>;
  const get = (...keys: string[]) => {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
        return String(obj[k]).trim();
      }
    }
    return '';
  };

  const email = get('email', 'Email').toLowerCase();
  if (!email || !email.includes('@')) return null;
  const rawStatus = get('status', 'Status').toLowerCase();

  return {
    email,
    nama: get('nama', 'name', 'Nama') || email.split('@')[0],
    nik: get('nik', 'NIK', 'nip', 'NIP') || undefined,
    jabatan: get('jabatan', 'Jabatan', 'posisi') || undefined,
    unit: get('unit', 'Unit / Pos', 'Unit', 'pos') || undefined,
    noHp: get('noHp', 'No HP', 'no_hp', 'telepon') || undefined,
    shiftId: get('shiftId', 'shift_id') || undefined,
    shiftName: get('shiftName', 'shift', 'Shift') || undefined,
    shiftStart: cleanTime(get('shiftStart', 'Jam IN', 'jamIn', 'jam_in')),
    shiftEnd: cleanTime(get('shiftEnd', 'Jam OUT', 'jamOut', 'jam_out')),
    lateToleranceMinutes: toOptNum(get('lateToleranceMinutes', 'Toleransi (mnt)', 'toleransi')),
    geoTagId: get('geoTagId', 'geo_tag_id') || undefined,
    geoTagName: get('geoTagName', 'geoTag', 'Geo Tag', 'geo_tag') || undefined,
    status: rawStatus === 'nonaktif' ? 'Nonaktif' : 'Aktif',
    catatan: get('catatan', 'Catatan') || undefined,
    updatedAt: get('updatedAt', 'Diperbarui') || undefined,
    rowNumber: index + 2,
  };
}

function normalizeDateString(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return s;
}

function normalizeTimeString(raw: string): string {
  const s = raw.trim();
  if (!s) return '00:00:00';
  if (/^\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  const hhmmss = s.match(/(\d{2}:\d{2}:\d{2})/);
  if (hhmmss) return hhmmss[1];
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const h = String(parsed.getHours()).padStart(2, '0');
    const m = String(parsed.getMinutes()).padStart(2, '0');
    const sec = String(parsed.getSeconds()).padStart(2, '0');
    return `${h}:${m}:${sec}`;
  }
  return s;
}

function normalizeRowToRecord(
  raw: Record<string, unknown> | unknown[],
  index: number
): AttendanceRecord | null {
  if (Array.isArray(raw)) {
    const id = String(raw[0] ?? '').trim();
    const tanggal = normalizeDateString(String(raw[1] ?? ''));
    const email = String(raw[2] ?? '').trim();
    if (!id && !tanggal && !email) return null;

    const toNum = (v: unknown): number | null => {
      if (v === null || v === undefined || String(v).trim() === '') return null;
      const n = Number(String(v).replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    };

    const tipe: AttendanceType =
      String(raw[4] ?? 'IN').toUpperCase() === 'OUT' ? 'OUT' : 'IN';
    const rawStatus = String(raw[6] ?? '').trim();
    const status: AttendanceStatus =
      rawStatus === 'Terlambat' ||
      rawStatus === 'Pulang Normal' ||
      rawStatus === 'Pulang Awal'
        ? rawStatus
        : 'Tepat Waktu';
    const rawMethod = String(raw[12] ?? '').toLowerCase();
    const metodeVerifikasi: VerificationMethod = rawMethod.includes('sidik')
      ? 'Email + Sidik Jari'
      : 'Email Google';

    return {
      id: id || `GAS-${index + 2}`,
      rowNumber: index + 2,
      tanggal,
      email,
      nama: String(raw[3] ?? email.split('@')[0] ?? 'Karyawan').trim(),
      tipe,
      waktu: normalizeTimeString(String(raw[5] ?? '')),
      status,
      latitude: toNum(raw[7]),
      longitude: toNum(raw[8]),
      akurasi: toNum(raw[9]),
      alamat: String(raw[10] ?? '—').trim(),
      jarakKantor: toNum(raw[11]),
      metodeVerifikasi,
      catatan: String(raw[13] ?? '').trim(),
    };
  }

  const obj = raw as Record<string, unknown>;
  const get = (...keys: string[]) => {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
        return String(obj[k]).trim();
      }
    }
    return '';
  };

  const tanggal = normalizeDateString(get('tanggal', 'date', 'Tanggal'));
  const email = get('email', 'Email');
  const id = get('id', 'ID') || `GAS-${index + 2}`;
  if (!tanggal && !email) return null;

  const toNum = (v: string): number | null => {
    if (!v) return null;
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };

  const tipe: AttendanceType =
    get('tipe', 'type', 'action', 'Tipe').toUpperCase() === 'OUT' ? 'OUT' : 'IN';
  const rawStatus = get('status', 'Status');
  const status: AttendanceStatus =
    rawStatus === 'Terlambat' ||
    rawStatus === 'Pulang Normal' ||
    rawStatus === 'Pulang Awal'
      ? rawStatus
      : 'Tepat Waktu';
  const rawMethod = get('metodeVerifikasi', 'metode', 'Metode Verifikasi').toLowerCase();
  const metodeVerifikasi: VerificationMethod = rawMethod.includes('sidik')
    ? 'Email + Sidik Jari'
    : 'Email Google';

  return {
    id,
    rowNumber: index + 2,
    tanggal,
    email,
    nama: get('nama', 'name', 'Nama') || email.split('@')[0] || 'Karyawan',
    tipe,
    waktu: normalizeTimeString(get('waktu', 'time', 'Waktu')),
    status,
    latitude: toNum(get('latitude', 'lat', 'Latitude')),
    longitude: toNum(get('longitude', 'lng', 'lon', 'Longitude')),
    akurasi: toNum(get('akurasi', 'accuracy', 'Akurasi (m)')),
    alamat: get('alamat', 'lokasi', 'Alamat / Lokasi') || '—',
    jarakKantor: toNum(get('jarakKantor', 'jarak', 'Jarak Kantor (m)')),
    metodeVerifikasi,
    catatan: get('catatan', 'note', 'Catatan'),
  };
}

function cleanTimeHHmm(rawVal: unknown): string | undefined {
  const s = String(rawVal ?? '').trim();
  if (!s) return undefined;
  const m = s.match(/(\d{1,2}:\d{2})/);
  if (m) {
    const [h, min] = m[1].split(':');
    return `${String(h).padStart(2, '0')}:${min}`;
  }
  return undefined;
}

function parseFlexNum(rawVal: unknown): number | undefined {
  if (rawVal === null || rawVal === undefined) return undefined;
  const s = String(rawVal).trim().replace(',', '.');
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function normalizeMapStyle(rawVal: unknown): MapStyle | undefined {
  const s = String(rawVal ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (s.includes('sat') || s.includes('foto')) return 'satellite';
  if (s.includes('street') || s.includes('jalan')) return 'street';
  if (s.includes('dark') || s.includes('gelap')) return 'dark';
  return undefined;
}

function parseRemoteConfigBundle(parsed: Record<string, unknown>): Partial<OfficeSettings> | null {
  const out: Partial<OfficeSettings> = {};
  let hasAny = false;

  const rawCfg = parsed.config;
  if (rawCfg && typeof rawCfg === 'object' && !Array.isArray(rawCfg)) {
    const cfg = rawCfg as Record<string, unknown>;
    const pick = (...keys: string[]) => {
      for (const k of keys) {
        if (cfg[k] !== undefined && cfg[k] !== null && String(cfg[k]).trim() !== '') {
          return cfg[k];
        }
      }
      return undefined;
    };

    const officeName = pick('officeName', 'Nama Kantor');
    if (officeName !== undefined) {
      out.officeName = String(officeName).trim();
      hasAny = true;
    }
    const lat = parseFlexNum(pick('latitude', 'Latitude'));
    if (lat !== undefined) {
      out.latitude = lat;
      hasAny = true;
    }
    const lng = parseFlexNum(pick('longitude', 'Longitude'));
    if (lng !== undefined) {
      out.longitude = lng;
      hasAny = true;
    }
    const rad = parseFlexNum(pick('radiusMeters', 'Radius (Meter)', 'Radius'));
    if (rad !== undefined && rad > 0) {
      out.radiusMeters = Math.round(rad);
      hasAny = true;
    }
    const shiftStart = cleanTimeHHmm(pick('shiftStart', 'Jam Masuk Default', 'Jam Masuk'));
    if (shiftStart) {
      out.shiftStart = shiftStart;
      hasAny = true;
    }
    const shiftEnd = cleanTimeHHmm(pick('shiftEnd', 'Jam Pulang Default', 'Jam Pulang'));
    if (shiftEnd) {
      out.shiftEnd = shiftEnd;
      hasAny = true;
    }
    const tol = parseFlexNum(
      pick('lateToleranceMinutes', 'Toleransi Terlambat (Menit)', 'Toleransi')
    );
    if (tol !== undefined && tol >= 0) {
      out.lateToleranceMinutes = Math.round(tol);
      hasAny = true;
    }
    const fpRaw = pick('requireFingerprint', 'Wajib Sidik Jari');
    if (fpRaw !== undefined) {
      if (typeof fpRaw === 'boolean') {
        out.requireFingerprint = fpRaw;
      } else {
        const s = String(fpRaw).trim().toLowerCase();
        out.requireFingerprint = s === 'ya' || s === 'true' || s === '1' || s === 'aktif';
      }
      hasAny = true;
    }
    const mapStyle = normalizeMapStyle(pick('mapStyle', 'Tampilan Peta'));
    if (mapStyle) {
      out.mapStyle = mapStyle;
      hasAny = true;
    }
    if (Array.isArray(cfg.adminEmails)) {
      out.adminEmails = cfg.adminEmails
        .map((e) => String(e).trim().toLowerCase())
        .filter((e) => e.includes('@'));
      hasAny = true;
    }
    if (cfg.adminNotes && typeof cfg.adminNotes === 'object' && !Array.isArray(cfg.adminNotes)) {
      out.adminNotes = cfg.adminNotes as Record<string, string>;
      hasAny = true;
    }
    if (Array.isArray(cfg.shifts)) {
      out.shifts = cfg.shifts as ShiftSchedule[];
      hasAny = true;
    }
    if (Array.isArray(cfg.geoTags)) {
      out.geoTags = cfg.geoTags as GeoTagLocation[];
      hasAny = true;
    }
  }

  // Table tab: Admin
  if (Array.isArray(parsed.admins)) {
    const adminEmails: string[] = [];
    const adminNotes: Record<string, string> = { ...(out.adminNotes || {}) };
    parsed.admins.forEach((raw) => {
      if (!raw || typeof raw !== 'object') return;
      const obj = raw as Record<string, unknown>;
      const email = String(obj.email ?? obj.Email ?? '').trim().toLowerCase();
      if (!email || !email.includes('@')) return;
      if (!adminEmails.includes(email)) adminEmails.push(email);
      const note = String(obj.catatan ?? obj['Jabatan / Catatan'] ?? obj.Catatan ?? '').trim();
      if (note) adminNotes[email] = note;
    });
    if (adminEmails.length > 0) {
      out.adminEmails = adminEmails;
      out.adminNotes = adminNotes;
      hasAny = true;
    }
  }

  // Table tab: Shift
  if (Array.isArray(parsed.shifts)) {
    const shifts: ShiftSchedule[] = [];
    parsed.shifts.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const obj = raw as Record<string, unknown>;
      const name = String(obj.name ?? obj['Nama Shift'] ?? '').trim();
      const start = cleanTimeHHmm(obj.shiftStart ?? obj['Jam Masuk (IN)']);
      const end = cleanTimeHHmm(obj.shiftEnd ?? obj['Jam Pulang (OUT)']);
      if (!name || !start || !end) return;
      const id = String(obj.id ?? obj.ID ?? '').trim() || `shift-${idx + 1}`;
      const tol = parseFlexNum(obj.lateToleranceMinutes ?? obj['Toleransi (Menit)']) ?? 15;
      const siteName = String(obj.siteName ?? obj['Site / Cabang'] ?? '').trim();
      const siteId = String(obj.siteId ?? obj['ID Site'] ?? '').trim();
      shifts.push({
        id,
        name,
        shiftStart: start,
        shiftEnd: end,
        lateToleranceMinutes: Math.max(0, Math.round(tol)),
        siteName: siteName || undefined,
        siteId: siteId || undefined,
      });
    });
    if (shifts.length > 0) {
      out.shifts = shifts;
      hasAny = true;
    }
  }

  // Table tab: GeoTag
  if (Array.isArray(parsed.geoTags)) {
    const geoTags: GeoTagLocation[] = [];
    parsed.geoTags.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const obj = raw as Record<string, unknown>;
      const name = String(obj.name ?? obj['Nama Cabang'] ?? '').trim();
      const lat = parseFlexNum(obj.latitude ?? obj.Latitude);
      const lng = parseFlexNum(obj.longitude ?? obj.Longitude);
      if (!name || lat === undefined || lng === undefined) return;
      const id = String(obj.id ?? obj.ID ?? '').trim() || `geo-${idx + 1}`;
      const rad = parseFlexNum(obj.radiusMeters ?? obj['Radius (Meter)']) ?? 150;
      geoTags.push({
        id,
        name,
        latitude: lat,
        longitude: lng,
        radiusMeters: Math.max(20, Math.round(rad)),
      });
    });
    if (geoTags.length > 0) {
      out.geoTags = geoTags;
      hasAny = true;
    }
  }

  return hasAny ? out : null;
}

export async function fetchAttendanceFromAppsScript(
  webhookUrl: string
): Promise<
  | {
      ok: true;
      records: AttendanceRecord[];
      config?: Partial<OfficeSettings> | null;
      employees?: EmployeeProfile[] | null;
      leaves?: LeaveRequest[] | null;
      payrolls?: PayrollSlip[] | null;
    }
  | { ok: false; reason: 'no_doget' | 'cors_or_network' | 'invalid_json'; message: string }
> {
  try {
    const res = await fetch(webhookUrl.trim(), { method: 'GET' });
    const text = await res.text();
    const trimmed = text.trim();

    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
      return {
        ok: false,
        reason: 'no_doget',
        message:
          'Apps Script belum memiliki fungsi doGet(e) untuk membaca rekap kembali dari sheet.',
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        ok: false,
        reason: 'invalid_json',
        message: 'Respon doGet(e) bukan JSON yang valid.',
      };
    }

    const rawList: Array<Record<string, unknown> | unknown[]> = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as { data?: unknown[] }).data)
        ? (parsed as { data: Array<Record<string, unknown> | unknown[]> }).data
        : Array.isArray((parsed as { records?: unknown[] }).records)
          ? (parsed as { records: Array<Record<string, unknown> | unknown[]> }).records
          : [];

    const remoteConfig =
      !Array.isArray(parsed) && parsed && typeof parsed === 'object'
        ? parseRemoteConfigBundle(parsed as Record<string, unknown>)
        : null;

    const rawEmployees =
      !Array.isArray(parsed) &&
      parsed &&
      Array.isArray((parsed as { employees?: unknown[] }).employees)
        ? (parsed as { employees: Array<Record<string, unknown> | unknown[]> }).employees
        : null;

    const employees = rawEmployees
      ? rawEmployees
          .map((item, idx) => normalizeEmployeeRow(item, idx))
          .filter((item): item is EmployeeProfile => item !== null)
          .sort((a, b) => a.nama.localeCompare(b.nama))
      : null;

    const rawLeaves =
      !Array.isArray(parsed) &&
      parsed &&
      Array.isArray((parsed as { leaves?: unknown[] }).leaves)
        ? (parsed as { leaves: Array<Record<string, unknown> | unknown[]> }).leaves
        : null;

    const leaves = rawLeaves
      ? rawLeaves
          .map((item, idx) => normalizeLeaveRow(item, idx))
          .filter((item): item is LeaveRequest => item !== null)
          .sort((a, b) => `${b.tanggalPengajuan} ${b.id}`.localeCompare(`${a.tanggalPengajuan} ${a.id}`))
      : null;

    const rawPayrolls =
      !Array.isArray(parsed) &&
      parsed &&
      Array.isArray((parsed as { payrolls?: unknown[] }).payrolls)
        ? (parsed as { payrolls: Array<Record<string, unknown> | unknown[]> }).payrolls
        : null;

    const payrolls = rawPayrolls
      ? rawPayrolls
          .map((item, idx) => normalizePayrollRow(item, idx))
          .filter((item): item is PayrollSlip => item !== null)
          .sort((a, b) => `${b.periode} ${b.tanggalTerbit} ${b.nama}`.localeCompare(`${a.periode} ${a.tanggalTerbit} ${a.nama}`))
      : null;

    const records = rawList
      .map((item, idx) => normalizeRowToRecord(item, idx))
      .filter((item): item is AttendanceRecord => item !== null)
      .sort((a, b) => `${b.tanggal} ${b.waktu}`.localeCompare(`${a.tanggal} ${a.waktu}`));

    return { ok: true, records, config: remoteConfig, employees, leaves, payrolls };
  } catch {
    return {
      ok: false,
      reason: 'cors_or_network',
      message:
        'Tidak dapat membaca rekap via GET (pastikan Apps Script memiliki doGet(e) dan di-deploy sebagai Anyone).',
    };
  }
}

export const APPS_SCRIPT_CODE_SNIPPET = `const SHEET_NAME = 'Absensi';
const CONFIG_SHEET = 'Pengaturan';
const ADMIN_SHEET = 'Admin';
const SHIFT_SHEET = 'Shift';
const GEOTAG_SHEET = 'GeoTag';
const EMPLOYEE_SHEET = 'Karyawan';
const LEAVE_SHEET = 'Cuti';
const PAYROLL_SHEET = 'SlipGaji';

const HEADERS = [
  'ID', 'Tanggal', 'Email', 'Nama', 'Tipe', 'Waktu', 'Status',
  'Latitude', 'Longitude', 'Akurasi (m)', 'Alamat / Lokasi',
  'Jarak Kantor (m)', 'Metode Verifikasi', 'Catatan'
];

const CONFIG_HEADERS = ['Pengaturan', 'Nilai', 'Keterangan'];
const ADMIN_HEADERS = ['Email', 'Jabatan / Catatan'];
const SHIFT_HEADERS = ['ID', 'Nama Shift', 'Jam Masuk (IN)', 'Jam Pulang (OUT)', 'Toleransi (Menit)', 'Site / Cabang', 'ID Site'];
const GEOTAG_HEADERS = ['ID', 'Nama Cabang', 'Latitude', 'Longitude', 'Radius (Meter)'];

const EMPLOYEE_HEADERS = [
  'Email', 'Nama', 'NIK', 'Jabatan', 'Unit / Pos', 'No HP',
  'Shift', 'Jam IN', 'Jam OUT', 'Toleransi (mnt)',
  'Geo Tag', 'Status', 'Catatan', 'Diperbarui'
];

const LEAVE_HEADERS = [
  'ID', 'Tanggal Pengajuan', 'Email', 'Nama', 'Kategori',
  'Tanggal Mulai', 'Tanggal Selesai', 'Alasan',
  'Email Pengganti', 'Nama Pengganti', 'Shift Pengganti',
  'Status', 'Catatan Admin', 'Diproses Oleh'
];

const PAYROLL_HEADERS = [
  'ID', 'Periode', 'Tanggal Terbit', 'Email', 'Nama', 'NIK', 'Jabatan', 'Site / Lokasi',
  'Gaji Pokok', 'Tunjangan Jabatan', 'Transport & Makan', 'Lembur', 'Bonus / Insentif',
  'Potongan BPJS', 'Potongan Terlambat', 'Potongan Lain',
  'Total Pendapatan', 'Total Potongan', 'Gaji Bersih',
  'Status', 'Catatan', 'Dibuat Oleh',
  'Potongan BPJS Kesehatan', 'Potongan BPJS Ketenagakerjaan', 'Potongan Tambahan'
];

function getOrCreateSheet(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (headers && headers.length > 0) sh.appendRow(headers);
  }
  return sh;
}

function getSheet() { return getOrCreateSheet(SHEET_NAME, HEADERS); }
function getConfigSheet() { return getOrCreateSheet(CONFIG_SHEET, CONFIG_HEADERS); }
function getAdminSheet() { return getOrCreateSheet(ADMIN_SHEET, ADMIN_HEADERS); }
function getShiftSheet() { return getOrCreateSheet(SHIFT_SHEET, SHIFT_HEADERS); }
function getGeoTagSheet() { return getOrCreateSheet(GEOTAG_SHEET, GEOTAG_HEADERS); }
function getEmployeeSheet() { return getOrCreateSheet(EMPLOYEE_SHEET, EMPLOYEE_HEADERS); }
function getLeaveSheet() { return getOrCreateSheet(LEAVE_SHEET, LEAVE_HEADERS); }
function getPayrollSheet() { return getOrCreateSheet(PAYROLL_SHEET, PAYROLL_HEADERS); }

function upsertPayrollRow(sh, p) {
  const id = String(p.id || '').trim();
  if (!id) return;
  const tambahan = Array.isArray(p.potonganTambahan) ? JSON.stringify(p.potonganTambahan) : '';
  const rowVals = [
    id, p.periode || '', p.tanggalTerbit || '', String(p.email || '').trim().toLowerCase(),
    p.nama || '', p.nik || '', p.jabatan || '', p.site || '',
    p.gajiPokok || 0, p.tunjanganJabatan || 0, p.tunjanganTransportMakan || 0,
    p.lembur || 0, p.bonusInsentif || 0,
    p.potonganBpjs || 0, p.potonganTerlambat || 0, p.potonganLain || 0,
    p.totalPendapatan || 0, p.totalPotongan || 0, p.gajiBersih || 0,
    p.status || 'Draft', p.catatan || '', p.dibuatOleh || '',
    p.potonganBpjsKesehatan || 0, p.potonganBpjsKetenagakerjaan || 0, tambahan
  ];
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]).trim() === id) {
        sh.getRange(i + 2, 1, 1, PAYROLL_HEADERS.length).setValues([rowVals]);
        return;
      }
    }
  }
  sh.appendRow(rowVals);
}

function writeConfigTables(cfg) {
  const shCfg = getConfigSheet();
  shCfg.clearContents();
  shCfg.getRange(1, 1, 10, 3).setValues([
    CONFIG_HEADERS,
    ['Nama Kantor', cfg.officeName || '', 'Nama lokasi kantor pusat'],
    ['Latitude', cfg.latitude ?? '', 'Koordinat lintang kantor pusat'],
    ['Longitude', cfg.longitude ?? '', 'Koordinat bujur kantor pusat'],
    ['Radius (Meter)', cfg.radiusMeters ?? 150, 'Batas radius absen / login (meter)'],
    ['Jam Masuk Default', cfg.shiftStart || '08:00', 'Format JJ:MM'],
    ['Jam Pulang Default', cfg.shiftEnd || '17:00', 'Format JJ:MM'],
    ['Toleransi Terlambat (Menit)', cfg.lateToleranceMinutes ?? 15, 'Menit toleransi'],
    ['Wajib Sidik Jari', cfg.requireFingerprint ? 'Ya' : 'Tidak', 'Isi Ya atau Tidak'],
    ['Tampilan Peta', cfg.mapStyle || 'dark', 'Isi dark, street, atau satellite']
  ]);

  const shAdm = getAdminSheet();
  shAdm.clearContents();
  const emails = Array.isArray(cfg.adminEmails) ? cfg.adminEmails : [];
  const notes = cfg.adminNotes || {};
  const admRows = [ADMIN_HEADERS];
  emails.forEach(em => {
    const clean = String(em || '').trim().toLowerCase();
    if (clean) admRows.push([clean, String(notes[clean] || 'Admin')]);
  });
  shAdm.getRange(1, 1, admRows.length, 2).setValues(admRows);

  const shShift = getShiftSheet();
  shShift.clearContents();
  const shifts = Array.isArray(cfg.shifts) ? cfg.shifts : [];
  const shiftRows = [SHIFT_HEADERS];
  shifts.forEach((s, i) => {
    shiftRows.push([
      s.id || ('shift-' + (i + 1)),
      s.name || '',
      s.shiftStart || '08:00',
      s.shiftEnd || '17:00',
      s.lateToleranceMinutes ?? 15,
      s.siteName || '',
      s.siteId || ''
    ]);
  });
  shShift.getRange(1, 1, shiftRows.length, SHIFT_HEADERS.length).setValues(shiftRows);

  const shGeo = getGeoTagSheet();
  shGeo.clearContents();
  const tags = Array.isArray(cfg.geoTags) ? cfg.geoTags : [];
  const geoRows = [GEOTAG_HEADERS];
  tags.forEach((g, i) => {
    geoRows.push([
      g.id || ('geo-' + (i + 1)),
      g.name || '',
      g.latitude ?? '',
      g.longitude ?? '',
      g.radiusMeters ?? 150
    ]);
  });
  shGeo.getRange(1, 1, geoRows.length, 5).setValues(geoRows);
}

function readConfigTables() {
  const shCfg = getConfigSheet();
  const rawA1 = String(shCfg.getRange('A1').getValue() || '').trim();
  let config = {};
  if (rawA1.startsWith('{')) {
    try { config = JSON.parse(rawA1); } catch (err) {}
  } else {
    const rows = shCfg.getDataRange().getValues().slice(1);
    rows.forEach(r => {
      const k = String(r[0] || '').trim();
      if (k && r[1] !== '' && r[1] !== null && r[1] !== undefined) {
        config[k] = String(r[1]);
      }
    });
  }

  let admins = [];
  try {
    const arows = getAdminSheet().getDataRange().getValues().slice(1);
    admins = arows
      .filter(r => r[0] && String(r[0]).includes('@'))
      .map(r => ({ email: String(r[0]).trim().toLowerCase(), catatan: String(r[1] || '') }));
  } catch (err) {}

  let shifts = [];
  try {
    const srows = getShiftSheet().getDataRange().getValues().slice(1);
    shifts = srows
      .filter(r => r[1])
      .map((r, i) => ({
        id: String(r[0] || ('shift-' + (i + 1))),
        name: String(r[1] || ''),
        shiftStart: String(r[2] || ''),
        shiftEnd: String(r[3] || ''),
        lateToleranceMinutes: r[4],
        siteName: String(r[5] || ''),
        siteId: String(r[6] || '')
      }));
  } catch (err) {}

  let geoTags = [];
  try {
    const grows = getGeoTagSheet().getDataRange().getValues().slice(1);
    geoTags = grows
      .filter(r => r[1])
      .map((r, i) => ({
        id: String(r[0] || ('geo-' + (i + 1))),
        name: String(r[1] || ''),
        latitude: r[2],
        longitude: r[3],
        radiusMeters: r[4]
      }));
  } catch (err) {}

  return { config, admins, shifts, geoTags };
}

function upsertEmployeeRow(sh, emp) {
  const email = String(emp.email || '').trim().toLowerCase();
  if (!email) return;
  const rowVals = [
    email,
    emp.nama || '',
    emp.nik || '',
    emp.jabatan || '',
    emp.unit || '',
    emp.noHp || '',
    emp.shiftName || '',
    emp.shiftStart || '',
    emp.shiftEnd || '',
    emp.lateToleranceMinutes ?? '',
    emp.geoTagName || '',
    emp.status || 'Aktif',
    emp.catatan || '',
    new Date().toISOString()
  ];
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const emails = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < emails.length; i++) {
      if (String(emails[i][0]).trim().toLowerCase() === email) {
        sh.getRange(i + 2, 1, 1, EMPLOYEE_HEADERS.length).setValues([rowVals]);
        return;
      }
    }
  }
  sh.appendRow(rowVals);
}

function upsertLeaveRow(sh, lv) {
  const id = String(lv.id || '').trim();
  if (!id) return;
  const rowVals = [
    id, lv.tanggalPengajuan || '', String(lv.email || '').trim().toLowerCase(),
    lv.nama || '', lv.kategori || '', lv.tanggalMulai || '',
    lv.tanggalSelesai || '', lv.alasan || '',
    String(lv.penggantiEmail || '').trim().toLowerCase(),
    lv.penggantiNama || '', lv.penggantiShift || '',
    lv.status || 'Menunggu', lv.catatanAdmin || '', lv.diprosesOleh || ''
  ];
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]).trim() === id) {
        sh.getRange(i + 2, 1, 1, LEAVE_HEADERS.length).setValues([rowVals]);
        return;
      }
    }
  }
  sh.appendRow(rowVals);
}

function doPost(e) {
  const data = JSON.parse(e.postData.contents);
  if (data.type === 'save_config' && data.config) {
    writeConfigTables(data.config);
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', kind: 'config' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (data.type === 'upsert_employee' && data.employee) {
    upsertEmployeeRow(getEmployeeSheet(), data.employee);
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', kind: 'employee' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (data.type === 'bulk_employees' && Array.isArray(data.employees)) {
    const sh = getEmployeeSheet();
    data.employees.forEach(emp => upsertEmployeeRow(sh, emp));
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', kind: 'bulk_employees' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (data.type === 'delete_employee' && data.email) {
    const target = String(data.email).trim().toLowerCase();
    const sh = getEmployeeSheet();
    const lastRow = sh.getLastRow();
    if (lastRow >= 2) {
      const emails = sh.getRange(2, 1, lastRow - 1, 1).getValues();
      for (let i = emails.length - 1; i >= 0; i--) {
        if (String(emails[i][0]).trim().toLowerCase() === target) {
          sh.deleteRow(i + 2);
        }
      }
    }
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', kind: 'delete_employee' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (data.type === 'upsert_leave' && data.leave) {
    upsertLeaveRow(getLeaveSheet(), data.leave);
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', kind: 'leave' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (data.type === 'delete_leave' && data.id) {
    const target = String(data.id).trim();
    const sh = getLeaveSheet();
    const lastRow = sh.getLastRow();
    if (lastRow >= 2) {
      const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
      for (let i = ids.length - 1; i >= 0; i--) {
        if (String(ids[i][0]).trim() === target) {
          sh.deleteRow(i + 2);
        }
      }
    }
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', kind: 'delete_leave' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (data.type === 'upsert_payroll' && data.payroll) {
    upsertPayrollRow(getPayrollSheet(), data.payroll);
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', kind: 'payroll' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (data.type === 'delete_payroll' && data.id) {
    const target = String(data.id).trim();
    const sh = getPayrollSheet();
    const lastRow = sh.getLastRow();
    if (lastRow >= 2) {
      const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
      for (let i = ids.length - 1; i >= 0; i--) {
        if (String(ids[i][0]).trim() === target) {
          sh.deleteRow(i + 2);
        }
      }
    }
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', kind: 'delete_payroll' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = getSheet();
    const targetDate = String(data.tanggal || '').trim();
    const targetEmail = String(data.email || '').trim().toLowerCase();
    const targetType = String(data.tipe || '').trim().toUpperCase();
    const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
    const lastRow = sh.getLastRow();
    if (lastRow >= 2 && targetDate && targetEmail && targetType) {
      const existing = sh.getRange(2, 2, lastRow - 1, 4).getValues();
      for (let i = 0; i < existing.length; i++) {
        const rawD = existing[i][0];
        const rowDate = rawD instanceof Date
          ? Utilities.formatDate(rawD, tz, 'yyyy-MM-dd')
          : String(rawD || '').trim();
        const rowEmail = String(existing[i][1] || '').trim().toLowerCase();
        const rowType = String(existing[i][3] || '').trim().toUpperCase();
        if (rowDate === targetDate && rowEmail === targetEmail && rowType === targetType) {
          return ContentService
            .createTextOutput(JSON.stringify({ status: 'duplicate', message: 'Sudah absen hari ini' }))
            .setMimeType(ContentService.MimeType.JSON);
        }
      }
    }
    sh.appendRow([
      data.id || '', targetDate, targetEmail, data.nama || '',
      targetType, data.waktu || '', data.status || '',
      data.latitude ?? '', data.longitude ?? '', data.akurasi ?? '',
      data.alamat || '', data.jarakKantor ?? '',
      data.metodeVerifikasi || '', data.catatan || ''
    ]);
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok' }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  const sh = getSheet();
  const rows = sh.getDataRange().getValues().slice(1);
  const data = rows.map(r => ({
    id: r[0], tanggal: String(r[1]), email: r[2], nama: r[3],
    tipe: r[4], waktu: String(r[5]), status: r[6],
    latitude: r[7], longitude: r[8], akurasi: r[9],
    alamat: r[10], jarakKantor: r[11],
    metodeVerifikasi: r[12], catatan: r[13]
  }));
  const cfgBundle = readConfigTables();
  let employees = [];
  try {
    const erows = getEmployeeSheet().getDataRange().getValues().slice(1);
    employees = erows
      .filter(r => r[0])
      .map(r => ({
        email: String(r[0]), nama: String(r[1] || ''), nik: String(r[2] || ''),
        jabatan: String(r[3] || ''), unit: String(r[4] || ''), noHp: String(r[5] || ''),
        shiftName: String(r[6] || ''), shiftStart: String(r[7] || ''),
        shiftEnd: String(r[8] || ''), lateToleranceMinutes: r[9],
        geoTagName: String(r[10] || ''), status: String(r[11] || 'Aktif'),
        catatan: String(r[12] || ''), updatedAt: String(r[13] || '')
      }));
  } catch (err) {}
  let leaves = [];
  try {
    const lrows = getLeaveSheet().getDataRange().getValues().slice(1);
    leaves = lrows
      .filter(r => r[0])
      .map(r => ({
        id: String(r[0]), tanggalPengajuan: String(r[1] || ''),
        email: String(r[2] || ''), nama: String(r[3] || ''),
        kategori: String(r[4] || 'Sakit'),
        tanggalMulai: String(r[5] || ''), tanggalSelesai: String(r[6] || ''),
        alasan: String(r[7] || ''),
        penggantiEmail: String(r[8] || ''), penggantiNama: String(r[9] || ''),
        penggantiShift: String(r[10] || ''),
        status: String(r[11] || 'Menunggu'),
        catatanAdmin: String(r[12] || ''), diprosesOleh: String(r[13] || '')
      }));
  } catch (err) {}
  let payrolls = [];
  try {
    const prows = getPayrollSheet().getDataRange().getValues().slice(1);
    payrolls = prows
      .filter(r => r[0])
      .map(r => ({
        id: String(r[0]), periode: String(r[1] || ''), tanggalTerbit: String(r[2] || ''),
        email: String(r[3] || ''), nama: String(r[4] || ''),
        nik: String(r[5] || ''), jabatan: String(r[6] || ''), site: String(r[7] || ''),
        gajiPokok: Number(r[8]) || 0, tunjanganJabatan: Number(r[9]) || 0,
        tunjanganTransportMakan: Number(r[10]) || 0, lembur: Number(r[11]) || 0,
        bonusInsentif: Number(r[12]) || 0,
        potonganBpjs: Number(r[13]) || 0, potonganTerlambat: Number(r[14]) || 0,
        potonganLain: Number(r[15]) || 0,
        totalPendapatan: Number(r[16]) || 0, totalPotongan: Number(r[17]) || 0,
        gajiBersih: Number(r[18]) || 0,
        status: String(r[19] || 'Draft'), catatan: String(r[20] || ''),
        dibuatOleh: String(r[21] || ''),
        potonganBpjsKesehatan: r[22] !== undefined && r[22] !== '' ? (Number(r[22]) || 0) : '',
        potonganBpjsKetenagakerjaan: r[23] !== undefined && r[23] !== '' ? (Number(r[23]) || 0) : '',
        potonganTambahan: String(r[24] || '')
      }));
  } catch (err) {}
  return ContentService
    .createTextOutput(JSON.stringify({
      data,
      config: cfgBundle.config,
      admins: cfgBundle.admins,
      shifts: cfgBundle.shifts,
      geoTags: cfgBundle.geoTags,
      employees,
      leaves,
      payrolls
    }))
    .setMimeType(ContentService.MimeType.JSON);
}`;
