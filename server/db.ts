import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import type {
  EnvironmentImageAsset,
  GameMap,
  Question,
  Quiz,
  SpecialTileConfig,
} from '../src/shared/types';
import { MAP_THEME_INFO } from '../src/shared/avatars';
import {
  ACHIEVEMENT_DEFS,
  DEFAULT_SUBJECTS,
  INDO_PACK_QUESTIONS,
  REALISTIC_PRESET_MAPS,
  SEED_CLASSROOMS,
  SEED_MAPS,
  SEED_QUESTIONS,
  SEED_QUIZZES,
  SEED_STUDENTS,
} from './seedData';

export interface SqliteStatementLike {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

export interface SqliteDatabaseLike {
  pragma(sql: string): unknown;
  exec(sql: string): unknown;
  prepare(sql: string): SqliteStatementLike;
  transaction<T extends (...args: never[]) => unknown>(fn: T): T;
}

export function isServerlessRuntime(): boolean {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) return true;
  try {
    fs.accessSync(process.cwd(), fs.constants.W_OK);
    return false;
  } catch {
    return true;
  }
}

function resolveDatabasePath(): string {
  if (process.env.EDUZONE_DB_PATH) return process.env.EDUZONE_DB_PATH;
  const localPath = path.resolve(process.cwd(), 'eduzone.db');
  if (isServerlessRuntime()) {
    return '/tmp/eduzone.db';
  }
  return localPath;
}

let cachedDb: SqliteDatabaseLike | null | undefined;

export function getSqliteDatabase(): SqliteDatabaseLike | null {
  if (cachedDb !== undefined) return cachedDb;

  // Never load native C++ better-sqlite3 on Vercel / AWS Lambda serverless functions.
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    cachedDb = null;
    return null;
  }

  try {
    const req = createRequire(import.meta.url);
    const nativePkg = ['better', 'sqlite3'].join('-');
    const DatabaseCtor = req(nativePkg) as new (file: string) => SqliteDatabaseLike;
    const dbPath = resolveDatabasePath();
    const instance = new DatabaseCtor(dbPath);
    instance.pragma('journal_mode = WAL');
    instance.pragma('foreign_keys = ON');
    initSqliteSchemaAndSeed(instance);
    cachedDb = instance;
    return cachedDb;
  } catch (err) {
    console.warn(
      '[EduZone] SQLite native driver tidak tersedia, beralih ke Pure-JS DataStore:',
      err instanceof Error ? err.message : String(err),
    );
    cachedDb = null;
    return null;
  }
}

function initSqliteSchemaAndSeed(db: SqliteDatabaseLike): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'teacher',
      school_name TEXT DEFAULT '',
      avatar_id TEXT DEFAULT 'av_pustaka',
      bio TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS classrooms (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL,
      name TEXT NOT NULL,
      grade INTEGER NOT NULL,
      academic_year TEXT NOT NULL,
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classroom_students (
      id TEXT PRIMARY KEY,
      classroom_id TEXT NOT NULL,
      name TEXT NOT NULL,
      nis TEXT DEFAULT '',
      grade INTEGER NOT NULL,
      avatar_id TEXT NOT NULL DEFAULT 'av_harimau',
      total_points INTEGER NOT NULL DEFAULT 0,
      games_played INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      is_custom INTEGER NOT NULL DEFAULT 0,
      created_by TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL,
      type TEXT NOT NULL,
      prompt_html TEXT NOT NULL,
      passage_html TEXT DEFAULT '',
      media_url TEXT DEFAULT '',
      media_type TEXT DEFAULT 'none',
      options_json TEXT NOT NULL DEFAULT '[]',
      correct_answer_json TEXT NOT NULL DEFAULT '""',
      accepted_variations_json TEXT NOT NULL DEFAULT '[]',
      numeric_tolerance REAL NOT NULL DEFAULT 0,
      matching_pairs_json TEXT NOT NULL DEFAULT '[]',
      ordering_items_json TEXT NOT NULL DEFAULT '[]',
      explanation_html TEXT DEFAULT '',
      points INTEGER NOT NULL DEFAULT 100,
      duration_sec INTEGER NOT NULL DEFAULT 30,
      difficulty TEXT NOT NULL DEFAULT 'sedang',
      subject TEXT NOT NULL,
      grade INTEGER NOT NULL DEFAULT 4,
      semester INTEGER NOT NULL DEFAULT 1,
      topic TEXT NOT NULL DEFAULT 'Umum',
      subtopic TEXT DEFAULT '',
      curriculum TEXT NOT NULL DEFAULT 'Kurikulum Merdeka',
      learning_objective TEXT DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'verified',
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      grade INTEGER NOT NULL DEFAULT 4,
      subject TEXT NOT NULL,
      semester INTEGER NOT NULL DEFAULT 1,
      topic TEXT NOT NULL DEFAULT 'Umum',
      difficulty TEXT NOT NULL DEFAULT 'sedang',
      cover_image TEXT DEFAULT '',
      default_mode TEXT NOT NULL DEFAULT 'first_to_finish',
      duration_minutes INTEGER NOT NULL DEFAULT 15,
      shuffle_questions INTEGER NOT NULL DEFAULT 0,
      shuffle_options INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'published',
      question_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS game_maps (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      category TEXT DEFAULT 'Umum',
      theme TEXT NOT NULL,
      tile_count INTEGER NOT NULL DEFAULT 24,
      track_shape TEXT NOT NULL DEFAULT 'curved',
      primary_color TEXT NOT NULL DEFAULT '#2563EB',
      accent_color TEXT NOT NULL DEFAULT '#F59E0B',
      decor_density TEXT NOT NULL DEFAULT 'normal',
      special_tiles_json TEXT NOT NULL DEFAULT '[]',
      environment_image_url TEXT DEFAULT '',
      environment_type TEXT DEFAULT 'builtin',
      environment_settings_json TEXT DEFAULT '{}',
      terrain_settings_json TEXT DEFAULT '{}',
      lighting_settings_json TEXT DEFAULT '{}',
      camera_settings_json TEXT DEFAULT '{}',
      path_settings_json TEXT DEFAULT '{}',
      tile_settings_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS environment_images (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      theme_hint TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS game_rooms (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      quiz_id TEXT NOT NULL,
      map_id TEXT NOT NULL,
      host_id TEXT NOT NULL,
      host_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'lobby',
      settings_json TEXT NOT NULL,
      state_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      ended_at TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS answer_attempts (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      room_code TEXT NOT NULL,
      player_id TEXT NOT NULL,
      player_name TEXT NOT NULL,
      question_id TEXT NOT NULL,
      question_type TEXT NOT NULL,
      submitted_answer_json TEXT NOT NULL,
      is_correct INTEGER NOT NULL DEFAULT 0,
      pending_manual_review INTEGER NOT NULL DEFAULT 0,
      points_awarded INTEGER NOT NULL DEFAULT 0,
      elapsed_sec REAL NOT NULL DEFAULT 0,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY,
      dark_mode INTEGER NOT NULL DEFAULT 0,
      prefer_3d INTEGER NOT NULL DEFAULT 1,
      sound_enabled INTEGER NOT NULL DEFAULT 1,
      school_name TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS achievements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      icon_name TEXT NOT NULL,
      target_value INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS user_achievements (
      user_id TEXT NOT NULL,
      achievement_id TEXT NOT NULL,
      unlocked_at TEXT NOT NULL,
      PRIMARY KEY (user_id, achievement_id)
    );
  `);

  migrateGameMapsColumns(db);
  seedSqliteInitialData(db);
}

function migrateGameMapsColumns(db: SqliteDatabaseLike): void {
  const cols = db.prepare(`PRAGMA table_info(game_maps)`).all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));
  const additions: Array<[string, string]> = [
    ['description', "TEXT DEFAULT ''"],
    ['category', "TEXT DEFAULT 'Umum'"],
    ['environment_image_url', "TEXT DEFAULT ''"],
    ['environment_type', "TEXT DEFAULT 'builtin'"],
    ['environment_settings_json', "TEXT DEFAULT '{}'"],
    ['terrain_settings_json', "TEXT DEFAULT '{}'"],
    ['lighting_settings_json', "TEXT DEFAULT '{}'"],
    ['camera_settings_json', "TEXT DEFAULT '{}'"],
    ['path_settings_json', "TEXT DEFAULT '{}'"],
    ['tile_settings_json', "TEXT DEFAULT '{}'"],
  ];
  for (const [colName, colDef] of additions) {
    if (!existing.has(colName)) {
      db.exec(`ALTER TABLE game_maps ADD COLUMN ${colName} ${colDef}`);
    }
  }
}

function seedSqliteInitialData(db: SqliteDatabaseLike): void {
  const insertSubject = db.prepare(
    `INSERT OR IGNORE INTO subjects (id, name, is_custom, created_by) VALUES (?, ?, 0, NULL)`,
  );
  DEFAULT_SUBJECTS.forEach((name, idx) => {
    insertSubject.run(`subj_${idx + 1}`, name);
  });

  const insertAch = db.prepare(
    `INSERT OR IGNORE INTO achievements (id, title, description, category, icon_name, target_value) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const a of ACHIEVEMENT_DEFS) {
    insertAch.run(a.id, a.title, a.description, a.category, a.iconName, a.targetValue);
  }

  const qCount = (db.prepare(`SELECT COUNT(*) as c FROM questions`).get() as { c: number }).c;
  const now = new Date().toISOString();

  if (qCount === 0) {
    const insertQ = db.prepare(`
      INSERT INTO questions (
        id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
        options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
        matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
        difficulty, subject, grade, semester, topic, subtopic, curriculum,
        learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const q of SEED_QUESTIONS) {
      insertQ.run(
        q.id,
        q.teacherId,
        q.type,
        q.promptHtml,
        q.passageHtml ?? '',
        q.mediaUrl ?? '',
        q.mediaType ?? 'none',
        JSON.stringify(q.options ?? []),
        JSON.stringify(q.correctAnswer),
        JSON.stringify(q.acceptedVariations ?? []),
        q.numericTolerance ?? 0,
        JSON.stringify(q.matchingPairs ?? []),
        JSON.stringify(q.orderingItems ?? []),
        q.explanationHtml ?? '',
        q.points,
        q.durationSec,
        q.difficulty,
        q.subject,
        q.grade,
        q.semester,
        q.topic,
        q.subtopic ?? '',
        q.curriculum,
        q.learningObjective ?? '',
        JSON.stringify(q.tags ?? []),
        q.isFavorite ? 1 : 0,
        q.status,
        q.source ?? 'template',
        now,
        now,
      );
    }

    const insertMap = db.prepare(`
      INSERT INTO game_maps (
        id, teacher_id, name, theme, tile_count, track_shape, primary_color, accent_color, decor_density, special_tiles_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const m of SEED_MAPS) {
      insertMap.run(
        m.id,
        m.teacherId,
        m.name,
        m.theme,
        m.tileCount,
        m.trackShape,
        m.primaryColor,
        m.accentColor,
        m.decorDensity,
        JSON.stringify(m.specialTiles),
        now,
      );
    }

    const insertQuiz = db.prepare(`
      INSERT INTO quizzes (
        id, teacher_id, title, description, grade, subject, semester, topic, difficulty,
        cover_image, default_mode, duration_minutes, shuffle_questions, shuffle_options,
        status, question_ids_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const qz of SEED_QUIZZES.filter((z) => z.id !== 'quiz_indo_56')) {
      insertQuiz.run(
        qz.id,
        qz.teacherId,
        qz.title,
        qz.description,
        qz.grade,
        qz.subject,
        qz.semester,
        qz.topic,
        qz.difficulty,
        qz.coverImage ?? '',
        qz.defaultMode,
        qz.durationMinutes,
        qz.shuffleQuestions ? 1 : 0,
        qz.shuffleOptions ? 1 : 0,
        qz.status,
        JSON.stringify(qz.questionIds),
        now,
        now,
      );
    }

    const insertCls = db.prepare(
      `INSERT INTO classrooms (id, teacher_id, name, grade, academic_year, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const c of SEED_CLASSROOMS) {
      insertCls.run(c.id, c.teacherId, c.name, c.grade, c.academicYear, c.description, now);
    }

    const insertStd = db.prepare(
      `INSERT INTO classroom_students (id, classroom_id, name, nis, grade, avatar_id, total_points, games_played, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const s of SEED_STUDENTS) {
      insertStd.run(s.id, s.classroomId, s.name, s.nis, s.grade, s.avatarId, s.totalPoints, s.gamesPlayed, now);
    }
  }

  const insertPresetMap = db.prepare(`
    INSERT OR IGNORE INTO game_maps (
      id, teacher_id, name, theme, tile_count, track_shape, primary_color, accent_color, decor_density, special_tiles_json, created_at
    ) VALUES (?, 'system', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const pm of REALISTIC_PRESET_MAPS) {
    insertPresetMap.run(
      pm.id,
      pm.name,
      pm.theme,
      pm.tileCount,
      pm.trackShape,
      pm.primaryColor,
      pm.accentColor,
      pm.decorDensity,
      JSON.stringify(pm.specialTiles),
      now,
    );
  }

  const systemMaps = db
    .prepare(`SELECT id, theme FROM game_maps WHERE teacher_id = 'system'`)
    .all() as Array<{ id: string; theme: string }>;
  const updateSysMap = db.prepare(`
    UPDATE game_maps
    SET description = CASE WHEN COALESCE(description, '') = '' THEN ? ELSE description END,
        category = CASE WHEN COALESCE(category, '') = '' OR category = 'Umum' THEN ? ELSE category END,
        environment_image_url = CASE
          WHEN COALESCE(environment_image_url, '') = '' THEN ?
          WHEN id = 'map_ocean_1' AND environment_image_url = '/assets/aistudio/images__1__fb43ecc0.jpeg' THEN ?
          ELSE environment_image_url
        END,
        environment_type = CASE WHEN COALESCE(environment_type, '') = '' THEN 'builtin' ELSE environment_type END
    WHERE id = ?
  `);
  for (const sm of systemMaps) {
    const info = MAP_THEME_INFO[sm.theme as GameMap['theme']] ?? MAP_THEME_INFO.fantasy;
    updateSysMap.run(info.description, info.category, info.defaultEnvImageUrl, info.defaultEnvImageUrl, sm.id);
  }

  const insertIndoQ = db.prepare(`
    INSERT OR IGNORE INTO questions (
      id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
      options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
      matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
      difficulty, subject, grade, semester, topic, subtopic, curriculum,
      learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
    ) VALUES (?, 'system', ?, ?, ?, '', 'none', ?, ?, '[]', 0, '[]', '[]', ?, 100, 30, ?, 'Bahasa Indonesia', ?, 1, ?, '', 'Kurikulum Merdeka', '', '["bahasa indonesia","kelas 5-6"]', 1, 'verified', 'template', ?, ?)
  `);
  for (const iq of INDO_PACK_QUESTIONS) {
    insertIndoQ.run(
      iq.id,
      iq.type,
      iq.promptHtml,
      iq.passageHtml ?? '',
      JSON.stringify(iq.options),
      JSON.stringify(iq.correctAnswer),
      iq.explanationHtml ?? '',
      iq.difficulty,
      iq.grade,
      iq.topic,
      now,
      now,
    );
  }

  const indoQuiz = SEED_QUIZZES.find((z) => z.id === 'quiz_indo_56');
  if (indoQuiz) {
    db.prepare(`
      INSERT OR IGNORE INTO quizzes (
        id, teacher_id, title, description, grade, subject, semester, topic, difficulty,
        cover_image, default_mode, duration_minutes, shuffle_questions, shuffle_options,
        status, question_ids_json, created_at, updated_at
      ) VALUES (?, 'system', ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, 0, 'published', ?, ?, ?)
    `).run(
      indoQuiz.id,
      indoQuiz.title,
      indoQuiz.description,
      indoQuiz.grade,
      indoQuiz.subject,
      indoQuiz.semester,
      indoQuiz.topic,
      indoQuiz.difficulty,
      indoQuiz.defaultMode,
      indoQuiz.durationMinutes,
      JSON.stringify(indoQuiz.questionIds),
      now,
      now,
    );
  }
}

export function rowToQuestion(row: Record<string, unknown>): Question {
  return {
    id: String(row.id),
    teacherId: String(row.teacher_id),
    type: row.type as Question['type'],
    promptHtml: String(row.prompt_html),
    passageHtml: String(row.passage_html ?? ''),
    mediaUrl: String(row.media_url ?? ''),
    mediaType: (row.media_type as Question['mediaType']) ?? 'none',
    options: JSON.parse(String(row.options_json || '[]')),
    correctAnswer: JSON.parse(String(row.correct_answer_json || '""')),
    acceptedVariations: JSON.parse(String(row.accepted_variations_json || '[]')),
    numericTolerance: Number(row.numeric_tolerance ?? 0),
    matchingPairs: JSON.parse(String(row.matching_pairs_json || '[]')),
    orderingItems: JSON.parse(String(row.ordering_items_json || '[]')),
    explanationHtml: String(row.explanation_html ?? ''),
    points: Number(row.points ?? 100),
    durationSec: Number(row.duration_sec ?? 30),
    difficulty: (row.difficulty as Question['difficulty']) ?? 'sedang',
    subject: String(row.subject),
    grade: Number(row.grade ?? 4),
    semester: (Number(row.semester) === 2 ? 2 : 1) as 1 | 2,
    topic: String(row.topic ?? 'Umum'),
    subtopic: String(row.subtopic ?? ''),
    curriculum: String(row.curriculum ?? 'Kurikulum Merdeka'),
    learningObjective: String(row.learning_objective ?? ''),
    tags: JSON.parse(String(row.tags_json || '[]')),
    isFavorite: Boolean(row.is_favorite),
    status: (row.status as Question['status']) ?? 'verified',
    source: (row.source as Question['source']) ?? 'manual',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToQuiz(row: Record<string, unknown>): Quiz {
  return {
    id: String(row.id),
    teacherId: String(row.teacher_id),
    title: String(row.title),
    description: String(row.description ?? ''),
    grade: Number(row.grade ?? 4),
    subject: String(row.subject),
    semester: (Number(row.semester) === 2 ? 2 : 1) as 1 | 2,
    topic: String(row.topic ?? 'Umum'),
    difficulty: (row.difficulty as Quiz['difficulty']) ?? 'sedang',
    coverImage: String(row.cover_image ?? ''),
    defaultMode: (row.default_mode as Quiz['defaultMode']) ?? 'first_to_finish',
    durationMinutes: Number(row.duration_minutes ?? 15),
    shuffleQuestions: Boolean(row.shuffle_questions),
    shuffleOptions: Boolean(row.shuffle_options),
    status: (row.status as Quiz['status']) ?? 'published',
    questionIds: JSON.parse(String(row.question_ids_json || '[]')),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  try {
    if (!raw || typeof raw !== 'string') return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function rowToGameMap(row: Record<string, unknown>): GameMap {
  const theme = (row.theme as GameMap['theme']) || 'fantasy';
  const info = MAP_THEME_INFO[theme] ?? MAP_THEME_INFO.fantasy;
  const envUrl = String(row.environment_image_url ?? '').trim() || info.defaultEnvImageUrl;
  const envSettings = safeParseJson<GameMap['environmentSettings']>(row.environment_settings_json, undefined);
  const terrainSettings = safeParseJson<GameMap['terrainSettings']>(row.terrain_settings_json, undefined);
  const lightingSettings = safeParseJson<GameMap['lightingSettings']>(row.lighting_settings_json, undefined);
  const cameraSettings = safeParseJson<GameMap['cameraSettings']>(row.camera_settings_json, undefined);
  const pathSettings = safeParseJson<GameMap['pathSettings']>(row.path_settings_json, undefined);
  const tileSettings = safeParseJson<GameMap['tileSettings']>(row.tile_settings_json, undefined);

  return {
    id: String(row.id),
    teacherId: String(row.teacher_id),
    name: String(row.name),
    description: String(row.description ?? '') || info.description,
    category: String(row.category ?? '') || info.category,
    theme,
    tileCount: Number(row.tile_count ?? 24),
    trackShape: (row.track_shape as GameMap['trackShape']) ?? 'curved',
    primaryColor: String(row.primary_color ?? '#2563EB'),
    accentColor: String(row.accent_color ?? '#F59E0B'),
    decorDensity: (row.decor_density as GameMap['decorDensity']) ?? 'normal',
    specialTiles: JSON.parse(String(row.special_tiles_json || '[]')) as SpecialTileConfig[],
    environmentImageUrl: envUrl,
    environmentType: (row.environment_type as GameMap['environmentType']) || 'builtin',
    environmentSettings: envSettings && Object.keys(envSettings).length > 0 ? envSettings : undefined,
    terrainSettings: terrainSettings && Object.keys(terrainSettings).length > 0 ? terrainSettings : undefined,
    lightingSettings: lightingSettings && Object.keys(lightingSettings).length > 0 ? lightingSettings : undefined,
    cameraSettings: cameraSettings && Object.keys(cameraSettings).length > 0 ? cameraSettings : undefined,
    pathSettings: pathSettings && Object.keys(pathSettings).length > 0 ? pathSettings : undefined,
    tileSettings: tileSettings && Object.keys(tileSettings).length > 0 ? tileSettings : undefined,
    createdAt: String(row.created_at),
  };
}

export function rowToEnvironmentImage(row: Record<string, unknown>): EnvironmentImageAsset {
  return {
    id: String(row.id),
    teacherId: String(row.teacher_id),
    name: String(row.name),
    url: String(row.url),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    themeHint: (String(row.theme_hint ?? '') as EnvironmentImageAsset['themeHint']) || '',
    isBuiltin: false,
    createdAt: String(row.created_at),
  };
}
