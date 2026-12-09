import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Compass,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Mountain,
  Play,
  Plus,
  RotateCcw,
  Route,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BUILTIN_ENVIRONMENT_IMAGES,
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_ENVIRONMENT_SETTINGS,
  DEFAULT_LIGHTING_SETTINGS,
  DEFAULT_PATH_SETTINGS,
  DEFAULT_TERRAIN_SETTINGS,
  DEFAULT_TILE_SETTINGS,
  getEnvironmentImagePresentation,
  MAP_THEME_INFO,
} from '../shared/avatars';
import { evaluateMoveAndScore } from '../shared/gameRules';
import type {
  EnvironmentImageAsset,
  GameMap,
  GameMapTheme,
  MapCameraSettings,
  MapEnvironmentSettings,
  MapLightingSettings,
  MapPathSettings,
  MapTerrainSettings,
  MapTileSettings,
  Question,
  RoomPlayer,
  RoomSettings,
  SpecialTileConfig,
  SpecialTileType,
  TrackShape,
} from '../shared/types';
import { apiFetch, getAuthToken } from '../utils/api';
import { Board2DFallback } from './Board2DFallback';
import { Board3DCanvas } from './Board3DCanvas';

interface MapBuilderViewProps {
  maps: GameMap[];
  currentUserId?: string;
  onSaveMap: (payload: Partial<GameMap>, existingId?: string) => Promise<void>;
  onDeleteMap?: (id: string) => Promise<void>;
}

type BuilderSectionTab = 'info' | 'environment' | 'path' | 'special' | 'camera';

const SPECIAL_TYPES: Array<{ value: SpecialTileType; label: string; defaultVal: number }> = [
  { value: 'bonus', label: 'Bonus Poin', defaultVal: 50 },
  { value: 'forward', label: 'Maju Cepat', defaultVal: 2 },
  { value: 'gift', label: 'Hadiah Kejutan', defaultVal: 75 },
  { value: 'back', label: 'Mundur', defaultVal: 2 },
  { value: 'challenge', label: 'Tantangan', defaultVal: 30 },
  { value: 'rest', label: 'Istirahat', defaultVal: 0 },
  { value: 'extra_question', label: 'Pertanyaan Tambahan', defaultVal: 30 },
  { value: 'second_chance', label: 'Kesempatan Kedua', defaultVal: 1 },
];

const MAP_CATEGORIES = [
  'Petualangan',
  'Sains & Alam',
  'Literasi & Cerita',
  'Matematika',
  'Budaya & Sejarah',
  'Umum',
];

const PRESET_WORLDS: Array<{
  label: string;
  theme: GameMapTheme;
  shape: TrackShape;
  tiles: number;
  c1: string;
  c2: string;
}> = [
  {
    label: 'Ngarai Benteng & Air Terjun',
    theme: 'canyon_citadel',
    shape: 'curved',
    tiles: 28,
    c1: '#B45309',
    c2: '#2563EB',
  },
  {
    label: 'Pondok Rimba Senja',
    theme: 'enchanted_glade',
    shape: 'island_loop',
    tiles: 24,
    c1: '#15803D',
    c2: '#F59E0B',
  },
  {
    label: 'Desa Lentera Pegunungan',
    theme: 'lantern_village',
    shape: 'zigzag',
    tiles: 26,
    c1: '#B91C1C',
    c2: '#F59E0B',
  },
  {
    label: 'Jejak Rimba Nusantara',
    theme: 'forest',
    shape: 'island_loop',
    tiles: 28,
    c1: '#15803D',
    c2: '#D97706',
  },
  {
    label: 'Terumbu Karang Ceria',
    theme: 'ocean',
    shape: 'zigzag',
    tiles: 24,
    c1: '#0891B2',
    c2: '#F97316',
  },
  {
    label: 'Pulau Kerajaan Pengetahuan',
    theme: 'fantasy',
    shape: 'curved',
    tiles: 24,
    c1: '#2563EB',
    c2: '#7C3AED',
  },
  {
    label: 'Pulau Tropis & Pantai Cerah',
    theme: 'tropical',
    shape: 'curved',
    tiles: 24,
    c1: '#EA580C',
    c2: '#0284C7',
  },
  {
    label: 'Ekspedisi Orbit Galaksi',
    theme: 'space',
    shape: 'spiral',
    tiles: 30,
    c1: '#0284C7',
    c2: '#F59E0B',
  },
];

const TEST_QUESTION: Question = {
  id: 'demo_q',
  teacherId: 'demo',
  type: 'multiple_choice',
  promptHtml: '',
  options: [{ id: 'a', label: 'A', text: 'Benar' }],
  correctAnswer: 'a',
  points: 100,
  durationSec: 30,
  difficulty: 'mudah',
  subject: 'Umum',
  grade: 4,
  semester: 1,
  topic: 'Uji Coba',
  curriculum: 'Kurikulum Merdeka',
  tags: [],
  isFavorite: false,
  status: 'verified',
  createdAt: '',
  updatedAt: '',
};

const TEST_ROOM_SETTINGS: RoomSettings = {
  mode: 'first_to_finish',
  pacing: 'self_paced',
  stepsOnCorrect: 1,
  penaltyOnWrong: 1,
  speedBonusEnabled: false,
  specialTilesEnabled: true,
  powerUpsEnabled: false,
  maxPlayers: 10,
  maxAttempts: 1,
  shuffleQuestions: false,
  shuffleOptions: false,
  hideAnswerKeys: false,
  defaultTimeLimitSec: 30,
};

export const MapBuilderView: React.FC<MapBuilderViewProps> = ({
  maps,
  currentUserId,
  onSaveMap,
  onDeleteMap,
}) => {
  const [activeTab, setActiveTab] = useState<BuilderSectionTab>('info');
  const [editingMapId, setEditingMapId] = useState<string | null>(null);
  const [editingOwnerId, setEditingOwnerId] = useState<string | null>(null);

  // Section A: Map Information
  const [name, setName] = useState('Ngarai Benteng & Air Terjun Kustom');
  const [description, setDescription] = useState(MAP_THEME_INFO.canyon_citadel.description);
  const [theme, setTheme] = useState<GameMapTheme>('canyon_citadel');
  const [category, setCategory] = useState('Petualangan');

  // Section B: Environment, Terrain & Lighting
  const [environmentImages, setEnvironmentImages] = useState<EnvironmentImageAsset[]>(
    BUILTIN_ENVIRONMENT_IMAGES,
  );
  const [environmentImageUrl, setEnvironmentImageUrl] = useState(
    MAP_THEME_INFO.canyon_citadel.defaultEnvImageUrl,
  );
  const [environmentType, setEnvironmentType] = useState<'builtin' | 'custom_upload' | 'procedural'>(
    'builtin',
  );
  const [environmentSettings, setEnvironmentSettings] = useState<MapEnvironmentSettings>({
    ...DEFAULT_ENVIRONMENT_SETTINGS,
  });
  const [terrainSettings, setTerrainSettings] = useState<MapTerrainSettings>({
    ...DEFAULT_TERRAIN_SETTINGS,
    surfaceStyle: MAP_THEME_INFO.canyon_citadel.defaultSurfaceStyle,
  });
  const [lightingSettings, setLightingSettings] = useState<MapLightingSettings>({
    ...DEFAULT_LIGHTING_SETTINGS,
    preset: MAP_THEME_INFO.canyon_citadel.defaultLightingPreset,
  });
  const [decorDensity, setDecorDensity] = useState<'minimal' | 'normal' | 'lush'>('lush');

  // Section C: Path & Tile Settings
  const [trackShape, setTrackShape] = useState<TrackShape>('curved');
  const [tileCount, setTileCount] = useState(28);
  const [primaryColor, setPrimaryColor] = useState('#B45309');
  const [accentColor, setAccentColor] = useState('#2563EB');
  const [pathSettings, setPathSettings] = useState<MapPathSettings>({
    ...DEFAULT_PATH_SETTINGS,
    materialFinish: MAP_THEME_INFO.canyon_citadel.defaultPathFinish,
  });
  const [tileSettings, setTileSettings] = useState<MapTileSettings>({
    ...DEFAULT_TILE_SETTINGS,
    tileStyle: MAP_THEME_INFO.canyon_citadel.defaultTileStyle,
  });

  // Section D: Special Tiles
  const [specialTiles, setSpecialTiles] = useState<SpecialTileConfig[]>([
    { tileIndex: 4, type: 'bonus', label: 'Koin Lembah', value: 60 },
    { tileIndex: 9, type: 'forward', label: 'Jembatan Cepat', value: 2 },
    { tileIndex: 14, type: 'gift', label: 'Harta Benteng', value: 80 },
    { tileIndex: 20, type: 'back', label: 'Jalan Licin', value: 2 },
  ]);

  // Section E: Camera Settings
  const [cameraSettings, setCameraSettings] = useState<MapCameraSettings>({
    ...DEFAULT_CAMERA_SETTINGS,
  });
  const [cameraResetCounter, setCameraResetCounter] = useState(0);

  // Section F: Preview, Fullscreen & Test Player Movement
  const [previewMode, setPreviewMode] = useState<'3d' | '2d'>('3d');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const [testPosition, setTestPosition] = useState(2);
  const [testScore, setTestScore] = useState(100);
  const [testLog, setTestLog] = useState('Klik "Maju +1" atau "Acak Langkah" untuk menguji lintasan dan petak spesial.');
  const [autoWalk, setAutoWalk] = useState(false);

  // Upload & Save state
  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    apiFetch<EnvironmentImageAsset[]>('/api/environment-images')
      .then((list) => {
        if (!cancelled && Array.isArray(list) && list.length > 0) {
          setEnvironmentImages(list);
        }
      })
      .catch(() => {
        // fallback to built-in gallery
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const stepTestPlayerRef = useRef<(steps: number) => void>(() => {});
  useEffect(() => {
    if (!autoWalk) return;
    const timer = window.setInterval(() => {
      stepTestPlayerRef.current(1);
    }, 950);
    return () => window.clearInterval(timer);
  }, [autoWalk]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const previewMap: GameMap = useMemo(
    () => ({
      id: editingMapId || 'preview',
      teacherId: editingOwnerId || 'preview',
      name,
      description,
      category,
      theme,
      tileCount,
      trackShape,
      primaryColor,
      accentColor,
      decorDensity,
      specialTiles: specialTiles.filter((s) => s.tileIndex >= 1 && s.tileIndex < tileCount),
      environmentImageUrl,
      environmentType,
      environmentSettings,
      terrainSettings,
      lightingSettings,
      cameraSettings,
      pathSettings,
      tileSettings,
      createdAt: '',
    }),
    [
      editingMapId,
      editingOwnerId,
      name,
      description,
      category,
      theme,
      tileCount,
      trackShape,
      primaryColor,
      accentColor,
      decorDensity,
      specialTiles,
      environmentImageUrl,
      environmentType,
      environmentSettings,
      terrainSettings,
      lightingSettings,
      cameraSettings,
      pathSettings,
      tileSettings,
    ],
  );

  const testPlayers: RoomPlayer[] = useMemo(
    () => [
      {
        id: 'demo_1',
        name: 'Pion Uji',
        avatarId: 'av_harimau',
        color: '#2563EB',
        position: Math.max(0, Math.min(tileCount, testPosition)),
        score: testScore,
        correctCount: 1,
        wrongCount: 0,
        streak: 1,
        currentQuestionIndex: 0,
        connected: true,
        powerUps: {
          double_move: 1,
          extra_time: 1,
          shield: 1,
          skip_penalty: 1,
          bonus_points: 1,
        },
      },
    ],
    [testPosition, testScore, tileCount],
  );

  function applyThemeDefaults(nextTheme: GameMapTheme, keepCustomImage = false) {
    const info = MAP_THEME_INFO[nextTheme] ?? MAP_THEME_INFO.fantasy;
    setTheme(nextTheme);
    setDescription(info.description);
    setCategory(info.category);
    setAccentColor(info.accentColor);
    if (!keepCustomImage || environmentType !== 'custom_upload') {
      setEnvironmentImageUrl(info.defaultEnvImageUrl);
      setEnvironmentType('builtin');
    }
    setTerrainSettings((prev) => ({ ...prev, surfaceStyle: info.defaultSurfaceStyle }));
    setLightingSettings((prev) => ({ ...prev, preset: info.defaultLightingPreset }));
    setPathSettings((prev) => ({ ...prev, materialFinish: info.defaultPathFinish }));
    setTileSettings((prev) => ({ ...prev, tileStyle: info.defaultTileStyle }));
  }

  function loadMapIntoEditor(m: GameMap, asCopy = false) {
    const info = MAP_THEME_INFO[m.theme] ?? MAP_THEME_INFO.fantasy;
    const canEditDirect = !asCopy && Boolean(currentUserId && m.teacherId === currentUserId);
    setEditingMapId(canEditDirect ? m.id : null);
    setEditingOwnerId(canEditDirect ? m.teacherId : null);
    setName(canEditDirect ? m.name : m.name);
    setDescription(m.description || info.description);
    setCategory(m.category || info.category);
    setTheme(m.theme);
    setTileCount(m.tileCount);
    setTrackShape(m.trackShape);
    setPrimaryColor(m.primaryColor);
    setAccentColor(m.accentColor);
    setDecorDensity(m.decorDensity);
    setSpecialTiles(m.specialTiles ?? []);
    setEnvironmentImageUrl(m.environmentImageUrl || info.defaultEnvImageUrl);
    setEnvironmentType(m.environmentType || 'builtin');
    setEnvironmentSettings({ ...DEFAULT_ENVIRONMENT_SETTINGS, ...(m.environmentSettings ?? {}) });
    setTerrainSettings({
      ...DEFAULT_TERRAIN_SETTINGS,
      surfaceStyle: info.defaultSurfaceStyle,
      ...(m.terrainSettings ?? {}),
    });
    setLightingSettings({
      ...DEFAULT_LIGHTING_SETTINGS,
      preset: info.defaultLightingPreset,
      ...(m.lightingSettings ?? {}),
    });
    setCameraSettings({ ...DEFAULT_CAMERA_SETTINGS, ...(m.cameraSettings ?? {}) });
    setPathSettings({
      ...DEFAULT_PATH_SETTINGS,
      materialFinish: info.defaultPathFinish,
      ...(m.pathSettings ?? {}),
    });
    setTileSettings({
      ...DEFAULT_TILE_SETTINGS,
      tileStyle: info.defaultTileStyle,
      ...(m.tileSettings ?? {}),
    });
    setTestPosition(0);
    setMsg(
      canEditDirect
        ? `Sedang mengedit peta "${m.name}".`
        : `Memuat peta "${m.name}" ke editor (siap disimpan sebagai salinan baru).`,
    );
    setErrMsg('');
  }

  function handleStepTestPlayer(steps: number) {
    const curr = testPosition >= tileCount ? 0 : testPosition;
    const outcome = evaluateMoveAndScore({
      player: { ...testPlayers[0], position: curr },
      question: TEST_QUESTION,
      grade: {
        isCorrect: true,
        pendingManualReview: false,
        scoreRatio: 1,
        correctAnswerDisplay: 'A',
      },
      elapsedSec: 5,
      settings: { ...TEST_ROOM_SETTINGS, stepsOnCorrect: steps },
      map: previewMap,
    });
    setTestPosition(outcome.newPosition);
    setTestScore((s) => s + outcome.pointsAwarded);
    setTestLog(
      `Petak ${curr} → Petak ${outcome.newPosition}${
        outcome.specialTileTriggered
          ? ` (${outcome.specialTileTriggered.label || outcome.specialTileTriggered.type})`
          : ''
      }${outcome.finished ? ' · Mencapai FINIS!' : ''}`,
    );
    if (outcome.finished) {
      setAutoWalk(false);
    }
  }
  stepTestPlayerRef.current = handleStepTestPlayer;

  async function handleUploadEnvironmentImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingImg(true);
    setErrMsg('');
    setMsg('');
    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('name', file.name.replace(/\.[^.]+$/, ''));
      formData.append('themeHint', theme);

      const headers: Record<string, string> = {};
      const token = getAuthToken();
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/environment-images', {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = (await res.json()) as EnvironmentImageAsset & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengunggah gambar lingkungan.');
      }
      setEnvironmentImages((prev) => [data, ...prev]);
      setEnvironmentImageUrl(data.url);
      setEnvironmentType('custom_upload');
      setMsg(`Gambar "${data.name}" berhasil diunggah dan diterapkan ke peta 3D.`);
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setUploadingImg(false);
    }
  }

  async function handleDeleteUploadedImage(img: EnvironmentImageAsset) {
    setErrMsg('');
    setMsg('');
    try {
      await apiFetch(`/api/environment-images/${img.id}`, { method: 'DELETE' });
      setEnvironmentImages((prev) => prev.filter((x) => x.id !== img.id));
      if (environmentImageUrl === img.url) {
        const fallback = MAP_THEME_INFO[theme].defaultEnvImageUrl;
        setEnvironmentImageUrl(fallback);
        setEnvironmentType('builtin');
      }
      setMsg(`Gambar "${img.name}" dihapus.`);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  const togglePreviewFullscreen = async () => {
    try {
      if (!document.fullscreenElement && previewContainerRef.current) {
        await previewContainerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if blocked by iframe sandbox
    }
  };

  const handleSave = async (e: React.FormEvent, saveAsNew = false) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    setErrMsg('');
    try {
      const targetId =
        !saveAsNew && editingMapId && editingOwnerId === currentUserId
          ? editingMapId
          : undefined;
      await onSaveMap(previewMap, targetId);
      setMsg(
        targetId
          ? 'Perubahan peta 3D & 2D berhasil disimpan!'
          : 'Peta 3D & 2D baru berhasil disimpan ke koleksi!',
      );
    } catch (err) {
      setErrMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const canUpdateExisting = Boolean(
    editingMapId && currentUserId && editingOwnerId === currentUserId,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            3D &amp; 2D Stylized Cartoon Map Builder
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Rancang peta petualangan bergaya ilustrasi kartun berdimensi lengkap dengan gambar lingkungan unggahan Anda, pencahayaan, medan, jalur interaktif, dan petak spesial.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingMapId(null);
              setEditingOwnerId(null);
              setName('Peta Petualangan Baru');
              setMsg('Mode buat peta baru siap digunakan.');
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            + Peta Baru
          </button>
        </div>
      </div>

      {/* Stylized Cartoon Preset Gallery Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
        <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
          Preset Dunia Stylized Cartoon Art (Klik untuk Muat Cepat):
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {PRESET_WORLDS.map((preset) => {
            const info = MAP_THEME_INFO[preset.theme];
            return (
              <button
                key={preset.theme}
                type="button"
                onClick={() => {
                  setEditingMapId(null);
                  setEditingOwnerId(null);
                  setName(preset.label);
                  applyThemeDefaults(preset.theme, false);
                  setTrackShape(preset.shape);
                  setTileCount(preset.tiles);
                  setPrimaryColor(preset.c1);
                  setAccentColor(preset.c2);
                  setDecorDensity('lush');
                  setMsg(`Preset "${preset.label}" dimuat ke editor 3D.`);
                }}
                className={`group rounded-xl border overflow-hidden text-left transition-all ${
                  theme === preset.theme
                    ? 'border-blue-600 ring-2 ring-blue-600/20'
                    : 'border-slate-200 dark:border-slate-700 hover:border-blue-400'
                }`}
              >
                <div className="h-16 w-full overflow-hidden bg-slate-200 dark:bg-slate-800">
                  {(() => {
                    const p = getEnvironmentImagePresentation(info.defaultEnvImageUrl);
                    return (
                      <img
                        src={info.defaultEnvImageUrl}
                        alt={preset.label}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        style={
                          p.isStockFooterClipped
                            ? {
                                objectPosition: p.objectPosition,
                                transformOrigin: 'center top',
                                transform: `scale(${p.scaleBoost})`,
                              }
                            : undefined
                        }
                      />
                    );
                  })()}
                </div>
                <div className="p-2">
                  <div className="text-[11px] font-bold leading-tight line-clamp-2">
                    {preset.label}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                    {preset.tiles} petak
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}
      {errMsg && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
          {errMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: 5 Organized Configuration Sections (A - E) */}
        <form
          onSubmit={(e) => handleSave(e, false)}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          {/* Section Switcher Tabs */}
          <div className="grid grid-cols-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 text-[11px] font-semibold">
            {(
              [
                ['info', 'Info', <Compass key="i" className="w-3.5 h-3.5" />],
                ['environment', 'Lingkungan', <ImageIcon key="e" className="w-3.5 h-3.5" />],
                ['path', 'Jalur', <Route key="p" className="w-3.5 h-3.5" />],
                ['special', 'Spesial', <Sparkles key="s" className="w-3.5 h-3.5" />],
                ['camera', 'Kamera', <Camera key="c" className="w-3.5 h-3.5" />],
              ] as const
            ).map(([key, label, icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 border-b-2 transition-colors ${
                  activeTab === key
                    ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="p-5 space-y-4">
            {/* A. MAP INFORMATION */}
            {activeTab === 'info' && (
              <div className="space-y-3.5" data-testid="section-map-info">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  A. Informasi Peta
                </div>
                <div>
                  <label htmlFor="mb-name" className="block text-xs font-semibold mb-1">
                    Nama Peta Permainan
                  </label>
                  <input
                    id="mb-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label htmlFor="mb-desc" className="block text-xs font-semibold mb-1">
                    Deskripsi Peta
                  </label>
                  <textarea
                    id="mb-desc"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Gambaran singkat suasana petualangan..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="mb-theme" className="block text-xs font-semibold mb-1">
                      Tema Lingkungan (11 Tema)
                    </label>
                    <select
                      id="mb-theme"
                      value={theme}
                      onChange={(e) => applyThemeDefaults(e.target.value as GameMapTheme, true)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      {Object.entries(MAP_THEME_INFO).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mb-cat" className="block text-xs font-semibold mb-1">
                      Kategori Peta
                    </label>
                    <select
                      id="mb-cat"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      {MAP_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* B. ENVIRONMENT SETTINGS */}
            {activeTab === 'environment' && (
              <div className="space-y-4" data-testid="section-env-settings">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    B. Gambar &amp; Suasana Lingkungan
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEnvironmentImageUrl(MAP_THEME_INFO[theme].defaultEnvImageUrl);
                        setEnvironmentType('builtin');
                        setMsg('Gambar lingkungan dikembalikan ke bawaan tema.');
                      }}
                      className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Bawaan Tema
                    </button>
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingImg ? 'Mengunggah...' : 'Unggah / Ganti'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/jpg,image/webp"
                        onChange={handleUploadEnvironmentImage}
                        disabled={uploadingImg}
                        className="hidden"
                        data-testid="env-image-upload-input"
                      />
                    </label>
                  </div>
                </div>

                {/* Active Environment Preview Card */}
                {environmentImageUrl && (
                  <div className="flex items-center gap-3 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
                    <div className="w-20 h-14 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-600 shrink-0">
                      {(() => {
                        const p = getEnvironmentImagePresentation(environmentImageUrl);
                        return (
                          <img
                            src={environmentImageUrl}
                            alt="Pratinjau lingkungan aktif"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            style={
                              p.isStockFooterClipped
                                ? {
                                    objectPosition: p.objectPosition,
                                    transformOrigin: 'center top',
                                    transform: `scale(${p.scaleBoost})`,
                                  }
                                : undefined
                            }
                          />
                        );
                      })()}
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                        Latar Aktif: {environmentType === 'custom_upload' ? 'Gambar Unggahan Anda' : MAP_THEME_INFO[theme].label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Digunakan untuk mode 3D &amp; 2D Stylized Cartoon.
                      </div>
                    </div>
                  </div>
                )}

                {/* Environment Gallery */}
                <div>
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Pilih / Ganti Gambar Latar Lingkungan (PNG, JPG, WebP):
                  </div>
                  <div className="grid grid-cols-3 gap-2 max-h-44 overflow-y-auto p-0.5">
                    {environmentImages.map((img) => {
                      const selected = environmentImageUrl === img.url;
                      const isCustomDeletable = !img.isBuiltin && img.teacherId === currentUserId;
                      return (
                        <div
                          key={img.id}
                          className={`relative rounded-lg border overflow-hidden ${
                            selected
                              ? 'border-blue-600 ring-2 ring-blue-600/25'
                              : 'border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setEnvironmentImageUrl(img.url);
                              setEnvironmentType(img.isBuiltin ? 'builtin' : 'custom_upload');
                            }}
                            className="w-full text-left"
                          >
                            <div className="w-full h-14 overflow-hidden">
                              {(() => {
                                const p = getEnvironmentImagePresentation(img.url);
                                return (
                                  <img
                                    src={img.url}
                                    alt={img.name}
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                    style={
                                      p.isStockFooterClipped
                                        ? {
                                            objectPosition: p.objectPosition,
                                            transformOrigin: 'center top',
                                            transform: `scale(${p.scaleBoost})`,
                                          }
                                        : undefined
                                    }
                                  />
                                );
                              })()}
                            </div>
                            <div className="px-1.5 py-1 text-[10px] font-medium truncate bg-white dark:bg-slate-800">
                              {img.name}
                            </div>
                          </button>
                          {selected && (
                            <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center">
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                          {isCustomDeletable && (
                            <button
                              type="button"
                              aria-label={`Hapus gambar ${img.name}`}
                              onClick={() => handleDeleteUploadedImage(img)}
                              className="absolute top-1 right-1 p-1 rounded bg-slate-900/75 text-white hover:bg-red-600"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Image Positioning & Scale */}
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Posisi Horizontal</span>
                      <span className="font-mono">{environmentSettings.offsetX.toFixed(2)}</span>
                    </label>
                    <input
                      type="range"
                      min={-0.5}
                      max={0.5}
                      step={0.05}
                      value={environmentSettings.offsetX}
                      onChange={(e) =>
                        setEnvironmentSettings((p) => ({ ...p, offsetX: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Posisi Vertikal</span>
                      <span className="font-mono">{environmentSettings.offsetY.toFixed(2)}</span>
                    </label>
                    <input
                      type="range"
                      min={-0.4}
                      max={0.4}
                      step={0.05}
                      value={environmentSettings.offsetY}
                      onChange={(e) =>
                        setEnvironmentSettings((p) => ({ ...p, offsetY: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Skala Panorama</span>
                      <span className="font-mono">{environmentSettings.scale.toFixed(2)}x</span>
                    </label>
                    <input
                      type="range"
                      min={0.7}
                      max={1.5}
                      step={0.05}
                      value={environmentSettings.scale}
                      onChange={(e) =>
                        setEnvironmentSettings((p) => ({ ...p, scale: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Kepadatan Latar</span>
                      <span className="font-mono">{Math.round(environmentSettings.horizonBlend * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0.2}
                      max={1.0}
                      step={0.05}
                      value={environmentSettings.horizonBlend}
                      onChange={(e) =>
                        setEnvironmentSettings((p) => ({
                          ...p,
                          horizonBlend: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>

                {/* Lighting & Terrain */}
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label htmlFor="mb-light" className="block text-[11px] font-semibold mb-1">
                      Suasana Pencahayaan
                    </label>
                    <select
                      id="mb-light"
                      value={lightingSettings.preset}
                      onChange={(e) =>
                        setLightingSettings((p) => ({
                          ...p,
                          preset: e.target.value as MapLightingSettings['preset'],
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="daylight">Siang Cerah</option>
                      <option value="golden_hour">Sinar Emas (Golden Hour)</option>
                      <option value="twilight">Senja Hutan</option>
                      <option value="cosmic">Kosmik Malam</option>
                    </select>
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Intensitas Cahaya</span>
                      <span className="font-mono">{lightingSettings.intensity.toFixed(1)}</span>
                    </label>
                    <input
                      type="range"
                      min={0.6}
                      max={1.8}
                      step={0.1}
                      value={lightingSettings.intensity}
                      onChange={(e) =>
                        setLightingSettings((p) => ({ ...p, intensity: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>

                  <div>
                    <label htmlFor="mb-relief" className="block text-[11px] font-semibold mb-1">
                      <Mountain className="w-3 h-3 inline mr-1" />
                      Kontur Medan
                    </label>
                    <select
                      id="mb-relief"
                      value={terrainSettings.relief}
                      onChange={(e) =>
                        setTerrainSettings((p) => ({
                          ...p,
                          relief: e.target.value as MapTerrainSettings['relief'],
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="flat">Landai</option>
                      <option value="gentle">Perbukitan Alami</option>
                      <option value="dramatic">Tebing Dramatis</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mb-surf" className="block text-[11px] font-semibold mb-1">
                      Permukaan Medan
                    </label>
                    <select
                      id="mb-surf"
                      value={terrainSettings.surfaceStyle}
                      onChange={(e) =>
                        setTerrainSettings((p) => ({
                          ...p,
                          surfaceStyle: e.target.value as MapTerrainSettings['surfaceStyle'],
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="natural">Rumput &amp; Tanah Hutan</option>
                      <option value="stone">Batu Alam / Ngarai</option>
                      <option value="sand">Pasir Pantai &amp; Karang</option>
                      <option value="wood">Lantai Kayu Hangat</option>
                      <option value="cyber">Platform Futuristik</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* C. PATH & TILE SETTINGS */}
            {activeTab === 'path' && (
              <div className="space-y-3.5" data-testid="section-path-settings">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  C. Jalur &amp; Penampilan Petak
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="mb-shape" className="block text-xs font-semibold mb-1">
                      Bentuk Lintasan
                    </label>
                    <select
                      id="mb-shape"
                      value={trackShape}
                      onChange={(e) => setTrackShape(e.target.value as TrackShape)}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="curved">Jalur Berkelok (S)</option>
                      <option value="straight">Lintasan Lurus</option>
                      <option value="spiral">Spiral Menanjak</option>
                      <option value="island_loop">Lingkar Pulau</option>
                      <option value="zigzag">Zig-Zag Klasik</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mb-decor" className="block text-xs font-semibold mb-1">
                      Kepadatan Dekorasi
                    </label>
                    <select
                      id="mb-decor"
                      value={decorDensity}
                      onChange={(e) =>
                        setDecorDensity(e.target.value as 'minimal' | 'normal' | 'lush')
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="minimal">Ringan</option>
                      <option value="normal">Normal</option>
                      <option value="lush">Rimbun / Meriah</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="mb-tiles" className="flex justify-between text-xs font-semibold mb-1">
                    <span>Panjang Lintasan</span>
                    <span className="font-mono tabular-nums text-blue-600">{tileCount} Petak</span>
                  </label>
                  <input
                    id="mb-tiles"
                    type="range"
                    min={20}
                    max={60}
                    value={tileCount}
                    onChange={(e) => setTileCount(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Lebar Jalur</span>
                      <span className="font-mono">{pathSettings.width.toFixed(2)}x</span>
                    </label>
                    <input
                      type="range"
                      min={0.65}
                      max={1.65}
                      step={0.05}
                      value={pathSettings.width}
                      onChange={(e) =>
                        setPathSettings((p) => ({ ...p, width: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Elevasi Jalur</span>
                      <span className="font-mono">{pathSettings.elevation.toFixed(2)}m</span>
                    </label>
                    <input
                      type="range"
                      min={0.05}
                      max={1.2}
                      step={0.05}
                      value={pathSettings.elevation}
                      onChange={(e) =>
                        setPathSettings((p) => ({ ...p, elevation: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Jarak Antar Petak</span>
                      <span className="font-mono">{pathSettings.tileSpacing.toFixed(2)}x</span>
                    </label>
                    <input
                      type="range"
                      min={0.8}
                      max={1.3}
                      step={0.05}
                      value={pathSettings.tileSpacing}
                      onChange={(e) =>
                        setPathSettings((p) => ({ ...p, tileSpacing: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Ukuran Petak</span>
                      <span className="font-mono">{tileSettings.tileSize.toFixed(2)}x</span>
                    </label>
                    <input
                      type="range"
                      min={0.75}
                      max={1.3}
                      step={0.05}
                      value={tileSettings.tileSize}
                      onChange={(e) =>
                        setTileSettings((p) => ({ ...p, tileSize: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="mb-pmat" className="block text-[11px] font-semibold mb-1">
                      Material Jalur
                    </label>
                    <select
                      id="mb-pmat"
                      value={pathSettings.materialFinish}
                      onChange={(e) =>
                        setPathSettings((p) => ({
                          ...p,
                          materialFinish: e.target.value as MapPathSettings['materialFinish'],
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="stone">Batu Koral / Flagstone</option>
                      <option value="sandstone">Batu Pasir Ngarai</option>
                      <option value="wood">Jembatan Kayu</option>
                      <option value="moss">Setapak Hutan Berlumut</option>
                      <option value="cyber">Jalur Energi Futuristik</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mb-tstyle" className="block text-[11px] font-semibold mb-1">
                      Gaya Petak
                    </label>
                    <select
                      id="mb-tstyle"
                      value={tileSettings.tileStyle}
                      onChange={(e) =>
                        setTileSettings((p) => ({
                          ...p,
                          tileStyle: e.target.value as MapTileSettings['tileStyle'],
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="beveled_stone">Batu Ukir Bevel</option>
                      <option value="wooden_plank">Papan Kayu Alami</option>
                      <option value="emerald_pad">Bantalan Zamrud</option>
                      <option value="neon_plate">Pelat Orbit Neon</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 items-center">
                  <div>
                    <label htmlFor="mb-c1" className="block text-[11px] font-semibold mb-1">
                      Warna Dasar Jalur
                    </label>
                    <input
                      id="mb-c1"
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="w-full h-8 rounded border border-slate-300 cursor-pointer"
                    />
                  </div>
                  <div>
                    <label htmlFor="mb-c2" className="block text-[11px] font-semibold mb-1">
                      Warna Aksen Dunia
                    </label>
                    <input
                      id="mb-c2"
                      type="color"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-full h-8 rounded border border-slate-300 cursor-pointer"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-medium pt-1">
                  <input
                    type="checkbox"
                    checked={tileSettings.showDecorations}
                    onChange={(e) =>
                      setTileSettings((p) => ({ ...p, showDecorations: e.target.checked }))
                    }
                  />
                  <span>Tampilkan kristal penanda 3D di samping petak spesial</span>
                </label>
              </div>
            )}

            {/* D. SPECIAL TILE EDITOR */}
            {activeTab === 'special' && (
              <div className="space-y-3" data-testid="section-special-tiles">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    D. Editor Petak Spesial ({specialTiles.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSpecialTiles((prev) => [
                        ...prev,
                        {
                          tileIndex: Math.min(tileCount - 1, Math.max(2, prev.length * 4 + 3)),
                          type: 'bonus',
                          label: 'Bonus Baru',
                          value: 50,
                        },
                      ])
                    }
                    className="text-xs font-semibold text-blue-600 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Petak</span>
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                  {specialTiles.map((st, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] font-semibold">Petak #</label>
                        <input
                          type="number"
                          min={1}
                          max={tileCount - 1}
                          aria-label="Nomor petak spesial"
                          value={st.tileIndex}
                          onChange={(e) => {
                            const next = [...specialTiles];
                            next[idx] = { ...st, tileIndex: Number(e.target.value) };
                            setSpecialTiles(next);
                          }}
                          className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 font-mono bg-white dark:bg-slate-800"
                        />
                        <select
                          aria-label="Jenis petak spesial"
                          value={st.type}
                          onChange={(e) => {
                            const newType = e.target.value as SpecialTileType;
                            const meta = SPECIAL_TYPES.find((t) => t.value === newType);
                            const next = [...specialTiles];
                            next[idx] = {
                              ...st,
                              type: newType,
                              value: meta?.defaultVal ?? st.value ?? 50,
                            };
                            setSpecialTiles(next);
                          }}
                          className="flex-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          {SPECIAL_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          aria-label="Hapus petak spesial"
                          onClick={() =>
                            setSpecialTiles(specialTiles.filter((_, i) => i !== idx))
                          }
                          className="p-1 text-red-600 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          placeholder="Label kustom (opsional)"
                          value={st.label ?? ''}
                          onChange={(e) => {
                            const next = [...specialTiles];
                            next[idx] = { ...st, label: e.target.value };
                            setSpecialTiles(next);
                          }}
                          className="col-span-2 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                        <input
                          type="number"
                          aria-label="Nilai efek petak"
                          value={st.value ?? 0}
                          onChange={(e) => {
                            const next = [...specialTiles];
                            next[idx] = { ...st, value: Number(e.target.value) };
                            setSpecialTiles(next);
                          }}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 font-mono bg-white dark:bg-slate-800"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* E. CAMERA SETTINGS */}
            {activeTab === 'camera' && (
              <div className="space-y-3.5" data-testid="section-camera-settings">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    E. Pengaturan Kamera 3D
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCameraSettings({ ...DEFAULT_CAMERA_SETTINGS });
                      setCameraResetCounter((c) => c + 1);
                    }}
                    className="text-xs font-semibold text-blue-600 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Kamera</span>
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">Sudut Kamera Utama</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['isometric', 'Isometrik Diorama'],
                        ['follow', 'Orang Ketiga (Ikuti Pion)'],
                        ['overview', 'Tampak Atas Menyeluruh'],
                        ['free', 'Kamera Bebas (Orbit)'],
                      ] as const
                    ).map(([preset, lbl]) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setCameraSettings((p) => ({ ...p, anglePreset: preset }));
                          setCameraResetCounter((c) => c + 1);
                        }}
                        className={`px-2.5 py-2 rounded-lg border text-xs font-semibold text-left ${
                          cameraSettings.anglePreset === preset
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Jarak Kamera</span>
                      <span className="font-mono">{cameraSettings.distance}m</span>
                    </label>
                    <input
                      type="range"
                      min={16}
                      max={46}
                      value={cameraSettings.distance}
                      onChange={(e) => {
                        setCameraSettings((p) => ({ ...p, distance: Number(e.target.value) }));
                        setCameraResetCounter((c) => c + 1);
                      }}
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Zoom Kamera</span>
                      <span className="font-mono">{cameraSettings.zoom.toFixed(2)}x</span>
                    </label>
                    <input
                      type="range"
                      min={0.65}
                      max={1.6}
                      step={0.05}
                      value={cameraSettings.zoom}
                      onChange={(e) => {
                        setCameraSettings((p) => ({ ...p, zoom: Number(e.target.value) }));
                        setCameraResetCounter((c) => c + 1);
                      }}
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Rotasi Horisontal</span>
                      <span className="font-mono">{cameraSettings.azimuthDeg}°</span>
                    </label>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={5}
                      value={cameraSettings.azimuthDeg}
                      onChange={(e) => {
                        setCameraSettings((p) => ({ ...p, azimuthDeg: Number(e.target.value) }));
                        setCameraResetCounter((c) => c + 1);
                      }}
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Kemiringan Vertikal</span>
                      <span className="font-mono">{cameraSettings.polarDeg}°</span>
                    </label>
                    <input
                      type="range"
                      min={20}
                      max={76}
                      step={2}
                      value={cameraSettings.polarDeg}
                      onChange={(e) => {
                        setCameraSettings((p) => ({ ...p, polarDeg: Number(e.target.value) }));
                        setCameraResetCounter((c) => c + 1);
                      }}
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="flex justify-between text-[11px] font-semibold mb-1">
                      <span>Perspektif Lensa (FOV)</span>
                      <span className="font-mono">{cameraSettings.fov}°</span>
                    </label>
                    <input
                      type="range"
                      min={30}
                      max={62}
                      step={2}
                      value={cameraSettings.fov}
                      onChange={(e) =>
                        setCameraSettings((p) => ({ ...p, fov: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Save Buttons */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Save className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Menyimpan Peta...'
                    : canUpdateExisting
                      ? 'Simpan Perubahan Peta'
                      : 'Simpan Peta Permainan'}
                </span>
              </button>
              {canUpdateExisting && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={(e) => handleSave(e, true)}
                  className="w-full py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Simpan sebagai Peta Baru
                </button>
              )}
            </div>
          </div>
        </form>

        {/* RIGHT: F. MAP PREVIEW + TEST PLAYER MOVEMENT + SAVED MAPS LIBRARY */}
        <div className="lg:col-span-7 space-y-4">
          <div
            ref={previewContainerRef}
            data-testid="section-map-preview"
            className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3 ${
              isFullscreen ? 'flex flex-col h-screen' : ''
            }`}
          >
            {/* Preview Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewMode('3d')}
                  className={`px-3 py-1 rounded-md font-semibold ${
                    previewMode === '3d'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Preview 3D Stylized Cartoon
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('2d')}
                  className={`px-3 py-1 rounded-md font-semibold ${
                    previewMode === '2d'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Preview 2D Stylized Cartoon
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {previewMode === '3d' && (
                  <button
                    type="button"
                    onClick={() => setCameraResetCounter((c) => c + 1)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Kamera</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={togglePreviewFullscreen}
                  aria-label="Pratinjau layar penuh"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {isFullscreen ? 'Keluar' : 'Layar Penuh'}
                  </span>
                </button>
              </div>
            </div>

            {previewMode === '3d' ? (
              <Board3DCanvas
                map={previewMap}
                players={testPlayers}
                focusPlayerId="demo_1"
                cameraPreset={cameraSettings.anglePreset}
                zoomScale={cameraSettings.zoom}
                resetSignal={cameraResetCounter}
                onWebGLUnavailable={() => setPreviewMode('2d')}
                heightClass={isFullscreen ? 'flex-1 min-h-[420px]' : 'h-[430px]'}
              />
            ) : (
              <Board2DFallback map={previewMap} players={testPlayers} focusPlayerId="demo_1" />
            )}

            {/* Test Player Movement Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="test-move-step-btn"
                  onClick={() => handleStepTestPlayer(1)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Uji Gerak Pion (+1)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStepTestPlayer(Math.floor(Math.random() * 4) + 1)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Langkah Acak
                </button>
                <button
                  type="button"
                  onClick={() => setAutoWalk((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-lg border font-semibold ${
                    autoWalk
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {autoWalk ? 'Hentikan Auto' : 'Auto Jalan'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoWalk(false);
                    setTestPosition(0);
                    setTestScore(100);
                    setTestLog('Pion uji kembali ke petak MULAI (0).');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  Reset Pion
                </button>
              </div>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                {testLog}
              </span>
            </div>
          </div>

          {/* Saved Maps Library */}
          <div>
            <h2 className="text-sm font-bold mb-2">Koleksi Peta Tersimpan ({maps.length})</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {maps.map((m) => {
                const info = MAP_THEME_INFO[m.theme] ?? MAP_THEME_INFO.fantasy;
                const thumbSrc = m.environmentImageUrl || info.defaultEnvImageUrl;
                const isCustomOwner = Boolean(currentUserId && m.teacherId === currentUserId);
                return (
                  <div
                    key={m.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border bg-white dark:bg-slate-900 transition-colors ${
                      editingMapId === m.id
                        ? 'border-blue-600 ring-1 ring-blue-600/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-blue-400'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => loadMapIntoEditor(m, false)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <div className="w-16 h-12 rounded-lg overflow-hidden shrink-0 bg-slate-200 dark:bg-slate-800">
                        {(() => {
                          const p = getEnvironmentImagePresentation(thumbSrc);
                          return (
                            <img
                              src={thumbSrc}
                              alt={m.name}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                              style={
                                p.isStockFooterClipped
                                  ? {
                                      objectPosition: p.objectPosition,
                                      transformOrigin: 'center top',
                                      transform: `scale(${p.scaleBoost})`,
                                    }
                                  : undefined
                              }
                            />
                          );
                        })()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold truncate">{m.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {info.label} · {m.tileCount} petak · {m.trackShape}
                        </div>
                      </div>
                    </button>

                    {isCustomOwner && onDeleteMap && (
                      <button
                        type="button"
                        aria-label={`Hapus peta ${m.name}`}
                        onClick={async () => {
                          await onDeleteMap(m.id);
                          if (editingMapId === m.id) {
                            setEditingMapId(null);
                            setEditingOwnerId(null);
                          }
                        }}
                        className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
