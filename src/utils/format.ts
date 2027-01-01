import type {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceType,
  EmployeeProfile,
  EmployeeRecapSummary,
  GeoTagLocation,
  OfficeSettings,
  ShiftSchedule,
} from '../types/attendance';

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getLocalDateString(date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function getLocalTimeString(date = new Date()): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatIndonesianDate(dateStr?: string): string {
  const date = dateStr ? parseIsoDateLocal(dateStr) : new Date();
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatShortDate(dateStr: string): string {
  const date = parseIsoDateLocal(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function parseIsoDateLocal(dateStr: string): Date {
  const parts = dateStr.split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  return new Date(dateStr);
}

export function formatDistance(meters: number | null): string {
  if (meters === null || Number.isNaN(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

/** Haversine formula returning distance in meters */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function isShiftOvernight(shiftStart: string, shiftEnd: string): boolean {
  const [sh, sm] = (shiftStart || '08:00').split(':').map(Number);
  const [eh, em] = (shiftEnd || '17:00').split(':').map(Number);
  const startMinutes = (Number.isFinite(sh) ? sh : 8) * 60 + (Number.isFinite(sm) ? sm : 0);
  const endMinutes = (Number.isFinite(eh) ? eh : 17) * 60 + (Number.isFinite(em) ? em : 0);
  return endMinutes <= startMinutes;
}

export function isShiftGlobal(shift: ShiftSchedule): boolean {
  return !(shift.siteId || '').trim() && !(shift.siteName || '').trim();
}

export function shiftMatchesSite(
  shift: ShiftSchedule,
  siteName?: string,
  siteId?: string
): boolean {
  if (isShiftGlobal(shift)) return false;
  const sId = (shift.siteId || '').trim().toLowerCase();
  const sName = (shift.siteName || '').trim().toLowerCase();
  const tId = (siteId || '').trim().toLowerCase();
  const tName = (siteName || '').trim().toLowerCase();
  if (tId && sId && tId === sId) return true;
  if (tName && sName && tName === sName) return true;
  return false;
}

/** Returns shifts assigned to the given site first, followed by global shifts (no site). */
export function getShiftsForSite(
  settings: OfficeSettings,
  siteName?: string,
  siteId?: string
): ShiftSchedule[] {
  const all = settings.shifts || [];
  const hasSite = Boolean((siteName || '').trim() || (siteId || '').trim());
  if (!hasSite) return all;
  const specific = all.filter((s) => shiftMatchesSite(s, siteName, siteId));
  const globals = all.filter((s) => isShiftGlobal(s));
  return [...specific, ...globals];
}

export interface ResolvedSchedule {
  shiftName: string;
  shiftStart: string;
  shiftEnd: string;
  lateToleranceMinutes: number;
  isCustom: boolean;
  siteName?: string;
}

export function resolveEmployeeSchedule(
  email: string,
  employees: EmployeeProfile[],
  settings: OfficeSettings
): ResolvedSchedule {
  const profile = employees.find(
    (e) => e.email.trim().toLowerCase() === email.trim().toLowerCase()
  );
  const allShifts = settings.shifts || [];
  if (profile) {
    const matchedShift =
      (profile.shiftId ? allShifts.find((s) => s.id === profile.shiftId) : undefined) ||
      (profile.shiftName
        ? allShifts.find(
            (s) =>
              s.name.trim().toLowerCase() === profile.shiftName!.trim().toLowerCase() &&
              shiftMatchesSite(s, profile.geoTagName, profile.geoTagId)
          ) ||
          allShifts.find(
            (s) =>
              s.name.trim().toLowerCase() === profile.shiftName!.trim().toLowerCase() &&
              isShiftGlobal(s)
          ) ||
          allShifts.find(
            (s) => s.name.trim().toLowerCase() === profile.shiftName!.trim().toLowerCase()
          )
        : undefined);
    if (profile.shiftStart && profile.shiftEnd) {
      return {
        shiftName: profile.shiftName || matchedShift?.name || 'Jadwal Khusus',
        shiftStart: profile.shiftStart,
        shiftEnd: profile.shiftEnd,
        lateToleranceMinutes:
          profile.lateToleranceMinutes ??
          matchedShift?.lateToleranceMinutes ??
          settings.lateToleranceMinutes ??
          15,
        isCustom: true,
        siteName: matchedShift?.siteName || profile.geoTagName || undefined,
      };
    }
    if (matchedShift) {
      return {
        shiftName: matchedShift.name,
        shiftStart: matchedShift.shiftStart,
        shiftEnd: matchedShift.shiftEnd,
        lateToleranceMinutes: matchedShift.lateToleranceMinutes,
        isCustom: true,
        siteName: matchedShift.siteName || profile.geoTagName || undefined,
      };
    }
    // If employee belongs to a site that has its own shift schedule, default to that site's first shift
    if (profile.geoTagName || profile.geoTagId) {
      const siteShift = allShifts.find((s) =>
        shiftMatchesSite(s, profile.geoTagName, profile.geoTagId)
      );
      if (siteShift) {
        return {
          shiftName: siteShift.name,
          shiftStart: siteShift.shiftStart,
          shiftEnd: siteShift.shiftEnd,
          lateToleranceMinutes: siteShift.lateToleranceMinutes,
          isCustom: true,
          siteName: siteShift.siteName || profile.geoTagName || undefined,
        };
      }
    }
  }
  return {
    shiftName: 'Default Kantor',
    shiftStart: settings.shiftStart,
    shiftEnd: settings.shiftEnd,
    lateToleranceMinutes: settings.lateToleranceMinutes,
    isCustom: false,
    siteName: profile?.geoTagName || undefined,
  };
}

export function getAllGeoTags(settings: OfficeSettings): GeoTagLocation[] {
  if (Array.isArray(settings.geoTags) && settings.geoTags.length > 0) {
    return settings.geoTags;
  }
  return [
    {
      id: 'hq-utama',
      name: settings.officeName,
      latitude: settings.latitude,
      longitude: settings.longitude,
      radiusMeters: settings.radiusMeters,
    },
  ];
}

export function resolveEmployeeGeoTargets(
  email: string,
  employees: EmployeeProfile[],
  settings: OfficeSettings
): GeoTagLocation[] {
  const all = getAllGeoTags(settings);
  const profile = employees.find(
    (e) => e.email.trim().toLowerCase() === email.trim().toLowerCase()
  );
  if (profile?.geoTagId) {
    const specific = all.find((g) => g.id === profile.geoTagId);
    if (specific) return [specific];
  }
  if (profile?.geoTagName) {
    const byName = all.find(
      (g) => g.name.trim().toLowerCase() === profile.geoTagName!.trim().toLowerCase()
    );
    if (byName) return [byName];
  }
  return all;
}

export function findNearestGeoTarget(
  lat: number,
  lng: number,
  targets: GeoTagLocation[]
): { target: GeoTagLocation; distanceMeters: number; inside: boolean } {
  let best = targets[0];
  let bestDist = calculateDistanceMeters(lat, lng, best.latitude, best.longitude);
  for (let i = 1; i < targets.length; i += 1) {
    const candidate = targets[i];
    const d = calculateDistanceMeters(lat, lng, candidate.latitude, candidate.longitude);
    const candidateInside = d <= candidate.radiusMeters;
    const bestInside = bestDist <= best.radiusMeters;
    if ((candidateInside && !bestInside) || (candidateInside === bestInside && d < bestDist)) {
      best = candidate;
      bestDist = d;
    }
  }
  return { target: best, distanceMeters: bestDist, inside: bestDist <= best.radiusMeters };
}

export function evaluateAttendanceStatus(
  type: AttendanceType,
  now: Date,
  settings: Pick<OfficeSettings, 'shiftStart' | 'shiftEnd' | 'lateToleranceMinutes'>
): AttendanceStatus {
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = settings.shiftStart.split(':').map(Number);
  const [eh, em] = settings.shiftEnd.split(':').map(Number);
  const startMinutes = (Number.isFinite(sh) ? sh : 8) * 60 + (Number.isFinite(sm) ? sm : 0);
  const endMinutes = (Number.isFinite(eh) ? eh : 17) * 60 + (Number.isFinite(em) ? em : 0);
  const isOvernight = endMinutes <= startMinutes;

  if (type === 'IN') {
    const limitMinutes = startMinutes + (settings.lateToleranceMinutes || 0);
    if (isOvernight) {
      // e.g. 23:00–07:00: arriving in the evening or before midnight+tolerance is on time
      if (currentMinutes >= startMinutes - 180) {
        return currentMinutes <= limitMinutes ? 'Tepat Waktu' : 'Terlambat';
      }
      return currentMinutes + 1440 <= limitMinutes ? 'Tepat Waktu' : 'Terlambat';
    }
    return currentMinutes <= limitMinutes ? 'Tepat Waktu' : 'Terlambat';
  }

  if (isOvernight) {
    // Clocking out in morning hours (<= 14:00) compares against endMinutes
    return currentMinutes >= endMinutes && currentMinutes <= 840 ? 'Pulang Normal' : 'Pulang Awal';
  }
  return currentMinutes >= endMinutes ? 'Pulang Normal' : 'Pulang Awal';
}

export function calculateDurationLabel(
  inTime: string | undefined,
  outTime: string | undefined
): string {
  if (!inTime) return 'Belum absen masuk';
  const toSec = (t: string) => {
    const [h = 0, m = 0, s = 0] = t.split(':').map(Number);
    return h * 3600 + m * 60 + s;
  };
  const start = toSec(inTime);
  const end = outTime
    ? toSec(outTime)
    : (() => {
        const now = new Date();
        return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
      })();
  const diff = Math.max(0, end - start);
  const hrs = Math.floor(diff / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  return `${hrs} jam ${mins} mnt`;
}

/** Extract Google Spreadsheet ID from either a full URL or raw ID */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export function buildEmployeeRecap(records: AttendanceRecord[]): EmployeeRecapSummary[] {
  const map = new Map<
    string,
    {
      email: string;
      nama: string;
      totalIn: number;
      totalOut: number;
      tepatWaktu: number;
      terlambat: number;
      dates: Set<string>;
      lastActivity: string;
    }
  >();

  for (const rec of records) {
    const key = rec.email.toLowerCase();
    const existing = map.get(key) || {
      email: rec.email,
      nama: rec.nama || rec.email.split('@')[0],
      totalIn: 0,
      totalOut: 0,
      tepatWaktu: 0,
      terlambat: 0,
      dates: new Set<string>(),
      lastActivity: '',
    };

    if (rec.nama && rec.nama !== '—') existing.nama = rec.nama;
    if (rec.tipe === 'IN') {
      existing.totalIn += 1;
      if (rec.status === 'Tepat Waktu') existing.tepatWaktu += 1;
      if (rec.status === 'Terlambat') existing.terlambat += 1;
    } else {
      existing.totalOut += 1;
    }
    if (rec.tanggal) existing.dates.add(rec.tanggal);

    const stamp = `${rec.tanggal} ${rec.waktu}`;
    if (!existing.lastActivity || stamp > existing.lastActivity) {
      existing.lastActivity = stamp;
    }

    map.set(key, existing);
  }

  return Array.from(map.values())
    .map((item) => ({
      email: item.email,
      nama: item.nama,
      totalIn: item.totalIn,
      totalOut: item.totalOut,
      tepatWaktu: item.tepatWaktu,
      terlambat: item.terlambat,
      hariUnik: item.dates.size,
      lastActivity: item.lastActivity,
    }))
    .sort((a, b) => b.totalIn - a.totalIn || a.nama.localeCompare(b.nama));
}

export function exportRecordsToCsv(records: AttendanceRecord[], filenamePrefix = 'SIKABIMA_Rekap_Absensi'): void {
  const headers = [
    'ID',
    'Tanggal',
    'Email',
    'Nama',
    'Tipe',
    'Waktu',
    'Status',
    'Latitude',
    'Longitude',
    'Akurasi (m)',
    'Alamat / Lokasi',
    'Jarak Kantor (m)',
    'Metode Verifikasi',
    'Catatan',
  ];

  const escape = (val: string | number | null | undefined) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = records.map((r) =>
    [
      r.id,
      r.tanggal,
      r.email,
      r.nama,
      r.tipe,
      r.waktu,
      r.status,
      r.latitude ?? '',
      r.longitude ?? '',
      r.akurasi ?? '',
      r.alamat,
      r.jarakKantor ?? '',
      r.metodeVerifikasi,
      r.catatan,
    ]
      .map(escape)
      .join(',')
  );

  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}_${getLocalDateString()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function getInitials(nameOrEmail: string): string {
  const clean = nameOrEmail.trim();
  if (!clean) return 'SK';
  const parts = clean.split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
