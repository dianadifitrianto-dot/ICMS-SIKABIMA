import type {
  AttendanceRecord,
  EmployeeProfile,
  GeoTagLocation,
  LeaveRequest,
  OfficeSettings,
  PayrollSlip,
  SheetConnection,
  ShiftSchedule,
} from '../types/attendance';
import { DEFAULT_APPS_SCRIPT_URL } from './appsScript';

const OFFICE_SETTINGS_KEY = 'sikabima_office_settings_v1';
const SHEET_CONN_PREFIX = 'sikabima_sheet_connection_v2_';
const APPS_SCRIPT_CACHE_PREFIX = 'sikabima_gas_cache_v1_';
const EMPLOYEES_CACHE_PREFIX = 'sikabima_employees_cache_v1_';
const LEAVES_CACHE_PREFIX = 'sikabima_leaves_cache_v1_';
const PAYROLL_CACHE_PREFIX = 'sikabima_payroll_cache_v1_';

export const DEFAULT_ADMIN_EMAIL = 'dianadifitrianto@gmail.com';

export const DEFAULT_SHIFTS: ShiftSchedule[] = [
  { id: 'shift-reguler', name: 'Reguler', shiftStart: '08:00', shiftEnd: '17:00', lateToleranceMinutes: 15 },
  { id: 'shift-pagi', name: 'Shift Pagi', shiftStart: '07:00', shiftEnd: '15:00', lateToleranceMinutes: 15 },
  { id: 'shift-siang', name: 'Shift Siang', shiftStart: '15:00', shiftEnd: '23:00', lateToleranceMinutes: 15 },
  { id: 'shift-malam', name: 'Shift Malam', shiftStart: '23:00', shiftEnd: '07:00', lateToleranceMinutes: 15 },
];

export const DEFAULT_GEO_TAGS: GeoTagLocation[] = [
  {
    id: 'hq-utama',
    name: 'PT Sigap Karya Bintang Marunda',
    latitude: -6.1225,
    longitude: 106.9565,
    radiusMeters: 150,
  },
];

export const DEFAULT_OFFICE_SETTINGS: OfficeSettings = {
  officeName: 'PT Sigap Karya Bintang Marunda',
  // Marunda / Jakarta Utara area default (can be updated anytime by Admin in Map / Pengaturan)
  latitude: -6.1225,
  longitude: 106.9565,
  radiusMeters: 150,
  shiftStart: '08:00',
  lateToleranceMinutes: 15,
  shiftEnd: '17:00',
  requireFingerprint: false,
  adminEmails: [DEFAULT_ADMIN_EMAIL],
  mapStyle: 'street',
  shifts: DEFAULT_SHIFTS,
  geoTags: DEFAULT_GEO_TAGS,
};

export function createDefaultAppsScriptConnection(): SheetConnection {
  return {
    mode: 'apps_script',
    spreadsheetId: 'apps-script',
    spreadsheetTitle: 'SIKABIMA Google Sheet (Apps Script)',
    sheetName: 'Webhook /exec',
    sheetId: 0,
    webhookUrl: DEFAULT_APPS_SCRIPT_URL,
    connectedAt: new Date().toISOString(),
  };
}

export function loadOfficeSettings(): OfficeSettings {
  try {
    const raw = localStorage.getItem(OFFICE_SETTINGS_KEY);
    if (!raw) return DEFAULT_OFFICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<OfficeSettings>;
    const adminEmails =
      Array.isArray(parsed.adminEmails) && parsed.adminEmails.length > 0
        ? Array.from(
            new Set([
              DEFAULT_ADMIN_EMAIL,
              ...parsed.adminEmails
                .map((e) => String(e).trim().toLowerCase())
                .filter(Boolean),
            ])
          )
        : [DEFAULT_ADMIN_EMAIL];
    const shifts =
      Array.isArray(parsed.shifts) && parsed.shifts.length > 0
        ? parsed.shifts
        : DEFAULT_SHIFTS;
    const geoTags =
      Array.isArray(parsed.geoTags) && parsed.geoTags.length > 0
        ? parsed.geoTags
        : [
            {
              id: 'hq-utama',
              name: parsed.officeName || DEFAULT_OFFICE_SETTINGS.officeName,
              latitude: Number(parsed.latitude ?? DEFAULT_OFFICE_SETTINGS.latitude),
              longitude: Number(parsed.longitude ?? DEFAULT_OFFICE_SETTINGS.longitude),
              radiusMeters: Number(parsed.radiusMeters ?? DEFAULT_OFFICE_SETTINGS.radiusMeters),
            },
          ];
    return { ...DEFAULT_OFFICE_SETTINGS, ...parsed, adminEmails, shifts, geoTags };
  } catch {
    return DEFAULT_OFFICE_SETTINGS;
  }
}

export function saveOfficeSettings(settings: OfficeSettings): void {
  localStorage.setItem(OFFICE_SETTINGS_KEY, JSON.stringify(settings));
}

export function loadSheetConnection(email: string): SheetConnection {
  try {
    const key = `${SHEET_CONN_PREFIX}${email.trim().toLowerCase()}`;
    const raw = localStorage.getItem(key);
    if (!raw) return createDefaultAppsScriptConnection();
    const parsed = JSON.parse(raw) as SheetConnection;
    if (parsed.mode === 'apps_script' && parsed.webhookUrl) {
      return parsed;
    }
    if (!parsed.spreadsheetId || !parsed.sheetName) {
      return createDefaultAppsScriptConnection();
    }
    return { ...parsed, mode: parsed.mode || 'sheets_api' };
  } catch {
    return createDefaultAppsScriptConnection();
  }
}

export function saveSheetConnection(email: string, conn: SheetConnection): void {
  const key = `${SHEET_CONN_PREFIX}${email.trim().toLowerCase()}`;
  localStorage.setItem(key, JSON.stringify(conn));
}

export function clearSheetConnection(email: string): void {
  const key = `${SHEET_CONN_PREFIX}${email.trim().toLowerCase()}`;
  localStorage.removeItem(key);
}

export function loadAppsScriptCache(webhookUrl: string): AttendanceRecord[] {
  try {
    const raw = localStorage.getItem(`${APPS_SCRIPT_CACHE_PREFIX}${webhookUrl}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAppsScriptCache(
  webhookUrl: string,
  records: AttendanceRecord[]
): void {
  try {
    localStorage.setItem(
      `${APPS_SCRIPT_CACHE_PREFIX}${webhookUrl}`,
      JSON.stringify(records.slice(0, 5000))
    );
  } catch {
    // ignore quota errors
  }
}

export function loadEmployeesCache(scopeKey: string): EmployeeProfile[] {
  try {
    const raw = localStorage.getItem(`${EMPLOYEES_CACHE_PREFIX}${scopeKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveEmployeesCache(
  scopeKey: string,
  employees: EmployeeProfile[]
): void {
  try {
    localStorage.setItem(
      `${EMPLOYEES_CACHE_PREFIX}${scopeKey}`,
      JSON.stringify(employees.slice(0, 5000))
    );
  } catch {
    // ignore quota errors
  }
}

export function loadLeaveCache(scopeKey: string): LeaveRequest[] {
  try {
    const raw = localStorage.getItem(`${LEAVES_CACHE_PREFIX}${scopeKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLeaveCache(scopeKey: string, leaves: LeaveRequest[]): void {
  try {
    localStorage.setItem(
      `${LEAVES_CACHE_PREFIX}${scopeKey}`,
      JSON.stringify(leaves.slice(0, 2000))
    );
  } catch {
    // ignore quota errors
  }
}

export function loadPayrollCache(scopeKey: string): PayrollSlip[] {
  try {
    const raw = localStorage.getItem(`${PAYROLL_CACHE_PREFIX}${scopeKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePayrollCache(scopeKey: string, slips: PayrollSlip[]): void {
  try {
    localStorage.setItem(
      `${PAYROLL_CACHE_PREFIX}${scopeKey}`,
      JSON.stringify(slips.slice(0, 3000))
    );
  } catch {
    // ignore quota errors
  }
}
