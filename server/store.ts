import crypto from 'crypto';
import fs from 'fs';
import type {
  AchievementDef,
  Classroom,
  EnvironmentImageAsset,
  GameMap,
  GameRoomState,
  Question,
  Quiz,
  StudentRecord,
  Subject,
  UserProfile,
  UserRole,
} from '../src/shared/types';
import { MAP_THEME_INFO } from '../src/shared/avatars';
import {
  getSqliteDatabase,
  isServerlessRuntime,
  rowToEnvironmentImage,
  rowToGameMap,
  rowToQuestion,
  rowToQuiz,
  type SqliteDatabaseLike,
} from './db';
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

export interface StoredUserRecord extends UserProfile {
  passwordHash: string;
}

export interface StoredAttempt {
  id: string;
  roomId: string;
  roomCode: string;
  playerId: string;
  playerName: string;
  questionId: string;
  questionType: string;
  submittedAnswerJson: string;
  isCorrect: number;
  pendingManualReview: number;
  pointsAwarded: number;
  elapsedSec: number;
  idempotencyKey: string;
  createdAt: string;
}

export interface StoredRoomRecord {
  id: string;
  code: string;
  quizId: string;
  mapId: string;
  hostId: string;
  hostName: string;
  status: GameRoomState['status'];
  state: GameRoomState;
  playerTokens: Array<[string, string]>;
  createdAt: string;
  endedAt: string | null;
}

export interface UserSettingsData {
  darkMode: boolean;
  prefer3d: boolean;
  soundEnabled: boolean;
  schoolName: string;
}

export interface DataStore {
  readonly isPureMemory: boolean;
  getHealthInfo(): {
    connected: boolean;
    engine: string;
    questionsCount: number;
    mapsCount: number;
  };

  // Users & Auth
  findUserByEmail(email: string): StoredUserRecord | null;
  findUserById(id: string): StoredUserRecord | null;
  createUser(user: StoredUserRecord): void;
  ensureUserExists(user: UserProfile): void;
  updateUserProfile(
    userId: string,
    updates: { name: string; schoolName: string; avatarId: string; bio: string },
  ): void;
  updateUserPassword(userId: string, passwordHash: string): void;
  createSession(token: string, userId: string, expiresAt: string, createdAt: string): void;
  getSessionUser(token: string): (UserProfile & { expiresAt: string }) | null;
  deleteSession(token: string): void;
  createPasswordReset(token: string, userId: string, expiresAt: string, createdAt: string): void;
  getValidPasswordReset(
    token: string,
    userId: string,
  ): { token: string; expiresAt: string } | null;
  markPasswordResetUsed(token: string): void;

  // Subjects
  listSubjects(): Subject[];
  findSubjectByNameIgnoreCase(name: string): Subject | null;
  createSubject(subject: Subject): void;

  // Classrooms & Students
  listClassrooms(teacherId: string): Classroom[];
  createClassroom(c: Omit<Classroom, 'studentCount'>): Classroom;
  deleteClassroom(id: string, teacherId: string): void;
  listStudents(teacherId: string): StudentRecord[];
  createStudent(s: Omit<StudentRecord, 'classroomName'>): StudentRecord;
  deleteStudent(id: string): void;

  // Questions
  listQuestions(ownerId: string): Question[];
  getQuestionById(id: string): Question | null;
  createQuestion(q: Question): Question;
  updateQuestion(id: string, body: Partial<Question>, sanitizeHtml: (s: string) => string): Question | null;
  duplicateQuestion(id: string, teacherId: string): Question | null;
  deleteQuestion(id: string): void;
  bulkSaveQuestions(
    teacherId: string,
    items: Array<Partial<Question>>,
    allowDuplicates: boolean,
    sanitizeHtml: (s: string) => string,
  ): { savedCount: number; skippedDuplicates: number; questions: Question[] };

  // Quizzes
  listQuizzes(ownerId: string): Quiz[];
  getQuizById(id: string): Quiz | null;
  createQuiz(q: Quiz): Quiz;
  updateQuiz(id: string, body: Partial<Quiz>): Quiz | null;
  deleteQuiz(id: string): void;

  // Environment Images
  listEnvironmentImages(ownerId: string): EnvironmentImageAsset[];
  getEnvironmentImageById(id: string): EnvironmentImageAsset | null;
  createEnvironmentImage(img: Omit<EnvironmentImageAsset, 'isBuiltin'>): EnvironmentImageAsset;
  countMapsUsingEnvironmentImage(url: string): number;
  deleteEnvironmentImage(id: string): void;

  // Game Maps
  listMaps(ownerId: string): GameMap[];
  getMapById(id: string): GameMap | null;
  createMap(m: GameMap): GameMap;
  updateMap(id: string, updates: Partial<GameMap> & { environmentImageUrl?: string; environmentType?: GameMap['environmentType'] }): GameMap | null;
  deleteMap(id: string): void;

  // Rooms & Attempts & Analytics
  listRooms(hostId: string): GameRoomState[];
  hasRoomCode(code: string): boolean;
  insertRoom(state: GameRoomState): void;
  getRoomRecord(code: string): { state: GameRoomState; playerTokens: Array<[string, string]> } | null;
  updateRoomRecord(
    code: string,
    state: GameRoomState,
    playerTokens: Array<[string, string]>,
  ): void;
  getRoomAttemptKeys(code: string): string[];
  insertAnswerAttempt(attempt: StoredAttempt): void;
  getAnalytics(hostId: string): {
    rooms: GameRoomState[];
    recentAttempts: Record<string, unknown>[];
    questionStats: Record<string, unknown>[];
    openPending: Record<string, unknown>[];
  };
  gradeOpenAttempt(attemptId: string, isCorrect: boolean, bonusPoints: number): void;

  // Achievements & Settings
  getAchievementsForUser(
    userId: string,
  ): Array<AchievementDef & { progress: number; unlocked: boolean }>;
  getUserSettings(userId: string, fallbackSchoolName: string): UserSettingsData;
  upsertUserSettings(userId: string, settings: UserSettingsData): void;
}

class SqliteDataStore implements DataStore {
  readonly isPureMemory = false;
  constructor(private readonly db: SqliteDatabaseLike) {}

  getHealthInfo() {
    try {
      this.db.prepare('SELECT 1').get();
      const questionsCount = (
        this.db.prepare('SELECT COUNT(*) as c FROM questions').get() as { c: number }
      ).c;
      const mapsCount = (
        this.db.prepare('SELECT COUNT(*) as c FROM game_maps').get() as { c: number }
      ).c;
      return {
        connected: true,
        engine: isServerlessRuntime() ? 'SQLite (/tmp/eduzone.db)' : 'SQLite (eduzone.db)',
        questionsCount,
        mapsCount,
      };
    } catch {
      return {
        connected: false,
        engine: 'SQLite',
        questionsCount: 0,
        mapsCount: 0,
      };
    }
  }

  findUserByEmail(email: string): StoredUserRecord | null {
    const row = this.db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      passwordHash: String(row.password_hash),
      role: row.role as UserRole,
      schoolName: String(row.school_name ?? ''),
      avatarId: String(row.avatar_id ?? 'av_pustaka'),
      bio: String(row.bio ?? ''),
      createdAt: String(row.created_at),
    };
  }

  findUserById(id: string): StoredUserRecord | null {
    const row = this.db.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      passwordHash: String(row.password_hash),
      role: row.role as UserRole,
      schoolName: String(row.school_name ?? ''),
      avatarId: String(row.avatar_id ?? 'av_pustaka'),
      bio: String(row.bio ?? ''),
      createdAt: String(row.created_at),
    };
  }

  createUser(user: StoredUserRecord): void {
    this.db
      .prepare(
        `INSERT INTO users (id, name, email, password_hash, role, school_name, avatar_id, bio, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        user.name,
        user.email,
        user.passwordHash,
        user.role,
        user.schoolName ?? '',
        user.avatarId ?? 'av_pustaka',
        user.bio ?? '',
        user.createdAt,
      );
  }

  ensureUserExists(user: UserProfile): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, school_name, avatar_id, bio, created_at)
         VALUES (?, ?, ?, '', ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        user.name,
        user.email,
        user.role,
        user.schoolName ?? '',
        user.avatarId ?? 'av_pustaka',
        user.bio ?? '',
        user.createdAt,
      );
  }

  updateUserProfile(
    userId: string,
    updates: { name: string; schoolName: string; avatarId: string; bio: string },
  ): void {
    this.db
      .prepare(`UPDATE users SET name = ?, school_name = ?, avatar_id = ?, bio = ? WHERE id = ?`)
      .run(updates.name, updates.schoolName, updates.avatarId, updates.bio, userId);
  }

  updateUserPassword(userId: string, passwordHash: string): void {
    this.db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(passwordHash, userId);
  }

  createSession(token: string, userId: string, expiresAt: string, createdAt: string): void {
    this.db
      .prepare(`INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`)
      .run(token, userId, expiresAt, createdAt);
  }

  getSessionUser(token: string): (UserProfile & { expiresAt: string }) | null {
    const row = this.db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role, u.school_name, u.avatar_id, u.bio, u.created_at, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`,
      )
      .get(token) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      role: row.role as UserRole,
      schoolName: String(row.school_name ?? ''),
      avatarId: String(row.avatar_id ?? 'av_pustaka'),
      bio: String(row.bio ?? ''),
      createdAt: String(row.created_at),
      expiresAt: String(row.expires_at),
    };
  }

  deleteSession(token: string): void {
    this.db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
  }

  createPasswordReset(token: string, userId: string, expiresAt: string, createdAt: string): void {
    this.db
      .prepare(
        `INSERT INTO password_resets (token, user_id, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)`,
      )
      .run(token, userId, expiresAt, createdAt);
  }

  getValidPasswordReset(
    token: string,
    userId: string,
  ): { token: string; expiresAt: string } | null {
    const row = this.db
      .prepare(
        `SELECT token, expires_at FROM password_resets WHERE token = ? AND user_id = ? AND used = 0`,
      )
      .get(token, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return { token: String(row.token), expiresAt: String(row.expires_at) };
  }

  markPasswordResetUsed(token: string): void {
    this.db.prepare(`UPDATE password_resets SET used = 1 WHERE token = ?`).run(token);
  }

  listSubjects(): Subject[] {
    const rows = this.db
      .prepare(`SELECT * FROM subjects ORDER BY is_custom ASC, name ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      isCustom: Boolean(r.is_custom),
      createdBy: r.created_by ? String(r.created_by) : null,
    }));
  }

  findSubjectByNameIgnoreCase(name: string): Subject | null {
    const row = this.db
      .prepare(`SELECT * FROM subjects WHERE LOWER(name) = LOWER(?)`)
      .get(name) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      isCustom: Boolean(row.is_custom),
      createdBy: row.created_by ? String(row.created_by) : null,
    };
  }

  createSubject(subject: Subject): void {
    this.db
      .prepare(`INSERT INTO subjects (id, name, is_custom, created_by) VALUES (?, ?, ?, ?)`)
      .run(subject.id, subject.name, subject.isCustom ? 1 : 0, subject.createdBy ?? null);
  }

  listClassrooms(teacherId: string): Classroom[] {
    const rows = this.db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM classroom_students s WHERE s.classroom_id = c.id) as student_count
         FROM classrooms c
         WHERE c.teacher_id = ? OR c.teacher_id = 'system'
         ORDER BY c.grade ASC, c.name ASC`,
      )
      .all(teacherId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      teacherId: String(r.teacher_id),
      name: String(r.name),
      grade: Number(r.grade),
      academicYear: String(r.academic_year),
      description: String(r.description ?? ''),
      studentCount: Number(r.student_count ?? 0),
      createdAt: String(r.created_at),
    }));
  }

  createClassroom(c: Omit<Classroom, 'studentCount'>): Classroom {
    this.db
      .prepare(
        `INSERT INTO classrooms (id, teacher_id, name, grade, academic_year, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        c.id,
        c.teacherId,
        c.name,
        c.grade,
        c.academicYear,
        c.description ?? '',
        c.createdAt,
      );
    return { ...c, studentCount: 0 };
  }

  deleteClassroom(id: string, teacherId: string): void {
    this.db
      .prepare(`DELETE FROM classrooms WHERE id = ? AND (teacher_id = ? OR teacher_id = 'system')`)
      .run(id, teacherId);
  }

  listStudents(teacherId: string): StudentRecord[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, c.name as classroom_name
         FROM classroom_students s
         JOIN classrooms c ON c.id = s.classroom_id
         WHERE c.teacher_id = ? OR c.teacher_id = 'system'
         ORDER BY s.grade ASC, s.name ASC`,
      )
      .all(teacherId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      classroomId: String(r.classroom_id),
      classroomName: String(r.classroom_name),
      name: String(r.name),
      nis: String(r.nis ?? ''),
      grade: Number(r.grade),
      avatarId: String(r.avatar_id),
      totalPoints: Number(r.total_points ?? 0),
      gamesPlayed: Number(r.games_played ?? 0),
      createdAt: String(r.created_at),
    }));
  }

  createStudent(s: Omit<StudentRecord, 'classroomName'>): StudentRecord {
    this.db
      .prepare(
        `INSERT INTO classroom_students (id, classroom_id, name, nis, grade, avatar_id, total_points, games_played, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        s.id,
        s.classroomId,
        s.name,
        s.nis ?? '',
        s.grade,
        s.avatarId,
        s.totalPoints,
        s.gamesPlayed,
        s.createdAt,
      );
    return s;
  }

  deleteStudent(id: string): void {
    this.db.prepare(`DELETE FROM classroom_students WHERE id = ?`).run(id);
  }

  listQuestions(ownerId: string): Question[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM questions
         WHERE teacher_id = ? OR teacher_id = 'system'
         ORDER BY updated_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    return rows.map(rowToQuestion);
  }

  getQuestionById(id: string): Question | null {
    const row = this.db.prepare(`SELECT * FROM questions WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToQuestion(row) : null;
  }

  createQuestion(q: Question): Question {
    this.db
      .prepare(
        `INSERT INTO questions (
          id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
          options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
          matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
          difficulty, subject, grade, semester, topic, subtopic, curriculum,
          learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        q.id,
        q.teacherId,
        q.type,
        q.promptHtml,
        q.passageHtml ?? '',
        q.mediaUrl ?? '',
        q.mediaType ?? 'none',
        JSON.stringify(q.options ?? []),
        JSON.stringify(q.correctAnswer ?? ''),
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
        q.source ?? 'manual',
        q.createdAt,
        q.updatedAt,
      );
    return this.getQuestionById(q.id)!;
  }

  updateQuestion(
    id: string,
    body: Partial<Question>,
    sanitizeHtml: (s: string) => string,
  ): Question | null {
    const existing = this.db.prepare(`SELECT * FROM questions WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE questions SET
          type = ?, prompt_html = ?, passage_html = ?, media_url = ?, media_type = ?,
          options_json = ?, correct_answer_json = ?, accepted_variations_json = ?, numeric_tolerance = ?,
          matching_pairs_json = ?, ordering_items_json = ?, explanation_html = ?, points = ?, duration_sec = ?,
          difficulty = ?, subject = ?, grade = ?, semester = ?, topic = ?, subtopic = ?,
          curriculum = ?, learning_objective = ?, tags_json = ?, is_favorite = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        body.type ?? existing.type,
        sanitizeHtml(String(body.promptHtml ?? existing.prompt_html)),
        sanitizeHtml(String(body.passageHtml ?? existing.passage_html)),
        String(body.mediaUrl ?? existing.media_url ?? ''),
        body.mediaType ?? existing.media_type ?? 'none',
        JSON.stringify(body.options ?? JSON.parse(String(existing.options_json))),
        JSON.stringify(
          body.correctAnswer !== undefined
            ? body.correctAnswer
            : JSON.parse(String(existing.correct_answer_json)),
        ),
        JSON.stringify(
          body.acceptedVariations ?? JSON.parse(String(existing.accepted_variations_json)),
        ),
        Number(body.numericTolerance ?? existing.numeric_tolerance ?? 0),
        JSON.stringify(body.matchingPairs ?? JSON.parse(String(existing.matching_pairs_json))),
        JSON.stringify(body.orderingItems ?? JSON.parse(String(existing.ordering_items_json))),
        sanitizeHtml(String(body.explanationHtml ?? existing.explanation_html)),
        Number(body.points ?? existing.points),
        Number(body.durationSec ?? existing.duration_sec),
        body.difficulty ?? existing.difficulty,
        body.subject ?? existing.subject,
        Number(body.grade ?? existing.grade),
        Number(body.semester ?? existing.semester),
        String(body.topic ?? existing.topic),
        String(body.subtopic ?? existing.subtopic),
        String(body.curriculum ?? existing.curriculum),
        String(body.learningObjective ?? existing.learning_objective),
        JSON.stringify(body.tags ?? JSON.parse(String(existing.tags_json))),
        body.isFavorite !== undefined ? (body.isFavorite ? 1 : 0) : existing.is_favorite,
        body.status ?? existing.status,
        now,
        id,
      );
    return this.getQuestionById(id);
  }

  duplicateQuestion(id: string, teacherId: string): Question | null {
    const existing = this.db.prepare(`SELECT * FROM questions WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return null;

    const newId = `q_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO questions (
          id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
          options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
          matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
          difficulty, subject, grade, semester, topic, subtopic, curriculum,
          learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        newId,
        teacherId,
        existing.type,
        `${existing.prompt_html} <span class="text-slate-400">(Salinan)</span>`,
        existing.passage_html,
        existing.media_url,
        existing.media_type,
        existing.options_json,
        existing.correct_answer_json,
        existing.accepted_variations_json,
        existing.numeric_tolerance,
        existing.matching_pairs_json,
        existing.ordering_items_json,
        existing.explanation_html,
        existing.points,
        existing.duration_sec,
        existing.difficulty,
        existing.subject,
        existing.grade,
        existing.semester,
        existing.topic,
        existing.subtopic,
        existing.curriculum,
        existing.learning_objective,
        existing.tags_json,
        0,
        'draft',
        existing.source,
        now,
        now,
      );
    return this.getQuestionById(newId);
  }

  deleteQuestion(id: string): void {
    this.db.prepare(`DELETE FROM questions WHERE id = ?`).run(id);
  }

  bulkSaveQuestions(
    teacherId: string,
    items: Array<Partial<Question>>,
    allowDuplicates: boolean,
    sanitizeHtml: (s: string) => string,
  ): { savedCount: number; skippedDuplicates: number; questions: Question[] } {
    const now = new Date().toISOString();
    const created: Question[] = [];
    let skippedDuplicates = 0;

    const existingPromptRows = this.db
      .prepare(`SELECT prompt_html FROM questions WHERE teacher_id = ? OR teacher_id = 'system'`)
      .all(teacherId) as Array<{ prompt_html: string }>;
    const normalizePrompt = (html: string) =>
      html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const seenPrompts = new Set(existingPromptRows.map((r) => normalizePrompt(r.prompt_html)));

    const stmt = this.db.prepare(
      `INSERT INTO questions (
        id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
        options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
        matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
        difficulty, subject, grade, semester, topic, subtopic, curriculum,
        learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const tx = this.db.transaction((list: Array<Partial<Question>>) => {
      for (const body of list) {
        const safePrompt = sanitizeHtml(String(body.promptHtml || ''));
        const normKey = normalizePrompt(safePrompt);
        if (!allowDuplicates && normKey && seenPrompts.has(normKey)) {
          skippedDuplicates += 1;
          continue;
        }
        if (normKey) seenPrompts.add(normKey);

        const id = `q_${crypto.randomBytes(6).toString('hex')}`;
        stmt.run(
          id,
          teacherId,
          body.type || 'multiple_choice',
          safePrompt,
          sanitizeHtml(String(body.passageHtml || '')),
          String(body.mediaUrl || ''),
          body.mediaType || 'none',
          JSON.stringify(body.options ?? []),
          JSON.stringify(body.correctAnswer ?? ''),
          JSON.stringify(body.acceptedVariations ?? []),
          Number(body.numericTolerance ?? 0),
          JSON.stringify(body.matchingPairs ?? []),
          JSON.stringify(body.orderingItems ?? []),
          sanitizeHtml(String(body.explanationHtml || '')),
          Math.max(10, Number(body.points ?? 100)),
          Math.max(10, Number(body.durationSec ?? 30)),
          body.difficulty || 'sedang',
          body.subject || 'Bahasa Indonesia',
          Math.max(1, Math.min(6, Number(body.grade ?? 4))),
          Number(body.semester) === 2 ? 2 : 1,
          String(body.topic || 'Umum'),
          String(body.subtopic ?? ''),
          String(body.curriculum || 'Kurikulum Merdeka'),
          String(body.learningObjective ?? ''),
          JSON.stringify(body.tags ?? []),
          0,
          body.status || 'verified',
          body.source || 'smart_import',
          now,
          now,
        );
        const saved = this.getQuestionById(id);
        if (saved) created.push(saved);
      }
    });
    tx(items as never);

    return { savedCount: created.length, skippedDuplicates, questions: created };
  }

  listQuizzes(ownerId: string): Quiz[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM quizzes WHERE teacher_id = ? OR teacher_id = 'system' ORDER BY updated_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    return rows.map(rowToQuiz);
  }

  getQuizById(id: string): Quiz | null {
    const row = this.db.prepare(`SELECT * FROM quizzes WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToQuiz(row) : null;
  }

  createQuiz(q: Quiz): Quiz {
    this.db
      .prepare(
        `INSERT INTO quizzes (
          id, teacher_id, title, description, grade, subject, semester, topic, difficulty,
          cover_image, default_mode, duration_minutes, shuffle_questions, shuffle_options,
          status, question_ids_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        q.id,
        q.teacherId,
        q.title,
        q.description,
        q.grade,
        q.subject,
        q.semester,
        q.topic,
        q.difficulty,
        q.coverImage ?? '',
        q.defaultMode,
        q.durationMinutes,
        q.shuffleQuestions ? 1 : 0,
        q.shuffleOptions ? 1 : 0,
        q.status,
        JSON.stringify(q.questionIds),
        q.createdAt,
        q.updatedAt,
      );
    return this.getQuizById(q.id)!;
  }

  updateQuiz(id: string, body: Partial<Quiz>): Quiz | null {
    const existing = this.db.prepare(`SELECT * FROM quizzes WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE quizzes SET
          title = ?, description = ?, grade = ?, subject = ?, semester = ?, topic = ?,
          difficulty = ?, cover_image = ?, default_mode = ?, duration_minutes = ?,
          shuffle_questions = ?, shuffle_options = ?, status = ?, question_ids_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        String(body.title ?? existing.title),
        String(body.description ?? existing.description),
        Number(body.grade ?? existing.grade),
        String(body.subject ?? existing.subject),
        Number(body.semester ?? existing.semester),
        String(body.topic ?? existing.topic),
        body.difficulty ?? existing.difficulty,
        String(body.coverImage ?? existing.cover_image),
        body.defaultMode ?? existing.default_mode,
        Number(body.durationMinutes ?? existing.duration_minutes),
        body.shuffleQuestions !== undefined
          ? body.shuffleQuestions
            ? 1
            : 0
          : existing.shuffle_questions,
        body.shuffleOptions !== undefined
          ? body.shuffleOptions
            ? 1
            : 0
          : existing.shuffle_options,
        body.status ?? existing.status,
        JSON.stringify(body.questionIds ?? JSON.parse(String(existing.question_ids_json))),
        now,
        id,
      );
    return this.getQuizById(id);
  }

  deleteQuiz(id: string): void {
    this.db.prepare(`DELETE FROM quizzes WHERE id = ?`).run(id);
  }

  listEnvironmentImages(ownerId: string): EnvironmentImageAsset[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM environment_images WHERE teacher_id = ? OR teacher_id = 'system' ORDER BY created_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    return rows.map(rowToEnvironmentImage);
  }

  getEnvironmentImageById(id: string): EnvironmentImageAsset | null {
    const row = this.db.prepare(`SELECT * FROM environment_images WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToEnvironmentImage(row) : null;
  }

  createEnvironmentImage(
    img: Omit<EnvironmentImageAsset, 'isBuiltin'>,
  ): EnvironmentImageAsset {
    this.db
      .prepare(
        `INSERT INTO environment_images (
          id, teacher_id, name, url, mime_type, size_bytes, theme_hint, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        img.id,
        img.teacherId,
        img.name,
        img.url,
        img.mimeType,
        img.sizeBytes,
        img.themeHint ?? '',
        img.createdAt,
      );
    return this.getEnvironmentImageById(img.id)!;
  }

  countMapsUsingEnvironmentImage(url: string): number {
    return (
      this.db
        .prepare(`SELECT COUNT(*) as c FROM game_maps WHERE environment_image_url = ?`)
        .get(url) as { c: number }
    ).c;
  }

  deleteEnvironmentImage(id: string): void {
    this.db.prepare(`DELETE FROM environment_images WHERE id = ?`).run(id);
  }

  listMaps(ownerId: string): GameMap[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM game_maps WHERE teacher_id = ? OR teacher_id = 'system' ORDER BY created_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    return rows.map(rowToGameMap);
  }

  getMapById(id: string): GameMap | null {
    const row = this.db.prepare(`SELECT * FROM game_maps WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToGameMap(row) : null;
  }

  createMap(m: GameMap): GameMap {
    this.db
      .prepare(
        `INSERT INTO game_maps (
          id, teacher_id, name, description, category, theme, tile_count, track_shape,
          primary_color, accent_color, decor_density, special_tiles_json,
          environment_image_url, environment_type, environment_settings_json,
          terrain_settings_json, lighting_settings_json, camera_settings_json,
          path_settings_json, tile_settings_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        m.id,
        m.teacherId,
        m.name,
        m.description ?? '',
        m.category ?? 'Umum',
        m.theme,
        m.tileCount,
        m.trackShape,
        m.primaryColor,
        m.accentColor,
        m.decorDensity,
        JSON.stringify(m.specialTiles ?? []),
        m.environmentImageUrl ?? '',
        m.environmentType ?? 'builtin',
        JSON.stringify(m.environmentSettings ?? {}),
        JSON.stringify(m.terrainSettings ?? {}),
        JSON.stringify(m.lightingSettings ?? {}),
        JSON.stringify(m.cameraSettings ?? {}),
        JSON.stringify(m.pathSettings ?? {}),
        JSON.stringify(m.tileSettings ?? {}),
        m.createdAt,
      );
    return this.getMapById(m.id)!;
  }

  updateMap(id: string, body: Partial<GameMap>): GameMap | null {
    const existing = this.db.prepare(`SELECT * FROM game_maps WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE game_maps SET
          name = ?, description = ?, category = ?, theme = ?, tile_count = ?, track_shape = ?,
          primary_color = ?, accent_color = ?, decor_density = ?, special_tiles_json = ?,
          environment_image_url = ?, environment_type = ?, environment_settings_json = ?,
          terrain_settings_json = ?, lighting_settings_json = ?, camera_settings_json = ?,
          path_settings_json = ?, tile_settings_json = ?
         WHERE id = ?`,
      )
      .run(
        String(body.name ?? existing.name).trim() || String(existing.name),
        String(body.description ?? existing.description ?? '').trim(),
        String(body.category ?? existing.category ?? 'Umum').trim(),
        body.theme ?? existing.theme,
        Math.max(20, Math.min(60, Number(body.tileCount ?? existing.tile_count ?? 24))),
        body.trackShape ?? existing.track_shape,
        String(body.primaryColor ?? existing.primary_color),
        String(body.accentColor ?? existing.accent_color),
        body.decorDensity ?? existing.decor_density,
        JSON.stringify(
          body.specialTiles ?? JSON.parse(String(existing.special_tiles_json || '[]')),
        ),
        body.environmentImageUrl ?? String(existing.environment_image_url ?? ''),
        body.environmentType ?? String(existing.environment_type ?? 'builtin'),
        body.environmentSettings !== undefined
          ? JSON.stringify(body.environmentSettings)
          : String(existing.environment_settings_json ?? '{}'),
        body.terrainSettings !== undefined
          ? JSON.stringify(body.terrainSettings)
          : String(existing.terrain_settings_json ?? '{}'),
        body.lightingSettings !== undefined
          ? JSON.stringify(body.lightingSettings)
          : String(existing.lighting_settings_json ?? '{}'),
        body.cameraSettings !== undefined
          ? JSON.stringify(body.cameraSettings)
          : String(existing.camera_settings_json ?? '{}'),
        body.pathSettings !== undefined
          ? JSON.stringify(body.pathSettings)
          : String(existing.path_settings_json ?? '{}'),
        body.tileSettings !== undefined
          ? JSON.stringify(body.tileSettings)
          : String(existing.tile_settings_json ?? '{}'),
        id,
      );
    return this.getMapById(id);
  }

  deleteMap(id: string): void {
    this.db.prepare(`DELETE FROM game_maps WHERE id = ?`).run(id);
  }

  listRooms(hostId: string): GameRoomState[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM game_rooms WHERE host_id = ? OR host_id = 'solo' ORDER BY created_at DESC LIMIT 30`,
      )
      .all(hostId) as Array<Record<string, unknown>>;
    return rows.map((r) => (JSON.parse(String(r.state_json)) as { state: GameRoomState }).state);
  }

  hasRoomCode(code: string): boolean {
    return Boolean(this.db.prepare(`SELECT 1 FROM game_rooms WHERE code = ?`).get(code));
  }

  insertRoom(state: GameRoomState): void {
    this.db
      .prepare(
        `INSERT INTO game_rooms (id, code, quiz_id, map_id, host_id, host_name, status, settings_json, state_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        state.id,
        state.code,
        state.quizId,
        state.mapId,
        state.hostId,
        state.hostName,
        state.status,
        JSON.stringify(state.settings),
        JSON.stringify({ state, playerTokens: [] }),
        state.createdAt,
      );
  }

  getRoomRecord(
    code: string,
  ): { state: GameRoomState; playerTokens: Array<[string, string]> } | null {
    const row = this.db
      .prepare(`SELECT * FROM game_rooms WHERE code = ?`)
      .get(code.toUpperCase()) as Record<string, unknown> | undefined;
    if (!row) return null;
    const parsed = JSON.parse(String(row.state_json)) as {
      state: GameRoomState;
      playerTokens?: Array<[string, string]>;
    };
    return {
      state: parsed.state,
      playerTokens: parsed.playerTokens ?? [],
    };
  }

  updateRoomRecord(
    code: string,
    state: GameRoomState,
    playerTokens: Array<[string, string]>,
  ): void {
    this.db
      .prepare(`UPDATE game_rooms SET status = ?, state_json = ?, ended_at = ? WHERE code = ?`)
      .run(
        state.status,
        JSON.stringify({ state, playerTokens }),
        state.endedAt ?? null,
        code.toUpperCase(),
      );
  }

  getRoomAttemptKeys(code: string): string[] {
    const rows = this.db
      .prepare(`SELECT idempotency_key FROM answer_attempts WHERE room_code = ?`)
      .all(code.toUpperCase()) as Array<{ idempotency_key: string }>;
    return rows.map((r) => r.idempotency_key);
  }

  insertAnswerAttempt(attempt: StoredAttempt): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO answer_attempts (
          id, room_id, room_code, player_id, player_name, question_id, question_type,
          submitted_answer_json, is_correct, pending_manual_review, points_awarded, elapsed_sec, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        attempt.id,
        attempt.roomId,
        attempt.roomCode,
        attempt.playerId,
        attempt.playerName,
        attempt.questionId,
        attempt.questionType,
        attempt.submittedAnswerJson,
        attempt.isCorrect,
        attempt.pendingManualReview,
        attempt.pointsAwarded,
        attempt.elapsedSec,
        attempt.idempotencyKey,
        attempt.createdAt,
      );
  }

  getAnalytics(hostId: string) {
    const rooms = this.db
      .prepare(
        `SELECT * FROM game_rooms WHERE host_id = ? OR host_id = 'solo' ORDER BY created_at DESC LIMIT 20`,
      )
      .all(hostId) as Array<Record<string, unknown>>;

    const recentAttempts = this.db
      .prepare(`SELECT * FROM answer_attempts ORDER BY created_at DESC LIMIT 200`)
      .all() as Array<Record<string, unknown>>;

    const questionStats = this.db
      .prepare(
        `SELECT a.question_id, q.prompt_html, q.subject, q.type,
                COUNT(*) as total_attempts,
                SUM(a.is_correct) as correct_attempts,
                AVG(a.elapsed_sec) as avg_sec
         FROM answer_attempts a
         LEFT JOIN questions q ON q.id = a.question_id
         GROUP BY a.question_id`,
      )
      .all() as Array<Record<string, unknown>>;

    const openPending = this.db
      .prepare(
        `SELECT a.*, q.prompt_html
         FROM answer_attempts a
         LEFT JOIN questions q ON q.id = a.question_id
         WHERE a.pending_manual_review = 1
         ORDER BY a.created_at DESC LIMIT 50`,
      )
      .all() as Array<Record<string, unknown>>;

    return {
      rooms: rooms.map((r) => (JSON.parse(String(r.state_json)) as { state: GameRoomState }).state),
      recentAttempts,
      questionStats,
      openPending,
    };
  }

  gradeOpenAttempt(attemptId: string, isCorrect: boolean, bonusPoints: number): void {
    this.db
      .prepare(
        `UPDATE answer_attempts SET pending_manual_review = 0, is_correct = ?, points_awarded = points_awarded + ? WHERE id = ?`,
      )
      .run(isCorrect ? 1 : 0, bonusPoints, attemptId);
  }

  getAchievementsForUser(userId: string) {
    const defs = this.db.prepare(`SELECT * FROM achievements`).all() as Array<
      Record<string, unknown>
    >;
    const qCount = (
      this.db.prepare(`SELECT COUNT(*) as c FROM questions WHERE teacher_id = ?`).get(userId) as {
        c: number;
      }
    ).c;
    const quizCount = (
      this.db.prepare(`SELECT COUNT(*) as c FROM quizzes WHERE teacher_id = ?`).get(userId) as {
        c: number;
      }
    ).c;
    const mapCount = (
      this.db.prepare(`SELECT COUNT(*) as c FROM game_maps WHERE teacher_id = ?`).get(userId) as {
        c: number;
      }
    ).c;
    const hostCount = (
      this.db.prepare(`SELECT COUNT(*) as c FROM game_rooms WHERE host_id = ?`).get(userId) as {
        c: number;
      }
    ).c;

    return defs.map((d) => {
      const id = String(d.id);
      const target = Number(d.target_value);
      let progress = 0;
      if (id === 'ach_first_question' || id === 'ach_ten_questions') progress = qCount;
      else if (id === 'ach_first_quiz') progress = quizCount;
      else if (id === 'ach_first_map') progress = mapCount;
      else if (id === 'ach_host_game') progress = hostCount;
      return {
        id,
        title: String(d.title),
        description: String(d.description),
        category: String(d.category) as AchievementDef['category'],
        iconName: String(d.icon_name),
        targetValue: target,
        progress: Math.min(target, progress),
        unlocked: progress >= target,
      };
    });
  }

  getUserSettings(userId: string, fallbackSchoolName: string): UserSettingsData {
    const row = this.db
      .prepare(`SELECT * FROM user_settings WHERE user_id = ?`)
      .get(userId) as Record<string, unknown> | undefined;
    if (!row) {
      return {
        darkMode: false,
        prefer3d: true,
        soundEnabled: true,
        schoolName: fallbackSchoolName,
      };
    }
    return {
      darkMode: Boolean(row.dark_mode),
      prefer3d: Boolean(row.prefer_3d),
      soundEnabled: Boolean(row.sound_enabled),
      schoolName: String(row.school_name ?? ''),
    };
  }

  upsertUserSettings(userId: string, settings: UserSettingsData): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO user_settings (user_id, dark_mode, prefer_3d, sound_enabled, school_name, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           dark_mode = excluded.dark_mode,
           prefer_3d = excluded.prefer_3d,
           sound_enabled = excluded.sound_enabled,
           school_name = excluded.school_name,
           updated_at = excluded.updated_at`,
      )
      .run(
        userId,
        settings.darkMode ? 1 : 0,
        settings.prefer3d ? 1 : 0,
        settings.soundEnabled ? 1 : 0,
        settings.schoolName,
        now,
      );
  }
}

interface PersistedJsonState {
  users: StoredUserRecord[];
  sessions: Array<{ token: string; userId: string; expiresAt: string; createdAt: string }>;
  passwordResets: Array<{
    token: string;
    userId: string;
    expiresAt: string;
    used: boolean;
    createdAt: string;
  }>;
  subjects: Subject[];
  classrooms: Array<Omit<Classroom, 'studentCount'>>;
  students: Array<Omit<StudentRecord, 'classroomName'>>;
  questions: Question[];
  quizzes: Quiz[];
  environmentImages: EnvironmentImageAsset[];
  maps: GameMap[];
  rooms: StoredRoomRecord[];
  attempts: StoredAttempt[];
  userSettings: Array<{ userId: string } & UserSettingsData>;
}

const MEMORY_STORE_FILE = process.env.EDUZONE_JSON_PATH || '/tmp/eduzone-store.json';

class PureMemoryDataStore implements DataStore {
  readonly isPureMemory = true;
  private state: PersistedJsonState;

  constructor() {
    this.state = this.loadOrSeed();
  }

  private loadOrSeed(): PersistedJsonState {
    const now = new Date().toISOString();
    const empty: PersistedJsonState = {
      users: [],
      sessions: [],
      passwordResets: [],
      subjects: DEFAULT_SUBJECTS.map((name, idx) => ({
        id: `subj_${idx + 1}`,
        name,
        isCustom: false,
        createdBy: null,
      })),
      classrooms: SEED_CLASSROOMS.map((c) => ({ ...c, createdAt: now })),
      students: SEED_STUDENTS.map((s) => ({ ...s, createdAt: now })),
      questions: [...SEED_QUESTIONS, ...INDO_PACK_QUESTIONS].map((q) => ({
        ...q,
        createdAt: now,
        updatedAt: now,
      })),
      quizzes: SEED_QUIZZES.map((qz) => ({
        ...qz,
        createdAt: now,
        updatedAt: now,
      })),
      environmentImages: [],
      maps: [...SEED_MAPS, ...REALISTIC_PRESET_MAPS].map((m) => {
        const info = MAP_THEME_INFO[m.theme] ?? MAP_THEME_INFO.fantasy;
        return {
          ...m,
          description: m.description || info.description,
          category: m.category || info.category,
          environmentImageUrl: m.environmentImageUrl || info.defaultEnvImageUrl,
          environmentType: m.environmentType || 'builtin',
          createdAt: now,
        };
      }),
      rooms: [],
      attempts: [],
      userSettings: [],
    };

    try {
      if (fs.existsSync(MEMORY_STORE_FILE)) {
        const raw = fs.readFileSync(MEMORY_STORE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedJsonState>;
        if (parsed && Array.isArray(parsed.questions) && Array.isArray(parsed.maps)) {
          const merged: PersistedJsonState = {
            users: parsed.users ?? [],
            sessions: parsed.sessions ?? [],
            passwordResets: parsed.passwordResets ?? [],
            subjects: parsed.subjects?.length ? parsed.subjects : empty.subjects,
            classrooms: parsed.classrooms?.length ? parsed.classrooms : empty.classrooms,
            students: parsed.students?.length ? parsed.students : empty.students,
            questions: parsed.questions.length ? parsed.questions : empty.questions,
            quizzes: parsed.quizzes?.length ? parsed.quizzes : empty.quizzes,
            environmentImages: parsed.environmentImages ?? [],
            maps: parsed.maps.length ? parsed.maps : empty.maps,
            rooms: parsed.rooms ?? [],
            attempts: parsed.attempts ?? [],
            userSettings: parsed.userSettings ?? [],
          };
          // Ensure system seed quizzes/maps/questions exist
          const qIds = new Set(merged.questions.map((q) => q.id));
          for (const sq of empty.questions) {
            if (!qIds.has(sq.id)) merged.questions.push(sq);
          }
          const mIds = new Set(merged.maps.map((m) => m.id));
          for (const sm of empty.maps) {
            if (!mIds.has(sm.id)) merged.maps.push(sm);
          }
          for (const m of merged.maps) {
            if (m.teacherId === 'system' && (m.environmentType ?? 'builtin') === 'builtin') {
              const info = MAP_THEME_INFO[m.theme] ?? MAP_THEME_INFO.fantasy;
              m.environmentImageUrl = info.defaultEnvImageUrl;
              m.description = info.description;
              m.category = info.category;
            }
          }
          const qzIds = new Set(merged.quizzes.map((z) => z.id));
          for (const sz of empty.quizzes) {
            if (!qzIds.has(sz.id)) merged.quizzes.push(sz);
          }
          return merged;
        }
      }
    } catch {
      // Fall back to fresh seed
    }
    this.persistSafe(empty);
    return empty;
  }

  private persistSafe(target: PersistedJsonState = this.state): void {
    try {
      fs.writeFileSync(MEMORY_STORE_FILE, JSON.stringify(target), 'utf8');
    } catch {
      // Ignore write failures in tightly sandboxed environments; memory state stays active
    }
  }

  getHealthInfo() {
    return {
      connected: true,
      engine: 'Serverless Pure-JS Store (/tmp/eduzone-store.json)',
      questionsCount: this.state.questions.length,
      mapsCount: this.state.maps.length,
    };
  }

  findUserByEmail(email: string): StoredUserRecord | null {
    return this.state.users.find((u) => u.email === email) ?? null;
  }

  findUserById(id: string): StoredUserRecord | null {
    return this.state.users.find((u) => u.id === id) ?? null;
  }

  createUser(user: StoredUserRecord): void {
    this.state.users.push({ ...user });
    this.persistSafe();
  }

  ensureUserExists(user: UserProfile): void {
    if (!this.state.users.some((u) => u.id === user.id)) {
      this.state.users.push({ ...user, passwordHash: '' });
      this.persistSafe();
    }
  }

  updateUserProfile(
    userId: string,
    updates: { name: string; schoolName: string; avatarId: string; bio: string },
  ): void {
    const u = this.state.users.find((item) => item.id === userId);
    if (u) {
      u.name = updates.name;
      u.schoolName = updates.schoolName;
      u.avatarId = updates.avatarId;
      u.bio = updates.bio;
      this.persistSafe();
    }
  }

  updateUserPassword(userId: string, passwordHash: string): void {
    const u = this.state.users.find((item) => item.id === userId);
    if (u) {
      u.passwordHash = passwordHash;
      this.persistSafe();
    }
  }

  createSession(token: string, userId: string, expiresAt: string, createdAt: string): void {
    this.state.sessions.push({ token, userId, expiresAt, createdAt });
    this.persistSafe();
  }

  getSessionUser(token: string): (UserProfile & { expiresAt: string }) | null {
    const sess = this.state.sessions.find((s) => s.token === token);
    if (!sess) return null;
    const user = this.state.users.find((u) => u.id === sess.userId);
    if (!user) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      schoolName: user.schoolName ?? '',
      avatarId: user.avatarId ?? 'av_pustaka',
      bio: user.bio ?? '',
      createdAt: user.createdAt,
      expiresAt: sess.expiresAt,
    };
  }

  deleteSession(token: string): void {
    this.state.sessions = this.state.sessions.filter((s) => s.token !== token);
    this.persistSafe();
  }

  createPasswordReset(token: string, userId: string, expiresAt: string, createdAt: string): void {
    this.state.passwordResets.push({ token, userId, expiresAt, used: false, createdAt });
    this.persistSafe();
  }

  getValidPasswordReset(
    token: string,
    userId: string,
  ): { token: string; expiresAt: string } | null {
    const row = this.state.passwordResets.find(
      (r) => r.token === token && r.userId === userId && !r.used,
    );
    return row ? { token: row.token, expiresAt: row.expiresAt } : null;
  }

  markPasswordResetUsed(token: string): void {
    const row = this.state.passwordResets.find((r) => r.token === token);
    if (row) {
      row.used = true;
      this.persistSafe();
    }
  }

  listSubjects(): Subject[] {
    return [...this.state.subjects].sort((a, b) => {
      if (a.isCustom !== b.isCustom) return a.isCustom ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
  }

  findSubjectByNameIgnoreCase(name: string): Subject | null {
    const lower = name.toLowerCase();
    return this.state.subjects.find((s) => s.name.toLowerCase() === lower) ?? null;
  }

  createSubject(subject: Subject): void {
    this.state.subjects.push({ ...subject });
    this.persistSafe();
  }

  listClassrooms(teacherId: string): Classroom[] {
    return this.state.classrooms
      .filter((c) => c.teacherId === teacherId || c.teacherId === 'system')
      .map((c) => ({
        ...c,
        studentCount: this.state.students.filter((s) => s.classroomId === c.id).length,
      }))
      .sort((a, b) => (a.grade !== b.grade ? a.grade - b.grade : a.name.localeCompare(b.name)));
  }

  createClassroom(c: Omit<Classroom, 'studentCount'>): Classroom {
    this.state.classrooms.push({ ...c });
    this.persistSafe();
    return { ...c, studentCount: 0 };
  }

  deleteClassroom(id: string, teacherId: string): void {
    const before = this.state.classrooms.length;
    this.state.classrooms = this.state.classrooms.filter(
      (c) => !(c.id === id && (c.teacherId === teacherId || c.teacherId === 'system')),
    );
    if (this.state.classrooms.length !== before) {
      this.state.students = this.state.students.filter((s) => s.classroomId !== id);
      this.persistSafe();
    }
  }

  listStudents(teacherId: string): StudentRecord[] {
    const allowedClassrooms = new Map(
      this.state.classrooms
        .filter((c) => c.teacherId === teacherId || c.teacherId === 'system')
        .map((c) => [c.id, c.name]),
    );
    return this.state.students
      .filter((s) => allowedClassrooms.has(s.classroomId))
      .map((s) => ({
        ...s,
        classroomName: allowedClassrooms.get(s.classroomId) || '',
      }))
      .sort((a, b) => (a.grade !== b.grade ? a.grade - b.grade : a.name.localeCompare(b.name)));
  }

  createStudent(s: Omit<StudentRecord, 'classroomName'>): StudentRecord {
    this.state.students.push({ ...s });
    this.persistSafe();
    return { ...s };
  }

  deleteStudent(id: string): void {
    this.state.students = this.state.students.filter((s) => s.id !== id);
    this.persistSafe();
  }

  listQuestions(ownerId: string): Question[] {
    return this.state.questions
      .filter((q) => q.teacherId === ownerId || q.teacherId === 'system')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getQuestionById(id: string): Question | null {
    return this.state.questions.find((q) => q.id === id) ?? null;
  }

  createQuestion(q: Question): Question {
    this.state.questions.push({ ...q });
    this.persistSafe();
    return { ...q };
  }

  updateQuestion(
    id: string,
    body: Partial<Question>,
    sanitizeHtml: (s: string) => string,
  ): Question | null {
    const idx = this.state.questions.findIndex((q) => q.id === id);
    if (idx < 0) return null;
    const existing = this.state.questions[idx];
    const updated: Question = {
      ...existing,
      type: body.type ?? existing.type,
      promptHtml: sanitizeHtml(String(body.promptHtml ?? existing.promptHtml)),
      passageHtml: sanitizeHtml(String(body.passageHtml ?? existing.passageHtml ?? '')),
      mediaUrl: String(body.mediaUrl ?? existing.mediaUrl ?? ''),
      mediaType: body.mediaType ?? existing.mediaType ?? 'none',
      options: body.options ?? existing.options,
      correctAnswer: body.correctAnswer !== undefined ? body.correctAnswer : existing.correctAnswer,
      acceptedVariations: body.acceptedVariations ?? existing.acceptedVariations,
      numericTolerance: Number(body.numericTolerance ?? existing.numericTolerance ?? 0),
      matchingPairs: body.matchingPairs ?? existing.matchingPairs,
      orderingItems: body.orderingItems ?? existing.orderingItems,
      explanationHtml: sanitizeHtml(String(body.explanationHtml ?? existing.explanationHtml ?? '')),
      points: Number(body.points ?? existing.points),
      durationSec: Number(body.durationSec ?? existing.durationSec),
      difficulty: body.difficulty ?? existing.difficulty,
      subject: body.subject ?? existing.subject,
      grade: Number(body.grade ?? existing.grade),
      semester: (Number(body.semester ?? existing.semester) === 2 ? 2 : 1) as 1 | 2,
      topic: String(body.topic ?? existing.topic),
      subtopic: String(body.subtopic ?? existing.subtopic ?? ''),
      curriculum: String(body.curriculum ?? existing.curriculum),
      learningObjective: String(body.learningObjective ?? existing.learningObjective ?? ''),
      tags: body.tags ?? existing.tags,
      isFavorite: body.isFavorite !== undefined ? Boolean(body.isFavorite) : existing.isFavorite,
      status: body.status ?? existing.status,
      updatedAt: new Date().toISOString(),
    };
    this.state.questions[idx] = updated;
    this.persistSafe();
    return updated;
  }

  duplicateQuestion(id: string, teacherId: string): Question | null {
    const existing = this.getQuestionById(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const copy: Question = {
      ...existing,
      id: `q_${crypto.randomBytes(6).toString('hex')}`,
      teacherId,
      promptHtml: `${existing.promptHtml} <span class="text-slate-400">(Salinan)</span>`,
      isFavorite: false,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
    };
    this.state.questions.push(copy);
    this.persistSafe();
    return copy;
  }

  deleteQuestion(id: string): void {
    this.state.questions = this.state.questions.filter((q) => q.id !== id);
    this.persistSafe();
  }

  bulkSaveQuestions(
    teacherId: string,
    items: Array<Partial<Question>>,
    allowDuplicates: boolean,
    sanitizeHtml: (s: string) => string,
  ): { savedCount: number; skippedDuplicates: number; questions: Question[] } {
    const now = new Date().toISOString();
    const created: Question[] = [];
    let skippedDuplicates = 0;

    const normalizePrompt = (html: string) =>
      html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const seenPrompts = new Set(
      this.state.questions
        .filter((q) => q.teacherId === teacherId || q.teacherId === 'system')
        .map((q) => normalizePrompt(q.promptHtml)),
    );

    for (const body of items) {
      const safePrompt = sanitizeHtml(String(body.promptHtml || ''));
      const normKey = normalizePrompt(safePrompt);
      if (!allowDuplicates && normKey && seenPrompts.has(normKey)) {
        skippedDuplicates += 1;
        continue;
      }
      if (normKey) seenPrompts.add(normKey);

      const q: Question = {
        id: `q_${crypto.randomBytes(6).toString('hex')}`,
        teacherId,
        type: body.type || 'multiple_choice',
        promptHtml: safePrompt,
        passageHtml: sanitizeHtml(String(body.passageHtml || '')),
        mediaUrl: String(body.mediaUrl || ''),
        mediaType: body.mediaType || 'none',
        options: body.options ?? [],
        correctAnswer: body.correctAnswer ?? '',
        acceptedVariations: body.acceptedVariations ?? [],
        numericTolerance: Number(body.numericTolerance ?? 0),
        matchingPairs: body.matchingPairs ?? [],
        orderingItems: body.orderingItems ?? [],
        explanationHtml: sanitizeHtml(String(body.explanationHtml || '')),
        points: Math.max(10, Number(body.points ?? 100)),
        durationSec: Math.max(10, Number(body.durationSec ?? 30)),
        difficulty: body.difficulty || 'sedang',
        subject: body.subject || 'Bahasa Indonesia',
        grade: Math.max(1, Math.min(6, Number(body.grade ?? 4))),
        semester: Number(body.semester) === 2 ? 2 : 1,
        topic: String(body.topic || 'Umum'),
        subtopic: String(body.subtopic ?? ''),
        curriculum: String(body.curriculum || 'Kurikulum Merdeka'),
        learningObjective: String(body.learningObjective ?? ''),
        tags: body.tags ?? [],
        isFavorite: false,
        status: body.status || 'verified',
        source: body.source || 'smart_import',
        createdAt: now,
        updatedAt: now,
      };
      this.state.questions.push(q);
      created.push(q);
    }
    this.persistSafe();
    return { savedCount: created.length, skippedDuplicates, questions: created };
  }

  listQuizzes(ownerId: string): Quiz[] {
    return this.state.quizzes
      .filter((z) => z.teacherId === ownerId || z.teacherId === 'system')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getQuizById(id: string): Quiz | null {
    return this.state.quizzes.find((z) => z.id === id) ?? null;
  }

  createQuiz(q: Quiz): Quiz {
    this.state.quizzes.push({ ...q });
    this.persistSafe();
    return { ...q };
  }

  updateQuiz(id: string, body: Partial<Quiz>): Quiz | null {
    const idx = this.state.quizzes.findIndex((z) => z.id === id);
    if (idx < 0) return null;
    const existing = this.state.quizzes[idx];
    const updated: Quiz = {
      ...existing,
      title: String(body.title ?? existing.title),
      description: String(body.description ?? existing.description ?? ''),
      grade: Number(body.grade ?? existing.grade),
      subject: String(body.subject ?? existing.subject),
      semester: (Number(body.semester ?? existing.semester) === 2 ? 2 : 1) as 1 | 2,
      topic: String(body.topic ?? existing.topic),
      difficulty: body.difficulty ?? existing.difficulty,
      coverImage: String(body.coverImage ?? existing.coverImage ?? ''),
      defaultMode: body.defaultMode ?? existing.defaultMode,
      durationMinutes: Number(body.durationMinutes ?? existing.durationMinutes),
      shuffleQuestions:
        body.shuffleQuestions !== undefined ? Boolean(body.shuffleQuestions) : existing.shuffleQuestions,
      shuffleOptions:
        body.shuffleOptions !== undefined ? Boolean(body.shuffleOptions) : existing.shuffleOptions,
      status: body.status ?? existing.status,
      questionIds: body.questionIds ?? existing.questionIds,
      updatedAt: new Date().toISOString(),
    };
    this.state.quizzes[idx] = updated;
    this.persistSafe();
    return updated;
  }

  deleteQuiz(id: string): void {
    this.state.quizzes = this.state.quizzes.filter((z) => z.id !== id);
    this.persistSafe();
  }

  listEnvironmentImages(ownerId: string): EnvironmentImageAsset[] {
    return this.state.environmentImages
      .filter((e) => e.teacherId === ownerId || e.teacherId === 'system')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getEnvironmentImageById(id: string): EnvironmentImageAsset | null {
    return this.state.environmentImages.find((e) => e.id === id) ?? null;
  }

  createEnvironmentImage(
    img: Omit<EnvironmentImageAsset, 'isBuiltin'>,
  ): EnvironmentImageAsset {
    const full: EnvironmentImageAsset = { ...img, isBuiltin: false };
    this.state.environmentImages.push(full);
    this.persistSafe();
    return full;
  }

  countMapsUsingEnvironmentImage(url: string): number {
    return this.state.maps.filter((m) => m.environmentImageUrl === url).length;
  }

  deleteEnvironmentImage(id: string): void {
    this.state.environmentImages = this.state.environmentImages.filter((e) => e.id !== id);
    this.persistSafe();
  }

  listMaps(ownerId: string): GameMap[] {
    return this.state.maps
      .filter((m) => m.teacherId === ownerId || m.teacherId === 'system')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getMapById(id: string): GameMap | null {
    return this.state.maps.find((m) => m.id === id) ?? null;
  }

  createMap(m: GameMap): GameMap {
    const info = MAP_THEME_INFO[m.theme] ?? MAP_THEME_INFO.fantasy;
    const full: GameMap = {
      ...m,
      description: m.description || info.description,
      category: m.category || info.category,
      environmentImageUrl: m.environmentImageUrl || info.defaultEnvImageUrl,
      environmentType: m.environmentType || 'builtin',
    };
    this.state.maps.push(full);
    this.persistSafe();
    return full;
  }

  updateMap(id: string, body: Partial<GameMap>): GameMap | null {
    const idx = this.state.maps.findIndex((m) => m.id === id);
    if (idx < 0) return null;
    const existing = this.state.maps[idx];
    const updated: GameMap = {
      ...existing,
      name: String(body.name ?? existing.name).trim() || existing.name,
      description: String(body.description ?? existing.description ?? '').trim(),
      category: String(body.category ?? existing.category ?? 'Umum').trim(),
      theme: body.theme ?? existing.theme,
      tileCount: Math.max(20, Math.min(60, Number(body.tileCount ?? existing.tileCount ?? 24))),
      trackShape: body.trackShape ?? existing.trackShape,
      primaryColor: String(body.primaryColor ?? existing.primaryColor),
      accentColor: String(body.accentColor ?? existing.accentColor),
      decorDensity: body.decorDensity ?? existing.decorDensity,
      specialTiles: body.specialTiles ?? existing.specialTiles,
      environmentImageUrl: body.environmentImageUrl ?? existing.environmentImageUrl,
      environmentType: body.environmentType ?? existing.environmentType,
      environmentSettings:
        body.environmentSettings !== undefined
          ? body.environmentSettings
          : existing.environmentSettings,
      terrainSettings:
        body.terrainSettings !== undefined ? body.terrainSettings : existing.terrainSettings,
      lightingSettings:
        body.lightingSettings !== undefined ? body.lightingSettings : existing.lightingSettings,
      cameraSettings:
        body.cameraSettings !== undefined ? body.cameraSettings : existing.cameraSettings,
      pathSettings:
        body.pathSettings !== undefined ? body.pathSettings : existing.pathSettings,
      tileSettings:
        body.tileSettings !== undefined ? body.tileSettings : existing.tileSettings,
    };
    this.state.maps[idx] = updated;
    this.persistSafe();
    return updated;
  }

  deleteMap(id: string): void {
    this.state.maps = this.state.maps.filter((m) => m.id !== id);
    this.persistSafe();
  }

  listRooms(hostId: string): GameRoomState[] {
    return this.state.rooms
      .filter((r) => r.hostId === hostId || r.hostId === 'solo')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30)
      .map((r) => r.state);
  }

  hasRoomCode(code: string): boolean {
    const upper = code.toUpperCase();
    return this.state.rooms.some((r) => r.code === upper);
  }

  insertRoom(state: GameRoomState): void {
    this.state.rooms.push({
      id: state.id,
      code: state.code.toUpperCase(),
      quizId: state.quizId,
      mapId: state.mapId,
      hostId: state.hostId,
      hostName: state.hostName,
      status: state.status,
      state,
      playerTokens: [],
      createdAt: state.createdAt,
      endedAt: state.endedAt ?? null,
    });
    this.persistSafe();
  }

  getRoomRecord(
    code: string,
  ): { state: GameRoomState; playerTokens: Array<[string, string]> } | null {
    const upper = code.toUpperCase();
    const rec = this.state.rooms.find((r) => r.code === upper);
    if (!rec) return null;
    return { state: rec.state, playerTokens: rec.playerTokens };
  }

  updateRoomRecord(
    code: string,
    state: GameRoomState,
    playerTokens: Array<[string, string]>,
  ): void {
    const upper = code.toUpperCase();
    const rec = this.state.rooms.find((r) => r.code === upper);
    if (rec) {
      rec.status = state.status;
      rec.state = state;
      rec.playerTokens = playerTokens;
      rec.endedAt = state.endedAt ?? null;
      this.persistSafe();
    }
  }

  getRoomAttemptKeys(code: string): string[] {
    const upper = code.toUpperCase();
    return this.state.attempts
      .filter((a) => a.roomCode === upper)
      .map((a) => a.idempotencyKey);
  }

  insertAnswerAttempt(attempt: StoredAttempt): void {
    if (this.state.attempts.some((a) => a.idempotencyKey === attempt.idempotencyKey)) return;
    this.state.attempts.push(attempt);
    this.persistSafe();
  }

  getAnalytics(hostId: string) {
    const rooms = this.state.rooms
      .filter((r) => r.hostId === hostId || r.hostId === 'solo')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 20)
      .map((r) => r.state);

    const recentAttempts = [...this.state.attempts]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 200)
      .map((a) => ({
        id: a.id,
        room_id: a.roomId,
        room_code: a.roomCode,
        player_id: a.playerId,
        player_name: a.playerName,
        question_id: a.questionId,
        question_type: a.questionType,
        submitted_answer_json: a.submittedAnswerJson,
        is_correct: a.isCorrect,
        pending_manual_review: a.pendingManualReview,
        points_awarded: a.pointsAwarded,
        elapsed_sec: a.elapsedSec,
        idempotency_key: a.idempotencyKey,
        created_at: a.createdAt,
      }));

    const qById = new Map(this.state.questions.map((q) => [q.id, q]));
    const statsByQ = new Map<
      string,
      { total: number; correct: number; sumSec: number }
    >();
    for (const a of this.state.attempts) {
      const cur = statsByQ.get(a.questionId) ?? { total: 0, correct: 0, sumSec: 0 };
      cur.total += 1;
      cur.correct += a.isCorrect;
      cur.sumSec += a.elapsedSec;
      statsByQ.set(a.questionId, cur);
    }

    const questionStats = Array.from(statsByQ.entries()).map(([questionId, s]) => {
      const q = qById.get(questionId);
      return {
        question_id: questionId,
        prompt_html: q?.promptHtml ?? null,
        subject: q?.subject ?? null,
        type: q?.type ?? null,
        total_attempts: s.total,
        correct_attempts: s.correct,
        avg_sec: s.total > 0 ? s.sumSec / s.total : 0,
      };
    });

    const openPending = this.state.attempts
      .filter((a) => a.pendingManualReview === 1)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50)
      .map((a) => ({
        id: a.id,
        room_id: a.roomId,
        room_code: a.roomCode,
        player_id: a.playerId,
        player_name: a.playerName,
        question_id: a.questionId,
        question_type: a.questionType,
        submitted_answer_json: a.submittedAnswerJson,
        is_correct: a.isCorrect,
        pending_manual_review: a.pendingManualReview,
        points_awarded: a.pointsAwarded,
        elapsed_sec: a.elapsedSec,
        created_at: a.createdAt,
        prompt_html: qById.get(a.questionId)?.promptHtml ?? null,
      }));

    return { rooms, recentAttempts, questionStats, openPending };
  }

  gradeOpenAttempt(attemptId: string, isCorrect: boolean, bonusPoints: number): void {
    const att = this.state.attempts.find((a) => a.id === attemptId);
    if (att) {
      att.pendingManualReview = 0;
      att.isCorrect = isCorrect ? 1 : 0;
      att.pointsAwarded += bonusPoints;
      this.persistSafe();
    }
  }

  getAchievementsForUser(userId: string) {
    const qCount = this.state.questions.filter((q) => q.teacherId === userId).length;
    const quizCount = this.state.quizzes.filter((q) => q.teacherId === userId).length;
    const mapCount = this.state.maps.filter((m) => m.teacherId === userId).length;
    const hostCount = this.state.rooms.filter((r) => r.hostId === userId).length;

    return ACHIEVEMENT_DEFS.map((d) => {
      let progress = 0;
      if (d.id === 'ach_first_question' || d.id === 'ach_ten_questions') progress = qCount;
      else if (d.id === 'ach_first_quiz') progress = quizCount;
      else if (d.id === 'ach_first_map') progress = mapCount;
      else if (d.id === 'ach_host_game') progress = hostCount;
      return {
        ...d,
        progress: Math.min(d.targetValue, progress),
        unlocked: progress >= d.targetValue,
      };
    });
  }

  getUserSettings(userId: string, fallbackSchoolName: string): UserSettingsData {
    const found = this.state.userSettings.find((s) => s.userId === userId);
    if (!found) {
      return {
        darkMode: false,
        prefer3d: true,
        soundEnabled: true,
        schoolName: fallbackSchoolName,
      };
    }
    return {
      darkMode: found.darkMode,
      prefer3d: found.prefer3d,
      soundEnabled: found.soundEnabled,
      schoolName: found.schoolName,
    };
  }

  upsertUserSettings(userId: string, settings: UserSettingsData): void {
    const idx = this.state.userSettings.findIndex((s) => s.userId === userId);
    if (idx >= 0) {
      this.state.userSettings[idx] = { userId, ...settings };
    } else {
      this.state.userSettings.push({ userId, ...settings });
    }
    this.persistSafe();
  }
}

let cachedStore: DataStore | null = null;

export function getDataStore(): DataStore {
  if (cachedStore) return cachedStore;
  const sqliteDb = getSqliteDatabase();
  if (sqliteDb) {
    cachedStore = new SqliteDataStore(sqliteDb);
  } else {
    cachedStore = new PureMemoryDataStore();
  }
  return cachedStore;
}
