import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Crosshair,
  ExternalLink,
  MapPin,
  Building2,
  Loader2,
  AlertCircle,
  SlidersHorizontal,
  Save,
  X,
  Layers,
} from 'lucide-react';
import type {
  AttendanceRecord,
  GeoTagLocation,
  MapStyle,
  OfficeSettings,
} from '../types/attendance';
import {
  formatDistance,
  formatShortDate,
  getAllGeoTags,
  getLocalDateString,
} from '../utils/format';
import { createBaseTileLayer, MAP_STYLE_ORDER, TILE_LAYERS } from '../utils/mapTiles';

interface MapViewProps {
  records: AttendanceRecord[];
  officeSettings: OfficeSettings;
  focusedRecordId: string | null;
  focusedGeoTag?: GeoTagLocation | null;
  onClearFocus: () => void;
  onSaveOfficeSettings: (next: OfficeSettings) => void;
  isAdmin?: boolean;
}

type MapFilter = 'all' | 'today' | 'IN' | 'OUT';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createPinIcon(color: string, label: string, draggableRing = false): L.DivIcon {
  return L.divIcon({
    className: 'sikabima-map-pin',
    html: `<div style="
      width: ${draggableRing ? 36 : 30}px;
      height: ${draggableRing ? 36 : 30}px;
      border-radius: 9999px;
      background: ${color};
      border: ${draggableRing ? '3px dashed #090805' : '2px solid #090805'};
      box-shadow: 0 0 0 ${draggableRing ? '4px' : '2px'} ${color}77, 0 6px 18px rgba(0,0,0,0.65);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: Plus Jakarta Sans, sans-serif;
      font-weight: 800;
      font-size: 9px;
      color: #090805;
      letter-spacing: 0.02em;
    ">${label}</div>`,
    iconSize: draggableRing ? [36, 36] : [30, 30],
    iconAnchor: draggableRing ? [18, 18] : [15, 15],
    popupAnchor: [0, -18],
  });
}

export function MapView({
  records,
  officeSettings,
  focusedRecordId,
  focusedGeoTag = null,
  onClearFocus,
  onSaveOfficeSettings,
  isAdmin = true,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.LayerGroup | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerMapRef = useRef<Map<string, L.Marker>>(new Map());

  const [filter, setFilter] = useState<MapFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(focusedRecordId);
  const [locating, setLocating] = useState(false);
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [locError, setLocError] = useState<string | null>(null);
  const [tileNotice, setTileNotice] = useState<string | null>(null);
  const [viewStyle, setViewStyle] = useState<MapStyle>(officeSettings.mapStyle || 'street');
  const userChoseStyleRef = useRef(false);

  // Admin map layout editor state
  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [draftName, setDraftName] = useState(officeSettings.officeName);
  const [draftLat, setDraftLat] = useState(officeSettings.latitude);
  const [draftLng, setDraftLng] = useState(officeSettings.longitude);
  const [draftRadius, setDraftRadius] = useState(officeSettings.radiusMeters);
  const [draftStyle, setDraftStyle] = useState<MapStyle>(officeSettings.mapStyle || 'street');

  useEffect(() => {
    if (!isEditingLayout) {
      setDraftName(officeSettings.officeName);
      setDraftLat(officeSettings.latitude);
      setDraftLng(officeSettings.longitude);
      setDraftRadius(officeSettings.radiusMeters);
      const nextStyle = officeSettings.mapStyle || 'street';
      setDraftStyle(nextStyle);
      if (!userChoseStyleRef.current) {
        setViewStyle(nextStyle);
      }
    }
  }, [officeSettings, isEditingLayout]);

  const activeStyle: MapStyle = isEditingLayout ? draftStyle : viewStyle;
  const activeLat = isEditingLayout ? draftLat : officeSettings.latitude;
  const activeLng = isEditingLayout ? draftLng : officeSettings.longitude;
  const activeRadius = isEditingLayout ? draftRadius : officeSettings.radiusMeters;
  const activeName = isEditingLayout ? draftName : officeSettings.officeName;

  const today = getLocalDateString();

  const mappedRecords = useMemo(() => {
    return records.filter((r) => {
      if (r.latitude === null || r.longitude === null) return false;
      if (filter === 'today' && r.tanggal !== today) return false;
      if (filter === 'IN' && r.tipe !== 'IN') return false;
      if (filter === 'OUT' && r.tipe !== 'OUT') return false;
      return true;
    });
  }, [records, filter, today]);

  const selectedRecord = useMemo(
    () => mappedRecords.find((r) => r.id === selectedId) || null,
    [mappedRecords, selectedId]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [officeSettings.latitude, officeSettings.longitude],
      zoom: 16,
      zoomControl: true,
    });

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(container);

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 180);

    return () => {
      window.clearTimeout(resizeTimer);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      layerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update tile layer when map style changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }

    setTileNotice(null);
    const layer = createBaseTileLayer(activeStyle, (failedStyle) => {
      setTileNotice(
        `Tampilan ${TILE_LAYERS[failedStyle].label} dialihkan ke Jalan karena server peta tidak merespon di jaringan Anda.`
      );
    });
    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [activeStyle]);

  // Allow Admin to click on map to reposition workplace in edit mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (!isAdmin || !isEditingLayout) return;
      setDraftLat(Number(e.latlng.lat.toFixed(6)));
      setDraftLng(Number(e.latlng.lng.toFixed(6)));
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [isAdmin, isEditingLayout]);

  // Re-render office circle + markers
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markerMapRef.current.clear();

    // Office geofence circle
    L.circle([activeLat, activeLng], {
      radius: activeRadius,
      color: isEditingLayout ? '#facc15' : '#f0b418',
      weight: isEditingLayout ? 2.5 : 2,
      dashArray: isEditingLayout ? '6 6' : undefined,
      opacity: 0.85,
      fillColor: '#f0b418',
      fillOpacity: isEditingLayout ? 0.16 : 0.11,
    }).addTo(group);

    // Office center pin (draggable when Admin is editing layout)
    const officeMarker = L.marker([activeLat, activeLng], {
      icon: createPinIcon('#facc15', 'HQ', isEditingLayout && isAdmin),
      draggable: isEditingLayout && isAdmin,
    }).addTo(group);

    if (isEditingLayout && isAdmin) {
      officeMarker.on('dragend', () => {
        const ll = officeMarker.getLatLng();
        setDraftLat(Number(ll.lat.toFixed(6)));
        setDraftLng(Number(ll.lng.toFixed(6)));
      });
    }

    officeMarker.bindPopup(`
      <div style="min-width:190px;font-size:12px;line-height:1.45;">
        <div style="font-weight:700;color:#facc15;margin-bottom:2px;">
          ${isEditingLayout ? 'Geser Pin / Klik Peta untuk Ubah' : 'Lokasi Tempat Kerja Utama'}
        </div>
        <div style="font-weight:600;color:#f5f3ee;">${escapeHtml(activeName)}</div>
        <div style="color:#a39e93;margin-top:4px;font-family:JetBrains Mono,monospace;font-size:11px;">
          ${activeLat.toFixed(6)}, ${activeLng.toFixed(6)}
        </div>
        <div style="color:#c9c3b6;margin-top:2px;">Radius geofence: ${activeRadius} m</div>
      </div>
    `);

    // Additional Geo Tag locations (beyond index 0 primary office)
    const allTags = getAllGeoTags(officeSettings);
    allTags.slice(1).forEach((tag) => {
      L.circle([tag.latitude, tag.longitude], {
        radius: tag.radiusMeters,
        color: '#fbbf24',
        weight: 1.5,
        dashArray: '4 4',
        opacity: 0.75,
        fillColor: '#fbbf24',
        fillOpacity: 0.08,
      }).addTo(group);

      const tagMarker = L.marker([tag.latitude, tag.longitude], {
        icon: createPinIcon('#d97706', 'POS'),
      }).addTo(group);
      tagMarker.bindPopup(`
        <div style="min-width:180px;font-size:12px;line-height:1.45;">
          <div style="font-weight:700;color:#fbbf24;">Geo Tag / Pos Kerja</div>
          <div style="font-weight:600;color:#f5f3ee;">${escapeHtml(tag.name)}</div>
          <div style="color:#a39e93;margin-top:4px;font-family:JetBrains Mono,monospace;font-size:11px;">
            ${tag.latitude.toFixed(6)}, ${tag.longitude.toFixed(6)}
          </div>
          <div style="color:#c9c3b6;margin-top:2px;">Radius geofence: ${tag.radiusMeters} m</div>
        </div>
      `);
    });

    // Live user GPS pin
    if (userPos) {
      const meMarker = L.marker([userPos.lat, userPos.lng], {
        icon: createPinIcon('#38bdf8', 'ME'),
      }).addTo(group);
      meMarker.bindPopup(`
        <div style="font-size:12px;line-height:1.45;">
          <div style="font-weight:700;color:#38bdf8;">Posisi GPS Anda Saat Ini</div>
          <div style="color:#c9c3b6;font-family:JetBrains Mono,monospace;font-size:11px;margin-top:2px;">
            ${userPos.lat.toFixed(6)}, ${userPos.lng.toFixed(6)}
          </div>
        </div>
      `);
    }

    // Attendance pins
    mappedRecords.forEach((rec) => {
      if (rec.latitude === null || rec.longitude === null) return;
      const color = rec.tipe === 'IN' ? '#22c55e' : '#f59e0b';
      const marker = L.marker([rec.latitude, rec.longitude], {
        icon: createPinIcon(color, rec.tipe),
      }).addTo(group);

      const popupHtml = `
        <div style="min-width:210px;font-size:12px;line-height:1.5;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong style="color:${color};">${escapeHtml(rec.tipe)} · ${escapeHtml(rec.status)}</strong>
            <span style="font-family:JetBrains Mono,monospace;color:#facc15;font-size:11px;">${escapeHtml(rec.waktu)}</span>
          </div>
          <div style="font-weight:700;color:#f5f3ee;margin-top:4px;">${escapeHtml(rec.nama)}</div>
          <div style="color:#a39e93;font-size:11px;">${escapeHtml(rec.email)}</div>
          <div style="color:#c9c3b6;margin-top:4px;">${escapeHtml(formatShortDate(rec.tanggal))} · ${escapeHtml(rec.metodeVerifikasi)}</div>
          <div style="color:#a39e93;font-size:11px;margin-top:2px;">Jarak kantor: ${escapeHtml(formatDistance(rec.jarakKantor))}</div>
          ${rec.catatan ? `<div style="color:#e5e1d8;margin-top:4px;font-style:italic;">"${escapeHtml(rec.catatan)}"</div>` : ''}
          <a href="https://www.google.com/maps?q=${rec.latitude},${rec.longitude}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;color:#facc15;font-weight:600;text-decoration:underline;font-size:11px;">
            Buka di Google Maps
          </a>
        </div>
      `;

      marker.bindPopup(popupHtml);
      marker.on('click', () => setSelectedId(rec.id));
      markerMapRef.current.set(rec.id, marker);
    });
  }, [
    mappedRecords,
    activeLat,
    activeLng,
    activeRadius,
    activeName,
    userPos,
    isEditingLayout,
    isAdmin,
    officeSettings,
  ]);

  // Handle jump from RekapView
  useEffect(() => {
    if (!focusedRecordId || !mapRef.current) return;
    const rec = records.find((r) => r.id === focusedRecordId);
    if (rec && rec.latitude !== null && rec.longitude !== null) {
      setFilter('all');
      setSelectedId(rec.id);
      mapRef.current.flyTo([rec.latitude, rec.longitude], 17, { duration: 0.7 });
      window.setTimeout(() => {
        markerMapRef.current.get(rec.id)?.openPopup();
      }, 300);
    }
    onClearFocus();
  }, [focusedRecordId, records, onClearFocus]);

  // Handle jump from EmployeesView Geo Tag tab
  useEffect(() => {
    if (!focusedGeoTag || !mapRef.current) return;
    mapRef.current.flyTo([focusedGeoTag.latitude, focusedGeoTag.longitude], 17, { duration: 0.7 });
    onClearFocus();
  }, [focusedGeoTag, onClearFocus]);

  const handleSelectFromList = (rec: AttendanceRecord) => {
    if (!mapRef.current || rec.latitude === null || rec.longitude === null) return;
    setSelectedId(rec.id);
    mapRef.current.flyTo([rec.latitude, rec.longitude], 17, { duration: 0.65 });
    markerMapRef.current.get(rec.id)?.openPopup();
  };

  const handleFocusOffice = () => {
    mapRef.current?.flyTo([activeLat, activeLng], 16, { duration: 0.6 });
  };

  const handleLocateMe = (updateDraft = false) => {
    if (!navigator.geolocation) {
      setLocError('Browser tidak mendukung GPS geolocation.');
      return;
    }
    setLocError(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setUserPos({ lat, lng });
        setLocating(false);
        if (updateDraft) {
          setDraftLat(lat);
          setDraftLng(lng);
        }
        mapRef.current?.flyTo([lat, lng], 17, { duration: 0.6 });
      },
      () => {
        setLocating(false);
        setLocError('Tidak dapat mengambil lokasi GPS perangkat saat ini.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveLayout = () => {
    const cleanRadius = Math.max(50, Math.min(5000, Number(draftRadius) || 150));
    const cleanName = draftName.trim() || officeSettings.officeName;
    const currentTags = getAllGeoTags(officeSettings);
    const updatedPrimary: GeoTagLocation = {
      id: currentTags[0]?.id || 'hq-utama',
      name: cleanName,
      latitude: draftLat,
      longitude: draftLng,
      radiusMeters: cleanRadius,
    };
    const nextGeoTags = [updatedPrimary, ...currentTags.slice(1)];
    onSaveOfficeSettings({
      ...officeSettings,
      officeName: cleanName,
      latitude: draftLat,
      longitude: draftLng,
      radiusMeters: cleanRadius,
      mapStyle: draftStyle,
      geoTags: nextGeoTags,
    });
    setIsEditingLayout(false);
    mapRef.current?.flyTo([draftLat, draftLng], 17, { duration: 0.5 });
  };

  const handleCancelLayout = () => {
    setDraftName(officeSettings.officeName);
    setDraftLat(officeSettings.latitude);
    setDraftLng(officeSettings.longitude);
    setDraftRadius(officeSettings.radiusMeters);
    setDraftStyle(officeSettings.mapStyle || 'street');
    setIsEditingLayout(false);
  };

  return (
    <div className="space-y-4">
      {/* Controls bar */}
      <section className="sikabima-card p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#f5f3ee]">
            {isAdmin ? 'Peta & Tata Letak Lokasi Kerja' : 'Peta Lokasi Saya'}
          </h2>
          <p className="text-xs text-[#a39e93]">
            {activeName} · Radius batas {activeRadius} m ·{' '}
            <span className="tabular-nums text-gold-300">
              {mappedRecords.length} titik GPS tampil
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-gold-500/20 bg-obsidian-950 p-1">
            {(
              [
                ['all', 'Semua'],
                ['today', 'Hari Ini'],
                ['IN', 'Masuk'],
                ['OUT', 'Keluar'],
              ] as Array<[MapFilter, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilter(val)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === val
                    ? 'sikabima-gold-button'
                    : 'text-[#a39e93] hover:text-[#f5f3ee]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleFocusOffice}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-gold-300 transition-colors hover:border-gold-400 whitespace-nowrap"
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Kantor</span>
          </button>

          <button
            type="button"
            onClick={() => handleLocateMe(false)}
            disabled={locating}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-[#f5f3ee] transition-colors hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
          >
            {locating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-gold-400" />
            ) : (
              <Crosshair className="h-3.5 w-3.5 text-gold-400" />
            )}
            <span>Lokasi Saya</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => (isEditingLayout ? handleCancelLayout() : setIsEditingLayout(true))}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                isEditingLayout
                  ? 'border border-red-500/40 bg-red-500/10 text-red-200 hover:bg-red-500/20'
                  : 'sikabima-gold-button'
              }`}
            >
              {isEditingLayout ? (
                <>
                  <X className="h-3.5 w-3.5" />
                  <span>Batal Atur</span>
                </>
              ) : (
                <>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Atur Lokasi & Tata Letak</span>
                </>
              )}
            </button>
          )}
        </div>
      </section>

      {/* Admin interactive map layout editor bar */}
      {isAdmin && isEditingLayout && (
        <section className="sikabima-card border-gold-400/50 bg-[#141108] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-gold-300">
                Mode Edit Tata Letak & Lokasi Tempat Kerja
              </h3>
              <p className="text-xs text-[#c9c3b6]">
                Klik titik mana saja di peta atau <strong>geser pin emas HQ</strong> untuk memindahkan pusat lokasi kerja.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleLocateMe(true)}
                disabled={locating}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-900 px-3 py-1.5 text-xs font-semibold text-gold-300 hover:border-gold-400 whitespace-nowrap"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>Pakai GPS Saya</span>
              </button>
              <button
                type="button"
                onClick={handleSaveLayout}
                className="sikabima-gold-button inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Simpan Tata Letak</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">
                Nama Tempat Kerja
              </label>
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-gold-500/30 bg-obsidian-950 px-3 py-2 text-xs text-[#f5f3ee] focus:border-gold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#c9c3b6]">
                Koordinat (Lat, Lng)
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.000001"
                  value={draftLat}
                  onChange={(e) => setDraftLat(parseFloat(e.target.value) || 0)}
                  className="w-full rounded-lg border border-gold-500/30 bg-obsidian-950 px-2.5 py-2 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                />
                <input
                  type="number"
                  step="0.000001"
                  value={draftLng}
                  onChange={(e) => setDraftLng(parseFloat(e.target.value) || 0)}
                  className="w-full rounded-lg border border-gold-500/30 bg-obsidian-950 px-2.5 py-2 font-mono text-xs text-[#f5f3ee] tabular-nums focus:border-gold-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-[#c9c3b6]">Radius Karyawan</label>
                <span className="font-mono font-bold text-gold-300 tabular-nums">
                  {draftRadius} m
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={1000}
                step={10}
                value={draftRadius}
                onChange={(e) => setDraftRadius(Number(e.target.value))}
                className="mt-2 w-full accent-[#f0b418]"
              />
              <div className="mt-1 flex items-center gap-1.5">
                {[100, 150, 200, 300].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setDraftRadius(r)}
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                      draftRadius === r
                        ? 'bg-gold-500 text-[#090805]'
                        : 'bg-obsidian-900 text-[#a39e93] hover:text-[#f5f3ee]'
                    }`}
                  >
                    {r}m
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#c9c3b6]">
                <Layers className="h-3.5 w-3.5 text-gold-400" />
                <span>Tampilan Peta</span>
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg border border-gold-500/25 bg-obsidian-950 p-1">
                {MAP_STYLE_ORDER.map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setDraftStyle(style)}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      draftStyle === style
                        ? 'sikabima-gold-button'
                        : 'text-[#a39e93] hover:text-[#f5f3ee]'
                    }`}
                  >
                    {TILE_LAYERS[style].label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {(locError || tileNotice) && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{locError || tileNotice}</span>
        </div>
      )}

      {/* Map + Pin list split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="sikabima-card lg:col-span-8 overflow-hidden flex flex-col">
          {/* Quick layer switcher usable anytime by both Admin & Karyawan */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-500/15 bg-obsidian-950 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs text-[#c9c3b6]">
              <Layers className="h-3.5 w-3.5 text-gold-400" />
              <span className="font-semibold text-[#f5f3ee]">Lapisan Peta</span>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-gold-500/20 bg-obsidian-900 p-0.5">
              {MAP_STYLE_ORDER.map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => {
                    userChoseStyleRef.current = true;
                    if (isEditingLayout) {
                      setDraftStyle(style);
                    } else {
                      setViewStyle(style);
                      if (isAdmin && officeSettings.mapStyle !== style) {
                        onSaveOfficeSettings({ ...officeSettings, mapStyle: style });
                      }
                    }
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    activeStyle === style
                      ? 'bg-gold-500 text-[#090805]'
                      : 'text-[#a39e93] hover:text-[#f5f3ee]'
                  }`}
                >
                  {TILE_LAYERS[style].label}
                </button>
              ))}
            </div>
          </div>
          <div
            ref={containerRef}
            className={`h-[440px] lg:h-[560px] w-full z-0 bg-[#15130f] ${
              isEditingLayout ? 'cursor-crosshair' : ''
            }`}
            aria-label="Peta interaktif titik absensi karyawan"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gold-500/15 bg-obsidian-950 px-4 py-2.5 text-xs text-[#a39e93]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#facc15]" />
                Kantor (HQ)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#22c55e]" />
                Masuk (IN)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#f59e0b]" />
                Keluar (OUT)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#38bdf8]" />
                GPS Anda
              </span>
            </div>

            {selectedRecord &&
              selectedRecord.latitude !== null &&
              selectedRecord.longitude !== null && (
                <a
                  href={`https://www.google.com/maps?q=${selectedRecord.latitude},${selectedRecord.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-gold-300 hover:text-gold-200 whitespace-nowrap"
                >
                  <span>Buka di Google Maps</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
          </div>
        </div>

        <aside className="sikabima-card lg:col-span-4 flex flex-col max-h-[600px]">
          <div className="flex items-center justify-between border-b border-gold-500/15 p-4">
            <h3 className="text-sm font-bold text-[#f5f3ee]">
              {isAdmin ? 'Daftar Titik GPS' : 'Riwayat GPS Saya'}
            </h3>
            <span className="text-xs font-mono text-gold-300 tabular-nums">
              {TILE_LAYERS[activeStyle].label}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-gold-500/12">
            {mappedRecords.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-8 text-center">
                <MapPin className="h-7 w-7 text-gold-500/70" />
                <p className="mt-3 text-sm font-semibold text-[#f5f3ee]">
                  Belum ada titik lokasi
                </p>
                <p className="mt-1 text-xs text-[#a39e93]">
                  Absensi yang menyimpan koordinat GPS akan otomatis tampil sebagai pin pada peta.
                </p>
              </div>
            ) : (
              mappedRecords.map((rec) => {
                const active = rec.id === selectedId;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => handleSelectFromList(rec)}
                    className={`w-full p-3.5 text-left transition-colors ${
                      active
                        ? 'bg-gold-500/12 border-gold-500/30'
                        : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-[#f5f3ee]">
                        {rec.nama}
                      </span>
                      <span
                        className={`font-mono text-xs font-bold shrink-0 ${
                          rec.tipe === 'IN' ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {rec.tipe} {rec.waktu.slice(0, 5)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#a39e93]">
                      {formatShortDate(rec.tanggal)} · {rec.status}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[#9c9689] tabular-nums">
                      {rec.latitude?.toFixed(5)}, {rec.longitude?.toFixed(5)} ·{' '}
                      {formatDistance(rec.jarakKantor)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>
      </section>
    </div>
  );
}
