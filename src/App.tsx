import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  LayoutDashboard,
  Clock,
  ClipboardList,
  Users,
  Building2,
  CalendarClock,
  CalendarOff,
  Wallet,
  MapPin,
  Settings,
  LogOut,
  Menu,
  X,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Info,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import type {
  AttendanceRecord,
  BiometricCredential,
  EmployeeProfile,
  GeoTagLocation,
  LeaveRequest,
  LeaveStatus,
  NavView,
  OfficeSettings,
  PayrollSlip,
  SheetConnection,
  ToastMessage,
  UserRole,
} from './types/attendance';
import { clearCachedToken, googleSignIn, initAuth, logout } from './services/auth';
import {
  appendAttendanceRecord,
  bulkUpsertEmployeesInSheet,
  deleteAttendanceRow,
  deleteEmployeeFromSheet,
  deleteLeaveFromSheet,
  deletePayrollFromSheet,
  fetchAttendanceRecords,
  fetchConfigFromSheet,
  fetchEmployeesFromSheet,
  fetchLeavesFromSheet,
  fetchPayrollsFromSheet,
  saveConfigToSheet,
  UnauthorizedError,
  upsertEmployeeInSheet,
  upsertLeaveInSheet,
  upsertPayrollInSheet,
} from './services/sheets';
import {
  clearSheetConnection,
  DEFAULT_ADMIN_EMAIL,
  loadAppsScriptCache,
  loadEmployeesCache,
  loadLeaveCache,
  loadOfficeSettings,
  loadPayrollCache,
  loadSheetConnection,
  saveAppsScriptCache,
  saveEmployeesCache,
  saveLeaveCache,
  saveOfficeSettings,
  savePayrollCache,
  saveSheetConnection,
} from './services/storage';
import {
  fetchAttendanceFromAppsScript,
  sendAttendanceToAppsScript,
  sendConfigToAppsScript,
  sendEmployeeToAppsScript,
  sendLeaveToAppsScript,
  sendPayrollToAppsScript,
} from './services/appsScript';
import {
  getCredentialForEmail,
  removeCredentialForEmail,
} from './services/webauthn';
import {
  findNearestGeoTarget,
  getInitials,
  resolveEmployeeGeoTargets,
} from './utils/format';
import { SikabimaLogo } from './components/SikabimaLogo';
import { LoginScreen } from './components/LoginScreen';
import {
  EmployeeAccessLockScreen,
  type EmployeeAccessReason,
} from './components/EmployeeAccessLockScreen';
import { GeofenceLockScreen } from './components/GeofenceLockScreen';
import { SheetSetupPanel } from './components/SheetSetupPanel';
import { DashboardView } from './components/DashboardView';
import { AbsenView } from './components/AbsenView';
import { RekapView } from './components/RekapView';
import { EmployeesView } from './components/EmployeesView';
import { SitesView } from './components/SitesView';
import { ShiftsView } from './components/ShiftsView';
import { LeaveView } from './components/LeaveView';
import { PayrollView } from './components/PayrollView';
import { MapView } from './components/MapView';
import { SettingsView } from './components/SettingsView';
import { ConfirmModal } from './components/ConfirmModal';

const ADMIN_NAV_ITEMS: Array<{
  id: NavView;
  label: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    subtitle: 'Ringkasan aktivitas absensi seluruh karyawan',
    icon: LayoutDashboard,
  },
  {
    id: 'absen',
    label: 'Absen',
    subtitle: 'Pencatatan jam masuk (IN) & keluar (OUT)',
    icon: Clock,
  },
  {
    id: 'rekap',
    label: 'Rekap Absen',
    subtitle: 'Riwayat & ringkasan seluruh karyawan dari Google Sheets',
    icon: ClipboardList,
  },
  {
    id: 'karyawan',
    label: 'Karyawan',
    subtitle: 'Kelola data karyawan, jadwal IN/OUT & titik geo tag',
    icon: Users,
  },
  {
    id: 'sites',
    label: 'Lokasi Site',
    subtitle: 'Pilih, tambah & atur koordinat titik site / cabang',
    icon: Building2,
  },
  {
    id: 'shifts',
    label: 'Jadwal Shift',
    subtitle: 'Atur jadwal shift per site / cabang & penugasan karyawan',
    icon: CalendarClock,
  },
  {
    id: 'cuti',
    label: 'Cuti & Tukar Jaga',
    subtitle: 'Pengajuan izin sakit, keperluan keluarga & tukar jaga',
    icon: CalendarOff,
  },
  {
    id: 'payroll',
    label: 'Slip Gaji',
    subtitle: 'Input data payroll & penerbitan slip gaji karyawan',
    icon: Wallet,
  },
  {
    id: 'map',
    label: 'Map',
    subtitle: 'Peta sebaran GPS & radius geofence kantor',
    icon: MapPin,
  },
  {
    id: 'settings',
    label: 'Pengaturan',
    subtitle: 'Akses Admin, sidik jari, Google Sheets & jam shift',
    icon: Settings,
  },
];

const KARYAWAN_NAV_ITEMS: Array<{
  id: NavView;
  label: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'absen',
    label: 'Absen',
    subtitle: 'Catat jam masuk (IN) & keluar (OUT) Anda hari ini',
    icon: Clock,
  },
  {
    id: 'rekap',
    label: 'Riwayat Saya',
    subtitle: 'Riwayat kehadiran pribadi milik akun Anda',
    icon: ClipboardList,
  },
  {
    id: 'shifts',
    label: 'Jadwal Shift',
    subtitle: 'Lihat jadwal shift Anda & shift aktif di site penempatan',
    icon: CalendarClock,
  },
  {
    id: 'cuti',
    label: 'Cuti & Tukar Jaga',
    subtitle: 'Pengajuan izin sakit, keperluan keluarga & tukar jaga',
    icon: CalendarOff,
  },
  {
    id: 'payroll',
    label: 'Slip Gaji',
    subtitle: 'Lihat & cetak slip gaji pribadi Anda',
    icon: Wallet,
  },
  {
    id: 'map',
    label: 'Peta Lokasi',
    subtitle: 'Radius kantor & titik GPS absen Anda',
    icon: MapPin,
  },
  {
    id: 'settings',
    label: 'Akun & Sidik Jari',
    subtitle: 'Biometrik perangkat & informasi jadwal shift',
    icon: Settings,
  },
];

type PendingConfirm =
  | { kind: 'delete_row'; record: AttendanceRecord }
  | { kind: 'delete_employee'; employee: EmployeeProfile }
  | { kind: 'delete_leave'; leave: LeaveRequest }
  | { kind: 'delete_payroll'; slip: PayrollSlip }
  | { kind: 'disconnect_sheet' }
  | { kind: 'delete_credential'; cred: BiometricCredential }
  | null;

interface ScrollableNavListProps {
  items: typeof ADMIN_NAV_ITEMS;
  activeId: NavView;
  onSelect: (id: NavView) => void;
}

function ScrollableNavList({ items, activeId, onSelect }: ScrollableNavListProps) {
  const navRef = useRef<HTMLElement | null>(null);
  const animRef = useRef<number | null>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    setCanScrollUp(el.scrollTop > 3);
    setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 3);
  }, []);

  useEffect(() => {
    const rafId = requestAnimationFrame(updateScrollState);
    const timerId = window.setTimeout(updateScrollState, 160);
    const el = navRef.current;
    if (!el) {
      return () => {
        cancelAnimationFrame(rafId);
        window.clearTimeout(timerId);
      };
    }
    const ro = new ResizeObserver(updateScrollState);
    ro.observe(el);
    window.addEventListener('resize', updateScrollState);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      ro.disconnect();
      window.removeEventListener('resize', updateScrollState);
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    };
  }, [items, updateScrollState]);

  // Animate scrollTop directly via rAF so mobile WebViews/iOS iframes always scroll smoothly
  const scrollByDirection = (direction: -1 | 1) => {
    const el = navRef.current;
    if (!el) return;
    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const step = Math.max(150, Math.round(el.clientHeight * 0.72));
    const start = el.scrollTop;
    const target = Math.max(0, Math.min(maxScroll, start + direction * step));
    if (Math.abs(target - start) < 1) return;

    const duration = 220;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.scrollTop = start + (target - start) * eased;
      updateScrollState();
      if (progress < 1) {
        animRef.current = requestAnimationFrame(tick);
      } else {
        animRef.current = null;
        updateScrollState();
      }
    };

    animRef.current = requestAnimationFrame(tick);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {canScrollUp && (
        <button
          type="button"
          onClick={() => scrollByDirection(-1)}
          className="mx-3 mt-1.5 flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-900/95 py-2 text-xs font-semibold text-gold-300 transition-transform active:scale-[0.98] hover:border-gold-400 hover:bg-gold-500/10"
          aria-label="Scroll menu ke atas"
        >
          <ChevronUp className="h-4 w-4" />
          <span>Scroll atas</span>
        </button>
      )}

      <div className="relative min-h-0 flex-1">
        {canScrollUp && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-5 bg-gradient-to-b from-[#070604] to-transparent" />
        )}

        <nav
          ref={navRef}
          onScroll={updateScrollState}
          className="sikabima-menu-scroll h-full overflow-y-auto overscroll-contain space-y-1 px-3 py-2"
          aria-label="Menu utama"
        >
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold transition-all active:scale-[0.99] whitespace-nowrap ${
                  active
                    ? 'sikabima-nav-active'
                    : 'border border-transparent text-[#c9c3b6] hover:bg-gold-500/[0.06] hover:text-[#f5f3ee]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-gold-400' : 'text-gold-500/75'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {canScrollDown && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-5 bg-gradient-to-t from-[#070604] to-transparent" />
        )}
      </div>

      {canScrollDown && (
        <button
          type="button"
          onClick={() => scrollByDirection(1)}
          className="mx-3 mb-1.5 flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-900/95 py-2 text-xs font-semibold text-gold-300 transition-transform active:scale-[0.98] hover:border-gold-400 hover:bg-gold-500/10"
          aria-label="Scroll menu ke bawah"
        >
          <ChevronDown className="h-4 w-4" />
          <span>Scroll bawah</span>
        </button>
      )}
    </div>
  );
}

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [roleOverride, setRoleOverride] = useState<UserRole | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Lock background page scroll while mobile drawer is open so touch scrolling stays inside menu
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileDrawerOpen]);

  const [connection, setConnection] = useState<SheetConnection | null>(null);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeProfile[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [leavesSheetSynced, setLeavesSheetSynced] = useState(false);
  const [payrolls, setPayrolls] = useState<PayrollSlip[]>([]);
  const [payrollSheetSynced, setPayrollSheetSynced] = useState(false);
  const [employeesSyncState, setEmployeesSyncState] = useState<
    'idle' | 'loading' | 'loaded' | 'error'
  >('idle');
  const [isLoadingRecords, setIsLoadingRecords] = useState(false);
  const [appsScriptNote, setAppsScriptNote] = useState<string | null>(null);
  const [officeSettings, setOfficeSettings] = useState<OfficeSettings>(() =>
    loadOfficeSettings()
  );
  const [credentialsVersion, setCredentialsVersion] = useState(0);
  const [focusedMapRecordId, setFocusedMapRecordId] = useState<string | null>(null);
  const [focusedGeoTag, setFocusedGeoTag] = useState<GeoTagLocation | null>(null);
  const inFlightAttendanceRef = useRef<Set<string>>(new Set());

  // Strict geofence login verification state for non-Admin Karyawan
  const [geoGate, setGeoGate] = useState<{
    checking: boolean;
    allowed: boolean;
    distanceMeters: number | null;
    errorMessage: string | null;
  }>({
    checking: false,
    allowed: false,
    distanceMeters: null,
    errorMessage: null,
  });

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (type: ToastMessage['type'], title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const handleUnauthorized = useCallback(() => {
    clearCachedToken();
    setToken(null);
    setNeedsAuth(true);
    setAuthNotice('Sesi Google Sheets berakhir. Silakan masuk kembali untuk melanjutkan.');
  }, []);

  // Init Firebase Auth listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        if (signedInUser.email) {
          setConnection(loadSheetConnection(signedInUser.email));
        }
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  // Fetch attendance records when connected
  const syncRecords = useCallback(
    async (silent = false) => {
      if (!connection) return;
      if (connection.mode !== 'apps_script' && !token) return;
      setIsLoadingRecords(true);
      setEmployeesSyncState((prev) => (prev === 'loaded' ? 'loaded' : 'loading'));
      try {
        if (connection.mode === 'apps_script' && connection.webhookUrl) {
          const result = await fetchAttendanceFromAppsScript(connection.webhookUrl);
          if (result.ok) {
            setRecords(result.records);
            saveAppsScriptCache(connection.webhookUrl, result.records);
            if (Array.isArray(result.employees)) {
              setEmployees(result.employees);
              saveEmployeesCache(connection.webhookUrl, result.employees);
              setEmployeesSyncState('loaded');
            } else {
              const cachedEmp = loadEmployeesCache(connection.webhookUrl);
              setEmployees(cachedEmp);
              setEmployeesSyncState(cachedEmp.length > 0 ? 'loaded' : 'error');
            }
            if (Array.isArray(result.leaves)) {
              setLeaves(result.leaves);
              saveLeaveCache(connection.webhookUrl, result.leaves);
              setLeavesSheetSynced(true);
            } else {
              setLeaves(loadLeaveCache(connection.webhookUrl));
              setLeavesSheetSynced(false);
            }
            if (Array.isArray(result.payrolls)) {
              setPayrolls(result.payrolls);
              savePayrollCache(connection.webhookUrl, result.payrolls);
              setPayrollSheetSynced(true);
            } else {
              setPayrolls(loadPayrollCache(connection.webhookUrl));
              setPayrollSheetSynced(false);
            }
            if (result.config && typeof result.config === 'object') {
              setOfficeSettings((prev) => {
                const remoteEmails = Array.isArray(result.config?.adminEmails)
                  ? result.config!.adminEmails
                  : prev.adminEmails;
                const merged: OfficeSettings = {
                  ...prev,
                  ...result.config,
                  adminEmails: Array.from(
                    new Set([
                      DEFAULT_ADMIN_EMAIL,
                      ...remoteEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean),
                    ])
                  ),
                };
                saveOfficeSettings(merged);
                return merged;
              });
            }
            setAppsScriptNote(null);
            if (!silent) {
              notify(
                'success',
                'Data berhasil disinkronkan',
                `${result.records.length} absensi & ${Array.isArray(result.employees) ? result.employees.length : 0} karyawan dimuat dari Google Sheet.`
              );
            }
          } else {
            const cached = loadAppsScriptCache(connection.webhookUrl);
            const cachedEmp = loadEmployeesCache(connection.webhookUrl);
            setRecords(cached);
            setEmployees(cachedEmp);
            setEmployeesSyncState(cachedEmp.length > 0 ? 'loaded' : 'error');
            setLeaves(loadLeaveCache(connection.webhookUrl));
            setLeavesSheetSynced(false);
            setPayrolls(loadPayrollCache(connection.webhookUrl));
            setPayrollSheetSynced(false);
            setAppsScriptNote(
              'Endpoint Apps Script Anda belum merespons JSON (fungsi doGet / doPost belum aktif atau belum di-deploy ke versi baru). Silakan salin Code.gs di menu Pengaturan lalu Deploy versi baru, ATAU hubungkan langsung via URL Google Sheet (docs.google.com/spreadsheets/d/...) tanpa perlu Apps Script.'
            );
            if (!silent) {
              notify(
                'error',
                'Apps Script belum siap menerima/membaca data',
                'Pastikan doPost & doGet sudah ada di Code.gs dan di-deploy ulang sebagai "New version", atau hubungkan langsung URL Google Sheet Anda.'
              );
            }
          }
          return;
        }

        if (!token) return;
        setAppsScriptNote(null);
        const [list, empList, remoteCfg, remoteLeaves, remotePayrolls] = await Promise.all([
          fetchAttendanceRecords(token, connection.spreadsheetId, connection.sheetName),
          fetchEmployeesFromSheet(token, connection.spreadsheetId).catch(() => null),
          fetchConfigFromSheet(token, connection.spreadsheetId).catch(() => null),
          fetchLeavesFromSheet(token, connection.spreadsheetId).catch(() => null),
          fetchPayrollsFromSheet(token, connection.spreadsheetId).catch(() => null),
        ]);
        setRecords(list);
        if (Array.isArray(empList)) {
          setEmployees(empList);
          saveEmployeesCache(connection.spreadsheetId, empList);
          setEmployeesSyncState('loaded');
        } else {
          const cachedEmp = loadEmployeesCache(connection.spreadsheetId);
          setEmployees(cachedEmp);
          setEmployeesSyncState(cachedEmp.length > 0 ? 'loaded' : 'error');
        }
        if (Array.isArray(remoteLeaves)) {
          setLeaves(remoteLeaves);
          saveLeaveCache(connection.spreadsheetId, remoteLeaves);
          setLeavesSheetSynced(true);
        } else {
          setLeaves(loadLeaveCache(connection.spreadsheetId));
          setLeavesSheetSynced(true);
        }
        if (Array.isArray(remotePayrolls)) {
          setPayrolls(remotePayrolls);
          savePayrollCache(connection.spreadsheetId, remotePayrolls);
          setPayrollSheetSynced(true);
        } else {
          setPayrolls(loadPayrollCache(connection.spreadsheetId));
          setPayrollSheetSynced(true);
        }
        if (remoteCfg && typeof remoteCfg === 'object') {
          setOfficeSettings((prev) => {
            const remoteEmails = Array.isArray(remoteCfg.adminEmails)
              ? remoteCfg.adminEmails
              : prev.adminEmails;
            const merged: OfficeSettings = {
              ...prev,
              ...remoteCfg,
              adminEmails: Array.from(
                new Set([
                  DEFAULT_ADMIN_EMAIL,
                  ...remoteEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean),
                ])
              ),
            };
            saveOfficeSettings(merged);
            return merged;
          });
        }
        if (!silent) {
          notify(
            'success',
            'Data berhasil disinkronkan',
            `${list.length} baris absensi${empList ? ` & ${empList.length} karyawan` : ''} dimuat dari Google Sheets.`
          );
        }
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          handleUnauthorized();
          return;
        }
        setEmployeesSyncState((prev) => (prev === 'loaded' ? 'loaded' : 'error'));
        notify(
          'error',
          'Gagal membaca Google Sheets',
          err instanceof Error ? err.message : 'Periksa koneksi atau izin akses file.'
        );
      } finally {
        setIsLoadingRecords(false);
      }
    },
    [token, connection, handleUnauthorized, notify]
  );

  useEffect(() => {
    if (connection && (connection.mode === 'apps_script' || token)) {
      syncRecords(true);
    } else {
      setRecords([]);
      setEmployees([]);
      setLeaves([]);
      setLeavesSheetSynced(false);
      setPayrolls([]);
      setPayrollSheetSynced(false);
      setEmployeesSyncState('idle');
    }
  }, [token, connection, syncRecords]);

  const handleGoogleLogin = async (loginHint?: string) => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const res = await googleSignIn(loginHint);
      setEmployeesSyncState('idle');
      setUser(res.user);
      setToken(res.accessToken);
      setNeedsAuth(false);
      if (res.user.email) {
        const saved = loadSheetConnection(res.user.email);
        setConnection(saved);
        const isAdm = officeSettings.adminEmails
          .map((e) => e.toLowerCase())
          .includes(res.user.email.toLowerCase());
        setRoleOverride(null);
        setActiveView(isAdm ? 'dashboard' : 'absen');
      }
    } catch (err) {
      console.error('Login failed:', err);
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setAuthNotice(
          `Domain "${host}" belum didaftarkan di Firebase Console. Buka Authentication → Settings → Authorized domains → Add domain, lalu masukkan: ${host}`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthNotice(
          'Pop-up login diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba kembali.'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthNotice('Pop-up login ditutup sebelum selesai. Silakan coba masuk kembali.');
      } else if (code === 'auth/network-request-failed') {
        setAuthNotice('Koneksi jaringan terganggu saat menghubungi Google. Periksa internet lalu coba lagi.');
      } else {
        setAuthNotice(
          code
            ? `Login Google gagal (${code}). Pastikan domain "${host}" sudah diizinkan di Firebase dan pop-up browser aktif.`
            : 'Login dibatalkan atau pop-up diblokir. Izinkan pop-up browser dan coba kembali.'
        );
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setToken(null);
    setConnection(null);
    setRecords([]);
    setEmployees([]);
    setLeaves([]);
    setLeavesSheetSynced(false);
    setPayrolls([]);
    setPayrollSheetSynced(false);
    setEmployeesSyncState('idle');
    setNeedsAuth(true);
    setActiveView('dashboard');
  };

  const handleConnectedSheet = (conn: SheetConnection) => {
    if (user?.email) {
      saveSheetConnection(user.email, conn);
    }
    setConnection(conn);
    notify('success', 'Google Sheets terhubung', `${conn.spreadsheetTitle} · Tab ${conn.sheetName}`);
  };

  const handleSubmitAttendance = async (record: Omit<AttendanceRecord, 'rowNumber'>) => {
    if (!connection || (connection.mode !== 'apps_script' && !token)) {
      notify('error', 'Google Sheets belum terhubung', 'Hubungkan spreadsheet terlebih dahulu.');
      return;
    }

    const emailKey = record.email.trim().toLowerCase();
    const dateKey = record.tanggal.trim();
    const lockKey = `${dateKey}|${emailKey}|${record.tipe}`;

    if (inFlightAttendanceRef.current.has(lockKey)) {
      return;
    }

    const existingCached =
      connection.mode === 'apps_script' && connection.webhookUrl
        ? loadAppsScriptCache(connection.webhookUrl)
        : [];
    const pool = [...records, ...existingCached];
    const duplicate = pool.find(
      (r) =>
        r.tanggal.trim() === dateKey &&
        r.email.trim().toLowerCase() === emailKey &&
        r.tipe === record.tipe
    );
    if (duplicate) {
      notify(
        'info',
        `Absen ${record.tipe} sudah terkunci`,
        `Anda sudah absen ${record.tipe} hari ini pukul ${duplicate.waktu} — tidak dapat absen ulang.`
      );
      return;
    }

    inFlightAttendanceRef.current.add(lockKey);
    try {
      if (connection.mode === 'apps_script' && connection.webhookUrl) {
        await sendAttendanceToAppsScript(connection.webhookUrl, record);
        const existing = loadAppsScriptCache(connection.webhookUrl);
        const cachedRecord: AttendanceRecord = {
          ...record,
          rowNumber: existing.length + 2,
        };
        const nextList = [cachedRecord, ...existing.filter((r) => r.id !== record.id)].sort((a, b) =>
          `${b.tanggal} ${b.waktu}`.localeCompare(`${a.tanggal} ${a.waktu}`)
        );
        saveAppsScriptCache(connection.webhookUrl, nextList);
        setRecords(nextList);
        if (appsScriptNote) {
          notify(
            'info',
            `Tersimpan lokal (${record.tipe}) — Apps Script belum terverifikasi`,
            'Pastikan fungsi doPost(e) sudah di-deploy di Apps Script agar baris masuk ke Google Sheet, atau hubungkan URL Google Sheet langsung.'
          );
        } else {
          notify(
            'success',
            record.tipe === 'IN' ? 'Absen Masuk (IN) tercatat & dikunci' : 'Absen Keluar (OUT) tercatat & dikunci',
            `${record.waktu} · ${record.status} · ${record.metodeVerifikasi}`
          );
          window.setTimeout(() => {
            syncRecords(true);
          }, 1200);
        }
        return;
      }

      if (!token) {
        notify('error', 'Izin Google Sheets belum aktif', 'Silakan hubungkan ulang Google Sheets.');
        return;
      }
      await appendAttendanceRecord(
        token,
        connection.spreadsheetId,
        connection.sheetName,
        record
      );
      await syncRecords(true);
      notify(
        'success',
        record.tipe === 'IN' ? 'Absen Masuk (IN) tercatat & dikunci' : 'Absen Keluar (OUT) tercatat & dikunci',
        `${record.waktu} · ${record.status} · ${record.metodeVerifikasi}`
      );
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        handleUnauthorized();
        return;
      }
      notify(
        'error',
        'Gagal menyimpan absensi',
        err instanceof Error ? err.message : 'Terjadi kendala saat menulis ke Google Sheets.'
      );
    } finally {
      inFlightAttendanceRef.current.delete(lockKey);
    }
  };

  const handleSaveOfficeSettings = (next: OfficeSettings) => {
    setOfficeSettings(next);
    saveOfficeSettings(next);
    if (connection?.mode === 'apps_script' && connection.webhookUrl) {
      sendConfigToAppsScript(connection.webhookUrl, next).catch(() => {
        // non-fatal; local copy is already saved
      });
    } else if (connection && token) {
      saveConfigToSheet(token, connection.spreadsheetId, next).catch(() => {
        // non-fatal
      });
    }
    notify(
      'success',
      'Pengaturan disimpan',
      `${next.officeName} · ${(next.shifts || []).length} Shift · ${(next.geoTags || []).length} Geo Tag`
    );
  };

  const handleUpsertEmployee = async (emp: EmployeeProfile) => {
    if (!connection) {
      notify('error', 'Google Sheets belum terhubung');
      return;
    }
    const scopeKey = connection.mode === 'apps_script' && connection.webhookUrl
      ? connection.webhookUrl
      : connection.spreadsheetId;

    try {
      const cleanEmail = emp.email.trim().toLowerCase();
      const normalized: EmployeeProfile = { ...emp, email: cleanEmail };
      const nextList = [
        normalized,
        ...employees.filter((e) => e.email.toLowerCase() !== cleanEmail),
      ].sort((a, b) => a.nama.localeCompare(b.nama));
      setEmployees(nextList);
      saveEmployeesCache(scopeKey, nextList);

      if (connection.mode === 'apps_script' && connection.webhookUrl) {
        await sendEmployeeToAppsScript(connection.webhookUrl, 'upsert_employee', normalized);
        notify('success', 'Data karyawan disimpan ke Google Sheet', `${normalized.nama} (${normalized.email})`);
        window.setTimeout(() => syncRecords(true), 1200);
      } else if (token) {
        await upsertEmployeeInSheet(token, connection.spreadsheetId, normalized);
        notify('success', 'Data karyawan disimpan ke Google Sheet', `${normalized.nama} (${normalized.email})`);
        await syncRecords(true);
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        handleUnauthorized();
        return;
      }
      notify(
        'error',
        'Gagal menyimpan karyawan',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menulis ke Google Sheets.'
      );
    }
  };

  const handleBulkUpsertEmployees = async (batch: EmployeeProfile[]) => {
    if (!connection || batch.length === 0) return;
    const scopeKey = connection.mode === 'apps_script' && connection.webhookUrl
      ? connection.webhookUrl
      : connection.spreadsheetId;
    try {
      const map = new Map<string, EmployeeProfile>();
      for (const e of employees) map.set(e.email.toLowerCase(), e);
      for (const e of batch) map.set(e.email.trim().toLowerCase(), { ...e, email: e.email.trim().toLowerCase() });
      const nextList = Array.from(map.values()).sort((a, b) => a.nama.localeCompare(b.nama));
      setEmployees(nextList);
      saveEmployeesCache(scopeKey, nextList);

      if (connection.mode === 'apps_script' && connection.webhookUrl) {
        await sendEmployeeToAppsScript(connection.webhookUrl, 'bulk_employees', batch);
        notify('success', `${batch.length} karyawan dikirim ke Google Sheet`);
        window.setTimeout(() => syncRecords(true), 1400);
      } else if (token) {
        await bulkUpsertEmployeesInSheet(token, connection.spreadsheetId, batch);
        notify('success', `${batch.length} karyawan disimpan ke tab Karyawan`);
        await syncRecords(true);
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        handleUnauthorized();
        return;
      }
      notify(
        'error',
        'Gagal menyimpan massal karyawan',
        err instanceof Error ? err.message : 'Periksa koneksi Google Sheets.'
      );
    }
  };

  const handleSubmitLeave = async (req: LeaveRequest) => {
    if (!connection) {
      notify('error', 'Google Sheets belum terhubung');
      return;
    }
    const scopeKey =
      connection.mode === 'apps_script' && connection.webhookUrl
        ? connection.webhookUrl
        : connection.spreadsheetId;
    try {
      const nextList = [req, ...leaves.filter((l) => l.id !== req.id)];
      setLeaves(nextList);
      saveLeaveCache(scopeKey, nextList);

      if (connection.mode === 'apps_script' && connection.webhookUrl) {
        await sendLeaveToAppsScript(connection.webhookUrl, 'upsert_leave', req);
        notify(
          leavesSheetSynced ? 'success' : 'info',
          leavesSheetSynced
            ? `Pengajuan ${req.kategori} dikirim ke Google Sheet`
            : `Pengajuan ${req.kategori} tersimpan lokal`,
          leavesSheetSynced
            ? `${req.nama} · ${req.tanggalMulai}${req.tanggalSelesai !== req.tanggalMulai ? ` s.d. ${req.tanggalSelesai}` : ''}`
            : 'Perbarui Code.gs di menu Pengaturan agar tab Cuti tersinkron ke semua perangkat.'
        );
        if (leavesSheetSynced) {
          window.setTimeout(() => syncRecords(true), 1200);
        }
      } else if (token) {
        await upsertLeaveInSheet(token, connection.spreadsheetId, req);
        notify(
          'success',
          `Pengajuan ${req.kategori} disimpan ke tab Cuti`,
          `${req.nama} · ${req.tanggalMulai}`
        );
        await syncRecords(true);
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        handleUnauthorized();
        return;
      }
      notify(
        'error',
        'Gagal menyimpan pengajuan cuti',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menulis ke Google Sheets.'
      );
    }
  };

  const handleUpdateLeaveStatus = async (
    req: LeaveRequest,
    nextStatus: LeaveStatus,
    catatanAdmin?: string
  ) => {
    if (!connection) return;
    const updated: LeaveRequest = {
      ...req,
      status: nextStatus,
      catatanAdmin: catatanAdmin?.trim() || req.catatanAdmin || '',
      diprosesOleh: user?.email || '',
    };
    const scopeKey =
      connection.mode === 'apps_script' && connection.webhookUrl
        ? connection.webhookUrl
        : connection.spreadsheetId;
    try {
      const nextList = leaves.map((l) => (l.id === req.id ? updated : l));
      setLeaves(nextList);
      saveLeaveCache(scopeKey, nextList);

      if (connection.mode === 'apps_script' && connection.webhookUrl) {
        await sendLeaveToAppsScript(connection.webhookUrl, 'upsert_leave', updated);
        notify(
          nextStatus === 'Disetujui' ? 'success' : 'info',
          `Pengajuan ${nextStatus}`,
          `${req.nama} · ${req.kategori}`
        );
        if (leavesSheetSynced) {
          window.setTimeout(() => syncRecords(true), 1200);
        }
      } else if (token) {
        await upsertLeaveInSheet(token, connection.spreadsheetId, updated);
        notify(
          nextStatus === 'Disetujui' ? 'success' : 'info',
          `Pengajuan ${nextStatus}`,
          `${req.nama} · ${req.kategori}`
        );
        await syncRecords(true);
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        handleUnauthorized();
        return;
      }
      notify(
        'error',
        'Gagal memperbarui status pengajuan',
        err instanceof Error ? err.message : 'Periksa koneksi Google Sheets.'
      );
    }
  };

  const handleUpsertPayroll = async (slip: PayrollSlip) => {
    if (!connection) {
      notify('error', 'Google Sheets belum terhubung');
      return;
    }
    const scopeKey =
      connection.mode === 'apps_script' && connection.webhookUrl
        ? connection.webhookUrl
        : connection.spreadsheetId;
    try {
      const nextList = [slip, ...payrolls.filter((p) => p.id !== slip.id)].sort((a, b) =>
        `${b.periode} ${b.tanggalTerbit}`.localeCompare(`${a.periode} ${a.tanggalTerbit}`)
      );
      setPayrolls(nextList);
      savePayrollCache(scopeKey, nextList);

      if (connection.mode === 'apps_script' && connection.webhookUrl) {
        await sendPayrollToAppsScript(connection.webhookUrl, 'upsert_payroll', slip);
        notify(
          payrollSheetSynced ? 'success' : 'info',
          payrollSheetSynced
            ? slip.status === 'Terkirim'
              ? 'Slip gaji dikirim ke karyawan & Google Sheet'
              : 'Draft slip gaji disimpan ke Google Sheet'
            : 'Slip gaji tersimpan lokal',
          payrollSheetSynced
            ? `${slip.nama} · Periode ${slip.periode}`
            : 'Perbarui Code.gs di menu Pengaturan agar tab SlipGaji tersinkron ke semua perangkat.'
        );
        if (payrollSheetSynced) {
          window.setTimeout(() => syncRecords(true), 1200);
        }
      } else if (token) {
        await upsertPayrollInSheet(token, connection.spreadsheetId, slip);
        notify(
          'success',
          slip.status === 'Terkirim'
            ? 'Slip gaji dikirim ke tab SlipGaji'
            : 'Draft slip gaji disimpan ke tab SlipGaji',
          `${slip.nama} · Periode ${slip.periode}`
        );
        await syncRecords(true);
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        handleUnauthorized();
        return;
      }
      notify(
        'error',
        'Gagal menyimpan slip gaji',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menulis ke Google Sheets.'
      );
    }
  };

  const verifyKaryawanGeofence = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoGate({
        checking: false,
        allowed: false,
        distanceMeters: null,
        errorMessage: 'Browser ini tidak mendukung lokasi GPS yang diperlukan untuk login Karyawan.',
      });
      return;
    }

    setGeoGate((prev) => ({ ...prev, checking: true, errorMessage: null }));
    const userEmail = (user?.email || '').toLowerCase();
    const targets = resolveEmployeeGeoTargets(userEmail, employees, officeSettings);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nearest = findNearestGeoTarget(
          pos.coords.latitude,
          pos.coords.longitude,
          targets
        );
        setGeoGate({
          checking: false,
          allowed: nearest.inside,
          distanceMeters: nearest.distanceMeters,
          errorMessage: null,
        });
      },
      (err) => {
        setGeoGate({
          checking: false,
          allowed: false,
          distanceMeters: null,
          errorMessage:
            err.code === err.PERMISSION_DENIED
              ? 'Izin lokasi GPS ditolak. Izinkan akses lokasi di browser untuk masuk ke Portal Karyawan.'
              : 'Tidak dapat menemukan lokasi GPS Anda saat ini. Pastikan GPS aktif lalu coba ulang.',
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
    );
  }, [user?.email, employees, officeSettings]);

  useEffect(() => {
    if (!user) return;
    const email = (user.email || '').toLowerCase();
    const isAdm = officeSettings.adminEmails.map((e) => e.toLowerCase()).includes(email);
    if (isAdm) {
      setGeoGate({ checking: false, allowed: true, distanceMeters: null, errorMessage: null });
      return;
    }
    // Wait until Google Sheet confirms this employee is registered & Aktif before running GPS check
    const matched = employees.find((e) => e.email.trim().toLowerCase() === email);
    if (!matched || matched.status !== 'Aktif') {
      return;
    }
    verifyKaryawanGeofence();
  }, [user, officeSettings.adminEmails, employees, verifyKaryawanGeofence]);

  const handleViewOnMap = (record: AttendanceRecord) => {
    setFocusedGeoTag(null);
    setFocusedMapRecordId(record.id);
    setActiveView('map');
  };

  const handleFocusGeoTagOnMap = (tag: GeoTagLocation) => {
    setFocusedMapRecordId(null);
    setFocusedGeoTag(tag);
    setActiveView('map');
  };

  const handleExecuteConfirm = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      if (pendingConfirm.kind === 'delete_row') {
        if (!connection) return;
        if (connection.mode === 'apps_script' && connection.webhookUrl) {
          const nextList = records.filter((r) => r.id !== pendingConfirm.record.id);
          saveAppsScriptCache(connection.webhookUrl, nextList);
          setRecords(nextList);
          notify('info', 'Baris dihapus dari riwayat lokal perangkat', 'Data asli pada Google Sheet tidak diubah via webhook.');
        } else if (token) {
          await deleteAttendanceRow(
            token,
            connection.spreadsheetId,
            connection.sheetId,
            pendingConfirm.record.rowNumber
          );
          await syncRecords(true);
          notify('success', 'Baris absensi dihapus dari Google Sheets');
        }
      } else if (pendingConfirm.kind === 'delete_employee') {
        if (!connection) return;
        const targetEmail = pendingConfirm.employee.email.toLowerCase();
        const scopeKey =
          connection.mode === 'apps_script' && connection.webhookUrl
            ? connection.webhookUrl
            : connection.spreadsheetId;
        const nextList = employees.filter((e) => e.email.toLowerCase() !== targetEmail);
        setEmployees(nextList);
        saveEmployeesCache(scopeKey, nextList);
        if (connection.mode === 'apps_script' && connection.webhookUrl) {
          await sendEmployeeToAppsScript(connection.webhookUrl, 'delete_employee', {
            email: targetEmail,
          });
          notify('info', 'Karyawan dihapus dari Google Sheet', pendingConfirm.employee.nama);
        } else if (token) {
          await deleteEmployeeFromSheet(token, connection.spreadsheetId, targetEmail);
          notify('success', 'Karyawan dihapus dari tab Karyawan', pendingConfirm.employee.nama);
        }
      } else if (pendingConfirm.kind === 'delete_leave') {
        if (!connection) return;
        const targetId = pendingConfirm.leave.id;
        const scopeKey =
          connection.mode === 'apps_script' && connection.webhookUrl
            ? connection.webhookUrl
            : connection.spreadsheetId;
        const nextList = leaves.filter((l) => l.id !== targetId);
        setLeaves(nextList);
        saveLeaveCache(scopeKey, nextList);
        if (connection.mode === 'apps_script' && connection.webhookUrl) {
          await sendLeaveToAppsScript(connection.webhookUrl, 'delete_leave', { id: targetId });
          notify('info', 'Pengajuan cuti dihapus', `${pendingConfirm.leave.nama} · ${pendingConfirm.leave.kategori}`);
        } else if (token) {
          await deleteLeaveFromSheet(token, connection.spreadsheetId, targetId);
          notify('success', 'Pengajuan cuti dihapus dari tab Cuti', pendingConfirm.leave.nama);
        }
      } else if (pendingConfirm.kind === 'delete_payroll') {
        if (!connection) return;
        const targetId = pendingConfirm.slip.id;
        const scopeKey =
          connection.mode === 'apps_script' && connection.webhookUrl
            ? connection.webhookUrl
            : connection.spreadsheetId;
        const nextList = payrolls.filter((p) => p.id !== targetId);
        setPayrolls(nextList);
        savePayrollCache(scopeKey, nextList);
        if (connection.mode === 'apps_script' && connection.webhookUrl) {
          await sendPayrollToAppsScript(connection.webhookUrl, 'delete_payroll', { id: targetId });
          notify('info', 'Slip gaji dihapus', `${pendingConfirm.slip.nama} · ${pendingConfirm.slip.periode}`);
        } else if (token) {
          await deletePayrollFromSheet(token, connection.spreadsheetId, targetId);
          notify('success', 'Slip gaji dihapus dari tab SlipGaji', pendingConfirm.slip.nama);
        }
      } else if (pendingConfirm.kind === 'disconnect_sheet') {
        if (user?.email) {
          clearSheetConnection(user.email);
        }
        setConnection(null);
        setRecords([]);
        setEmployees([]);
        setLeaves([]);
        setLeavesSheetSynced(false);
        setPayrolls([]);
        setPayrollSheetSynced(false);
        notify('info', 'Koneksi Google Sheets diputuskan');
      } else if (pendingConfirm.kind === 'delete_credential') {
        removeCredentialForEmail(pendingConfirm.cred.email);
        setCredentialsVersion((v) => v + 1);
        notify('info', 'Sidik jari berhasil dihapus', pendingConfirm.cred.email);
      }
      setPendingConfirm(null);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        setPendingConfirm(null);
        handleUnauthorized();
        return;
      }
      notify(
        'error',
        'Aksi gagal dijalankan',
        err instanceof Error ? err.message : 'Silakan coba beberapa saat lagi.'
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#050504] text-[#f5f3ee] gap-4">
        <SikabimaLogo size={84} />
        <div className="flex items-center gap-2 text-sm text-gold-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Memeriksa sesi SIKABIMA...</span>
        </div>
      </div>
    );
  }

  if (needsAuth || !user) {
    return (
      <LoginScreen
        onGoogleSignIn={handleGoogleLogin}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  const userEmail = user.email || '';
  const userName = user.displayName || userEmail.split('@')[0] || 'Karyawan';
  const userEmailLower = userEmail.trim().toLowerCase();
  const isActualAdmin = officeSettings.adminEmails
    .map((e) => e.toLowerCase())
    .includes(userEmailLower);

  // Enforce strict Google Sheet Karyawan registration whitelist before allowing non-Admin access
  if (!isActualAdmin) {
    const matchedEmployee = employees.find(
      (e) => e.email.trim().toLowerCase() === userEmailLower
    );
    let accessBlockReason: EmployeeAccessReason | null = null;
    if (employeesSyncState === 'idle' || employeesSyncState === 'loading') {
      if (!matchedEmployee) {
        accessBlockReason = 'checking';
      }
    } else if (employeesSyncState === 'error' && !matchedEmployee) {
      accessBlockReason = 'sync_error';
    } else if (!matchedEmployee) {
      accessBlockReason = 'not_registered';
    } else if (matchedEmployee.status !== 'Aktif') {
      accessBlockReason = 'inactive';
    }

    if (accessBlockReason) {
      return (
        <EmployeeAccessLockScreen
          userName={matchedEmployee?.nama || userName}
          userEmail={userEmail}
          reason={accessBlockReason}
          onRetry={() => {
            setEmployeesSyncState('loading');
            syncRecords(false);
          }}
          onLogout={handleLogout}
        />
      );
    }

    // Enforce strict radius login block for registered & active Karyawan
    if (geoGate.checking || !geoGate.allowed) {
      return (
        <GeofenceLockScreen
          userName={matchedEmployee?.nama || userName}
          userEmail={userEmail}
          officeSettings={officeSettings}
          checking={geoGate.checking}
          distanceMeters={geoGate.distanceMeters}
          errorMessage={geoGate.errorMessage}
          onRetryLocation={verifyKaryawanGeofence}
          onLogout={handleLogout}
        />
      );
    }
  }

  const effectiveRole: UserRole = isActualAdmin ? (roleOverride ?? 'admin') : 'karyawan';
  const isAdminMode = effectiveRole === 'admin';
  const visibleRecords = isAdminMode
    ? records
    : records.filter((r) => r.email.toLowerCase() === userEmail.toLowerCase());
  const navItems = isAdminMode ? ADMIN_NAV_ITEMS : KARYAWAN_NAV_ITEMS;
  const hasFingerprint = Boolean(getCredentialForEmail(userEmail));
  const currentNavMeta = navItems.find((i) => i.id === activeView) || navItems[0];

  const handleSelectNav = (view: NavView) => {
    setActiveView(view);
    setMobileDrawerOpen(false);
  };

  const handleSwitchRole = (nextRole: UserRole) => {
    if (!isActualAdmin) return;
    setRoleOverride(nextRole);
    setActiveView(nextRole === 'admin' ? 'dashboard' : 'absen');
    setMobileDrawerOpen(false);
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full min-h-0 flex-col bg-[#070604] border-r border-gold-500/20 overflow-hidden">
      {/* Brand header: compact horizontal on mobile for generous menu scroll space */}
      {isMobile ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gold-500/15 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <SikabimaLogo size={42} />
            <div className="min-w-0">
              <p className="truncate text-xs font-extrabold tracking-[0.08em] text-[#f5f3ee]">
                SIKABIMA
              </p>
              <p className="truncate text-[10px] font-medium tracking-[0.14em] text-gold-400">
                {isAdminMode ? 'PORTAL ADMIN' : 'PORTAL KARYAWAN'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            className="shrink-0 rounded-lg border border-gold-500/30 bg-obsidian-900 p-2 text-gold-300 transition-transform active:scale-95"
            aria-label="Tutup menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 flex-col items-center border-b border-gold-500/15 px-5 py-4 text-center">
          <SikabimaLogo size={72} />
          <p className="mt-2.5 text-xs font-extrabold tracking-[0.12em] text-[#f5f3ee] leading-snug">
            PT SIGAP KARYA
            <br />
            BINTANG MARUNDA
          </p>
          <p className="mt-1 text-[11px] font-medium tracking-[0.2em] text-gold-400">
            {isAdminMode ? 'PORTAL ADMIN' : 'PORTAL KARYAWAN'}
          </p>
        </div>
      )}

      {/* Role preview switcher for authorized Admin emails */}
      {isActualAdmin && (
        <div className={`shrink-0 px-3 ${isMobile ? 'pt-2.5 pb-1' : 'pt-3'}`}>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-gold-500/25 bg-obsidian-950 p-1">
            <button
              type="button"
              onClick={() => handleSwitchRole('admin')}
              className={`rounded-md py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                isAdminMode
                  ? 'sikabima-gold-button'
                  : 'text-[#a39e93] hover:text-[#f5f3ee]'
              }`}
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() => handleSwitchRole('karyawan')}
              className={`rounded-md py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                !isAdminMode
                  ? 'sikabima-gold-button'
                  : 'text-[#a39e93] hover:text-[#f5f3ee]'
              }`}
            >
              Karyawan
            </button>
          </div>
        </div>
      )}

      {/* Independently scrollable navigation links with smooth rAF scroll buttons */}
      <ScrollableNavList
        items={navItems}
        activeId={currentNavMeta.id}
        onSelect={handleSelectNav}
      />

      {/* Bottom account box */}
      <div className={`shrink-0 border-t border-gold-500/15 ${isMobile ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5'}`}>
        <div className={`flex items-center gap-2.5 rounded-xl border border-gold-500/18 bg-obsidian-900 ${isMobile ? 'p-2' : 'p-2.5'}`}>
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={userName}
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-full object-cover border border-gold-500/40"
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold-500 text-xs font-extrabold text-[#090805]">
              {getInitials(userName)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-[#f5f3ee]">{userName}</p>
            <p className="truncate text-[11px] text-[#9c9689]">{userEmail}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-gold-500/25 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-[#c9c3b6] transition-all active:scale-[0.99] hover:border-red-500/45 hover:bg-red-500/10 hover:text-red-200 whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Keluar Akun</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050504] text-[#f5f3ee] flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block lg:w-[256px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="sikabima-fade-in fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="sikabima-drawer-in relative z-10 w-[272px] max-w-[84vw] h-full max-h-dvh shadow-2xl shadow-black/80">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-gold-500/18 bg-[#050504]/95 px-3.5 py-3 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="rounded-lg border border-gold-500/30 bg-obsidian-900 p-2 text-gold-300 lg:hidden shrink-0"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg sm:text-xl font-extrabold text-[#f5f3ee]">
                {currentNavMeta.label}
              </h1>
              <p className="hidden sm:block truncate text-xs text-[#a39e93]">
                {currentNavMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {connection && (
              <button
                type="button"
                onClick={() => syncRecords(false)}
                disabled={isLoadingRecords}
                className="inline-flex items-center gap-2 rounded-lg border border-gold-500/30 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-gold-300 transition-colors hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingRecords ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Sinkron Sheets</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleSelectNav('absen')}
              className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs whitespace-nowrap"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>Absen</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {!connection && activeView !== 'settings' ? (
            isAdminMode ? (
              <SheetSetupPanel
                accessToken={token || ''}
                onConnected={handleConnectedSheet}
                onUnauthorized={handleUnauthorized}
              />
            ) : (
              <div className="sikabima-card mx-auto max-w-lg p-8 text-center">
                <p className="text-base font-bold text-[#f5f3ee]">
                  Portal belum dihubungkan ke Google Sheets
                </p>
                <p className="mt-2 text-xs text-[#a39e93]">
                  Silakan hubungi Admin untuk menghubungkan Google Sheets absensi.
                </p>
              </div>
            )
          ) : isAdminMode && activeView === 'dashboard' && connection ? (
            <DashboardView
              userName={userName}
              userEmail={userEmail}
              records={visibleRecords}
              isLoading={isLoadingRecords}
              connection={connection}
              officeSettings={officeSettings}
              hasFingerprint={hasFingerprint}
              onRefresh={() => syncRecords(false)}
              onNavigate={handleSelectNav}
            />
          ) : activeView === 'absen' && connection ? (
            <AbsenView
              userName={userName}
              userEmail={userEmail}
              records={visibleRecords}
              employees={employees}
              officeSettings={officeSettings}
              hasFingerprint={hasFingerprint}
              isAdmin={isAdminMode}
              onSubmitAttendance={handleSubmitAttendance}
              onNavigate={handleSelectNav}
            />
          ) : activeView === 'rekap' && connection ? (
            <RekapView
              records={visibleRecords}
              isLoading={isLoadingRecords}
              connection={connection}
              appsScriptNote={isAdminMode ? appsScriptNote : null}
              isAdmin={isAdminMode}
              onRefresh={() => syncRecords(false)}
              onViewOnMap={handleViewOnMap}
              onRequestDeleteRow={(record) =>
                setPendingConfirm({ kind: 'delete_row', record })
              }
            />
          ) : isAdminMode && activeView === 'karyawan' && connection ? (
            <EmployeesView
              employees={employees}
              records={records}
              officeSettings={officeSettings}
              connection={connection}
              isLoading={isLoadingRecords}
              onRefresh={() => syncRecords(false)}
              onUpsertEmployee={handleUpsertEmployee}
              onBulkUpsertEmployees={handleBulkUpsertEmployees}
              onRequestDeleteEmployee={(employee) =>
                setPendingConfirm({ kind: 'delete_employee', employee })
              }
              onSaveOfficeSettings={handleSaveOfficeSettings}
              onFocusGeoTagOnMap={handleFocusGeoTagOnMap}
              onNotify={notify}
            />
          ) : isAdminMode && activeView === 'sites' && connection ? (
            <SitesView
              officeSettings={officeSettings}
              employees={employees}
              onSaveOfficeSettings={handleSaveOfficeSettings}
              onFocusGeoTagOnMap={handleFocusGeoTagOnMap}
              onNotify={notify}
            />
          ) : activeView === 'shifts' && connection ? (
            <ShiftsView
              userName={userName}
              userEmail={userEmail}
              isAdmin={isAdminMode}
              employees={employees}
              leaves={leaves}
              officeSettings={officeSettings}
              isLoading={isLoadingRecords}
              onRefresh={() => syncRecords(false)}
              onSaveOfficeSettings={handleSaveOfficeSettings}
              onUpsertEmployee={handleUpsertEmployee}
              onNotify={notify}
            />
          ) : activeView === 'cuti' && connection ? (
            <LeaveView
              userName={userName}
              userEmail={userEmail}
              isAdmin={isAdminMode}
              leaves={leaves}
              employees={employees}
              officeSettings={officeSettings}
              connection={connection}
              isLoading={isLoadingRecords}
              leavesSheetSynced={leavesSheetSynced}
              onRefresh={() => syncRecords(false)}
              onSubmitLeave={handleSubmitLeave}
              onUpdateLeaveStatus={handleUpdateLeaveStatus}
              onRequestDeleteLeave={(leave) =>
                setPendingConfirm({ kind: 'delete_leave', leave })
              }
              onNotify={notify}
            />
          ) : activeView === 'payroll' && connection ? (
            <PayrollView
              userName={userName}
              userEmail={userEmail}
              isAdmin={isAdminMode}
              payrolls={payrolls}
              employees={employees}
              officeSettings={officeSettings}
              connection={connection}
              isLoading={isLoadingRecords}
              payrollSheetSynced={payrollSheetSynced}
              onRefresh={() => syncRecords(false)}
              onUpsertPayroll={handleUpsertPayroll}
              onRequestDeletePayroll={(slip) =>
                setPendingConfirm({ kind: 'delete_payroll', slip })
              }
              onNotify={notify}
            />
          ) : activeView === 'map' && connection ? (
            <MapView
              records={visibleRecords}
              officeSettings={officeSettings}
              focusedRecordId={focusedMapRecordId}
              focusedGeoTag={focusedGeoTag}
              onClearFocus={() => {
                setFocusedMapRecordId(null);
                setFocusedGeoTag(null);
              }}
              onSaveOfficeSettings={handleSaveOfficeSettings}
              isAdmin={isAdminMode}
            />
          ) : activeView === 'settings' ? (
            <SettingsView
              userName={userName}
              userEmail={userEmail}
              accessToken={token || ''}
              connection={connection}
              officeSettings={officeSettings}
              isAdmin={isAdminMode}
              onSaveOfficeSettings={handleSaveOfficeSettings}
              onConnectedSheet={handleConnectedSheet}
              onRequestDisconnectSheet={() =>
                setPendingConfirm({ kind: 'disconnect_sheet' })
              }
              onRequestDeleteCredential={(cred) =>
                setPendingConfirm({ kind: 'delete_credential', cred })
              }
              onCredentialsChanged={() => setCredentialsVersion((v) => v + 1)}
              onUnauthorized={handleUnauthorized}
              onNotify={notify}
              credentialsVersion={credentialsVersion}
            />
          ) : connection ? (
            <AbsenView
              userName={userName}
              userEmail={userEmail}
              records={visibleRecords}
              employees={employees}
              officeSettings={officeSettings}
              hasFingerprint={hasFingerprint}
              isAdmin={isAdminMode}
              onSubmitAttendance={handleSubmitAttendance}
              onNavigate={handleSelectNav}
            />
          ) : null}
        </main>
      </div>

      {/* Custom confirmation modal */}
      <ConfirmModal
        open={pendingConfirm !== null}
        busy={confirmBusy}
        destructive={
          pendingConfirm?.kind === 'delete_row' ||
          pendingConfirm?.kind === 'delete_employee' ||
          pendingConfirm?.kind === 'delete_leave' ||
          pendingConfirm?.kind === 'delete_payroll' ||
          pendingConfirm?.kind === 'delete_credential'
        }
        title={
          pendingConfirm?.kind === 'delete_row'
            ? 'Hapus Baris dari Google Sheets?'
            : pendingConfirm?.kind === 'delete_employee'
              ? 'Hapus Data Karyawan?'
              : pendingConfirm?.kind === 'delete_leave'
                ? 'Hapus Pengajuan Cuti / Tukar Jaga?'
                : pendingConfirm?.kind === 'delete_payroll'
                  ? 'Hapus Slip Gaji?'
                  : pendingConfirm?.kind === 'disconnect_sheet'
                    ? 'Putuskan Koneksi Spreadsheet?'
                    : 'Hapus Sidik Jari Terdaftar?'
        }
        description={
          pendingConfirm?.kind === 'delete_row'
            ? connection?.mode === 'apps_script'
              ? `Baris absensi ${pendingConfirm.record.tipe} milik ${pendingConfirm.record.nama} (${pendingConfirm.record.tanggal} ${pendingConfirm.record.waktu}) akan dihapus dari riwayat lokal perangkat ini (baris asli di Google Sheet tetap aman).`
              : `Baris absensi ${pendingConfirm.record.tipe} milik ${pendingConfirm.record.nama} (${pendingConfirm.record.tanggal} ${pendingConfirm.record.waktu}) akan dihapus permanen dari Google Sheets "${connection?.spreadsheetTitle}".`
            : pendingConfirm?.kind === 'delete_employee'
              ? `Data karyawan ${pendingConfirm.employee.nama} (${pendingConfirm.employee.email}) akan dihapus dari tab Karyawan di Google Sheets.`
              : pendingConfirm?.kind === 'delete_leave'
                ? `Pengajuan ${pendingConfirm.leave.kategori} milik ${pendingConfirm.leave.nama} (${pendingConfirm.leave.tanggalMulai}) akan dihapus dari tab Cuti di Google Sheets.`
                : pendingConfirm?.kind === 'delete_payroll'
                  ? `Slip gaji milik ${pendingConfirm.slip.nama} periode ${pendingConfirm.slip.periode} akan dihapus dari tab SlipGaji di Google Sheets.`
                  : pendingConfirm?.kind === 'disconnect_sheet'
                    ? `Portal tidak lagi membaca atau menulis ke "${connection?.spreadsheetTitle}". File asli di Google Drive Anda tidak akan terhapus.`
                    : pendingConfirm?.kind === 'delete_credential'
                      ? `Sidik jari perangkat untuk ${pendingConfirm.cred.email} akan dihapus dari perangkat ini. Anda tetap dapat masuk dengan Google dan mendaftarkannya lagi kapan saja.`
                      : ''
        }
        confirmLabel={
          pendingConfirm?.kind === 'delete_row'
            ? 'Hapus Baris'
            : pendingConfirm?.kind === 'delete_employee'
              ? 'Hapus Karyawan'
              : pendingConfirm?.kind === 'delete_leave'
                ? 'Hapus Pengajuan'
                : pendingConfirm?.kind === 'delete_payroll'
                  ? 'Hapus Slip Gaji'
                  : pendingConfirm?.kind === 'disconnect_sheet'
                    ? 'Putuskan'
                    : 'Hapus Sidik Jari'
        }
        onConfirm={handleExecuteConfirm}
        onCancel={() => setPendingConfirm(null)}
      />

      {/* Toast notifications */}
      <div
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-2xl backdrop-blur-md ${
              toast.type === 'success'
                ? 'border-emerald-500/40 bg-[#0d1610]/95 text-emerald-100'
                : toast.type === 'error'
                  ? 'border-red-500/40 bg-[#1a0d0d]/95 text-red-100'
                  : 'border-gold-500/40 bg-[#141108]/95 text-gold-100'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
            ) : toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-gold-400 mt-0.5" />
            )}
            <div className="min-w-0">
              <p className="text-xs font-bold">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-xs opacity-85">{toast.description}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
