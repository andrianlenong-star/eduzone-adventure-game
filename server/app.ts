import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  type AuthedRequest,
  createSessionToken,
  hashPassword,
  optionalAuth,
  requireAuth,
  verifyPassword,
} from './auth';
import {
  db,
  initDatabase,
  rowToEnvironmentImage,
  rowToGameMap,
  rowToQuestion,
  rowToQuiz,
} from './db';
import { BUILTIN_ENVIRONMENT_IMAGES } from '../src/shared/avatars';
import {
  classifyGeminiError,
  generateQuestionsWithAI,
  isGeminiConfigured,
} from './geminiService';
import { processImportedDocuments } from './importer';
import {
  createGameRoom,
  generateRoomQrDataUrl,
  getRoomSnapshot,
  hostControlRoom,
  joinGameRoom,
  submitPlayerAnswer,
  updatePlayerProfileInRoom,
} from './realtimeGame';
import { sanitizeBasicHtml } from '../src/shared/gameRules';
import type { GameMap, Question, Quiz, RoomSettings, UserRole } from '../src/shared/types';

dotenv.config();

let dbInitialized = false;
function ensureDatabaseInitialized(): void {
  if (!dbInitialized) {
    initDatabase();
    dbInitialized = true;
  }
}

function isReadOnlyRuntime(): boolean {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) return true;
  try {
    fs.accessSync(process.cwd(), fs.constants.W_OK);
    return false;
  } catch {
    return true;
  }
}

function detectImageFormat(buf: Buffer): { ext: string; mime: string } | null {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: '.png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

function sanitizeEnvironmentUrl(url: unknown): string {
  const raw = String(url ?? '').trim();
  if (!raw) return '';
  if (/^(javascript|vbscript):/i.test(raw)) return '';
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
    return raw;
  }
  if (/^data:/i.test(raw)) return '';
  if (
    raw.startsWith('/assets/') ||
    raw.startsWith('/uploads/') ||
    raw.startsWith('/src/assets/') ||
    /^https?:\/\//i.test(raw)
  ) {
    return raw;
  }
  return '';
}

export function createApiApp(): express.Express {
  ensureDatabaseInitialized();

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(optionalAuth);

  const isServerless = isReadOnlyRuntime();
  const PUBLIC_UPLOADS_DIR = isServerless
    ? '/tmp/eduzone-uploads'
    : path.resolve(process.cwd(), 'public', 'uploads');
  const ENV_UPLOAD_DIR = path.resolve(PUBLIC_UPLOADS_DIR, 'environments');
  fs.mkdirSync(ENV_UPLOAD_DIR, { recursive: true });

  app.use('/uploads', express.static(PUBLIC_UPLOADS_DIR, { maxAge: '7d' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 10 },
  });

  const envImageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  });

  // ========================
  // AUTH & PROFILE ROUTES
  // ========================
  app.post('/api/auth/register', (req, res) => {
    try {
      const { name, email, password, role, schoolName } = req.body as {
        name?: string;
        email?: string;
        password?: string;
        role?: UserRole;
        schoolName?: string;
      };
      const cleanName = String(name ?? '').trim();
      const cleanEmail = String(email ?? '').trim().toLowerCase();
      const rawPass = String(password ?? '');

      if (!cleanName || !cleanEmail || rawPass.length < 6) {
        res.status(400).json({
          error: 'Nama, email valid, dan kata sandi minimal 6 karakter wajib diisi.',
        });
        return;
      }

      const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail);
      if (existing) {
        res.status(409).json({ error: 'Email sudah terdaftar. Silakan masuk.' });
        return;
      }

      const safeRole: UserRole = role === 'admin' ? 'admin' : 'teacher';
      const userId = `usr_${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO users (id, name, email, password_hash, role, school_name, avatar_id, bio, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'av_pustaka', '', ?)`,
      ).run(
        userId,
        cleanName,
        cleanEmail,
        hashPassword(rawPass),
        safeRole,
        String(schoolName ?? '').trim(),
        now,
      );

      const token = createSessionToken(userId);
      res.status(201).json({
        token,
        user: {
          id: userId,
          name: cleanName,
          email: cleanEmail,
          role: safeRole,
          schoolName: String(schoolName ?? '').trim(),
          avatarId: 'av_pustaka',
          bio: '',
          createdAt: now,
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      const cleanEmail = String(email ?? '').trim().toLowerCase();
      const rawPass = String(password ?? '');
      if (!cleanEmail || !rawPass) {
        res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
        return;
      }

      const row = db
        .prepare(`SELECT * FROM users WHERE email = ?`)
        .get(cleanEmail) as Record<string, unknown> | undefined;
      if (!row || !verifyPassword(rawPass, String(row.password_hash))) {
        res.status(401).json({ error: 'Email atau kata sandi salah.' });
        return;
      }

      const token = createSessionToken(String(row.id));
      res.json({
        token,
        user: {
          id: String(row.id),
          name: String(row.name),
          email: String(row.email),
          role: row.role as UserRole,
          schoolName: String(row.school_name ?? ''),
          avatarId: String(row.avatar_id ?? 'av_pustaka'),
          bio: String(row.bio ?? ''),
          createdAt: String(row.created_at),
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.authToken) {
      db.prepare(`DELETE FROM sessions WHERE token = ?`).run(req.authToken);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  app.put('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
    try {
      const { name, schoolName, avatarId, bio } = req.body as {
        name?: string;
        schoolName?: string;
        avatarId?: string;
        bio?: string;
      };
      const cleanName = String(name ?? req.user!.name).trim();
      if (!cleanName) {
        res.status(400).json({ error: 'Nama tidak boleh kosong.' });
        return;
      }
      db.prepare(
        `UPDATE users SET name = ?, school_name = ?, avatar_id = ?, bio = ? WHERE id = ?`,
      ).run(
        cleanName,
        String(schoolName ?? req.user!.schoolName ?? '').trim(),
        String(avatarId ?? req.user!.avatarId ?? 'av_pustaka'),
        String(bio ?? req.user!.bio ?? '').trim(),
        req.user!.id,
      );
      res.json({
        user: {
          ...req.user!,
          name: cleanName,
          schoolName: String(schoolName ?? req.user!.schoolName ?? '').trim(),
          avatarId: String(avatarId ?? req.user!.avatarId ?? 'av_pustaka'),
          bio: String(bio ?? req.user!.bio ?? '').trim(),
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const email = String((req.body as { email?: string }).email ?? '')
      .trim()
      .toLowerCase();
    const row = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email) as
      | { id: string }
      | undefined;
    if (!row) {
      res.json({
        ok: true,
        message: 'Jika email terdaftar, kode pemulihan sementara telah dibuat.',
      });
      return;
    }
    const resetToken = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    db.prepare(
      `INSERT INTO password_resets (token, user_id, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)`,
    ).run(resetToken, row.id, expires, new Date().toISOString());

    res.json({
      ok: true,
      message:
        'Kode pemulihan sementara dibuat (berlaku 30 menit). Gunakan pada formulir atur ulang kata sandi.',
      recoveryCode: resetToken,
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const { email, code, newPassword } = req.body as {
      email?: string;
      code?: string;
      newPassword?: string;
    };
    if (!email || !code || !newPassword || newPassword.length < 6) {
      res.status(400).json({
        error: 'Email, kode pemulihan, dan kata sandi baru minimal 6 karakter wajib diisi.',
      });
      return;
    }
    const user = db
      .prepare(`SELECT id FROM users WHERE email = ?`)
      .get(email.trim().toLowerCase()) as { id: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    const reset = db
      .prepare(
        `SELECT * FROM password_resets WHERE token = ? AND user_id = ? AND used = 0`,
      )
      .get(code.trim().toUpperCase(), user.id) as Record<string, unknown> | undefined;
    if (!reset || new Date(String(reset.expires_at)).getTime() < Date.now()) {
      res.status(400).json({ error: 'Kode pemulihan tidak valid atau kedaluwarsa.' });
      return;
    }

    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
      hashPassword(newPassword),
      user.id,
    );
    db.prepare(`UPDATE password_resets SET used = 1 WHERE token = ?`).run(
      String(reset.token),
    );
    res.json({ ok: true });
  });

  // ========================
  // SYSTEM STATUS & SUBJECTS
  // ========================
  app.get('/api/status', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: isGeminiConfigured(),
      appUrl: process.env.APP_URL || '',
      serverless: isServerless,
    });
  });

  app.get('/api/health', (_req, res) => {
    let dbHealthy = false;
    let questionsCount = 0;
    let mapsCount = 0;
    try {
      db.prepare('SELECT 1').get();
      questionsCount = (db.prepare('SELECT COUNT(*) as c FROM questions').get() as { c: number }).c;
      mapsCount = (db.prepare('SELECT COUNT(*) as c FROM game_maps').get() as { c: number }).c;
      dbHealthy = true;
    } catch {
      dbHealthy = false;
    }

    const geminiReady = isGeminiConfigured();
    res.json({
      ok: dbHealthy,
      runtime: isServerless
        ? 'Vercel Serverless (HTTP + SQLite /tmp)'
        : 'Node.js Full-Stack (Express + WebSocket + SQLite)',
      database: {
        engine: isServerless ? 'SQLite (/tmp/eduzone.db)' : 'SQLite (eduzone.db)',
        connected: dbHealthy,
        questionsCount,
        mapsCount,
      },
      parsers: {
        pdf: 'pdfjs-dist (Parser Lokal Aktif)',
        docx: 'mammoth (Parser Lokal Aktif)',
        doc: 'word-extractor (Parser Lokal Aktif)',
        spreadsheet: 'xlsx / csv (Parser Lokal Aktif)',
      },
      ai: {
        geminiConfigured: geminiReady,
        ocrMode: geminiReady
          ? 'Gemini Multimodal OCR'
          : 'Memerlukan GEMINI_API_KEY untuk gambar pindai',
      },
      supabaseMigrationPath: '/supabase/migrations/001_eduzone_schema.sql',
      appUrl: process.env.APP_URL || '',
    });
  });

  app.get('/api/subjects', (_req, res) => {
    const rows = db.prepare(`SELECT * FROM subjects ORDER BY is_custom ASC, name ASC`).all() as Array<
      Record<string, unknown>
    >;
    res.json(
      rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        isCustom: Boolean(r.is_custom),
        createdBy: r.created_by ? String(r.created_by) : null,
      })),
    );
  });

  app.post('/api/subjects', requireAuth, (req: AuthedRequest, res) => {
    const name = String((req.body as { name?: string }).name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Nama mata pelajaran wajib diisi.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM subjects WHERE LOWER(name) = LOWER(?)`).get(name);
    if (existing) {
      res.status(409).json({ error: 'Mata pelajaran sudah ada.' });
      return;
    }
    const id = `subj_${crypto.randomBytes(4).toString('hex')}`;
    db.prepare(`INSERT INTO subjects (id, name, is_custom, created_by) VALUES (?, ?, 1, ?)`).run(
      id,
      name,
      req.user!.id,
    );
    res.status(201).json({ id, name, isCustom: true, createdBy: req.user!.id });
  });

  // ========================
  // CLASSROOMS & STUDENTS
  // ========================
  app.get('/api/classrooms', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM classroom_students s WHERE s.classroom_id = c.id) as student_count
         FROM classrooms c
         WHERE c.teacher_id = ? OR c.teacher_id = 'system'
         ORDER BY c.grade ASC, c.name ASC`,
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: String(r.id),
        teacherId: String(r.teacher_id),
        name: String(r.name),
        grade: Number(r.grade),
        academicYear: String(r.academic_year),
        description: String(r.description ?? ''),
        studentCount: Number(r.student_count ?? 0),
        createdAt: String(r.created_at),
      })),
    );
  });

  app.post('/api/classrooms', requireAuth, (req: AuthedRequest, res) => {
    const { name, grade, academicYear, description } = req.body as {
      name?: string;
      grade?: number;
      academicYear?: string;
      description?: string;
    };
    const cleanName = String(name ?? '').trim();
    const safeGrade = Math.max(1, Math.min(6, Number(grade) || 4));
    if (!cleanName) {
      res.status(400).json({ error: 'Nama kelas wajib diisi.' });
      return;
    }
    const id = `cls_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO classrooms (id, teacher_id, name, grade, academic_year, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      req.user!.id,
      cleanName,
      safeGrade,
      String(academicYear || '2026/2027'),
      String(description || '').trim(),
      now,
    );
    res.status(201).json({
      id,
      teacherId: req.user!.id,
      name: cleanName,
      grade: safeGrade,
      academicYear: String(academicYear || '2026/2027'),
      description: String(description || '').trim(),
      studentCount: 0,
      createdAt: now,
    });
  });

  app.delete('/api/classrooms/:id', requireAuth, (req: AuthedRequest, res) => {
    db.prepare(`DELETE FROM classrooms WHERE id = ? AND (teacher_id = ? OR teacher_id = 'system')`).run(
      req.params.id,
      req.user!.id,
    );
    res.json({ ok: true });
  });

  app.get('/api/students', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT s.*, c.name as classroom_name
         FROM classroom_students s
         JOIN classrooms c ON c.id = s.classroom_id
         WHERE c.teacher_id = ? OR c.teacher_id = 'system'
         ORDER BY s.grade ASC, s.name ASC`,
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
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
      })),
    );
  });

  app.post('/api/students', requireAuth, (req: AuthedRequest, res) => {
    const { classroomId, name, nis, grade, avatarId } = req.body as {
      classroomId?: string;
      name?: string;
      nis?: string;
      grade?: number;
      avatarId?: string;
    };
    const cleanName = String(name ?? '').trim();
    if (!classroomId || !cleanName) {
      res.status(400).json({ error: 'Kelas dan nama siswa wajib diisi.' });
      return;
    }
    const id = `std_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO classroom_students (id, classroom_id, name, nis, grade, avatar_id, total_points, games_played, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`,
    ).run(
      id,
      classroomId,
      cleanName,
      String(nis ?? '').trim(),
      Math.max(1, Math.min(6, Number(grade) || 4)),
      String(avatarId || 'av_harimau'),
      now,
    );
    res.status(201).json({
      id,
      classroomId,
      name: cleanName,
      nis: String(nis ?? '').trim(),
      grade: Math.max(1, Math.min(6, Number(grade) || 4)),
      avatarId: String(avatarId || 'av_harimau'),
      totalPoints: 0,
      gamesPlayed: 0,
      createdAt: now,
    });
  });

  app.delete('/api/students/:id', requireAuth, (req, res) => {
    db.prepare(`DELETE FROM classroom_students WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  });

  // ========================
  // QUESTION BANK ROUTES
  // ========================
  app.get('/api/questions', (req: AuthedRequest, res) => {
    const ownerId = req.user?.id ?? 'system';
    const rows = db
      .prepare(
        `SELECT * FROM questions
         WHERE teacher_id = ? OR teacher_id = 'system'
         ORDER BY updated_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    res.json(rows.map(rowToQuestion));
  });

  app.post('/api/questions', requireAuth, (req: AuthedRequest, res) => {
    try {
      const body = req.body as Partial<Question>;
      if (!body.promptHtml || !String(body.promptHtml).trim()) {
        res.status(400).json({ error: 'Pertanyaan wajib diisi.' });
        return;
      }
      const id = `q_${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date().toISOString();
      const safePrompt = sanitizeBasicHtml(String(body.promptHtml));
      const safePassage = sanitizeBasicHtml(String(body.passageHtml ?? ''));
      const safeExpl = sanitizeBasicHtml(String(body.explanationHtml ?? ''));

      db.prepare(
        `INSERT INTO questions (
          id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
          options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
          matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
          difficulty, subject, grade, semester, topic, subtopic, curriculum,
          learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        req.user!.id,
        body.type || 'multiple_choice',
        safePrompt,
        safePassage,
        String(body.mediaUrl ?? ''),
        body.mediaType || 'none',
        JSON.stringify(body.options ?? []),
        JSON.stringify(body.correctAnswer ?? ''),
        JSON.stringify(body.acceptedVariations ?? []),
        Number(body.numericTolerance ?? 0),
        JSON.stringify(body.matchingPairs ?? []),
        JSON.stringify(body.orderingItems ?? []),
        safeExpl,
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
        body.isFavorite ? 1 : 0,
        body.status || 'verified',
        body.source || 'manual',
        now,
        now,
      );

      const saved = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(id) as Record<
        string,
        unknown
      >;
      res.status(201).json(rowToQuestion(saved));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/questions/:id', requireAuth, (req: AuthedRequest, res) => {
    try {
      const existing = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Soal tidak ditemukan.' });
        return;
      }
      const body = req.body as Partial<Question>;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE questions SET
          type = ?, prompt_html = ?, passage_html = ?, media_url = ?, media_type = ?,
          options_json = ?, correct_answer_json = ?, accepted_variations_json = ?, numeric_tolerance = ?,
          matching_pairs_json = ?, ordering_items_json = ?, explanation_html = ?, points = ?, duration_sec = ?,
          difficulty = ?, subject = ?, grade = ?, semester = ?, topic = ?, subtopic = ?,
          curriculum = ?, learning_objective = ?, tags_json = ?, is_favorite = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        body.type ?? existing.type,
        sanitizeBasicHtml(String(body.promptHtml ?? existing.prompt_html)),
        sanitizeBasicHtml(String(body.passageHtml ?? existing.passage_html)),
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
        sanitizeBasicHtml(String(body.explanationHtml ?? existing.explanation_html)),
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
        req.params.id,
      );

      const updated = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(req.params.id) as Record<
        string,
        unknown
      >;
      res.json(rowToQuestion(updated));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/questions/:id/duplicate', requireAuth, (req: AuthedRequest, res) => {
    const existing = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Soal tidak ditemukan.' });
      return;
    }
    const newId = `q_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO questions (
        id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
        options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
        matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
        difficulty, subject, grade, semester, topic, subtopic, curriculum,
        learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId,
      req.user!.id,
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
    const saved = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(newId) as Record<
      string,
      unknown
    >;
    res.status(201).json(rowToQuestion(saved));
  });

  app.delete('/api/questions/:id', requireAuth, (req, res) => {
    db.prepare(`DELETE FROM questions WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/questions/bulk-save', requireAuth, (req: AuthedRequest, res) => {
    try {
      const { items, allowDuplicates } = req.body as {
        items?: Array<Partial<Question>>;
        allowDuplicates?: boolean;
      };
      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Tidak ada soal untuk disimpan.' });
        return;
      }
      const now = new Date().toISOString();
      const created: Question[] = [];
      let skippedDuplicates = 0;

      const existingPromptRows = db
        .prepare(`SELECT prompt_html FROM questions WHERE teacher_id = ? OR teacher_id = 'system'`)
        .all(req.user!.id) as Array<{ prompt_html: string }>;
      const normalizePrompt = (html: string) =>
        html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      const seenPrompts = new Set(existingPromptRows.map((r) => normalizePrompt(r.prompt_html)));

      const stmt = db.prepare(
        `INSERT INTO questions (
          id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
          options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
          matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
          difficulty, subject, grade, semester, topic, subtopic, curriculum,
          learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      const tx = db.transaction((list: Array<Partial<Question>>) => {
        for (const body of list) {
          const safePrompt = sanitizeBasicHtml(String(body.promptHtml || ''));
          const normKey = normalizePrompt(safePrompt);
          if (!allowDuplicates && normKey && seenPrompts.has(normKey)) {
            skippedDuplicates += 1;
            continue;
          }
          if (normKey) seenPrompts.add(normKey);

          const id = `q_${crypto.randomBytes(6).toString('hex')}`;
          stmt.run(
            id,
            req.user!.id,
            body.type || 'multiple_choice',
            safePrompt,
            sanitizeBasicHtml(String(body.passageHtml || '')),
            String(body.mediaUrl || ''),
            body.mediaType || 'none',
            JSON.stringify(body.options ?? []),
            JSON.stringify(body.correctAnswer ?? ''),
            JSON.stringify(body.acceptedVariations ?? []),
            Number(body.numericTolerance ?? 0),
            JSON.stringify(body.matchingPairs ?? []),
            JSON.stringify(body.orderingItems ?? []),
            sanitizeBasicHtml(String(body.explanationHtml || '')),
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
          const row = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(id) as Record<
            string,
            unknown
          >;
          created.push(rowToQuestion(row));
        }
      });
      tx(items);
      res.status(201).json({
        savedCount: created.length,
        skippedDuplicates,
        questions: created,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ========================
  // AI QUESTION GENERATOR
  // ========================
  app.post('/api/ai/generate-questions', requireAuth, async (req, res) => {
    try {
      if (!isGeminiConfigured()) {
        res.status(503).json({
          configured: false,
          error:
            'GEMINI_API_KEY belum tersedia di konfigurasi lingkungan server. Tambahkan GEMINI_API_KEY terlebih dahulu.',
        });
        return;
      }
      const result = await generateQuestionsWithAI(req.body);
      res.json({ configured: true, questions: result });
    } catch (err) {
      const classified = classifyGeminiError(err);
      const statusCode = classified.status === 429 ? 429 : classified.status === 503 ? 503 : 500;
      res.status(statusCode).json({ configured: true, error: classified.userMessage });
    }
  });

  // ========================
  // AI SMART QUESTION IMPORTER
  // ========================
  app.post(
    '/api/importer/parse',
    requireAuth,
    upload.array('files', 10),
    async (req, res) => {
      try {
        const files = (req.files as Express.Multer.File[]) || [];
        if (files.length === 0) {
          res.status(400).json({ error: 'Pilih minimal satu file dokumen soal untuk diimpor.' });
          return;
        }
        const defaultGrade = Number(req.body?.defaultGrade) || 4;
        const defaultSubject = String(req.body?.defaultSubject || 'Bahasa Indonesia');

        const result = await processImportedDocuments({
          files: files.map((f) => ({
            originalname: f.originalname,
            mimetype: f.mimetype,
            size: f.size,
            buffer: f.buffer,
          })),
          defaultGrade,
          defaultSubject,
        });

        res.json(result);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    },
  );

  // ========================
  // QUIZZES ROUTES
  // ========================
  app.get('/api/quizzes', (req: AuthedRequest, res) => {
    const ownerId = req.user?.id ?? 'system';
    const rows = db
      .prepare(
        `SELECT * FROM quizzes WHERE teacher_id = ? OR teacher_id = 'system' ORDER BY updated_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    res.json(rows.map(rowToQuiz));
  });

  app.post('/api/quizzes', requireAuth, (req: AuthedRequest, res) => {
    const body = req.body as Partial<Quiz>;
    if (!body.title || !String(body.title).trim()) {
      res.status(400).json({ error: 'Judul kuis wajib diisi.' });
      return;
    }
    const id = `quiz_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO quizzes (
        id, teacher_id, title, description, grade, subject, semester, topic, difficulty,
        cover_image, default_mode, duration_minutes, shuffle_questions, shuffle_options,
        status, question_ids_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      req.user!.id,
      String(body.title).trim(),
      String(body.description ?? '').trim(),
      Math.max(1, Math.min(6, Number(body.grade ?? 4))),
      String(body.subject || 'Bahasa Indonesia'),
      Number(body.semester) === 2 ? 2 : 1,
      String(body.topic || 'Umum'),
      body.difficulty || 'sedang',
      String(body.coverImage ?? ''),
      body.defaultMode || 'first_to_finish',
      Math.max(1, Number(body.durationMinutes ?? 15)),
      body.shuffleQuestions ? 1 : 0,
      body.shuffleOptions ? 1 : 0,
      body.status || 'published',
      JSON.stringify(body.questionIds ?? []),
      now,
      now,
    );
    const row = db.prepare(`SELECT * FROM quizzes WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    res.status(201).json(rowToQuiz(row));
  });

  app.put('/api/quizzes/:id', requireAuth, (req, res) => {
    const existing = db.prepare(`SELECT * FROM quizzes WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Kuis tidak ditemukan.' });
      return;
    }
    const body = req.body as Partial<Quiz>;
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE quizzes SET
        title = ?, description = ?, grade = ?, subject = ?, semester = ?, topic = ?,
        difficulty = ?, cover_image = ?, default_mode = ?, duration_minutes = ?,
        shuffle_questions = ?, shuffle_options = ?, status = ?, question_ids_json = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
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
      req.params.id,
    );
    const updated = db.prepare(`SELECT * FROM quizzes WHERE id = ?`).get(req.params.id) as Record<
      string,
      unknown
    >;
    res.json(rowToQuiz(updated));
  });

  app.delete('/api/quizzes/:id', requireAuth, (req, res) => {
    db.prepare(`DELETE FROM quizzes WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  });

  // ========================
  // ENVIRONMENT IMAGE MANAGEMENT
  // ========================
  app.get('/api/environment-images', (req: AuthedRequest, res) => {
    const ownerId = req.user?.id ?? 'system';
    const rows = db
      .prepare(
        `SELECT * FROM environment_images WHERE teacher_id = ? OR teacher_id = 'system' ORDER BY created_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    const uploaded = rows.map(rowToEnvironmentImage);
    res.json([...uploaded, ...BUILTIN_ENVIRONMENT_IMAGES]);
  });

  app.post(
    '/api/environment-images',
    requireAuth,
    envImageUpload.single('image'),
    (req: AuthedRequest, res) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'Pilih file gambar lingkungan (PNG, JPG, JPEG, WebP).' });
          return;
        }
        const detected = detectImageFormat(file.buffer);
        if (!detected) {
          res.status(400).json({
            error: 'Format file tidak didukung. Gunakan gambar PNG, JPG, JPEG, atau WebP asli.',
          });
          return;
        }

        const id = `env_${crypto.randomBytes(6).toString('hex')}`;
        let url = '';
        if (isServerless && file.size <= 3 * 1024 * 1024) {
          url = `data:${detected.mime};base64,${file.buffer.toString('base64')}`;
        } else {
          const filename = `${id}${detected.ext}`;
          const targetPath = path.resolve(ENV_UPLOAD_DIR, filename);
          if (!targetPath.startsWith(ENV_UPLOAD_DIR + path.sep)) {
            res.status(400).json({ error: 'Nama file tidak valid.' });
            return;
          }
          fs.writeFileSync(targetPath, file.buffer);
          url = `/uploads/environments/${filename}`;
        }

        const cleanName =
          String(req.body?.name ?? '')
            .trim()
            .slice(0, 80) ||
          file.originalname.replace(/\.[^.]+$/, '').slice(0, 80) ||
          'Latar Lingkungan 3D';
        const themeHint = String(req.body?.themeHint ?? '').trim();
        const now = new Date().toISOString();

        db.prepare(
          `INSERT INTO environment_images (
            id, teacher_id, name, url, mime_type, size_bytes, theme_hint, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, req.user!.id, cleanName, url, detected.mime, file.size, themeHint, now);

        const saved = db
          .prepare(`SELECT * FROM environment_images WHERE id = ?`)
          .get(id) as Record<string, unknown>;
        res.status(201).json(rowToEnvironmentImage(saved));
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    },
  );

  app.delete('/api/environment-images/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = db
      .prepare(`SELECT * FROM environment_images WHERE id = ?`)
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Gambar lingkungan tidak ditemukan.' });
      return;
    }
    if (
      String(existing.teacher_id) !== req.user!.id &&
      req.user!.role !== 'admin'
    ) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus gambar ini.' });
      return;
    }
    const url = String(existing.url);
    const inUseCount = (
      db
        .prepare(`SELECT COUNT(*) as c FROM game_maps WHERE environment_image_url = ?`)
        .get(url) as { c: number }
    ).c;
    if (inUseCount > 0) {
      res.status(409).json({
        error: `Gambar ini sedang digunakan oleh ${inUseCount} peta permainan. Ganti gambar pada peta tersebut terlebih dahulu sebelum menghapus.`,
      });
      return;
    }

    if (url.startsWith('/uploads/environments/')) {
      const fileName = path.basename(url);
      const resolved = path.resolve(ENV_UPLOAD_DIR, fileName);
      if (resolved.startsWith(ENV_UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    }
    db.prepare(`DELETE FROM environment_images WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  });

  // ========================
  // 3D GAME MAPS ROUTES
  // ========================
  app.get('/api/maps', (req: AuthedRequest, res) => {
    const ownerId = req.user?.id ?? 'system';
    const rows = db
      .prepare(
        `SELECT * FROM game_maps WHERE teacher_id = ? OR teacher_id = 'system' ORDER BY created_at DESC`,
      )
      .all(ownerId) as Array<Record<string, unknown>>;
    res.json(rows.map(rowToGameMap));
  });

  app.post('/api/maps', requireAuth, (req: AuthedRequest, res) => {
    const body = req.body as Partial<GameMap>;
    if (!body.name || !String(body.name).trim()) {
      res.status(400).json({ error: 'Nama peta permainan wajib diisi.' });
      return;
    }
    const id = `map_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    const safeUrl = sanitizeEnvironmentUrl(body.environmentImageUrl);
    const envType =
      body.environmentType ||
      (safeUrl.startsWith('/uploads/') || safeUrl.startsWith('data:image/')
        ? 'custom_upload'
        : 'builtin');

    db.prepare(
      `INSERT INTO game_maps (
        id, teacher_id, name, description, category, theme, tile_count, track_shape,
        primary_color, accent_color, decor_density, special_tiles_json,
        environment_image_url, environment_type, environment_settings_json,
        terrain_settings_json, lighting_settings_json, camera_settings_json,
        path_settings_json, tile_settings_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      req.user!.id,
      String(body.name).trim(),
      String(body.description ?? '').trim(),
      String(body.category ?? 'Umum').trim() || 'Umum',
      body.theme || 'fantasy',
      Math.max(20, Math.min(60, Number(body.tileCount ?? 24))),
      body.trackShape || 'curved',
      String(body.primaryColor || '#2563EB'),
      String(body.accentColor || '#F59E0B'),
      body.decorDensity || 'normal',
      JSON.stringify(body.specialTiles ?? []),
      safeUrl,
      envType,
      JSON.stringify(body.environmentSettings ?? {}),
      JSON.stringify(body.terrainSettings ?? {}),
      JSON.stringify(body.lightingSettings ?? {}),
      JSON.stringify(body.cameraSettings ?? {}),
      JSON.stringify(body.pathSettings ?? {}),
      JSON.stringify(body.tileSettings ?? {}),
      now,
    );
    const row = db.prepare(`SELECT * FROM game_maps WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    res.status(201).json(rowToGameMap(row));
  });

  app.put('/api/maps/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = db.prepare(`SELECT * FROM game_maps WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Peta permainan tidak ditemukan.' });
      return;
    }
    if (
      String(existing.teacher_id) !== req.user!.id &&
      req.user!.role !== 'admin'
    ) {
      res.status(403).json({ error: 'Peta bawaan hanya bisa disimpan sebagai salinan baru.' });
      return;
    }
    const body = req.body as Partial<GameMap>;
    const safeUrl =
      body.environmentImageUrl !== undefined
        ? sanitizeEnvironmentUrl(body.environmentImageUrl)
        : String(existing.environment_image_url ?? '');
    const envType =
      body.environmentType ||
      (safeUrl.startsWith('/uploads/') || safeUrl.startsWith('data:image/')
        ? 'custom_upload'
        : String(existing.environment_type ?? 'builtin'));

    db.prepare(
      `UPDATE game_maps SET
        name = ?, description = ?, category = ?, theme = ?, tile_count = ?, track_shape = ?,
        primary_color = ?, accent_color = ?, decor_density = ?, special_tiles_json = ?,
        environment_image_url = ?, environment_type = ?, environment_settings_json = ?,
        terrain_settings_json = ?, lighting_settings_json = ?, camera_settings_json = ?,
        path_settings_json = ?, tile_settings_json = ?
       WHERE id = ?`,
    ).run(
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
      safeUrl,
      envType,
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
      req.params.id,
    );
    const updated = db
      .prepare(`SELECT * FROM game_maps WHERE id = ?`)
      .get(req.params.id) as Record<string, unknown>;
    res.json(rowToGameMap(updated));
  });

  app.delete('/api/maps/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = db.prepare(`SELECT * FROM game_maps WHERE id = ?`).get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Peta tidak ditemukan.' });
      return;
    }
    if (
      String(existing.teacher_id) !== req.user!.id &&
      req.user!.role !== 'admin'
    ) {
      res.status(403).json({ error: 'Peta bawaan tidak dapat dihapus.' });
      return;
    }
    db.prepare(`DELETE FROM game_maps WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  });

  // ========================
  // GAME ROOMS & MULTIPLAYER
  // ========================
  app.get('/api/rooms', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT * FROM game_rooms WHERE host_id = ? OR host_id = 'solo' ORDER BY created_at DESC LIMIT 30`,
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => {
        const parsed = JSON.parse(String(r.state_json)) as { state: unknown };
        return parsed.state;
      }),
    );
  });

  app.post('/api/rooms', (req: AuthedRequest, res) => {
    try {
      const { quizId, mapId, settings, soloMode, whiteboardMode } = req.body as {
        quizId: string;
        mapId: string;
        settings: RoomSettings;
        soloMode?: boolean;
        whiteboardMode?: boolean;
      };
      const isWhiteboard = Boolean(whiteboardMode || settings?.whiteboardMode);
      if (!req.user && !soloMode && !isWhiteboard) {
        res.status(401).json({ error: 'Masuk sebagai guru untuk membuat room multiplayer.' });
        return;
      }

      const hostId = req.user ? req.user.id : isWhiteboard ? 'whiteboard' : 'solo';
      const hostName = req.user
        ? req.user.name
        : isWhiteboard
          ? 'Papan Tulis Kelas'
          : 'Latihan Mandiri';
      const created = createGameRoom({
        quizId,
        mapId,
        hostId,
        hostName,
        settings: {
          ...settings,
          whiteboardMode: isWhiteboard,
        },
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/rooms/:code', (req, res) => {
    const snapshot = getRoomSnapshot(req.params.code);
    if (!snapshot) {
      res.status(404).json({ error: 'Kode room tidak ditemukan.' });
      return;
    }
    res.json(snapshot);
  });

  app.get('/api/rooms/:code/qr', async (req, res) => {
    const baseUrl =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL
        : `${req.protocol}://${req.get('host')}`;
    const joinUrl = `${baseUrl.replace(/\/$/, '')}/?join=${encodeURIComponent(req.params.code.toUpperCase())}`;
    const dataUrl = await generateRoomQrDataUrl(joinUrl);
    res.json({ joinUrl, qrDataUrl: dataUrl });
  });

  app.post('/api/rooms/:code/join', (req, res) => {
    try {
      const { name, avatarId, color, existingPlayerId, existingPlayerToken } = req.body as {
        name: string;
        avatarId: string;
        color: string;
        existingPlayerId?: string;
        existingPlayerToken?: string;
      };
      const joined = joinGameRoom({
        code: req.params.code,
        name,
        avatarId,
        color,
        existingPlayerId,
        existingPlayerToken,
      });
      res.status(201).json(joined);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/rooms/:code/player-profile', (req, res) => {
    try {
      const { playerId, playerToken, avatarId, color } = req.body as {
        playerId: string;
        playerToken: string;
        avatarId?: string;
        color?: string;
      };
      const updated = updatePlayerProfileInRoom({
        code: req.params.code,
        playerId,
        playerToken,
        avatarId,
        color,
      });
      res.json({ player: updated });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/rooms/:code/control', (req: AuthedRequest, res) => {
    try {
      const { action, targetPlayerId, soloMode, whiteboardMode } = req.body as {
        action:
          | 'start'
          | 'pause'
          | 'resume'
          | 'end'
          | 'reset'
          | 'next_question'
          | 'kick_player'
          | 'set_turn';
        targetPlayerId?: string;
        soloMode?: boolean;
        whiteboardMode?: boolean;
      };
      const hostId = req.user ? req.user.id : whiteboardMode ? 'whiteboard' : soloMode ? 'solo' : '';
      if (!hostId) {
        res.status(401).json({ error: 'Autentikasi guru diperlukan.' });
        return;
      }
      const state = hostControlRoom({
        code: req.params.code,
        hostId,
        action,
        targetPlayerId,
      });
      res.json({ state });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/rooms/:code/answer', (req, res) => {
    try {
      const outcome = submitPlayerAnswer({
        ...req.body,
        roomCode: req.params.code,
      });
      res.json(outcome);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ========================
  // REPORTS, ANALYTICS, ACHIEVEMENTS & SETTINGS
  // ========================
  app.get('/api/analytics', requireAuth, (req: AuthedRequest, res) => {
    const rooms = db
      .prepare(
        `SELECT * FROM game_rooms WHERE host_id = ? OR host_id = 'solo' ORDER BY created_at DESC LIMIT 20`,
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const attempts = db
      .prepare(
        `SELECT * FROM answer_attempts ORDER BY created_at DESC LIMIT 200`,
      )
      .all() as Array<Record<string, unknown>>;

    const questionStats = db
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

    const openPending = db
      .prepare(
        `SELECT a.*, q.prompt_html
         FROM answer_attempts a
         LEFT JOIN questions q ON q.id = a.question_id
         WHERE a.pending_manual_review = 1
         ORDER BY a.created_at DESC LIMIT 50`,
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      rooms: rooms.map((r) => (JSON.parse(String(r.state_json)) as { state: unknown }).state),
      recentAttempts: attempts,
      questionStats,
      openPending,
    });
  });

  app.post('/api/analytics/grade-open', requireAuth, (req, res) => {
    const { attemptId, isCorrect, bonusPoints } = req.body as {
      attemptId: string;
      isCorrect: boolean;
      bonusPoints?: number;
    };
    db.prepare(
      `UPDATE answer_attempts SET pending_manual_review = 0, is_correct = ?, points_awarded = points_awarded + ? WHERE id = ?`,
    ).run(isCorrect ? 1 : 0, Number(bonusPoints ?? 0), attemptId);
    res.json({ ok: true });
  });

  app.get('/api/achievements', requireAuth, (req: AuthedRequest, res) => {
    const defs = db.prepare(`SELECT * FROM achievements`).all() as Array<Record<string, unknown>>;
    const qCount = (
      db.prepare(`SELECT COUNT(*) as c FROM questions WHERE teacher_id = ?`).get(req.user!.id) as {
        c: number;
      }
    ).c;
    const quizCount = (
      db.prepare(`SELECT COUNT(*) as c FROM quizzes WHERE teacher_id = ?`).get(req.user!.id) as {
        c: number;
      }
    ).c;
    const mapCount = (
      db.prepare(`SELECT COUNT(*) as c FROM game_maps WHERE teacher_id = ?`).get(req.user!.id) as {
        c: number;
      }
    ).c;
    const hostCount = (
      db.prepare(`SELECT COUNT(*) as c FROM game_rooms WHERE host_id = ?`).get(req.user!.id) as {
        c: number;
      }
    ).c;

    const list = defs.map((d) => {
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
        category: String(d.category),
        iconName: String(d.icon_name),
        targetValue: target,
        progress: Math.min(target, progress),
        unlocked: progress >= target,
      };
    });
    res.json(list);
  });

  app.get('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    const row = db
      .prepare(`SELECT * FROM user_settings WHERE user_id = ?`)
      .get(req.user!.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.json({
        darkMode: false,
        prefer3d: true,
        soundEnabled: true,
        schoolName: req.user!.schoolName ?? '',
      });
      return;
    }
    res.json({
      darkMode: Boolean(row.dark_mode),
      prefer3d: Boolean(row.prefer_3d),
      soundEnabled: Boolean(row.sound_enabled),
      schoolName: String(row.school_name ?? ''),
    });
  });

  app.put('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    const { darkMode, prefer3d, soundEnabled, schoolName } = req.body as {
      darkMode?: boolean;
      prefer3d?: boolean;
      soundEnabled?: boolean;
      schoolName?: string;
    };
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO user_settings (user_id, dark_mode, prefer_3d, sound_enabled, school_name, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         dark_mode = excluded.dark_mode,
         prefer_3d = excluded.prefer_3d,
         sound_enabled = excluded.sound_enabled,
         school_name = excluded.school_name,
         updated_at = excluded.updated_at`,
    ).run(
      req.user!.id,
      darkMode ? 1 : 0,
      prefer3d !== false ? 1 : 0,
      soundEnabled !== false ? 1 : 0,
      String(schoolName ?? ''),
      now,
    );
    res.json({ ok: true });
  });

  return app;
}
