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
import { isServerlessRuntime } from './db';
import { getDataStore } from './store';
import { BUILTIN_ENVIRONMENT_IMAGES } from '../src/shared/avatars';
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

if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  try {
    dotenv.config();
  } catch {
    // Ignore missing .env on hosted environments
  }
}

function hasGeminiApiKey(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

function detectImageFormat(buf: Buffer): { ext: string; mime: string } | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: '.png', mime: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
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
  const store = getDataStore();
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(optionalAuth);

  const isServerless = isServerlessRuntime();
  const PUBLIC_UPLOADS_DIR = isServerless
    ? '/tmp/eduzone-uploads'
    : path.resolve(process.cwd(), 'public', 'uploads');
  const ENV_UPLOAD_DIR = path.resolve(PUBLIC_UPLOADS_DIR, 'environments');
  try {
    fs.mkdirSync(ENV_UPLOAD_DIR, { recursive: true });
    app.use('/uploads', express.static(PUBLIC_UPLOADS_DIR, { maxAge: '7d' }));
  } catch {
    // Ignore static upload mount failure if disk is read-only
  }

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

      if (store.findUserByEmail(cleanEmail)) {
        res.status(409).json({ error: 'Email sudah terdaftar. Silakan masuk.' });
        return;
      }

      const safeRole: UserRole = role === 'admin' ? 'admin' : 'teacher';
      const userId = `usr_${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date().toISOString();
      const cleanSchool = String(schoolName ?? '').trim();

      store.createUser({
        id: userId,
        name: cleanName,
        email: cleanEmail,
        passwordHash: hashPassword(rawPass),
        role: safeRole,
        schoolName: cleanSchool,
        avatarId: 'av_pustaka',
        bio: '',
        createdAt: now,
      });

      const token = createSessionToken(userId);
      res.status(201).json({
        token,
        user: {
          id: userId,
          name: cleanName,
          email: cleanEmail,
          role: safeRole,
          schoolName: cleanSchool,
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

      const row = store.findUserByEmail(cleanEmail);
      if (!row || !verifyPassword(rawPass, row.passwordHash)) {
        res.status(401).json({ error: 'Email atau kata sandi salah.' });
        return;
      }

      const token = createSessionToken(row.id);
      res.json({
        token,
        user: {
          id: row.id,
          name: row.name,
          email: row.email,
          role: row.role,
          schoolName: row.schoolName ?? '',
          avatarId: row.avatarId ?? 'av_pustaka',
          bio: row.bio ?? '',
          createdAt: row.createdAt,
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.authToken) {
      store.deleteSession(req.authToken);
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
      const nextSchool = String(schoolName ?? req.user!.schoolName ?? '').trim();
      const nextAvatar = String(avatarId ?? req.user!.avatarId ?? 'av_pustaka');
      const nextBio = String(bio ?? req.user!.bio ?? '').trim();

      store.updateUserProfile(req.user!.id, {
        name: cleanName,
        schoolName: nextSchool,
        avatarId: nextAvatar,
        bio: nextBio,
      });
      res.json({
        user: {
          ...req.user!,
          name: cleanName,
          schoolName: nextSchool,
          avatarId: nextAvatar,
          bio: nextBio,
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
    const row = store.findUserByEmail(email);
    if (!row) {
      res.json({
        ok: true,
        message: 'Jika email terdaftar, kode pemulihan sementara telah dibuat.',
      });
      return;
    }
    const resetToken = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    store.createPasswordReset(resetToken, row.id, expires, new Date().toISOString());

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
    const user = store.findUserByEmail(email.trim().toLowerCase());
    if (!user) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    const reset = store.getValidPasswordReset(code.trim().toUpperCase(), user.id);
    if (!reset || new Date(reset.expiresAt).getTime() < Date.now()) {
      res.status(400).json({ error: 'Kode pemulihan tidak valid atau kedaluwarsa.' });
      return;
    }

    store.updateUserPassword(user.id, hashPassword(newPassword));
    store.markPasswordResetUsed(reset.token);
    res.json({ ok: true });
  });

  // ========================
  // SYSTEM STATUS & SUBJECTS
  // ========================
  app.get('/api/status', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: hasGeminiApiKey(),
      appUrl: process.env.APP_URL || '',
      serverless: isServerless,
    });
  });

  app.get('/api/health', (_req, res) => {
    const health = store.getHealthInfo();
    const geminiReady = hasGeminiApiKey();
    res.json({
      ok: health.connected,
      runtime: isServerless
        ? store.isPureMemory
          ? 'Vercel Serverless (HTTP + Pure-JS Store)'
          : 'Serverless (HTTP + SQLite /tmp)'
        : 'Node.js Full-Stack (Express + WebSocket + SQLite)',
      database: {
        engine: health.engine,
        connected: health.connected,
        questionsCount: health.questionsCount,
        mapsCount: health.mapsCount,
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
    res.json(store.listSubjects());
  });

  app.post('/api/subjects', requireAuth, (req: AuthedRequest, res) => {
    const name = String((req.body as { name?: string }).name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Nama mata pelajaran wajib diisi.' });
      return;
    }
    if (store.findSubjectByNameIgnoreCase(name)) {
      res.status(409).json({ error: 'Mata pelajaran sudah ada.' });
      return;
    }
    const id = `subj_${crypto.randomBytes(4).toString('hex')}`;
    const subject = { id, name, isCustom: true, createdBy: req.user!.id };
    store.createSubject(subject);
    res.status(201).json(subject);
  });

  // ========================
  // CLASSROOMS & STUDENTS
  // ========================
  app.get('/api/classrooms', requireAuth, (req: AuthedRequest, res) => {
    res.json(store.listClassrooms(req.user!.id));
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
    const created = store.createClassroom({
      id,
      teacherId: req.user!.id,
      name: cleanName,
      grade: safeGrade,
      academicYear: String(academicYear || '2026/2027'),
      description: String(description || '').trim(),
      createdAt: now,
    });
    res.status(201).json(created);
  });

  app.delete('/api/classrooms/:id', requireAuth, (req: AuthedRequest, res) => {
    store.deleteClassroom(req.params.id, req.user!.id);
    res.json({ ok: true });
  });

  app.get('/api/students', requireAuth, (req: AuthedRequest, res) => {
    res.json(store.listStudents(req.user!.id));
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
    const created = store.createStudent({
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
    res.status(201).json(created);
  });

  app.delete('/api/students/:id', requireAuth, (req, res) => {
    store.deleteStudent(req.params.id);
    res.json({ ok: true });
  });

  // ========================
  // QUESTION BANK ROUTES
  // ========================
  app.get('/api/questions', (req: AuthedRequest, res) => {
    const ownerId = req.user?.id ?? 'system';
    res.json(store.listQuestions(ownerId));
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
      const saved = store.createQuestion({
        id,
        teacherId: req.user!.id,
        type: body.type || 'multiple_choice',
        promptHtml: sanitizeBasicHtml(String(body.promptHtml)),
        passageHtml: sanitizeBasicHtml(String(body.passageHtml ?? '')),
        mediaUrl: String(body.mediaUrl ?? ''),
        mediaType: body.mediaType || 'none',
        options: body.options ?? [],
        correctAnswer: body.correctAnswer ?? '',
        acceptedVariations: body.acceptedVariations ?? [],
        numericTolerance: Number(body.numericTolerance ?? 0),
        matchingPairs: body.matchingPairs ?? [],
        orderingItems: body.orderingItems ?? [],
        explanationHtml: sanitizeBasicHtml(String(body.explanationHtml ?? '')),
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
        isFavorite: Boolean(body.isFavorite),
        status: body.status || 'verified',
        source: body.source || 'manual',
        createdAt: now,
        updatedAt: now,
      });
      res.status(201).json(saved);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/questions/:id', requireAuth, (req: AuthedRequest, res) => {
    try {
      const updated = store.updateQuestion(
        req.params.id,
        req.body as Partial<Question>,
        sanitizeBasicHtml,
      );
      if (!updated) {
        res.status(404).json({ error: 'Soal tidak ditemukan.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/questions/:id/duplicate', requireAuth, (req: AuthedRequest, res) => {
    const saved = store.duplicateQuestion(req.params.id, req.user!.id);
    if (!saved) {
      res.status(404).json({ error: 'Soal tidak ditemukan.' });
      return;
    }
    res.status(201).json(saved);
  });

  app.delete('/api/questions/:id', requireAuth, (req, res) => {
    store.deleteQuestion(req.params.id);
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
      const result = store.bulkSaveQuestions(
        req.user!.id,
        items,
        Boolean(allowDuplicates),
        sanitizeBasicHtml,
      );
      res.status(201).json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ========================
  // AI QUESTION GENERATOR (LAZY-LOADED)
  // ========================
  app.post('/api/ai/generate-questions', requireAuth, async (req, res) => {
    try {
      if (!hasGeminiApiKey()) {
        res.status(503).json({
          configured: false,
          error:
            'GEMINI_API_KEY belum tersedia di konfigurasi lingkungan server. Tambahkan GEMINI_API_KEY terlebih dahulu.',
        });
        return;
      }
      const { generateQuestionsWithAI } = await import('./geminiService');
      const result = await generateQuestionsWithAI(req.body);
      res.json({ configured: true, questions: result });
    } catch (err) {
      try {
        const { classifyGeminiError } = await import('./geminiService');
        const classified = classifyGeminiError(err);
        const statusCode =
          classified.status === 429 ? 429 : classified.status === 503 ? 503 : 500;
        res.status(statusCode).json({ configured: true, error: classified.userMessage });
      } catch {
        res.status(500).json({ configured: true, error: (err as Error).message });
      }
    }
  });

  // ========================
  // AI SMART QUESTION IMPORTER (LAZY-LOADED)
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

        const { processImportedDocuments } = await import('./importer');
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
    res.json(store.listQuizzes(ownerId));
  });

  app.post('/api/quizzes', requireAuth, (req: AuthedRequest, res) => {
    const body = req.body as Partial<Quiz>;
    if (!body.title || !String(body.title).trim()) {
      res.status(400).json({ error: 'Judul kuis wajib diisi.' });
      return;
    }
    const id = `quiz_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const created = store.createQuiz({
      id,
      teacherId: req.user!.id,
      title: String(body.title).trim(),
      description: String(body.description ?? '').trim(),
      grade: Math.max(1, Math.min(6, Number(body.grade ?? 4))),
      subject: String(body.subject || 'Bahasa Indonesia'),
      semester: Number(body.semester) === 2 ? 2 : 1,
      topic: String(body.topic || 'Umum'),
      difficulty: body.difficulty || 'sedang',
      coverImage: String(body.coverImage ?? ''),
      defaultMode: body.defaultMode || 'first_to_finish',
      durationMinutes: Math.max(1, Number(body.durationMinutes ?? 15)),
      shuffleQuestions: Boolean(body.shuffleQuestions),
      shuffleOptions: Boolean(body.shuffleOptions),
      status: body.status || 'published',
      questionIds: body.questionIds ?? [],
      createdAt: now,
      updatedAt: now,
    });
    res.status(201).json(created);
  });

  app.put('/api/quizzes/:id', requireAuth, (req, res) => {
    const updated = store.updateQuiz(req.params.id, req.body as Partial<Quiz>);
    if (!updated) {
      res.status(404).json({ error: 'Kuis tidak ditemukan.' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/quizzes/:id', requireAuth, (req, res) => {
    store.deleteQuiz(req.params.id);
    res.json({ ok: true });
  });

  // ========================
  // ENVIRONMENT IMAGE MANAGEMENT
  // ========================
  app.get('/api/environment-images', (req: AuthedRequest, res) => {
    const ownerId = req.user?.id ?? 'system';
    const uploaded = store.listEnvironmentImages(ownerId);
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
          fs.mkdirSync(ENV_UPLOAD_DIR, { recursive: true });
          fs.writeFileSync(targetPath, file.buffer);
          url = `/uploads/environments/${filename}`;
        }

        const cleanName =
          String(req.body?.name ?? '')
            .trim()
            .slice(0, 80) ||
          file.originalname.replace(/\.[^.]+$/, '').slice(0, 80) ||
          'Latar Lingkungan 3D';
        const themeHint = String(req.body?.themeHint ?? '').trim() as GameMap['theme'] | '';
        const now = new Date().toISOString();

        const saved = store.createEnvironmentImage({
          id,
          teacherId: req.user!.id,
          name: cleanName,
          url,
          mimeType: detected.mime,
          sizeBytes: file.size,
          themeHint,
          createdAt: now,
        });
        res.status(201).json(saved);
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    },
  );

  app.delete('/api/environment-images/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = store.getEnvironmentImageById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Gambar lingkungan tidak ditemukan.' });
      return;
    }
    if (existing.teacherId !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus gambar ini.' });
      return;
    }
    const inUseCount = store.countMapsUsingEnvironmentImage(existing.url);
    if (inUseCount > 0) {
      res.status(409).json({
        error: `Gambar ini sedang digunakan oleh ${inUseCount} peta permainan. Ganti gambar pada peta tersebut terlebih dahulu sebelum menghapus.`,
      });
      return;
    }

    if (existing.url.startsWith('/uploads/environments/')) {
      const fileName = path.basename(existing.url);
      const resolved = path.resolve(ENV_UPLOAD_DIR, fileName);
      if (resolved.startsWith(ENV_UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    }
    store.deleteEnvironmentImage(req.params.id);
    res.json({ ok: true });
  });

  // ========================
  // 3D GAME MAPS ROUTES
  // ========================
  app.get('/api/maps', (req: AuthedRequest, res) => {
    const ownerId = req.user?.id ?? 'system';
    res.json(store.listMaps(ownerId));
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

    const created = store.createMap({
      id,
      teacherId: req.user!.id,
      name: String(body.name).trim(),
      description: String(body.description ?? '').trim(),
      category: String(body.category ?? 'Umum').trim() || 'Umum',
      theme: body.theme || 'fantasy',
      tileCount: Math.max(20, Math.min(60, Number(body.tileCount ?? 24))),
      trackShape: body.trackShape || 'curved',
      primaryColor: String(body.primaryColor || '#2563EB'),
      accentColor: String(body.accentColor || '#F59E0B'),
      decorDensity: body.decorDensity || 'normal',
      specialTiles: body.specialTiles ?? [],
      environmentImageUrl: safeUrl,
      environmentType: envType,
      environmentSettings: body.environmentSettings,
      terrainSettings: body.terrainSettings,
      lightingSettings: body.lightingSettings,
      cameraSettings: body.cameraSettings,
      pathSettings: body.pathSettings,
      tileSettings: body.tileSettings,
      createdAt: now,
    });
    res.status(201).json(created);
  });

  app.put('/api/maps/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = store.getMapById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Peta permainan tidak ditemukan.' });
      return;
    }
    if (existing.teacherId !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Peta bawaan hanya bisa disimpan sebagai salinan baru.' });
      return;
    }
    const body = req.body as Partial<GameMap>;
    const safeUrl =
      body.environmentImageUrl !== undefined
        ? sanitizeEnvironmentUrl(body.environmentImageUrl)
        : existing.environmentImageUrl;
    const envType =
      body.environmentType ||
      (safeUrl && (safeUrl.startsWith('/uploads/') || safeUrl.startsWith('data:image/'))
        ? 'custom_upload'
        : existing.environmentType || 'builtin');

    const updated = store.updateMap(req.params.id, {
      ...body,
      environmentImageUrl: safeUrl,
      environmentType: envType,
    });
    res.json(updated);
  });

  app.delete('/api/maps/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = store.getMapById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Peta tidak ditemukan.' });
      return;
    }
    if (existing.teacherId !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Peta bawaan tidak dapat dihapus.' });
      return;
    }
    store.deleteMap(req.params.id);
    res.json({ ok: true });
  });

  // ========================
  // GAME ROOMS & MULTIPLAYER
  // ========================
  app.get('/api/rooms', requireAuth, (req: AuthedRequest, res) => {
    res.json(store.listRooms(req.user!.id));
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
    res.json(store.getAnalytics(req.user!.id));
  });

  app.post('/api/analytics/grade-open', requireAuth, (req, res) => {
    const { attemptId, isCorrect, bonusPoints } = req.body as {
      attemptId: string;
      isCorrect: boolean;
      bonusPoints?: number;
    };
    store.gradeOpenAttempt(attemptId, Boolean(isCorrect), Number(bonusPoints ?? 0));
    res.json({ ok: true });
  });

  app.get('/api/achievements', requireAuth, (req: AuthedRequest, res) => {
    res.json(store.getAchievementsForUser(req.user!.id));
  });

  app.get('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    res.json(store.getUserSettings(req.user!.id, req.user!.schoolName ?? ''));
  });

  app.put('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    const { darkMode, prefer3d, soundEnabled, schoolName } = req.body as {
      darkMode?: boolean;
      prefer3d?: boolean;
      soundEnabled?: boolean;
      schoolName?: string;
    };
    store.upsertUserSettings(req.user!.id, {
      darkMode: Boolean(darkMode),
      prefer3d: prefer3d !== false,
      soundEnabled: soundEnabled !== false,
      schoolName: String(schoolName ?? ''),
    });
    res.json({ ok: true });
  });

  return app;
}
