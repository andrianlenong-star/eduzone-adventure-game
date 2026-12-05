export type UserRole = 'admin' | 'teacher' | 'student';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  schoolName?: string;
  avatarId?: string;
  bio?: string;
  createdAt: string;
}

export interface Classroom {
  id: string;
  teacherId: string;
  name: string;
  grade: number; // 1-6
  academicYear: string;
  description?: string;
  studentCount?: number;
  createdAt: string;
}

export interface StudentRecord {
  id: string;
  classroomId: string;
  classroomName?: string;
  name: string;
  nis?: string;
  grade: number;
  avatarId: string;
  totalPoints: number;
  gamesPlayed: number;
  createdAt: string;
}

export interface Subject {
  id: string;
  name: string;
  isCustom: boolean;
  createdBy?: string | null;
}

export type QuestionType =
  | 'multiple_choice'
  | 'complex_multiple_choice'
  | 'true_false'
  | 'short_answer'
  | 'numeric'
  | 'matching'
  | 'ordering'
  | 'open_ended'
  | 'media_question'
  | 'reading_passage';

export type QuestionStatus = 'draft' | 'needs_review' | 'verified' | 'archived';

export type DifficultyLevel = 'mudah' | 'sedang' | 'sulit';

export interface MatchingPair {
  id: string;
  left: string;
  right: string;
}

export interface QuestionOption {
  id: string;
  label: string;
  text: string; // HTML or plain text
}

export interface Question {
  id: string;
  teacherId: string;
  type: QuestionType;
  promptHtml: string;
  passageHtml?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'audio' | 'none';
  options: QuestionOption[];
  correctAnswer: unknown; // string | string[] | boolean | { value: number; tolerance: number } | Record<string, string>
  acceptedVariations?: string[];
  numericTolerance?: number;
  matchingPairs?: MatchingPair[];
  orderingItems?: string[];
  explanationHtml?: string;
  points: number;
  durationSec: number;
  difficulty: DifficultyLevel;
  subject: string;
  grade: number;
  semester: 1 | 2;
  topic: string;
  subtopic?: string;
  curriculum: string;
  learningObjective?: string;
  tags: string[];
  isFavorite: boolean;
  status: QuestionStatus;
  source?: 'manual' | 'ai_generator' | 'smart_import' | 'template';
  createdAt: string;
  updatedAt: string;
}

export interface Quiz {
  id: string;
  teacherId: string;
  title: string;
  description: string;
  grade: number;
  subject: string;
  semester: 1 | 2;
  topic: string;
  difficulty: DifficultyLevel;
  coverImage?: string;
  defaultMode: GameMode;
  durationMinutes: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  status: 'draft' | 'published' | 'archived';
  questionIds: string[];
  questions?: Question[];
  createdAt: string;
  updatedAt: string;
}

export type GameMapTheme =
  | 'canyon_citadel'
  | 'enchanted_glade'
  | 'lantern_village'
  | 'fantasy'
  | 'forest'
  | 'city'
  | 'ocean'
  | 'space'
  | 'tropical'
  | 'science'
  | 'math';

export type TrackShape = 'curved' | 'spiral' | 'island_loop' | 'zigzag' | 'straight';

export type SpecialTileType =
  | 'normal'
  | 'bonus'
  | 'gift'
  | 'challenge'
  | 'back'
  | 'forward'
  | 'rest'
  | 'extra_question'
  | 'second_chance';

export interface SpecialTileConfig {
  tileIndex: number; // 1..tileCount
  type: SpecialTileType;
  label?: string;
  value?: number;
}

export interface EnvironmentImageAsset {
  id: string;
  teacherId: string;
  name: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  themeHint?: GameMapTheme | '';
  isBuiltin?: boolean;
  createdAt: string;
}

export interface MapEnvironmentSettings {
  offsetX: number; // -0.5 .. 0.5
  offsetY: number; // -0.5 .. 0.5
  scale: number; // 0.6 .. 1.8
  horizonBlend: number; // 0.1 .. 1.0
  skyDomeVisible: boolean;
}

export interface MapTerrainSettings {
  relief: 'flat' | 'gentle' | 'dramatic';
  roughness: number; // 0.2 .. 1.0
  surfaceStyle: 'natural' | 'stone' | 'sand' | 'wood' | 'cyber';
}

export interface MapLightingSettings {
  preset: 'daylight' | 'golden_hour' | 'twilight' | 'cosmic';
  intensity: number; // 0.5 .. 2.0
  sunAzimuthDeg: number; // 0 .. 360
}

export interface MapCameraSettings {
  anglePreset: 'isometric' | 'follow' | 'overview' | 'free';
  distance: number; // 14 .. 48
  zoom: number; // 0.6 .. 1.8
  azimuthDeg: number; // -180 .. 180
  polarDeg: number; // 18 .. 78
  fov: number; // 30 .. 65
}

export interface MapPathSettings {
  width: number; // 0.6 .. 1.8
  elevation: number; // 0.05 .. 1.5
  tileSpacing: number; // 0.75 .. 1.4
  materialFinish: 'stone' | 'wood' | 'sandstone' | 'moss' | 'cyber';
}

export interface MapTileSettings {
  tileSize: number; // 0.75 .. 1.35
  tileStyle: 'beveled_stone' | 'wooden_plank' | 'emerald_pad' | 'neon_plate';
  showDecorations: boolean;
}

export interface GameMap {
  id: string;
  teacherId: string;
  name: string;
  description?: string;
  category?: string;
  theme: GameMapTheme;
  tileCount: number; // 20..60
  trackShape: TrackShape;
  primaryColor: string;
  accentColor: string;
  decorDensity: 'minimal' | 'normal' | 'lush';
  specialTiles: SpecialTileConfig[];
  environmentImageUrl?: string;
  environmentType?: 'builtin' | 'custom_upload' | 'procedural';
  environmentSettings?: MapEnvironmentSettings;
  terrainSettings?: MapTerrainSettings;
  lightingSettings?: MapLightingSettings;
  cameraSettings?: MapCameraSettings;
  pathSettings?: MapPathSettings;
  tileSettings?: MapTileSettings;
  createdAt: string;
}

export type GameMode =
  | 'first_to_finish'
  | 'highest_score'
  | 'party'
  | 'practice'
  | 'homework'
  | 'assessment';

export type PowerUpType =
  | 'double_move'
  | 'extra_time'
  | 'shield'
  | 'skip_penalty'
  | 'bonus_points';

export type PacingMode = 'host_paced' | 'self_paced';

export interface RoomSettings {
  mode: GameMode;
  pacing: PacingMode;
  stepsOnCorrect: number;
  penaltyOnWrong: number;
  speedBonusEnabled: boolean;
  specialTilesEnabled: boolean;
  powerUpsEnabled: boolean;
  maxPlayers: number;
  maxAttempts: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  hideAnswerKeys: boolean;
  defaultTimeLimitSec: number;
  whiteboardMode?: boolean;
}

export interface RoomPlayer {
  id: string;
  name: string;
  avatarId: string;
  color: string;
  position: number; // 0..tileCount
  score: number;
  correctCount: number;
  wrongCount: number;
  streak: number;
  currentQuestionIndex: number;
  finishedAt?: string | null;
  connected: boolean;
  restNextTurn?: boolean;
  hasSecondChance?: boolean;
  powerUps: Record<PowerUpType, number>;
  activePowerUp?: PowerUpType | null;
  lastEvent?: string | null;
  lastOutcome?: 'correct' | 'wrong' | 'pending' | null;
}

export type RoomStatus = 'lobby' | 'playing' | 'paused' | 'ended';

export interface GameRoomState {
  id: string;
  code: string;
  quizId: string;
  quizTitle: string;
  mapId: string;
  map: GameMap;
  hostId: string;
  hostName: string;
  status: RoomStatus;
  settings: RoomSettings;
  hostQuestionIndex: number;
  totalQuestions: number;
  players: RoomPlayer[];
  activeTurnPlayerIndex?: number;
  questionIds: string[];
  startedAt?: string | null;
  endedAt?: string | null;
  createdAt: string;
}

export interface AnswerSubmissionPayload {
  roomCode: string;
  playerId: string;
  playerToken: string;
  questionId: string;
  questionIndex: number;
  answer: unknown;
  elapsedSec: number;
  usedPowerUp?: PowerUpType | null;
  idempotencyKey: string;
}

export interface AnswerResult {
  accepted: boolean;
  duplicate?: boolean;
  isCorrect: boolean;
  pendingManualReview?: boolean;
  pointsAwarded: number;
  stepsMoved: number;
  previousPosition: number;
  newPosition: number;
  specialTileTriggered?: SpecialTileConfig | null;
  message: string;
  explanationHtml?: string;
  correctAnswerDisplay?: string;
  finished?: boolean;
}

export interface ImportedQuestionCandidate {
  tempId: string;
  numberLabel: string;
  promptHtml: string;
  passageHtml?: string;
  type: QuestionType;
  options: QuestionOption[];
  correctAnswer: unknown;
  aiSuggestedAnswer?: unknown;
  explanationHtml?: string;
  points: number;
  durationSec: number;
  difficulty: DifficultyLevel;
  subject: string;
  grade: number;
  topic: string;
  mediaDataUrls?: string[];
  extractionStatus: 'ok' | 'missing_key' | 'needs_review' | 'failed';
  confidence: number; // 0..100
  warnings: string[];
  approved: boolean;
  aiSuggestionNotice?: string;
}

export interface ImportSummary {
  uploadedFilesCount: number;
  parsedFilesCount: number;
  ocrRequiredFilesCount: number;
  totalDetected: number;
  successCount: number;
  needsReviewCount: number;
  missingKeyCount: number;
  failedCount: number;
  savedCount: number;
  fileNames: string[];
  ocrNotice?: string;
  aiStatusNotice?: string;
  diagnostics?: string[];
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  category: 'guru' | 'siswa' | 'game';
  iconName: string;
  targetValue: number;
  unlocked?: boolean;
  progress?: number;
}
