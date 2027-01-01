import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Building2,
  Plus,
  Search,
  MapPin,
  Crosshair,
  Save,
  Trash2,
  Users,
  Navigation,
  Loader2,
  CheckCircle2,
  Layers,
  Star,
  X,
} from 'lucide-react';
import type {
  EmployeeProfile,
  GeoTagLocation,
  MapStyle,
  OfficeSettings,
} from '../types/attendance';
import { formatDistance, getAllGeoTags } from '../utils/format';
import { createBaseTileLayer, MAP_STYLE_ORDER, TILE_LAYERS } from '../utils/mapTiles';

interface SitesViewProps {
  officeSettings: OfficeSettings;
  employees: EmployeeProfile[];
  onSaveOfficeSettings: (next: OfficeSettings) => void;
  onFocusGeoTagOnMap: (tag: GeoTagLocation) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const RADIUS_PRESETS = [100, 150, 200, 300, 500];

function createSitePin(active: boolean, isHq: boolean): L.DivIcon {
  const color = active ? '#facc15' : isHq ? '#f0b418' : '#38bdf8';
  const size = active ? 22 : 16;
  return L.divIcon({
    className: 'sikabima-site-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:3px solid #090805;box-shadow:0 0 0 3px ${active ? 'rgba(250,204,21,0.45)' : 'rgba(56,189,248,0.28)'};"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export function SitesView({
  officeSettings,
  employees,
  onSaveOfficeSettings,
  onFocusGeoTagOnMap,
  onNotify,
}: SitesViewProps) {
  const allSites = useMemo(() => getAllGeoTags(officeSettings), [officeSettings]);

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(() => allSites[0]?.id || 'hq-utama');
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [mapStyle, setMapStyle] = useState<MapStyle>(officeSettings.mapStyle || 'street');
  const [locating, setLocating] = useState(false);

  const [draft, setDraft] = useState<{
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    setAsHq: boolean;
  }>(() => {
    const first = allSites[0] || {
      id: 'hq-utama',
      name: officeSettings.officeName,
      latitude: officeSettings.latitude,
      longitude: officeSettings.longitude,
      radiusMeters: officeSettings.radiusMeters,
    };
    return {
      ...first,
      setAsHq:
        first.name.trim().toLowerCase() === officeSettings.officeName.trim().toLowerCase(),
    };
  });

  // String inputs so admins can freely type '-', '.', ',' or clear the field
  const [latInput, setLatInput] = useState(() => String(draft.latitude));
  const [lngInput, setLngInput] = useState(() => String(draft.longitude));
  const [radiusInput, setRadiusInput] = useState(() => String(draft.radiusMeters));

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.LayerGroup | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const draftMarkerRef = useRef<L.Marker | null>(null);
  const draftCircleRef = useRef<L.Circle | null>(null);
  const formCardRef = useRef<HTMLFormElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const parseCoord = (raw: string): number | null => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };

  const applyDraftCoords = (lat: number, lng: number) => {
    const fixedLat = Number(lat.toFixed(6));
    const fixedLng = Number(lng.toFixed(6));
    setDraft((prev) => ({
      ...prev,
      latitude: fixedLat,
      longitude: fixedLng,
    }));
    setLatInput(String(fixedLat));
    setLngInput(String(fixedLng));
  };

  const applyDraftRadius = (meters: number) => {
    const clamped = Math.max(20, Math.min(2000, Math.round(meters)));
    setDraft((prev) => ({ ...prev, radiusMeters: clamped }));
    setRadiusInput(String(clamped));
  };

  // Sync draft when switching selected site
  const handleSelectSite = (site: GeoTagLocation) => {
    setIsCreatingNew(false);
    setSelectedId(site.id);
    setDraft({
      id: site.id,
      name: site.name,
      latitude: site.latitude,
      longitude: site.longitude,
      radiusMeters: site.radiusMeters,
      setAsHq: site.name.trim().toLowerCase() === officeSettings.officeName.trim().toLowerCase(),
    });
    setLatInput(String(site.latitude));
    setLngInput(String(site.longitude));
    setRadiusInput(String(site.radiusMeters));
    if (mapRef.current) {
      mapRef.current.flyTo([site.latitude, site.longitude], Math.max(mapRef.current.getZoom(), 16), {
        duration: 0.5,
      });
    }
  };

  const handleStartNewSite = () => {
    const newId = `site-${Date.now().toString(36)}`;
    const nextLat = Number((officeSettings.latitude + 0.002).toFixed(6));
    const nextLng = Number((officeSettings.longitude + 0.002).toFixed(6));
    setIsCreatingNew(true);
    setSelectedId(newId);
    setDraft({
      id: newId,
      name: '',
      latitude: nextLat,
      longitude: nextLng,
      radiusMeters: 150,
      setAsHq: false,
    });
    setLatInput(String(nextLat));
    setLngInput(String(nextLng));
    setRadiusInput('150');
    if (mapRef.current) {
      mapRef.current.flyTo([nextLat, nextLng], Math.max(mapRef.current.getZoom(), 16), {
        duration: 0.4,
      });
    }
    window.setTimeout(() => {
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      nameInputRef.current?.focus({ preventScroll: true });
    }, 80);
  };

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allSites;
    return allSites.filter((s) => s.name.toLowerCase().includes(q));
  }, [allSites, search]);

  const employeeCountBySite = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const emp of employees) {
      const key = (emp.geoTagName || '').trim().toLowerCase();
      if (!key) continue;
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [employees]);

  const mappedEmployeeTotal = useMemo(
    () => employees.filter((e) => (e.geoTagName || '').trim() !== '').length,
    [employees]
  );

  const avgRadius = useMemo(() => {
    if (allSites.length === 0) return 150;
    return Math.round(allSites.reduce((acc, s) => acc + s.radiusMeters, 0) / allSites.length);
  }, [allSites]);

  // Initialize Leaflet map once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;
    const map = L.map(container, {
      center: [draft.latitude, draft.longitude],
      zoom: 16,
      zoomControl: true,
    });

    tileRef.current = createBaseTileLayer(mapStyle, (failedStyle) => {
      onNotify(
        'info',
        `Tampilan ${TILE_LAYERS[failedStyle].label} dialihkan ke Jalan`,
        'Server peta satelit sedang lambat/diblokir jaringan Anda.'
      );
    }).addTo(map);

    layersRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      applyDraftCoords(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(container);

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);
    return () => {
      window.clearTimeout(resizeTimer);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      layersRef.current = null;
      draftMarkerRef.current = null;
      draftCircleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch tile layer safely (skips first mount since initial effect already added it)
  const isFirstStyleRenderRef = useRef(true);
  useEffect(() => {
    if (isFirstStyleRenderRef.current) {
      isFirstStyleRenderRef.current = false;
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
      tileRef.current = null;
    }
    tileRef.current = createBaseTileLayer(mapStyle, (failedStyle) => {
      onNotify(
        'info',
        `Tampilan ${TILE_LAYERS[failedStyle].label} dialihkan ke Jalan`,
        'Server peta tidak merespon di jaringan Anda.'
      );
    }).addTo(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapStyle]);

  // Render non-selected existing sites
  useEffect(() => {
    const group = layersRef.current;
    if (!group) return;
    group.clearLayers();
    for (const site of allSites) {
      if (!isCreatingNew && site.id === selectedId) continue;
      const isHq = site.name.trim().toLowerCase() === officeSettings.officeName.trim().toLowerCase();
      L.circle([site.latitude, site.longitude], {
        radius: site.radiusMeters,
        color: isHq ? '#f0b418' : '#38bdf8',
        fillColor: isHq ? '#f0b418' : '#38bdf8',
        fillOpacity: 0.1,
        weight: 1.5,
      }).addTo(group);

      const m = L.marker([site.latitude, site.longitude], {
        icon: createSitePin(false, isHq),
      }).addTo(group);
      m.bindTooltip(`${site.name} (${site.radiusMeters} m)`, { direction: 'top', offset: [0, -8] });
      m.on('click', () => handleSelectSite(site));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allSites, selectedId, isCreatingNew, officeSettings.officeName]);

  // Render draggable active draft marker + radius circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const lat = Number.isFinite(draft.latitude) ? draft.latitude : officeSettings.latitude;
    const lng = Number.isFinite(draft.longitude) ? draft.longitude : officeSettings.longitude;
    const rad = Math.max(20, draft.radiusMeters || 150);

    if (!draftCircleRef.current) {
      draftCircleRef.current = L.circle([lat, lng], {
        radius: rad,
        color: '#facc15',
        fillColor: '#facc15',
        fillOpacity: 0.18,
        weight: 2.5,
        dashArray: '6 4',
      }).addTo(map);
    } else {
      draftCircleRef.current.setLatLng([lat, lng]);
      draftCircleRef.current.setRadius(rad);
    }

    if (!draftMarkerRef.current) {
      const marker = L.marker([lat, lng], {
        icon: createSitePin(true, draft.setAsHq),
        draggable: true,
        zIndexOffset: 500,
      }).addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        applyDraftCoords(pos.lat, pos.lng);
      });
      draftMarkerRef.current = marker;
    } else {
      draftMarkerRef.current.setLatLng([lat, lng]);
      draftMarkerRef.current.setIcon(createSitePin(true, draft.setAsHq));
    }
  }, [draft.latitude, draft.longitude, draft.radiusMeters, draft.setAsHq, officeSettings.latitude, officeSettings.longitude]);

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      onNotify('error', 'GPS tidak tersedia di browser ini');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        applyDraftCoords(lat, lng);
        mapRef.current?.flyTo([lat, lng], 17, { duration: 0.6 });
        setLocating(false);
        onNotify('success', 'Koordinat GPS diperbarui', `${lat}, ${lng}`);
      },
      () => {
        setLocating(false);
        onNotify('error', 'Gagal membaca GPS', 'Pastikan izin lokasi aktif pada browser Anda.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveSite = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draft.name.trim();
    if (!cleanName) {
      onNotify('error', 'Nama site wajib diisi');
      nameInputRef.current?.focus();
      return;
    }
    const parsedLat = parseCoord(latInput);
    const parsedLng = parseCoord(lngInput);
    const finalLat = parsedLat !== null ? parsedLat : draft.latitude;
    const finalLng = parsedLng !== null ? parsedLng : draft.longitude;
    if (
      !Number.isFinite(finalLat) ||
      !Number.isFinite(finalLng) ||
      finalLat < -90 ||
      finalLat > 90 ||
      finalLng < -180 ||
      finalLng > 180
    ) {
      onNotify('error', 'Koordinat latitude / longitude tidak valid', 'Contoh format: -6.123456 dan 106.954321');
      return;
    }
    const parsedRad = parseInt(radiusInput.trim(), 10);
    const radius = Math.max(20, Math.min(2000, Number.isFinite(parsedRad) ? parsedRad : draft.radiusMeters || 150));
    const savedSite: GeoTagLocation = {
      id: isCreatingNew ? `site-${Date.now().toString(36)}` : draft.id || `site-${Date.now().toString(36)}`,
      name: cleanName,
      latitude: Number(finalLat.toFixed(6)),
      longitude: Number(finalLng.toFixed(6)),
      radiusMeters: radius,
    };

    const existingList = officeSettings.geoTags && officeSettings.geoTags.length > 0
      ? [...officeSettings.geoTags]
      : [...allSites];

    if (isCreatingNew) {
      const duplicate = existingList.find(
        (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicate) {
        onNotify('error', `Nama site "${cleanName}" sudah ada`, 'Gunakan nama yang berbeda atau edit site tersebut.');
        return;
      }
      existingList.push(savedSite);
    } else {
      const idx = existingList.findIndex((s) => s.id === selectedId || s.id === savedSite.id);
      if (idx >= 0) {
        existingList[idx] = savedSite;
      } else {
        existingList.push(savedSite);
      }
    }

    const nextSettings: OfficeSettings = {
      ...officeSettings,
      geoTags: existingList,
      ...(draft.setAsHq
        ? {
            officeName: savedSite.name,
            latitude: savedSite.latitude,
            longitude: savedSite.longitude,
            radiusMeters: savedSite.radiusMeters,
          }
        : {}),
    };

    onSaveOfficeSettings(nextSettings);
    setIsCreatingNew(false);
    setSelectedId(savedSite.id);
    setDraft({
      ...savedSite,
      setAsHq: draft.setAsHq,
    });
    setLatInput(String(savedSite.latitude));
    setLngInput(String(savedSite.longitude));
    setRadiusInput(String(savedSite.radiusMeters));
  };

  const handleDeleteSite = (site: GeoTagLocation) => {
    if (allSites.length <= 1) {
      onNotify('info', 'Minimal harus ada 1 lokasi site aktif');
      return;
    }
    const nextList = (officeSettings.geoTags && officeSettings.geoTags.length > 0
      ? officeSettings.geoTags
      : allSites
    ).filter((s) => s.id !== site.id);

    const isHq = site.name.trim().toLowerCase() === officeSettings.officeName.trim().toLowerCase();
    const fallbackHq = nextList[0];
    const nextSettings: OfficeSettings = {
      ...officeSettings,
      geoTags: nextList,
      ...(isHq && fallbackHq
        ? {
            officeName: fallbackHq.name,
            latitude: fallbackHq.latitude,
            longitude: fallbackHq.longitude,
            radiusMeters: fallbackHq.radiusMeters,
          }
        : {}),
    };
    onSaveOfficeSettings(nextSettings);
    if (fallbackHq) handleSelectSite(fallbackHq);
    onNotify('info', `Site "${site.name}" dihapus`);
  };

  return (
    <div className="space-y-6">
      {/* Header & KPI strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-[#f5f3ee]">Kelola Lokasi Site &amp; Geofence</h2>
          <p className="mt-1 text-xs text-[#a39e93]">
            Pilih, tambah, dan atur koordinat titik site / kantor cabang yang terhubung ke tab <strong className="text-gold-300">GeoTag</strong> Google Sheet.
          </p>
        </div>
        <button
          type="button"
          onClick={handleStartNewSite}
          className="sikabima-gold-button inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Site Baru</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="sikabima-card p-4">
          <p className="text-xs text-[#a39e93]">Total Lokasi Site</p>
          <p className="mt-1 text-2xl font-extrabold text-gold-300 tabular-nums">{allSites.length}</p>
        </div>
        <div className="sikabima-card p-4">
          <p className="text-xs text-[#a39e93]">Karyawan Terpetakan ke Site</p>
          <p className="mt-1 text-2xl font-extrabold text-[#f5f3ee] tabular-nums">{mappedEmployeeTotal}</p>
        </div>
        <div className="sikabima-card p-4">
          <p className="text-xs text-[#a39e93]">Rata-rata Radius Geofence</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-400 tabular-nums">{formatDistance(avgRadius)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Site selector list */}
        <section className="sikabima-card lg:col-span-4 flex flex-col overflow-hidden">
          <div className="border-b border-gold-500/15 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-gold-400" />
                <h3 className="text-sm font-bold text-[#f5f3ee]">Daftar Site ({filteredSites.length})</h3>
              </div>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9c9689]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama site / cabang..."
                className="w-full rounded-lg border border-gold-500/20 bg-obsidian-950 pl-9 pr-3 py-2 text-xs text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto divide-y divide-gold-500/12">
            {filteredSites.length === 0 ? (
              <p className="p-5 text-center text-xs text-[#9c9689]">Tidak ada site yang cocok.</p>
            ) : (
              filteredSites.map((site) => {
                const isSelected = !isCreatingNew && selectedId === site.id;
                const isHq =
                  site.name.trim().toLowerCase() === officeSettings.officeName.trim().toLowerCase();
                const empCount = employeeCountBySite[site.name.trim().toLowerCase()] || 0;
                return (
                  <button
                    key={site.id}
                    type="button"
                    onClick={() => handleSelectSite(site)}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-gold-500/15 border-l-2 border-l-gold-400'
                        : 'hover:bg-gold-500/[0.06]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[#f5f3ee]">{site.name}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#9c9689] tabular-nums">
                          {site.latitude.toFixed(5)}, {site.longitude.toFixed(5)}
                        </p>
                      </div>
                      {isHq && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gold-500/40 bg-gold-500/15 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
                          <Star className="h-2.5 w-2.5" />
                          Utama
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-[#c9c3b6]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-gold-400" />
                        Radius {site.radiusMeters} m
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3 text-sky-400" />
                        {empCount} karyawan
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Site editor form (prominently placed above map) + interactive map picker */}
        <section className="lg:col-span-8 space-y-5">
          {/* Site Form */}
          <form
            ref={formCardRef}
            onSubmit={handleSaveSite}
            className={`sikabima-card scroll-mt-24 p-5 space-y-4 transition-all ${
              isCreatingNew ? 'ring-2 ring-gold-400/70' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-500/15 pb-3">
              <div>
                <h3 className="text-base font-bold text-[#f5f3ee]">
                  {isCreatingNew ? 'Tambah Lokasi Site Baru' : `Edit Site: ${draft.name || '—'}`}
                </h3>
                <p className="text-xs text-[#9c9689]">
                  {isCreatingNew
                    ? 'Isi nama site, koordinat (ketik manual / klik peta / GPS), lalu klik Tambahkan Site.'
                    : 'Koordinat & radius dipakai untuk validasi login dan absensi karyawan yang ditempatkan di site ini.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isCreatingNew && (
                  <button
                    type="button"
                    onClick={() => {
                      const first = allSites[0];
                      if (first) handleSelectSite(first);
                      else setIsCreatingNew(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-gold-500/25 bg-obsidian-850 px-2.5 py-1.5 text-xs font-semibold text-[#c9c3b6] hover:border-gold-400 whitespace-nowrap"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Batal</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleUseCurrentGps}
                  disabled={locating}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/35 bg-obsidian-850 px-3 py-1.5 text-xs font-semibold text-gold-300 hover:border-gold-400 disabled:opacity-50 whitespace-nowrap"
                >
                  {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />}
                  <span>Gunakan GPS Saya</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#c9c3b6]">Nama Lokasi Site *</label>
                <input
                  ref={nameInputRef}
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Contoh: Site KCN Marunda, Pos Gate 2, Cabang Bekasi"
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 text-sm text-[#f5f3ee] placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#c9c3b6]">Latitude</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={latInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setLatInput(raw);
                    const n = parseCoord(raw);
                    if (n !== null && n >= -90 && n <= 90) {
                      setDraft((prev) => ({ ...prev, latitude: n }));
                    }
                  }}
                  onBlur={() => {
                    const n = parseCoord(latInput);
                    if (n !== null && n >= -90 && n <= 90) {
                      applyDraftCoords(n, draft.longitude);
                      mapRef.current?.flyTo([n, draft.longitude], Math.max(mapRef.current.getZoom(), 15), {
                        duration: 0.4,
                      });
                    } else {
                      setLatInput(String(draft.latitude));
                    }
                  }}
                  placeholder="-6.123456"
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#c9c3b6]">Longitude</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={lngInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setLngInput(raw);
                    const n = parseCoord(raw);
                    if (n !== null && n >= -180 && n <= 180) {
                      setDraft((prev) => ({ ...prev, longitude: n }));
                    }
                  }}
                  onBlur={() => {
                    const n = parseCoord(lngInput);
                    if (n !== null && n >= -180 && n <= 180) {
                      applyDraftCoords(draft.latitude, n);
                      mapRef.current?.flyTo([draft.latitude, n], Math.max(mapRef.current.getZoom(), 15), {
                        duration: 0.4,
                      });
                    } else {
                      setLngInput(String(draft.longitude));
                    }
                  }}
                  placeholder="106.954321"
                  className="mt-1.5 w-full rounded-lg border border-gold-500/25 bg-obsidian-850 px-3.5 py-2.5 font-mono text-sm text-[#f5f3ee] tabular-nums placeholder:text-[#6e695f] focus:border-gold-400 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2 space-y-2">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <label className="font-medium text-[#c9c3b6]">Radius Geofence (Meter)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={radiusInput}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^\d]/g, '');
                        setRadiusInput(raw);
                        const n = parseInt(raw, 10);
                        if (Number.isFinite(n) && n >= 20 && n <= 2000) {
                          setDraft((prev) => ({ ...prev, radiusMeters: n }));
                        }
                      }}
                      onBlur={() => {
                        const n = parseInt(radiusInput, 10);
                        applyDraftRadius(Number.isFinite(n) ? n : draft.radiusMeters);
                      }}
                      className="w-20 rounded-md border border-gold-500/30 bg-obsidian-850 px-2 py-1 text-right font-mono text-xs font-bold text-gold-300 tabular-nums focus:border-gold-400 focus:outline-none"
                      aria-label="Radius dalam meter"
                    />
                    <span className="font-semibold text-gold-300">m</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={50}
                  max={1000}
                  step={10}
                  value={Math.min(1000, Math.max(50, draft.radiusMeters))}
                  onChange={(e) => applyDraftRadius(parseInt(e.target.value, 10) || 150)}
                  className="w-full accent-[#f0b418]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {RADIUS_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => applyDraftRadius(preset)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        draft.radiusMeters === preset
                          ? 'bg-gold-500 text-[#090805]'
                          : 'border border-gold-500/25 bg-obsidian-950 text-[#c9c3b6] hover:border-gold-400'
                      }`}
                    >
                      {preset} m
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label className="flex items-center gap-3 rounded-lg border border-gold-500/20 bg-obsidian-950/70 p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={draft.setAsHq}
                onChange={(e) => setDraft({ ...draft, setAsHq: e.target.checked })}
                className="h-4 w-4 accent-[#f0b418]"
              />
              <span className="text-[#e5e1d8]">
                <strong className="text-gold-300">Jadikan Site Utama (HQ)</strong> — dipakai sebagai lokasi default bagi karyawan yang belum dipilih site khususnya.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gold-500/15 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                {!isCreatingNew && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onFocusGeoTagOnMap({
                          id: draft.id,
                          name: draft.name,
                          latitude: draft.latitude,
                          longitude: draft.longitude,
                          radiusMeters: draft.radiusMeters,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/30 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-gold-300 hover:border-gold-400 whitespace-nowrap"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      <span>Buka di Peta</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDeleteSite({
                          id: draft.id,
                          name: draft.name,
                          latitude: draft.latitude,
                          longitude: draft.longitude,
                          radiusMeters: draft.radiusMeters,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-obsidian-850 px-3 py-2 text-xs font-semibold text-red-300 hover:border-red-400 hover:bg-red-500/10 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus Site</span>
                    </button>
                  </>
                )}
              </div>

              <button
                type="submit"
                className="sikabima-gold-button inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs whitespace-nowrap"
              >
                {isCreatingNew ? <CheckCircle2 className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                <span>{isCreatingNew ? 'Tambahkan Site' : 'Simpan Perubahan Site'}</span>
              </button>
            </div>
          </form>

          {/* Interactive Map Picker */}
          <div className="sikabima-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-500/15 px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-gold-300">
                <MapPin className="h-4 w-4" />
                <span>Klik peta atau geser pin kuning untuk menentukan titik site</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-[#9c9689] mr-1" />
                {MAP_STYLE_ORDER.map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => {
                      setMapStyle(style);
                      if (officeSettings.mapStyle !== style) {
                        onSaveOfficeSettings({ ...officeSettings, mapStyle: style });
                      }
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      mapStyle === style
                        ? 'bg-gold-500 text-[#090805]'
                        : 'border border-gold-500/20 bg-obsidian-950 text-[#c9c3b6] hover:border-gold-400'
                    }`}
                  >
                    {TILE_LAYERS[style].label}
                  </button>
                ))}
              </div>
            </div>
            <div ref={mapContainerRef} className="h-[320px] sm:h-[360px] w-full bg-[#15130f]" />
          </div>
        </section>
      </div>
    </div>
  );
}
