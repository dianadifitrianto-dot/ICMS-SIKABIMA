export type AttendanceType = 'IN' | 'OUT';

export type AttendanceStatus =
  | 'Tepat Waktu'
  | 'Terlambat'
  | 'Pulang Normal'
  | 'Pulang Awal';

export type VerificationMethod = 'Email + Sidik Jari' | 'Email Google';

export type NavView = 'dashboard' | 'absen' | 'rekap' | 'karyawan' | 'sites' | 'shifts' | 'cuti' | 'payroll' | 'map' | 'settings';

export interface AttendanceRecord {
  id: string;
  rowNumber: number; // 1-based row index in Google Sheet (data starts at row 2)
  tanggal: string; // YYYY-MM-DD
  email: string;
  nama: string;
  tipe: AttendanceType;
  waktu: string; // HH:mm:ss
  status: AttendanceStatus;
  latitude: number | null;
  longitude: number | null;
  akurasi: number | null;
  alamat: string;
  jarakKantor: number | null; // meters
  metodeVerifikasi: VerificationMethod;
  catatan: string;
}

export interface SheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: Array<{
    sheetId: number;
    title: string;
  }>;
}

export type ConnectionMode = 'sheets_api' | 'apps_script';

export interface SheetConnection {
  mode?: ConnectionMode;
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetName: string;
  sheetId: number;
  webhookUrl?: string;
  connectedAt: string;
}

export type UserRole = 'admin' | 'karyawan';

export type MapStyle = 'dark' | 'street' | 'satellite';

export interface ShiftSchedule {
  id: string;
  name: string;
  shiftStart: string; // HH:mm
  shiftEnd: string; // HH:mm
  lateToleranceMinutes: number;
  siteId?: string;
  siteName?: string;
}

export interface GeoTagLocation {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

export interface EmployeeProfile {
  email: string;
  nama: string;
  nik?: string;
  jabatan?: string;
  unit?: string;
  noHp?: string;
  shiftId?: string;
  shiftName?: string;
  shiftStart?: string; // HH:mm override
  shiftEnd?: string; // HH:mm override
  lateToleranceMinutes?: number;
  geoTagId?: string;
  geoTagName?: string;
  status: 'Aktif' | 'Nonaktif';
  catatan?: string;
  updatedAt?: string;
  rowNumber?: number;
}

export interface OfficeSettings {
  officeName: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  shiftStart: string; // HH:mm
  lateToleranceMinutes: number;
  shiftEnd: string; // HH:mm
  requireFingerprint: boolean;
  adminEmails: string[];
  adminNotes?: Record<string, string>;
  mapStyle?: MapStyle;
  shifts?: ShiftSchedule[];
  geoTags?: GeoTagLocation[];
}

export interface BiometricCredential {
  credentialId: string; // base64url encoded
  email: string;
  displayName: string;
  deviceLabel: string;
  createdAt: string;
}

export interface GeoSnapshot {
  latitude: number;
  longitude: number;
  accuracy: number;
  distanceMeters: number;
  insideGeofence: boolean;
  label: string;
  capturedAt: string;
}

export interface EmployeeRecapSummary {
  email: string;
  nama: string;
  totalIn: number;
  totalOut: number;
  tepatWaktu: number;
  terlambat: number;
  hariUnik: number;
  lastActivity: string;
}

export type LeaveCategory = 'Sakit' | 'Keperluan Keluarga' | 'Tukar Jaga';

export type LeaveStatus = 'Menunggu' | 'Disetujui' | 'Ditolak';

export interface LeaveRequest {
  id: string;
  tanggalPengajuan: string; // YYYY-MM-DD
  email: string;
  nama: string;
  kategori: LeaveCategory;
  tanggalMulai: string; // YYYY-MM-DD
  tanggalSelesai: string; // YYYY-MM-DD
  alasan: string;
  penggantiEmail?: string;
  penggantiNama?: string;
  penggantiShift?: string;
  status: LeaveStatus;
  catatanAdmin?: string;
  diprosesOleh?: string;
  rowNumber?: number;
}

export type PayrollStatus = 'Draft' | 'Terkirim';

export interface PayrollDeductionItem {
  id: string;
  label: string;
  amount: number;
}

export interface PayrollSlip {
  id: string;
  periode: string; // YYYY-MM
  tanggalTerbit: string; // YYYY-MM-DD
  email: string;
  nama: string;
  nik?: string;
  jabatan?: string;
  site?: string;
  gajiPokok: number;
  tunjanganJabatan: number;
  tunjanganTransportMakan: number;
  lembur: number;
  bonusInsentif: number;
  potonganBpjs: number;
  potonganBpjsKesehatan?: number;
  potonganBpjsKetenagakerjaan?: number;
  potonganTerlambat: number;
  potonganLain: number;
  potonganTambahan?: PayrollDeductionItem[];
  totalPendapatan: number;
  totalPotongan: number;
  gajiBersih: number;
  status: PayrollStatus;
  catatan?: string;
  dibuatOleh?: string;
  rowNumber?: number;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}
