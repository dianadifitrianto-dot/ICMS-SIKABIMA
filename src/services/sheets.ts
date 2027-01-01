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
  SheetConnection,
  SheetMetadata,
  ShiftSchedule,
  VerificationMethod,
} from '../types/attendance';

export class UnauthorizedError extends Error {
  constructor(message = 'Sesi Google Sheets telah berakhir. Silakan masuk ulang.') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export const ATTENDANCE_HEADERS = [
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

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new UnauthorizedError();
  }

  if (!res.ok) {
    let detail = `Google Sheets error (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error?.message) {
        detail = data.error.message;
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(detail);
  }

  return (await res.json()) as T;
}

export async function createAttendanceSpreadsheet(
  accessToken: string,
  title = 'SIKABIMA - Portal Absensi'
): Promise<SheetConnection> {
  const payload = {
    properties: {
      title,
      locale: 'id_ID',
    },
    sheets: [
      {
        properties: {
          title: 'Absensi',
          gridProperties: {
            rowCount: 1000,
            columnCount: ATTENDANCE_HEADERS.length,
            frozenRowCount: 1,
          },
        },
      },
    ],
  };

  const created = await sheetsFetch<{
    spreadsheetId: string;
    properties: { title: string };
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>(SHEETS_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  const firstSheet = created.sheets[0].properties;

  // Seed header row
  await sheetsFetch(
    `${SHEETS_BASE}/${created.spreadsheetId}/values/${encodeURIComponent(
      `'${firstSheet.title}'!A1:N1`
    )}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [ATTENDANCE_HEADERS],
      }),
    }
  );

  // Apply styled header formatting (dark obsidian background + gold bold text)
  await sheetsFetch(
    `${SHEETS_BASE}/${created.spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: {
                sheetId: firstSheet.sheetId,
                startRowIndex: 0,
                endRowIndex: 1,
                startColumnIndex: 0,
                endColumnIndex: ATTENDANCE_HEADERS.length,
              },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.07, green: 0.06, blue: 0.04 },
                  textFormat: {
                    foregroundColor: { red: 0.96, green: 0.72, blue: 0.09 },
                    bold: true,
                  },
                  horizontalAlignment: 'CENTER',
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)',
            },
          },
          {
            autoResizeDimensions: {
              dimensions: {
                sheetId: firstSheet.sheetId,
                dimension: 'COLUMNS',
                startIndex: 0,
                endIndex: ATTENDANCE_HEADERS.length,
              },
            },
          },
        ],
      }),
    }
  ).catch(() => {
    // Non-fatal cosmetic styling failure
  });

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetTitle: created.properties.title,
    sheetName: firstSheet.title,
    sheetId: firstSheet.sheetId,
    connectedAt: new Date().toISOString(),
  };
}

export async function fetchSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetMetadata> {
  const data = await sheetsFetch<{
    spreadsheetId: string;
    properties: { title: string };
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>(
    `${SHEETS_BASE}/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties.title,
    sheets: (data.sheets || []).map((s) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

export async function ensureSheetHeaders(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<void> {
  const range = `'${sheetName.replace(/'/g, "''")}'!A1:N1`;
  const existing = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    accessToken
  );

  const firstRow = existing.values?.[0] || [];
  if (firstRow.length === 0) {
    await sheetsFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [ATTENDANCE_HEADERS] }),
      }
    );
  }
}

export async function fetchAttendanceRecords(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<AttendanceRecord[]> {
  const range = `'${sheetName.replace(/'/g, "''")}'!A2:N`;
  const data = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      range
    )}?majorDimension=ROWS`,
    accessToken
  );

  const rows = data.values || [];
  const records: AttendanceRecord[] = [];

  rows.forEach((row, index) => {
    const id = (row[0] || '').trim();
    const tanggal = (row[1] || '').trim();
    const email = (row[2] || '').trim();
    if (!id && !tanggal && !email) return;

    const parseNum = (raw?: string): number | null => {
      if (!raw || raw.trim() === '') return null;
      const n = Number(String(raw).replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    };

    const rawType = (row[4] || 'IN').toUpperCase();
    const tipe: AttendanceType = rawType === 'OUT' ? 'OUT' : 'IN';

    const rawStatus = (row[6] || '').trim();
    const status: AttendanceStatus =
      rawStatus === 'Terlambat' ||
      rawStatus === 'Pulang Normal' ||
      rawStatus === 'Pulang Awal'
        ? rawStatus
        : 'Tepat Waktu';

    const rawMethod = (row[12] || '').trim();
    const metodeVerifikasi: VerificationMethod =
      rawMethod.toLowerCase().includes('sidik') ? 'Email + Sidik Jari' : 'Email Google';

    records.push({
      id: id || `ROW-${index + 2}`,
      rowNumber: index + 2,
      tanggal,
      email,
      nama: (row[3] || email.split('@')[0] || 'Karyawan').trim(),
      tipe,
      waktu: (row[5] || '00:00:00').trim(),
      status,
      latitude: parseNum(row[7]),
      longitude: parseNum(row[8]),
      akurasi: parseNum(row[9]),
      alamat: (row[10] || '—').trim(),
      jarakKantor: parseNum(row[11]),
      metodeVerifikasi,
      catatan: (row[13] || '').trim(),
    });
  });

  // Sort newest first by date + time
  return records.sort((a, b) => {
    const stampA = `${a.tanggal} ${a.waktu}`;
    const stampB = `${b.tanggal} ${b.waktu}`;
    return stampB.localeCompare(stampA);
  });
}

export async function appendAttendanceRecord(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  record: Omit<AttendanceRecord, 'rowNumber'>
): Promise<void> {
  const range = `'${sheetName.replace(/'/g, "''")}'!A:N`;
  const values = [
    [
      record.id,
      record.tanggal,
      record.email,
      record.nama,
      record.tipe,
      record.waktu,
      record.status,
      record.latitude ?? '',
      record.longitude ?? '',
      record.akurasi !== null ? Math.round(record.akurasi) : '',
      record.alamat,
      record.jarakKantor !== null ? Math.round(record.jarakKantor) : '',
      record.metodeVerifikasi,
      record.catatan,
    ],
  ];

  await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      range
    )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ values }),
    }
  );
}

export async function deleteAttendanceRow(
  accessToken: string,
  spreadsheetId: string,
  sheetId: number,
  rowNumber: number
): Promise<void> {
  if (rowNumber < 2) {
    throw new Error('Baris header tidak dapat dihapus.');
  }

  await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowNumber - 1,
                endIndex: rowNumber,
              },
            },
          },
        ],
      }),
    }
  );
}

export const EMPLOYEE_HEADERS = [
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
  'Diperbarui',
];

const EMPLOYEES_TAB = 'Karyawan';
const CONFIG_TAB = 'Pengaturan';
const ADMIN_TAB = 'Admin';
const SHIFT_TAB = 'Shift';
const GEOTAG_TAB = 'GeoTag';

export const CONFIG_HEADERS = ['Pengaturan', 'Nilai', 'Keterangan'];
export const ADMIN_HEADERS = ['Email', 'Jabatan / Catatan'];
export const SHIFT_HEADERS = ['ID', 'Nama Shift', 'Jam Masuk (IN)', 'Jam Pulang (OUT)', 'Toleransi (Menit)', 'Site / Cabang', 'ID Site'];
export const GEOTAG_HEADERS = ['ID', 'Nama Cabang', 'Latitude', 'Longitude', 'Radius (Meter)'];

async function ensureTabExists(
  accessToken: string,
  spreadsheetId: string,
  title: string,
  headers?: string[]
): Promise<number> {
  const meta = await fetchSpreadsheetMetadata(accessToken, spreadsheetId);
  const found = meta.sheets.find((s) => s.title === title);
  if (found) return found.sheetId;

  const created = await sheetsFetch<{
    replies: Array<{ addSheet?: { properties: { sheetId: number } } }>;
  }>(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      requests: [{ addSheet: { properties: { title } } }],
    }),
  });
  const newSheetId = created.replies?.[0]?.addSheet?.properties?.sheetId ?? 0;
  if (headers && headers.length > 0) {
    const range = `'${title}'!A1:${String.fromCharCode(64 + headers.length)}1`;
    await sheetsFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [headers] }),
      }
    );
  }
  return newSheetId;
}

export async function fetchEmployeesFromSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<EmployeeProfile[]> {
  const meta = await fetchSpreadsheetMetadata(accessToken, spreadsheetId);
  if (!meta.sheets.some((s) => s.title === EMPLOYEES_TAB)) {
    return [];
  }
  const range = `'${EMPLOYEES_TAB}'!A2:N`;
  const data = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      range
    )}?majorDimension=ROWS`,
    accessToken
  );
  const rows = data.values || [];
  const result: EmployeeProfile[] = [];
  rows.forEach((r, idx) => {
    const email = (r[0] || '').trim().toLowerCase();
    if (!email || !email.includes('@')) return;
    const rawTol = (r[9] || '').trim();
    const tol = rawTol !== '' && Number.isFinite(Number(rawTol)) ? Number(rawTol) : undefined;
    result.push({
      email,
      nama: (r[1] || email.split('@')[0]).trim(),
      nik: (r[2] || '').trim() || undefined,
      jabatan: (r[3] || '').trim() || undefined,
      unit: (r[4] || '').trim() || undefined,
      noHp: (r[5] || '').trim() || undefined,
      shiftName: (r[6] || '').trim() || undefined,
      shiftStart: (r[7] || '').trim() || undefined,
      shiftEnd: (r[8] || '').trim() || undefined,
      lateToleranceMinutes: tol,
      geoTagName: (r[10] || '').trim() || undefined,
      status: (r[11] || '').trim().toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif',
      catatan: (r[12] || '').trim() || undefined,
      updatedAt: (r[13] || '').trim() || undefined,
      rowNumber: idx + 2,
    });
  });
  return result.sort((a, b) => a.nama.localeCompare(b.nama));
}

function employeeToRow(emp: EmployeeProfile): Array<string | number> {
  return [
    emp.email.trim().toLowerCase(),
    emp.nama.trim(),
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
    new Date().toISOString(),
  ];
}

export async function upsertEmployeeInSheet(
  accessToken: string,
  spreadsheetId: string,
  emp: EmployeeProfile
): Promise<void> {
  await ensureTabExists(accessToken, spreadsheetId, EMPLOYEES_TAB, EMPLOYEE_HEADERS);
  const existing = await fetchEmployeesFromSheet(accessToken, spreadsheetId);
  const found = existing.find((e) => e.email.toLowerCase() === emp.email.trim().toLowerCase());
  const values = [employeeToRow(emp)];
  if (found?.rowNumber) {
    const range = `'${EMPLOYEES_TAB}'!A${found.rowNumber}:N${found.rowNumber}`;
    await sheetsFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values }),
      }
    );
  } else {
    const range = `'${EMPLOYEES_TAB}'!A:N`;
    await sheetsFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ values }),
      }
    );
  }
}

export async function bulkUpsertEmployeesInSheet(
  accessToken: string,
  spreadsheetId: string,
  employees: EmployeeProfile[]
): Promise<void> {
  await ensureTabExists(accessToken, spreadsheetId, EMPLOYEES_TAB, EMPLOYEE_HEADERS);
  const existing = await fetchEmployeesFromSheet(accessToken, spreadsheetId);
  const map = new Map<string, EmployeeProfile>();
  for (const e of existing) map.set(e.email.toLowerCase(), e);
  for (const e of employees) map.set(e.email.trim().toLowerCase(), e);
  const rows = [
    EMPLOYEE_HEADERS,
    ...Array.from(map.values())
      .sort((a, b) => a.nama.localeCompare(b.nama))
      .map(employeeToRow),
  ];
  const range = `'${EMPLOYEES_TAB}'!A1:N${rows.length}`;
  await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      range
    )}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values: rows }),
    }
  );
}

export async function deleteEmployeeFromSheet(
  accessToken: string,
  spreadsheetId: string,
  email: string
): Promise<void> {
  const sheetId = await ensureTabExists(accessToken, spreadsheetId, EMPLOYEES_TAB, EMPLOYEE_HEADERS);
  const existing = await fetchEmployeesFromSheet(accessToken, spreadsheetId);
  const found = existing.find((e) => e.email.toLowerCase() === email.trim().toLowerCase());
  if (!found?.rowNumber) return;
  await deleteAttendanceRow(accessToken, spreadsheetId, sheetId, found.rowNumber);
}

function cleanSheetTimeHHmm(raw?: string): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const m = s.match(/(\d{1,2}:\d{2})/);
  if (m) {
    const [h, min] = m[1].split(':');
    return `${String(h).padStart(2, '0')}:${min}`;
  }
  return undefined;
}

function parseSheetNum(raw?: string): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const s = String(raw).trim().replace(',', '.');
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function parseSheetMapStyle(raw?: string): MapStyle | undefined {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (s.includes('sat') || s.includes('foto')) return 'satellite';
  if (s.includes('street') || s.includes('jalan')) return 'street';
  if (s.includes('dark') || s.includes('gelap')) return 'dark';
  return undefined;
}

async function clearAndPutTabRows(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  headers: string[],
  rows: Array<Array<string | number>>
): Promise<void> {
  await ensureTabExists(accessToken, spreadsheetId, tabName, headers);
  const lastCol = String.fromCharCode(64 + headers.length);
  await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `'${tabName}'!A1:${lastCol}`
    )}:clear`,
    accessToken,
    { method: 'POST' }
  );
  const allRows = [headers, ...rows];
  const putRange = `'${tabName}'!A1:${lastCol}${allRows.length}`;
  await sheetsFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      putRange
    )}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values: allRows }),
    }
  );
}

export async function fetchConfigFromSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<Partial<OfficeSettings> | null> {
  const meta = await fetchSpreadsheetMetadata(accessToken, spreadsheetId);
  const titles = new Set(meta.sheets.map((s) => s.title));
  const out: Partial<OfficeSettings> = {};
  let hasAny = false;

  const readRange = async (range: string): Promise<string[][]> => {
    const data = await sheetsFetch<{ values?: string[][] }>(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}?majorDimension=ROWS`,
      accessToken
    );
    return data.values || [];
  };

  if (titles.has(CONFIG_TAB)) {
    const rows = await readRange(`'${CONFIG_TAB}'!A1:C50`);
    const a1 = (rows[0]?.[0] || '').trim();
    if (a1.startsWith('{')) {
      try {
        Object.assign(out, JSON.parse(a1) as Partial<OfficeSettings>);
        hasAny = true;
      } catch {
        // ignore broken legacy json
      }
    } else {
      for (let i = 1; i < rows.length; i++) {
        const key = (rows[i]?.[0] || '').trim().toLowerCase();
        const val = (rows[i]?.[1] || '').trim();
        if (!key || !val) continue;
        if (key === 'nama kantor') {
          out.officeName = val;
          hasAny = true;
        } else if (key === 'latitude') {
          const n = parseSheetNum(val);
          if (n !== undefined) { out.latitude = n; hasAny = true; }
        } else if (key === 'longitude') {
          const n = parseSheetNum(val);
          if (n !== undefined) { out.longitude = n; hasAny = true; }
        } else if (key.startsWith('radius')) {
          const n = parseSheetNum(val);
          if (n !== undefined && n > 0) { out.radiusMeters = Math.round(n); hasAny = true; }
        } else if (key.startsWith('jam masuk')) {
          const t = cleanSheetTimeHHmm(val);
          if (t) { out.shiftStart = t; hasAny = true; }
        } else if (key.startsWith('jam pulang')) {
          const t = cleanSheetTimeHHmm(val);
          if (t) { out.shiftEnd = t; hasAny = true; }
        } else if (key.startsWith('toleransi')) {
          const n = parseSheetNum(val);
          if (n !== undefined && n >= 0) { out.lateToleranceMinutes = Math.round(n); hasAny = true; }
        } else if (key.includes('sidik jari')) {
          const s = val.toLowerCase();
          out.requireFingerprint = s === 'ya' || s === 'true' || s === '1' || s === 'aktif';
          hasAny = true;
        } else if (key.includes('peta')) {
          const m = parseSheetMapStyle(val);
          if (m) { out.mapStyle = m; hasAny = true; }
        }
      }
    }
  }

  if (titles.has(ADMIN_TAB)) {
    const rows = await readRange(`'${ADMIN_TAB}'!A2:B500`);
    const adminEmails: string[] = [];
    const adminNotes: Record<string, string> = { ...(out.adminNotes || {}) };
    rows.forEach((r) => {
      const email = (r[0] || '').trim().toLowerCase();
      if (!email || !email.includes('@')) return;
      if (!adminEmails.includes(email)) adminEmails.push(email);
      const note = (r[1] || '').trim();
      if (note) adminNotes[email] = note;
    });
    if (adminEmails.length > 0) {
      out.adminEmails = adminEmails;
      out.adminNotes = adminNotes;
      hasAny = true;
    }
  }

  if (titles.has(SHIFT_TAB)) {
    const rows = await readRange(`'${SHIFT_TAB}'!A2:G200`);
    const shifts: ShiftSchedule[] = [];
    rows.forEach((r, idx) => {
      const name = (r[1] || '').trim();
      const shiftStart = cleanSheetTimeHHmm(r[2]);
      const shiftEnd = cleanSheetTimeHHmm(r[3]);
      if (!name || !shiftStart || !shiftEnd) return;
      const tol = parseSheetNum(r[4]) ?? 15;
      const siteName = (r[5] || '').trim();
      const siteId = (r[6] || '').trim();
      shifts.push({
        id: (r[0] || '').trim() || `shift-${idx + 1}`,
        name,
        shiftStart,
        shiftEnd,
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

  if (titles.has(GEOTAG_TAB)) {
    const rows = await readRange(`'${GEOTAG_TAB}'!A2:E200`);
    const geoTags: GeoTagLocation[] = [];
    rows.forEach((r, idx) => {
      const name = (r[1] || '').trim();
      const latitude = parseSheetNum(r[2]);
      const longitude = parseSheetNum(r[3]);
      if (!name || latitude === undefined || longitude === undefined) return;
      const radiusMeters = parseSheetNum(r[4]) ?? 150;
      geoTags.push({
        id: (r[0] || '').trim() || `geo-${idx + 1}`,
        name,
        latitude,
        longitude,
        radiusMeters: Math.max(20, Math.round(radiusMeters)),
      });
    });
    if (geoTags.length > 0) {
      out.geoTags = geoTags;
      hasAny = true;
    }
  }

  return hasAny ? out : null;
}

export async function saveConfigToSheet(
  accessToken: string,
  spreadsheetId: string,
  config: OfficeSettings
): Promise<void> {
  await Promise.all([
    clearAndPutTabRows(accessToken, spreadsheetId, CONFIG_TAB, CONFIG_HEADERS, [
      ['Nama Kantor', config.officeName || '', 'Nama lokasi kantor pusat'],
      ['Latitude', config.latitude, 'Koordinat lintang kantor pusat'],
      ['Longitude', config.longitude, 'Koordinat bujur kantor pusat'],
      ['Radius (Meter)', config.radiusMeters, 'Batas radius absen / login (meter)'],
      ['Jam Masuk Default', config.shiftStart, 'Format JJ:MM'],
      ['Jam Pulang Default', config.shiftEnd, 'Format JJ:MM'],
      ['Toleransi Terlambat (Menit)', config.lateToleranceMinutes, 'Menit toleransi'],
      ['Wajib Sidik Jari', config.requireFingerprint ? 'Ya' : 'Tidak', 'Isi Ya atau Tidak'],
      ['Tampilan Peta', config.mapStyle || 'dark', 'Isi dark, street, atau satellite'],
    ]),
    clearAndPutTabRows(
      accessToken,
      spreadsheetId,
      ADMIN_TAB,
      ADMIN_HEADERS,
      (config.adminEmails || []).map((em) => {
        const clean = em.trim().toLowerCase();
        return [clean, config.adminNotes?.[clean] || 'Admin'];
      })
    ),
    clearAndPutTabRows(
      accessToken,
      spreadsheetId,
      SHIFT_TAB,
      SHIFT_HEADERS,
      (config.shifts || []).map((s, i) => [
        s.id || `shift-${i + 1}`,
        s.name,
        s.shiftStart,
        s.shiftEnd,
        s.lateToleranceMinutes,
        s.siteName || '',
        s.siteId || '',
      ])
    ),
    clearAndPutTabRows(
      accessToken,
      spreadsheetId,
      GEOTAG_TAB,
      GEOTAG_HEADERS,
      (config.geoTags || []).map((g, i) => [
        g.id || `geo-${i + 1}`,
        g.name,
        g.latitude,
        g.longitude,
        g.radiusMeters,
      ])
    ),
  ]);
}

export const LEAVE_HEADERS = [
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

const LEAVES_TAB = 'Cuti';

function leaveToRow(lv: LeaveRequest): Array<string> {
  return [
    lv.id,
    lv.tanggalPengajuan,
    lv.email.trim().toLowerCase(),
    lv.nama.trim(),
    lv.kategori,
    lv.tanggalMulai,
    lv.tanggalSelesai,
    lv.alasan,
    (lv.penggantiEmail || '').trim().toLowerCase(),
    lv.penggantiNama || '',
    lv.penggantiShift || '',
    lv.status,
    lv.catatanAdmin || '',
    lv.diprosesOleh || '',
  ];
}

export async function fetchLeavesFromSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<LeaveRequest[]> {
  const meta = await fetchSpreadsheetMetadata(accessToken, spreadsheetId);
  if (!meta.sheets.some((s) => s.title === LEAVES_TAB)) return [];
  const range = `'${LEAVES_TAB}'!A2:N`;
  const data = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      range
    )}?majorDimension=ROWS`,
    accessToken
  );
  const rows = data.values || [];
  const result: LeaveRequest[] = [];
  rows.forEach((r, idx) => {
    const id = (r[0] || '').trim();
    const email = (r[2] || '').trim().toLowerCase();
    if (!id && !email) return;
    const rawCat = (r[4] || '').toLowerCase();
    const kategori: LeaveCategory = rawCat.includes('keluarga')
      ? 'Keperluan Keluarga'
      : rawCat.includes('tukar') || rawCat.includes('jaga')
        ? 'Tukar Jaga'
        : 'Sakit';
    const rawStatus = (r[11] || '').toLowerCase();
    const status: LeaveStatus = rawStatus.includes('setuju')
      ? 'Disetujui'
      : rawStatus.includes('tolak')
        ? 'Ditolak'
        : 'Menunggu';
    result.push({
      id: id || `CTI-${idx + 2}`,
      tanggalPengajuan: (r[1] || '').trim(),
      email,
      nama: (r[3] || email.split('@')[0]).trim(),
      kategori,
      tanggalMulai: (r[5] || '').trim(),
      tanggalSelesai: (r[6] || '').trim(),
      alasan: (r[7] || '').trim(),
      penggantiEmail: (r[8] || '').trim().toLowerCase() || undefined,
      penggantiNama: (r[9] || '').trim() || undefined,
      penggantiShift: (r[10] || '').trim() || undefined,
      status,
      catatanAdmin: (r[12] || '').trim() || undefined,
      diprosesOleh: (r[13] || '').trim() || undefined,
      rowNumber: idx + 2,
    });
  });
  return result.sort((a, b) =>
    `${b.tanggalPengajuan} ${b.id}`.localeCompare(`${a.tanggalPengajuan} ${a.id}`)
  );
}

export async function upsertLeaveInSheet(
  accessToken: string,
  spreadsheetId: string,
  lv: LeaveRequest
): Promise<void> {
  await ensureTabExists(accessToken, spreadsheetId, LEAVES_TAB, LEAVE_HEADERS);
  const existing = await fetchLeavesFromSheet(accessToken, spreadsheetId);
  const found = existing.find((item) => item.id === lv.id);
  const values = [leaveToRow(lv)];
  if (found?.rowNumber) {
    const range = `'${LEAVES_TAB}'!A${found.rowNumber}:N${found.rowNumber}`;
    await sheetsFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values }),
      }
    );
  } else {
    const range = `'${LEAVES_TAB}'!A:N`;
    await sheetsFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ values }),
      }
    );
  }
}

export async function deleteLeaveFromSheet(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  const sheetId = await ensureTabExists(accessToken, spreadsheetId, LEAVES_TAB, LEAVE_HEADERS);
  const existing = await fetchLeavesFromSheet(accessToken, spreadsheetId);
  const found = existing.find((item) => item.id === id);
  if (!found?.rowNumber) return;
  await deleteAttendanceRow(accessToken, spreadsheetId, sheetId, found.rowNumber);
}

export const PAYROLL_HEADERS = [
  'ID',
  'Periode',
  'Tanggal Terbit',
  'Email',
  'Nama',
  'NIK',
  'Jabatan',
  'Site / Lokasi',
  'Gaji Pokok',
  'Tunjangan Jabatan',
  'Transport & Makan',
  'Lembur',
  'Bonus / Insentif',
  'Potongan BPJS',
  'Potongan Terlambat',
  'Potongan Lain',
  'Total Pendapatan',
  'Total Potongan',
  'Gaji Bersih',
  'Status',
  'Catatan',
  'Dibuat Oleh',
  'Potongan BPJS Kesehatan',
  'Potongan BPJS Ketenagakerjaan',
  'Potongan Tambahan',
];

const PAYROLL_TAB = 'SlipGaji';

function parseSheetCustomDeductions(raw?: string): PayrollDeductionItem[] {
  const str = String(raw ?? '').trim();
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item, idx) => {
            if (!item || typeof item !== 'object') return null;
            const obj = item as Record<string, unknown>;
            const label = String(obj.label ?? '').trim();
            const amount = Number(obj.amount ?? 0);
            if (!label || !Number.isFinite(amount) || amount <= 0) return null;
            return { id: String(obj.id ?? `pot-${idx + 1}`), label, amount };
          })
          .filter((x): x is PayrollDeductionItem => x !== null);
      }
    } catch {
      return [];
    }
  }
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

function payrollToRow(p: PayrollSlip): Array<string | number> {
  return [
    p.id,
    p.periode,
    p.tanggalTerbit,
    p.email.trim().toLowerCase(),
    p.nama.trim(),
    p.nik || '',
    p.jabatan || '',
    p.site || '',
    p.gajiPokok,
    p.tunjanganJabatan,
    p.tunjanganTransportMakan,
    p.lembur,
    p.bonusInsentif,
    p.potonganBpjs,
    p.potonganTerlambat,
    p.potonganLain,
    p.totalPendapatan,
    p.totalPotongan,
    p.gajiBersih,
    p.status,
    p.catatan || '',
    p.dibuatOleh || '',
    p.potonganBpjsKesehatan ?? 0,
    p.potonganBpjsKetenagakerjaan ?? 0,
    Array.isArray(p.potonganTambahan) && p.potonganTambahan.length > 0
      ? JSON.stringify(p.potonganTambahan)
      : '',
  ];
}

export async function fetchPayrollsFromSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<PayrollSlip[]> {
  const meta = await fetchSpreadsheetMetadata(accessToken, spreadsheetId);
  if (!meta.sheets.some((s) => s.title === PAYROLL_TAB)) return [];
  const range = `'${PAYROLL_TAB}'!A2:Y`;
  const data = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      range
    )}?majorDimension=ROWS`,
    accessToken
  );
  const rows = data.values || [];
  const num = (raw?: string): number => {
    const n = Number(String(raw ?? '').replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  const result: PayrollSlip[] = [];
  rows.forEach((r, idx) => {
    const id = (r[0] || '').trim();
    const email = (r[3] || '').trim().toLowerCase();
    if (!id && !email) return;
    const gajiPokok = num(r[8]);
    const tunjanganJabatan = num(r[9]);
    const tunjanganTransportMakan = num(r[10]);
    const lembur = num(r[11]);
    const bonusInsentif = num(r[12]);
    const potonganBpjsLegacy = num(r[13]);
    const potonganTerlambat = num(r[14]);
    const potonganLain = num(r[15]);
    const hasSplit = (r[22] !== undefined && r[22].trim() !== '') || (r[23] !== undefined && r[23].trim() !== '');
    const potonganBpjsKesehatan = hasSplit ? num(r[22]) : potonganBpjsLegacy;
    const potonganBpjsKetenagakerjaan = hasSplit ? num(r[23]) : 0;
    const potonganBpjs = hasSplit ? potonganBpjsKesehatan + potonganBpjsKetenagakerjaan : potonganBpjsLegacy;
    const potonganTambahan = parseSheetCustomDeductions(r[24]);
    const tambahanSum = potonganTambahan.reduce((acc, i) => acc + i.amount, 0);
    const totalPendapatan = num(r[16]) || (gajiPokok + tunjanganJabatan + tunjanganTransportMakan + lembur + bonusInsentif);
    const totalPotongan = num(r[17]) || (potonganBpjs + potonganTerlambat + potonganLain + tambahanSum);
    const status: PayrollStatus =
      (r[19] || '').trim().toLowerCase() === 'terkirim' ? 'Terkirim' : 'Draft';
    result.push({
      id: id || `SLIP-${idx + 2}`,
      periode: (r[1] || '').trim(),
      tanggalTerbit: (r[2] || '').trim(),
      email,
      nama: (r[4] || email.split('@')[0]).trim(),
      nik: (r[5] || '').trim() || undefined,
      jabatan: (r[6] || '').trim() || undefined,
      site: (r[7] || '').trim() || undefined,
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
      gajiBersih: num(r[18]) || (totalPendapatan - totalPotongan),
      status,
      catatan: (r[20] || '').trim() || undefined,
      dibuatOleh: (r[21] || '').trim() || undefined,
      rowNumber: idx + 2,
    });
  });
  return result.sort((a, b) =>
    `${b.periode} ${b.tanggalTerbit} ${b.nama}`.localeCompare(`${a.periode} ${a.tanggalTerbit} ${a.nama}`)
  );
}

export async function upsertPayrollInSheet(
  accessToken: string,
  spreadsheetId: string,
  slip: PayrollSlip
): Promise<void> {
  await ensureTabExists(accessToken, spreadsheetId, PAYROLL_TAB, PAYROLL_HEADERS);
  const existing = await fetchPayrollsFromSheet(accessToken, spreadsheetId);
  const found = existing.find((item) => item.id === slip.id);
  const values = [payrollToRow(slip)];
  if (found?.rowNumber) {
    const range = `'${PAYROLL_TAB}'!A${found.rowNumber}:Y${found.rowNumber}`;
    await sheetsFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values }),
      }
    );
  } else {
    const range = `'${PAYROLL_TAB}'!A:Y`;
    await sheetsFetch(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ values }),
      }
    );
  }
}

export async function deletePayrollFromSheet(
  accessToken: string,
  spreadsheetId: string,
  id: string
): Promise<void> {
  const sheetId = await ensureTabExists(accessToken, spreadsheetId, PAYROLL_TAB, PAYROLL_HEADERS);
  const existing = await fetchPayrollsFromSheet(accessToken, spreadsheetId);
  const found = existing.find((item) => item.id === id);
  if (!found?.rowNumber) return;
  await deleteAttendanceRow(accessToken, spreadsheetId, sheetId, found.rowNumber);
}
