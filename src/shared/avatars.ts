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
} from './types';

export type AvatarCategory =
  | 'Hewan'
  | 'Robot'
  | 'Petualang'
  | 'Fantasi'
  | 'Sains'
  | 'Edukasi';

export type AvatarArchetype =
  | 'animal'
  | 'robot'
  | 'explorer'
  | 'wizard'
  | 'scientist'
  | 'scholar';

export interface AvatarDef {
  id: string;
  name: string;
  category: AvatarCategory;
  archetype: AvatarArchetype;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  accessory: 'ears' | 'antenna' | 'hat' | 'crown' | 'goggles' | 'cap';
}

export const AVATAR_CATALOG: AvatarDef[] = [
  // Hewan (4)
  { id: 'av_harimau', name: 'Rimba Harimau', category: 'Hewan', archetype: 'animal', primaryColor: '#EA580C', secondaryColor: '#FEF3C7', accentColor: '#1E293B', accessory: 'ears' },
  { id: 'av_komodo', name: 'Nusa Komodo', category: 'Hewan', archetype: 'animal', primaryColor: '#059669', secondaryColor: '#D1FAE5', accentColor: '#064E3B', accessory: 'ears' },
  { id: 'av_panda', name: 'Bima Panda', category: 'Hewan', archetype: 'animal', primaryColor: '#334155', secondaryColor: '#F8FAFC', accentColor: '#0F172A', accessory: 'ears' },
  { id: 'av_rubah', name: 'Kancil Cerdik', category: 'Hewan', archetype: 'animal', primaryColor: '#D97706', secondaryColor: '#FFEDD5', accentColor: '#7C2D12', accessory: 'ears' },

  // Robot (4)
  { id: 'av_robo_cobalt', name: 'Bibo Bot', category: 'Robot', archetype: 'robot', primaryColor: '#2563EB', secondaryColor: '#DBEAFE', accentColor: '#F59E0B', accessory: 'antenna' },
  { id: 'av_robo_emerald', name: 'Zeta Hijau', category: 'Robot', archetype: 'robot', primaryColor: '#0D9488', secondaryColor: '#CCFBF1', accentColor: '#FACC15', accessory: 'antenna' },
  { id: 'av_robo_coral', name: 'Klara Mecha', category: 'Robot', archetype: 'robot', primaryColor: '#E11D48', secondaryColor: '#FFE4E6', accentColor: '#38BDF8', accessory: 'antenna' },
  { id: 'av_robo_amber', name: 'Volt Kuning', category: 'Robot', archetype: 'robot', primaryColor: '#D97706', secondaryColor: '#FEF9C3', accentColor: '#1D4ED8', accessory: 'antenna' },

  // Petualang (4)
  { id: 'av_pendaki', name: 'Raka Rimba', category: 'Petualang', archetype: 'explorer', primaryColor: '#15803D', secondaryColor: '#FEF3C7', accentColor: '#B45309', accessory: 'hat' },
  { id: 'av_pelaut', name: 'Samudra Biru', category: 'Petualang', archetype: 'explorer', primaryColor: '#0284C7', secondaryColor: '#E0F2FE', accentColor: '#F59E0B', accessory: 'hat' },
  { id: 'av_astronot', name: 'Bintang Orbit', category: 'Petualang', archetype: 'explorer', primaryColor: '#4F46E5', secondaryColor: '#E0E7FF', accentColor: '#F97316', accessory: 'goggles' },
  { id: 'av_penjelajah', name: 'Sari Kompas', category: 'Petualang', archetype: 'explorer', primaryColor: '#B45309', secondaryColor: '#FEF3C7', accentColor: '#059669', accessory: 'hat' },

  // Fantasi (4)
  { id: 'av_penyihir', name: 'Awan Penyihir', category: 'Fantasi', archetype: 'wizard', primaryColor: '#7C3AED', secondaryColor: '#EDE9FE', accentColor: '#FBBF24', accessory: 'crown' },
  { id: 'av_kesatria', name: 'Satria Baja', category: 'Fantasi', archetype: 'wizard', primaryColor: '#475569', secondaryColor: '#E2E8F0', accentColor: '#DC2626', accessory: 'crown' },
  { id: 'av_naga', name: 'Naga Zamrud', category: 'Fantasi', archetype: 'wizard', primaryColor: '#047857', secondaryColor: '#D1FAE5', accentColor: '#F59E0B', accessory: 'crown' },
  { id: 'av_peri', name: 'Kirana Cahaya', category: 'Fantasi', archetype: 'wizard', primaryColor: '#DB2777', secondaryColor: '#FCE7F3', accentColor: '#FBBF24', accessory: 'crown' },

  // Sains (4)
  { id: 'av_kimia', name: 'Prof. Molekul', category: 'Sains', archetype: 'scientist', primaryColor: '#0891B2', secondaryColor: '#ECFEFF', accentColor: '#10B981', accessory: 'goggles' },
  { id: 'av_fisika', name: 'Newton Muda', category: 'Sains', archetype: 'scientist', primaryColor: '#1D4ED8', secondaryColor: '#EFF6FF', accentColor: '#F59E0B', accessory: 'goggles' },
  { id: 'av_biologi', name: 'Flora Peneliti', category: 'Sains', archetype: 'scientist', primaryColor: '#16A34A', secondaryColor: '#F0FDF4', accentColor: '#0284C7', accessory: 'goggles' },
  { id: 'av_astro', name: 'Galileo Kecil', category: 'Sains', archetype: 'scientist', primaryColor: '#4338CA', secondaryColor: '#EEF2FF', accentColor: '#FACC15', accessory: 'goggles' },

  // Edukasi (4)
  { id: 'av_pustaka', name: 'Duta Literasi', category: 'Edukasi', archetype: 'scholar', primaryColor: '#9333EA', secondaryColor: '#FAF5FF', accentColor: '#F59E0B', accessory: 'cap' },
  { id: 'av_matematika', name: 'Juara Hitung', category: 'Edukasi', archetype: 'scholar', primaryColor: '#2563EB', secondaryColor: '#EFF6FF', accentColor: '#EF4444', accessory: 'cap' },
  { id: 'av_seni', name: 'Pelukis Cilik', category: 'Edukasi', archetype: 'scholar', primaryColor: '#E11D48', secondaryColor: '#FFF1F2', accentColor: '#FBBF24', accessory: 'cap' },
  { id: 'av_musik', name: 'Melodi Nusantara', category: 'Edukasi', archetype: 'scholar', primaryColor: '#0D9488', secondaryColor: '#F0FDFA', accentColor: '#F97316', accessory: 'cap' },
];

export const AVATAR_COLOR_PALETTE = [
  '#2563EB',
  '#059669',
  '#EA580C',
  '#D97706',
  '#E11D48',
  '#7C3AED',
  '#0891B2',
  '#334155',
];


export const BUILTIN_ENVIRONMENT_IMAGES: EnvironmentImageAsset[] = [
  {
    id: 'env_canyon_citadel',
    teacherId: 'system',
    name: 'Ngarai Benteng & Air Terjun',
    url: '/assets/aistudio/image_e813d2b5.png',
    mimeType: 'image/png',
    sizeBytes: 0,
    themeHint: 'canyon_citadel',
    isBuiltin: true,
    createdAt: '',
  },
  {
    id: 'env_enchanted_glade',
    teacherId: 'system',
    name: 'Pondok Rimba Senja',
    url: '/assets/aistudio/image_370a1fb7.png',
    mimeType: 'image/png',
    sizeBytes: 0,
    themeHint: 'enchanted_glade',
    isBuiltin: true,
    createdAt: '',
  },
  {
    id: 'env_lantern_village',
    teacherId: 'system',
    name: 'Desa Lentera Pegunungan',
    url: '/assets/aistudio/image_c4e0f60f.png',
    mimeType: 'image/png',
    sizeBytes: 0,
    themeHint: 'lantern_village',
    isBuiltin: true,
    createdAt: '',
  },
  {
    id: 'env_jungle_glade',
    teacherId: 'system',
    name: 'Lembah Rimba Tropis',
    url: '/assets/aistudio/jungle-background-forest-nature-scene-futuristic-generative-ai_191095-556_185e279b.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 0,
    themeHint: 'forest',
    isBuiltin: true,
    createdAt: '',
  },
  {
    id: 'env_tropical_coast',
    teacherId: 'system',
    name: 'Pantai Tropis & Samudra Biru',
    url: '/assets/aistudio/images__1__fb43ecc0.jpeg',
    mimeType: 'image/jpeg',
    sizeBytes: 0,
    themeHint: 'tropical',
    isBuiltin: true,
    createdAt: '',
  },
  {
    id: 'env_coral_reef',
    teacherId: 'system',
    name: 'Terumbu Karang Ceria Bawah Laut',
    url: '/src/assets/images/map_thumb_ocean_1796116657966.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 0,
    themeHint: 'ocean',
    isBuiltin: true,
    createdAt: '',
  },
  {
    id: 'env_fantasy_kingdom',
    teacherId: 'system',
    name: 'Kerajaan Pulau Pengetahuan',
    url: '/src/assets/images/map_thumb_fantasy_1796116656748.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 0,
    themeHint: 'fantasy',
    isBuiltin: true,
    createdAt: '',
  },
  {
    id: 'env_space_orbit',
    teacherId: 'system',
    name: 'Ekspedisi Orbit Galaksi',
    url: '/src/assets/images/map_thumb_space_1796116657555.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 0,
    themeHint: 'space',
    isBuiltin: true,
    createdAt: '',
  },
  {
    id: 'env_tropical_creek',
    teacherId: 'system',
    name: 'Sungai Palem & Oase Rimba',
    url: '/assets/aistudio/Bf5Zd4YhCGALoIJ4cSNX3IV4SPr_x4rGIbwvopRF877JStZ8GFB49SF7z10bpou4oZTOI154PLnqHbOy4ty5ZhPYCSMxerOJ8x1voWJ9vWWgfPzSQ0ckNGe6P1tWWZODzCcp9ncFGE9ny7QZJfAAVH9NrMbgNYFhg1JcIYY6sBFQfhRKh49jduE3BeF9M6Ss_4eb64c15.jfif',
    mimeType: 'image/jpeg',
    sizeBytes: 0,
    themeHint: 'science',
    isBuiltin: true,
    createdAt: '',
  },
];

export const MAP_THEME_INFO: Record<
  GameMapTheme,
  {
    label: string;
    description: string;
    category: string;
    skyColor: string;
    fogColor: string;
    groundColor: string;
    tileColor: string;
    accentColor: string;
    thumbUrl?: string;
    defaultEnvImageUrl: string;
    defaultLightingPreset: MapLightingSettings['preset'];
    defaultSurfaceStyle: MapTerrainSettings['surfaceStyle'];
    defaultPathFinish: MapPathSettings['materialFinish'];
    defaultTileStyle: MapTileSettings['tileStyle'];
  }
> = {
  canyon_citadel: {
    label: 'Ngarai Benteng & Air Terjun',
    description: 'Lembah tebing batu pasir, jembatan lengkung batu, sungai jernih, dan benteng berkubah biru.',
    category: 'Petualangan',
    skyColor: '#38bdf8',
    fogColor: '#bae6fd',
    groundColor: '#5c9438',
    tileColor: '#fef3c7',
    accentColor: '#c2410c',
    thumbUrl: '/assets/aistudio/image_e813d2b5.png',
    defaultEnvImageUrl: '/assets/aistudio/image_e813d2b5.png',
    defaultLightingPreset: 'golden_hour',
    defaultSurfaceStyle: 'stone',
    defaultPathFinish: 'sandstone',
    defaultTileStyle: 'beveled_stone',
  },
  enchanted_glade: {
    label: 'Pondok Rimba Senja',
    description: 'Hutan senja hangat dengan pondok kayu bercahaya, jalan setapak batu, dan jamur menyala.',
    category: 'Literasi & Cerita',
    skyColor: '#0f172a',
    fogColor: '#1e293b',
    groundColor: '#1e4620',
    tileColor: '#e2e8f0',
    accentColor: '#f59e0b',
    thumbUrl: '/assets/aistudio/image_370a1fb7.png',
    defaultEnvImageUrl: '/assets/aistudio/image_370a1fb7.png',
    defaultLightingPreset: 'twilight',
    defaultSurfaceStyle: 'natural',
    defaultPathFinish: 'moss',
    defaultTileStyle: 'wooden_plank',
  },
  lantern_village: {
    label: 'Desa Lentera Pegunungan',
    description: 'Jalan desa pegunungan berbatu dengan rumah beratap genteng merah dan gerbang lentera.',
    category: 'Budaya & Sejarah',
    skyColor: '#7dd3fc',
    fogColor: '#e0f2fe',
    groundColor: '#9a7b4f',
    tileColor: '#f5f5f4',
    accentColor: '#b91c1c',
    thumbUrl: '/assets/aistudio/image_c4e0f60f.png',
    defaultEnvImageUrl: '/assets/aistudio/image_c4e0f60f.png',
    defaultLightingPreset: 'daylight',
    defaultSurfaceStyle: 'stone',
    defaultPathFinish: 'stone',
    defaultTileStyle: 'beveled_stone',
  },
  fantasy: {
    label: 'Dunia Fantasi',
    description: 'Pulau kastil pengetahuan di atas awan dengan jembatan batu dan lembah hijau.',
    category: 'Petualangan',
    skyColor: '#60a5fa',
    fogColor: '#dbeafe',
    groundColor: '#4ade80',
    tileColor: '#fef3c7',
    accentColor: '#7c3aed',
    thumbUrl: '/src/assets/images/map_thumb_fantasy_1796116656748.jpg',
    defaultEnvImageUrl: '/src/assets/images/map_thumb_fantasy_1796116656748.jpg',
    defaultLightingPreset: 'daylight',
    defaultSurfaceStyle: 'natural',
    defaultPathFinish: 'stone',
    defaultTileStyle: 'beveled_stone',
  },
  forest: {
    label: 'Hutan Petualangan',
    description: 'Rimba tropis Nusantara bermandikan sinar matahari, bebatuan berlumut, dan palem alami.',
    category: 'Sains & Alam',
    skyColor: '#d9f99d',
    fogColor: '#dcfce7',
    groundColor: '#4d7c0f',
    tileColor: '#fef3c7',
    accentColor: '#15803d',
    thumbUrl: '/assets/aistudio/jungle-background-forest-nature-scene-futuristic-generative-ai_191095-556_185e279b.jpg',
    defaultEnvImageUrl: '/assets/aistudio/jungle-background-forest-nature-scene-futuristic-generative-ai_191095-556_185e279b.jpg',
    defaultLightingPreset: 'golden_hour',
    defaultSurfaceStyle: 'natural',
    defaultPathFinish: 'moss',
    defaultTileStyle: 'wooden_plank',
  },
  city: {
    label: 'Kota Pendidikan',
    description: 'Kawasan taman kota modern berjalur batu rapi dengan paviliun perpustakaan.',
    category: 'Umum',
    skyColor: '#bae6fd',
    fogColor: '#e2e8f0',
    groundColor: '#94a3b8',
    tileColor: '#f8fafc',
    accentColor: '#2563eb',
    thumbUrl: '/assets/aistudio/image_c4e0f60f.png',
    defaultEnvImageUrl: '/assets/aistudio/image_c4e0f60f.png',
    defaultLightingPreset: 'daylight',
    defaultSurfaceStyle: 'stone',
    defaultPathFinish: 'stone',
    defaultTileStyle: 'beveled_stone',
  },
  ocean: {
    label: 'Dunia Bawah Laut',
    description: 'Terumbu karang ceria dengan anemon warna-warni, pasir laut jernih, dan jalur petualangan.',
    category: 'Sains & Alam',
    skyColor: '#38bdf8',
    fogColor: '#bae6fd',
    groundColor: '#0ea5e9',
    tileColor: '#fef9c3',
    accentColor: '#0284c7',
    thumbUrl: '/src/assets/images/map_thumb_ocean_1796116657966.jpg',
    defaultEnvImageUrl: '/src/assets/images/map_thumb_ocean_1796116657966.jpg',
    defaultLightingPreset: 'daylight',
    defaultSurfaceStyle: 'sand',
    defaultPathFinish: 'wood',
    defaultTileStyle: 'wooden_plank',
  },
  space: {
    label: 'Luar Angkasa',
    description: 'Stasiun orbit galaksi dengan planet bercincin, nebula kosmik, dan lintasan energi.',
    category: 'Sains & Alam',
    skyColor: '#0f172a',
    fogColor: '#1e1b4b',
    groundColor: '#1e293b',
    tileColor: '#38bdf8',
    accentColor: '#f59e0b',
    thumbUrl: '/src/assets/images/map_thumb_space_1796116657555.jpg',
    defaultEnvImageUrl: '/src/assets/images/map_thumb_space_1796116657555.jpg',
    defaultLightingPreset: 'cosmic',
    defaultSurfaceStyle: 'cyber',
    defaultPathFinish: 'cyber',
    defaultTileStyle: 'neon_plate',
  },
  tropical: {
    label: 'Pulau Tropis',
    description: 'Pantai tropis cerah dengan pohon kelapa melengkung, ombak biru kehijauan, dan tebing karang.',
    category: 'Petualangan',
    skyColor: '#7dd3fc',
    fogColor: '#e0f2fe',
    groundColor: '#fde68a',
    tileColor: '#ffffff',
    accentColor: '#ea580c',
    thumbUrl: '/assets/aistudio/images__1__fb43ecc0.jpeg',
    defaultEnvImageUrl: '/assets/aistudio/images__1__fb43ecc0.jpeg',
    defaultLightingPreset: 'daylight',
    defaultSurfaceStyle: 'sand',
    defaultPathFinish: 'wood',
    defaultTileStyle: 'wooden_plank',
  },
  science: {
    label: 'Dunia Sains',
    description: 'Taman riset alam dengan kubah observatorium kaca, aliran sungai jernih, dan jalur eksperimen.',
    category: 'Sains & Alam',
    skyColor: '#cffafe',
    fogColor: '#ecfeff',
    groundColor: '#6ee7b7',
    tileColor: '#ffffff',
    accentColor: '#0891b2',
    thumbUrl: '/assets/aistudio/Bf5Zd4YhCGALoIJ4cSNX3IV4SPr_x4rGIbwvopRF877JStZ8GFB49SF7z10bpou4oZTOI154PLnqHbOy4ty5ZhPYCSMxerOJ8x1voWJ9vWWgfPzSQ0ckNGe6P1tWWZODzCcp9ncFGE9ny7QZJfAAVH9NrMbgNYFhg1JcIYY6sBFQfhRKh49jduE3BeF9M6Ss_4eb64c15.jfif',
    defaultEnvImageUrl: '/assets/aistudio/Bf5Zd4YhCGALoIJ4cSNX3IV4SPr_x4rGIbwvopRF877JStZ8GFB49SF7z10bpou4oZTOI154PLnqHbOy4ty5ZhPYCSMxerOJ8x1voWJ9vWWgfPzSQ0ckNGe6P1tWWZODzCcp9ncFGE9ny7QZJfAAVH9NrMbgNYFhg1JcIYY6sBFQfhRKh49jduE3BeF9M6Ss_4eb64c15.jfif',
    defaultLightingPreset: 'daylight',
    defaultSurfaceStyle: 'natural',
    defaultPathFinish: 'stone',
    defaultTileStyle: 'emerald_pad',
  },
  math: {
    label: 'Dunia Matematika',
    description: 'Taman geometri dengan gerbang angka, menara jam batu, dan lintasan simetris.',
    category: 'Matematika',
    skyColor: '#dbeafe',
    fogColor: '#eff6ff',
    groundColor: '#86efac',
    tileColor: '#fef3c7',
    accentColor: '#1d4ed8',
    thumbUrl: '/src/assets/images/map_thumb_fantasy_1796116656748.jpg',
    defaultEnvImageUrl: '/src/assets/images/map_thumb_fantasy_1796116656748.jpg',
    defaultLightingPreset: 'daylight',
    defaultSurfaceStyle: 'stone',
    defaultPathFinish: 'stone',
    defaultTileStyle: 'beveled_stone',
  },
};

export const DEFAULT_ENVIRONMENT_SETTINGS: MapEnvironmentSettings = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  horizonBlend: 0.72,
  skyDomeVisible: true,
};

export const DEFAULT_TERRAIN_SETTINGS: MapTerrainSettings = {
  relief: 'gentle',
  roughness: 0.85,
  surfaceStyle: 'natural',
};

export const DEFAULT_LIGHTING_SETTINGS: MapLightingSettings = {
  preset: 'daylight',
  intensity: 1.0,
  sunAzimuthDeg: 42,
};

export const DEFAULT_CAMERA_SETTINGS: MapCameraSettings = {
  anglePreset: 'isometric',
  distance: 23.5,
  zoom: 1,
  azimuthDeg: 24,
  polarDeg: 68,
  fov: 45,
};

export const DEFAULT_PATH_SETTINGS: MapPathSettings = {
  width: 1.05,
  elevation: 0.14,
  tileSpacing: 1.0,
  materialFinish: 'stone',
};

export const DEFAULT_TILE_SETTINGS: MapTileSettings = {
  tileSize: 1.0,
  tileStyle: 'beveled_stone',
  showDecorations: true,
};

export function resolveMapSettings(map: GameMap): {
  environmentImageUrl: string;
  environmentSettings: MapEnvironmentSettings;
  terrainSettings: MapTerrainSettings;
  lightingSettings: MapLightingSettings;
  cameraSettings: MapCameraSettings;
  pathSettings: MapPathSettings;
  tileSettings: MapTileSettings;
} {
  const info = MAP_THEME_INFO[map.theme] ?? MAP_THEME_INFO.fantasy;
  return {
    environmentImageUrl: map.environmentImageUrl || info.defaultEnvImageUrl,
    environmentSettings: { ...DEFAULT_ENVIRONMENT_SETTINGS, ...(map.environmentSettings ?? {}) },
    terrainSettings: {
      ...DEFAULT_TERRAIN_SETTINGS,
      surfaceStyle: info.defaultSurfaceStyle,
      ...(map.terrainSettings ?? {}),
    },
    lightingSettings: {
      ...DEFAULT_LIGHTING_SETTINGS,
      preset: info.defaultLightingPreset,
      ...(map.lightingSettings ?? {}),
    },
    cameraSettings: { ...DEFAULT_CAMERA_SETTINGS, ...(map.cameraSettings ?? {}) },
    pathSettings: {
      ...DEFAULT_PATH_SETTINGS,
      materialFinish: info.defaultPathFinish,
      ...(map.pathSettings ?? {}),
    },
    tileSettings: {
      ...DEFAULT_TILE_SETTINGS,
      tileStyle: info.defaultTileStyle,
      ...(map.tileSettings ?? {}),
    },
  };
}

export function getAvatarById(id: string): AvatarDef {
  return AVATAR_CATALOG.find((a) => a.id === id) ?? AVATAR_CATALOG[0];
}
