import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import type {
  AchievementDef,
  EnvironmentImageAsset,
  GameMap,
  Question,
  Quiz,
  SpecialTileConfig,
} from '../src/shared/types';
import { MAP_THEME_INFO } from '../src/shared/avatars';

function resolveDatabasePath(): string {
  if (process.env.EDUZONE_DB_PATH) return process.env.EDUZONE_DB_PATH;
  const localPath = path.resolve(process.cwd(), 'eduzone.db');
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return '/tmp/eduzone.db';
  }
  try {
    fs.accessSync(process.cwd(), fs.constants.W_OK);
    return localPath;
  } catch {
    return '/tmp/eduzone.db';
  }
}

const DB_PATH = resolveDatabasePath();
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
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

  migrateGameMapsColumns();
  seedInitialData();
}

function migrateGameMapsColumns(): void {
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

function seedInitialData(): void {
  const defaultSubjects = [
    'Bahasa Indonesia',
    'Matematika',
    'IPAS',
    'Pendidikan Pancasila',
    'Bahasa Inggris',
    'Pendidikan Agama Islam',
    'Pendidikan Agama Kristen',
    'Pendidikan Agama Katolik',
    'Pendidikan Agama Hindu',
    'Pendidikan Agama Buddha',
    'Pendidikan Agama Khonghucu',
    'Seni Budaya dan Prakarya',
    'PJOK',
    'Pendidikan Lingkungan',
  ];

  const insertSubject = db.prepare(
    `INSERT OR IGNORE INTO subjects (id, name, is_custom, created_by) VALUES (?, ?, 0, NULL)`,
  );
  defaultSubjects.forEach((name, idx) => {
    insertSubject.run(`subj_${idx + 1}`, name);
  });

  const achievementDefs: AchievementDef[] = [
    { id: 'ach_first_question', title: 'Penulis Soal Pertama', description: 'Membuat atau menyimpan minimal 1 soal ke Bank Soal.', category: 'guru', iconName: 'BookOpen', targetValue: 1 },
    { id: 'ach_ten_questions', title: 'Kurator Bank Soal', description: 'Mengumpulkan minimal 10 soal terverifikasi.', category: 'guru', iconName: 'Layers', targetValue: 10 },
    { id: 'ach_first_quiz', title: 'Perancang Kuis', description: 'Membuat minimal 1 kuis siap main.', category: 'guru', iconName: 'ClipboardCheck', targetValue: 1 },
    { id: 'ach_first_map', title: 'Arsitek Dunia 3D', description: 'Merancang peta permainan 3D kustom.', category: 'guru', iconName: 'Map', targetValue: 1 },
    { id: 'ach_host_game', title: 'Pembawa Acara Arena', description: 'Menyelenggarakan sesi permainan multiplayer live.', category: 'guru', iconName: 'Radio', targetValue: 1 },
    { id: 'ach_first_win', title: 'Juara Lintasan', description: 'Menyelesaikan balapan papan hingga garis akhir.', category: 'siswa', iconName: 'Trophy', targetValue: 1 },
    { id: 'ach_streak_3', title: 'Kombo Beruntun 3x', description: 'Menjawab benar 3 soal berturut-turut tanpa salah.', category: 'siswa', iconName: 'Zap', targetValue: 3 },
    { id: 'ach_collector', title: 'Penjelajah Petak Spesial', description: 'Mengaktifkan efek petak bonus dan power-up di arena.', category: 'game', iconName: 'Sparkles', targetValue: 1 },
  ];
  const insertAch = db.prepare(
    `INSERT OR IGNORE INTO achievements (id, title, description, category, icon_name, target_value) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const a of achievementDefs) {
    insertAch.run(a.id, a.title, a.description, a.category, a.iconName, a.targetValue);
  }

  // Seed default curriculum questions & maps only if empty
  const qCount = (db.prepare(`SELECT COUNT(*) as c FROM questions`).get() as { c: number }).c;
  if (qCount === 0) {
    const now = new Date().toISOString();
    const seedQuestions: Array<Omit<Question, 'createdAt' | 'updatedAt'>> = [
      {
        id: 'q_seed_1',
        teacherId: 'system',
        type: 'multiple_choice',
        promptHtml: '<p>Hasil dari <strong>24 × 5</strong> adalah ...</p>',
        options: [
          { id: 'a', label: 'A', text: '100' },
          { id: 'b', label: 'B', text: '110' },
          { id: 'c', label: 'C', text: '120' },
          { id: 'd', label: 'D', text: '125' },
        ],
        correctAnswer: 'c',
        explanationHtml: '<p>20 × 5 = 100 dan 4 × 5 = 20, jadi 100 + 20 = <strong>120</strong>.</p>',
        points: 100,
        durationSec: 30,
        difficulty: 'mudah',
        subject: 'Matematika',
        grade: 4,
        semester: 1,
        topic: 'Perkalian Bilangan Cacah',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Menghitung perkalian dua angka dengan satu angka.',
        tags: ['perkalian', 'bilangan cacah'],
        isFavorite: true,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_2',
        teacherId: 'system',
        type: 'complex_multiple_choice',
        promptHtml: '<p>Pilihlah <strong>dua</strong> contoh sumber energi terbarukan di bawah ini!</p>',
        options: [
          { id: 'a', label: 'A', text: 'Sinar Matahari' },
          { id: 'b', label: 'B', text: 'Batu Bara' },
          { id: 'c', label: 'C', text: 'Angin' },
          { id: 'd', label: 'D', text: 'Minyak Bumi' },
        ],
        correctAnswer: ['a', 'c'],
        explanationHtml: '<p>Sinar matahari dan angin dapat diperbarui secara alami tanpa habis, sedangkan batu bara dan minyak bumi adalah energi fosil.</p>',
        points: 120,
        durationSec: 40,
        difficulty: 'sedang',
        subject: 'IPAS',
        grade: 4,
        semester: 2,
        topic: 'Energi dan Perubahannya',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Mengidentifikasi sumber energi terbarukan.',
        tags: ['energi', 'ipas'],
        isFavorite: true,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_3',
        teacherId: 'system',
        type: 'true_false',
        promptHtml: '<p>Bagian tumbuhan yang berfungsi utama menyerap air dan mineral dari dalam tanah adalah <strong>akar</strong>.</p>',
        options: [
          { id: 'true', label: 'Benar', text: 'Benar' },
          { id: 'false', label: 'Salah', text: 'Salah' },
        ],
        correctAnswer: true,
        explanationHtml: '<p>Akar menyerap air dan zat hara dari tanah lalu menyalurkannya melalui batang ke daun.</p>',
        points: 80,
        durationSec: 25,
        difficulty: 'mudah',
        subject: 'IPAS',
        grade: 4,
        semester: 1,
        topic: 'Bagian Tubuh Tumbuhan',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Menjelaskan fungsi organ tumbuhan.',
        tags: ['tumbuhan', 'akar'],
        isFavorite: false,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_4',
        teacherId: 'system',
        type: 'short_answer',
        promptHtml: '<p>Tuliskan nama lambang negara Republik Indonesia!</p>',
        options: [],
        correctAnswer: 'Garuda Pancasila',
        acceptedVariations: ['Burung Garuda', 'Garuda'],
        explanationHtml: '<p>Lambang negara Indonesia adalah <strong>Garuda Pancasila</strong> dengan semboyan Bhinneka Tunggal Ika.</p>',
        points: 100,
        durationSec: 30,
        difficulty: 'mudah',
        subject: 'Pendidikan Pancasila',
        grade: 3,
        semester: 1,
        topic: 'Simbol Negara',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Mengenal simbol dan lambang negara Indonesia.',
        tags: ['pancasila', 'nkri'],
        isFavorite: false,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_5',
        teacherId: 'system',
        type: 'numeric',
        promptHtml: '<p>Sebuah persegi memiliki panjang sisi <strong>9 cm</strong>. Berapa keliling persegi tersebut (dalam cm)?</p>',
        options: [],
        correctAnswer: 36,
        numericTolerance: 0,
        explanationHtml: '<p>Keliling persegi = 4 × sisi = 4 × 9 = <strong>36 cm</strong>.</p>',
        points: 110,
        durationSec: 35,
        difficulty: 'sedang',
        subject: 'Matematika',
        grade: 4,
        semester: 2,
        topic: 'Bangun Datar',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Menghitung keliling bangun datar persegi.',
        tags: ['geometri', 'keliling'],
        isFavorite: true,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_6',
        teacherId: 'system',
        type: 'matching',
        promptHtml: '<p>Pasangkan sila Pancasila dengan simbolnya yang tepat!</p>',
        options: [],
        correctAnswer: {},
        matchingPairs: [
          { id: 'm1', left: 'Sila ke-1', right: 'Bintang Emas' },
          { id: 'm2', left: 'Sila ke-2', right: 'Rantai Baja' },
          { id: 'm3', left: 'Sila ke-3', right: 'Pohon Beringin' },
        ],
        explanationHtml: '<p>Bintang (Sila 1), Rantai (Sila 2), Pohon Beringin (Sila 3), Kepala Banteng (Sila 4), Padi dan Kapas (Sila 5).</p>',
        points: 130,
        durationSec: 45,
        difficulty: 'sedang',
        subject: 'Pendidikan Pancasila',
        grade: 4,
        semester: 1,
        topic: 'Nilai Pancasila',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Menghubungkan sila Pancasila dengan simbolnya.',
        tags: ['pancasila', 'menjodohkan'],
        isFavorite: false,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_7',
        teacherId: 'system',
        type: 'ordering',
        promptHtml: '<p>Urutkan tahapan daur hidup kupu-kupu dari yang paling awal!</p>',
        options: [],
        correctAnswer: ['Telur', 'Ulat (Larva)', 'Kepompong (Pupa)', 'Kupu-kupu Dewasa'],
        orderingItems: ['Telur', 'Ulat (Larva)', 'Kepompong (Pupa)', 'Kupu-kupu Dewasa'],
        explanationHtml: '<p>Metamorfosis sempurna kupu-kupu dimulai dari Telur → Ulat → Kepompong → Kupu-kupu.</p>',
        points: 120,
        durationSec: 40,
        difficulty: 'mudah',
        subject: 'IPAS',
        grade: 3,
        semester: 2,
        topic: 'Metamorfosis Hewan',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Mengurutkan fase metamorfosis sempurna.',
        tags: ['metamorfosis', 'mengurutkan'],
        isFavorite: true,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_8',
        teacherId: 'system',
        type: 'reading_passage',
        passageHtml:
          '<p><strong>Hutan Bakau di Pesisir</strong></p><p>Hutan bakau tumbuh di daerah pantai yang berlumpur. Akar bakau yang kuat mampu menahan ombak laut agar tidak mengikis daratan pantai (abrasi). Selain itu, sela-sela akar bakau menjadi tempat berlindung ikan-ikan kecil dan kepiting.</p>',
        promptHtml: '<p>Berdasarkan bacaan di atas, apa manfaat utama akar bakau bagi daratan pantai?</p>',
        options: [
          { id: 'a', label: 'A', text: 'Mengubah air laut menjadi tawar' },
          { id: 'b', label: 'B', text: 'Mencegah abrasi atau pengikisan pantai oleh ombak' },
          { id: 'c', label: 'C', text: 'Mempercepat badai di laut lepas' },
          { id: 'd', label: 'D', text: 'Menghasilkan garam dapur secara langsung' },
        ],
        correctAnswer: 'b',
        explanationHtml: '<p>Pada kalimat kedua dijelaskan bahwa akar bakau menahan ombak agar tidak mengikis pantai (abrasi).</p>',
        points: 110,
        durationSec: 45,
        difficulty: 'sedang',
        subject: 'Bahasa Indonesia',
        grade: 5,
        semester: 1,
        topic: 'Ide Pokok Bacaan',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Menemukan informasi tersurat dalam teks bacaan.',
        tags: ['literasi', 'bacaan'],
        isFavorite: false,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_9',
        teacherId: 'system',
        type: 'media_question',
        mediaUrl: '/src/assets/images/map_thumb_space_1796116657555.jpg',
        mediaType: 'image',
        promptHtml: '<p>Perhatikan ilustrasi tata surya pada gambar. Planet yang memiliki cincin paling jelas terlihat dalam tata surya adalah ...</p>',
        options: [
          { id: 'a', label: 'A', text: 'Mars' },
          { id: 'b', label: 'B', text: 'Saturnus' },
          { id: 'c', label: 'C', text: 'Merkurius' },
          { id: 'd', label: 'D', text: 'Venus' },
        ],
        correctAnswer: 'b',
        explanationHtml: '<p>Saturnus terkenal sebagai planet bercincin es dan debu yang paling terang dan luas.</p>',
        points: 100,
        durationSec: 30,
        difficulty: 'mudah',
        subject: 'IPAS',
        grade: 6,
        semester: 1,
        topic: 'Tata Surya',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Mengidentifikasi ciri-ciri planet tata surya.',
        tags: ['planet', 'tata surya'],
        isFavorite: false,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_10',
        teacherId: 'system',
        type: 'open_ended',
        promptHtml: '<p>Jelaskan dengan kalimatmu sendiri <strong>dua cara</strong> menghemat air bersih di rumah!</p>',
        options: [],
        correctAnswer: 'Menutup keran saat menyabuni tangan dan menampung air hujan untuk menyiram tanaman.',
        explanationHtml: '<p>Guru menilai ketepatan alasan dan kejelasan contoh tindakan hemat air siswa.</p>',
        points: 150,
        durationSec: 60,
        difficulty: 'sedang',
        subject: 'Pendidikan Lingkungan',
        grade: 4,
        semester: 2,
        topic: 'Konservasi Air',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Menuliskan gagasan perilaku hemat air.',
        tags: ['uraian', 'lingkungan'],
        isFavorite: false,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_11',
        teacherId: 'system',
        type: 'multiple_choice',
        promptHtml: '<p>What is the English word for <strong>"Perpustakaan"</strong>?</p>',
        options: [
          { id: 'a', label: 'A', text: 'Canteen' },
          { id: 'b', label: 'B', text: 'Library' },
          { id: 'c', label: 'C', text: 'Laboratory' },
          { id: 'd', label: 'D', text: 'Classroom' },
        ],
        correctAnswer: 'b',
        explanationHtml: '<p>Library berarti perpustakaan, tempat membaca dan meminjam buku.</p>',
        points: 90,
        durationSec: 25,
        difficulty: 'mudah',
        subject: 'Bahasa Inggris',
        grade: 4,
        semester: 1,
        topic: 'School Places',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Mengenal kosakata ruangan di sekolah.',
        tags: ['english', 'vocabulary'],
        isFavorite: false,
        status: 'verified',
        source: 'template',
      },
      {
        id: 'q_seed_12',
        teacherId: 'system',
        type: 'multiple_choice',
        promptHtml: '<p>Pecahan <sup>3</sup>/<sub>4</sub> senilai dengan pecahan desimal ...</p>',
        options: [
          { id: 'a', label: 'A', text: '0,25' },
          { id: 'b', label: 'B', text: '0,50' },
          { id: 'c', label: 'C', text: '0,75' },
          { id: 'd', label: 'D', text: '0,80' },
        ],
        correctAnswer: 'c',
        explanationHtml: '<p>3 ÷ 4 = 0,75 (atau 75/100).</p>',
        points: 100,
        durationSec: 30,
        difficulty: 'sedang',
        subject: 'Matematika',
        grade: 5,
        semester: 1,
        topic: 'Pecahan dan Desimal',
        curriculum: 'Kurikulum Merdeka',
        learningObjective: 'Mengubah pecahan biasa menjadi desimal.',
        tags: ['pecahan', 'desimal'],
        isFavorite: false,
        status: 'verified',
        source: 'template',
      },
    ];

    const insertQ = db.prepare(`
      INSERT INTO questions (
        id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
        options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
        matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
        difficulty, subject, grade, semester, topic, subtopic, curriculum,
        learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const q of seedQuestions) {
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

    const seedMaps: GameMap[] = [
      {
        id: 'map_fantasy_1',
        teacherId: 'system',
        name: 'Pulau Kerajaan Pengetahuan',
        theme: 'fantasy',
        tileCount: 24,
        trackShape: 'curved',
        primaryColor: '#2563EB',
        accentColor: '#7C3AED',
        decorDensity: 'normal',
        specialTiles: [
          { tileIndex: 3, type: 'bonus', label: 'Koin Bintang', value: 50 },
          { tileIndex: 6, type: 'forward', label: 'Angin Kencang', value: 2 },
          { tileIndex: 9, type: 'gift', label: 'Peti Harta', value: 75 },
          { tileIndex: 12, type: 'challenge', label: 'Tantangan Ksatria', value: 25 },
          { tileIndex: 15, type: 'second_chance', label: 'Perisai Cahaya', value: 1 },
          { tileIndex: 18, type: 'back', label: 'Jembatan Licin', value: 2 },
          { tileIndex: 21, type: 'forward', label: 'Pelangi Cepat', value: 2 },
        ],
        createdAt: now,
      },
      {
        id: 'map_forest_1',
        teacherId: 'system',
        name: 'Jejak Rimba Nusantara',
        theme: 'forest',
        tileCount: 28,
        trackShape: 'island_loop',
        primaryColor: '#15803D',
        accentColor: '#D97706',
        decorDensity: 'lush',
        specialTiles: [
          { tileIndex: 4, type: 'bonus', value: 50 },
          { tileIndex: 8, type: 'forward', value: 2 },
          { tileIndex: 13, type: 'back', value: 2 },
          { tileIndex: 19, type: 'gift', value: 80 },
          { tileIndex: 24, type: 'second_chance', value: 1 },
        ],
        createdAt: now,
      },
      {
        id: 'map_space_1',
        teacherId: 'system',
        name: 'Ekspedisi Orbit Galaksi',
        theme: 'space',
        tileCount: 30,
        trackShape: 'spiral',
        primaryColor: '#0284C7',
        accentColor: '#F59E0B',
        decorDensity: 'normal',
        specialTiles: [
          { tileIndex: 5, type: 'forward', label: 'Dorongan Roket', value: 3 },
          { tileIndex: 10, type: 'bonus', value: 60 },
          { tileIndex: 16, type: 'challenge', value: 40 },
          { tileIndex: 22, type: 'back', label: 'Lubang Gravitasi', value: 2 },
          { tileIndex: 26, type: 'gift', value: 100 },
        ],
        createdAt: now,
      },
      {
        id: 'map_ocean_1',
        teacherId: 'system',
        name: 'Terumbu Karang Ceria',
        theme: 'ocean',
        tileCount: 24,
        trackShape: 'zigzag',
        primaryColor: '#0891B2',
        accentColor: '#F97316',
        decorDensity: 'normal',
        specialTiles: [
          { tileIndex: 3, type: 'bonus', value: 50 },
          { tileIndex: 7, type: 'extra_question', value: 30 },
          { tileIndex: 11, type: 'forward', value: 2 },
          { tileIndex: 16, type: 'rest', value: 0 },
          { tileIndex: 20, type: 'gift', value: 75 },
        ],
        createdAt: now,
      },
    ];

    const insertMap = db.prepare(`
      INSERT INTO game_maps (
        id, teacher_id, name, theme, tile_count, track_shape, primary_color, accent_color, decor_density, special_tiles_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const m of seedMaps) {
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
        m.createdAt,
      );
    }

    const seedQuizzes: Array<Omit<Quiz, 'createdAt' | 'updatedAt'>> = [
      {
        id: 'quiz_seed_1',
        teacherId: 'system',
        title: 'Petualangan Cerdas Kelas 4 SD (Campuran)',
        description: 'Kuis seru gabungan Matematika, IPAS, Pancasila, dan Literasi dengan beragam tipe soal.',
        grade: 4,
        subject: 'IPAS',
        semester: 1,
        topic: 'Tematik Terpadu SD',
        difficulty: 'sedang',
        coverImage: '/src/assets/images/map_thumb_fantasy_1796116656748.jpg',
        defaultMode: 'first_to_finish',
        durationMinutes: 15,
        shuffleQuestions: false,
        shuffleOptions: false,
        status: 'published',
        questionIds: ['q_seed_1', 'q_seed_2', 'q_seed_3', 'q_seed_4', 'q_seed_5', 'q_seed_6', 'q_seed_7', 'q_seed_8'],
      },
      {
        id: 'quiz_seed_2',
        teacherId: 'system',
        title: 'Tantangan Sains & Tata Surya',
        description: 'Uji wawasan antariksa, energi terbarukan, dan daur hidup makhluk hidup.',
        grade: 5,
        subject: 'IPAS',
        semester: 2,
        topic: 'Alam Semesta & Energi',
        difficulty: 'sedang',
        coverImage: '/src/assets/images/map_thumb_space_1796116657555.jpg',
        defaultMode: 'highest_score',
        durationMinutes: 12,
        shuffleQuestions: true,
        shuffleOptions: true,
        status: 'published',
        questionIds: ['q_seed_9', 'q_seed_2', 'q_seed_3', 'q_seed_7', 'q_seed_10'],
      },
      {
        id: 'quiz_seed_3',
        teacherId: 'system',
        title: 'Juara Numerasi & Bahasa',
        description: 'Latihan berhitung cepat, pecahan, bangun datar, dan kosakata Bahasa Inggris.',
        grade: 4,
        subject: 'Matematika',
        semester: 1,
        topic: 'Numerasi Dasar',
        difficulty: 'mudah',
        coverImage: '/src/assets/images/map_thumb_forest_1796116657903.jpg',
        defaultMode: 'party',
        durationMinutes: 10,
        shuffleQuestions: false,
        shuffleOptions: false,
        status: 'published',
        questionIds: ['q_seed_1', 'q_seed_5', 'q_seed_12', 'q_seed_11', 'q_seed_8'],
      },
    ];

    const insertQuiz = db.prepare(`
      INSERT INTO quizzes (
        id, teacher_id, title, description, grade, subject, semester, topic, difficulty,
        cover_image, default_mode, duration_minutes, shuffle_questions, shuffle_options,
        status, question_ids_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const qz of seedQuizzes) {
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

    // Seed sample classrooms & students so teacher dashboards are immediately populated and useful
    db.prepare(
      `INSERT INTO classrooms (id, teacher_id, name, grade, academic_year, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('cls_4a', 'system', 'Kelas 4A — SD Nusantara', 4, '2026/2027', 'Rombongan belajar reguler pagi', now);
    db.prepare(
      `INSERT INTO classrooms (id, teacher_id, name, grade, academic_year, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('cls_5b', 'system', 'Kelas 5B — SD Nusantara', 5, '2026/2027', 'Kelas unggulan sains dan literasi', now);

    const sampleStudents = [
      ['std_1', 'cls_4a', 'Raka Pratama', '20260401', 4, 'av_harimau', 420, 3],
      ['std_2', 'cls_4a', 'Alya Putri', '20260402', 4, 'av_peri', 510, 4],
      ['std_3', 'cls_4a', 'Dimas Aditya', '20260403', 4, 'av_robo_cobalt', 360, 3],
      ['std_4', 'cls_5b', 'Nadia Kusuma', '20260501', 5, 'av_astro', 640, 5],
      ['std_5', 'cls_5b', 'Fajar Ramadhan', '20260502', 5, 'av_astronot', 480, 4],
    ];
    const insertStd = db.prepare(
      `INSERT INTO classroom_students (id, classroom_id, name, nis, grade, avatar_id, total_points, games_played, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const s of sampleStudents) {
      insertStd.run(s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], now);
    }
  }

  // Always idempotently ensure the 3 realistic 3D reference maps exist even on existing DBs
  const nowEnsure = new Date().toISOString();
  const realisticPresetMaps: Array<Omit<GameMap, 'teacherId' | 'createdAt'>> = [
    {
      id: 'map_canyon_1',
      name: 'Ngarai Benteng & Air Terjun',
      theme: 'canyon_citadel',
      tileCount: 28,
      trackShape: 'curved',
      primaryColor: '#B45309',
      accentColor: '#2563EB',
      decorDensity: 'lush',
      specialTiles: [
        { tileIndex: 4, type: 'bonus', label: 'Koin Lembah', value: 60 },
        { tileIndex: 9, type: 'forward', label: 'Jembatan Sungai', value: 2 },
        { tileIndex: 14, type: 'gift', label: 'Harta Benteng', value: 80 },
        { tileIndex: 19, type: 'challenge', label: 'Tebing Tinggi', value: 30 },
        { tileIndex: 24, type: 'second_chance', label: 'Perisai Ngarai', value: 1 },
      ],
    },
    {
      id: 'map_glade_1',
      name: 'Pondok Rimba Senja',
      theme: 'enchanted_glade',
      tileCount: 24,
      trackShape: 'island_loop',
      primaryColor: '#15803D',
      accentColor: '#F59E0B',
      decorDensity: 'lush',
      specialTiles: [
        { tileIndex: 3, type: 'bonus', label: 'Lentera Hutan', value: 50 },
        { tileIndex: 7, type: 'forward', label: 'Jalan Setapak', value: 2 },
        { tileIndex: 12, type: 'gift', label: 'Bekal Pondok', value: 70 },
        { tileIndex: 17, type: 'back', label: 'Akar Licin', value: 2 },
        { tileIndex: 21, type: 'extra_question', label: 'Teka-teki Jamur', value: 40 },
      ],
    },
    {
      id: 'map_lantern_1',
      name: 'Desa Lentera Pegunungan',
      theme: 'lantern_village',
      tileCount: 26,
      trackShape: 'zigzag',
      primaryColor: '#B91C1C',
      accentColor: '#F59E0B',
      decorDensity: 'lush',
      specialTiles: [
        { tileIndex: 4, type: 'bonus', label: 'Lentera Festival', value: 55 },
        { tileIndex: 8, type: 'forward', label: 'Gerbang Kayu', value: 2 },
        { tileIndex: 13, type: 'gift', label: 'Hadiah Desa', value: 75 },
        { tileIndex: 18, type: 'challenge', label: 'Gerbang Gunung', value: 35 },
        { tileIndex: 22, type: 'second_chance', label: 'Lentera Pelindung', value: 1 },
      ],
    },
    {
      id: 'map_tropical_1',
      name: 'Pulau Tropis & Pantai Cerah',
      theme: 'tropical',
      tileCount: 24,
      trackShape: 'curved',
      primaryColor: '#EA580C',
      accentColor: '#0284C7',
      decorDensity: 'lush',
      specialTiles: [
        { tileIndex: 3, type: 'bonus', label: 'Kelapa Emas', value: 50 },
        { tileIndex: 7, type: 'forward', label: 'Ombak Cepat', value: 2 },
        { tileIndex: 12, type: 'gift', label: 'Peti Pantai', value: 80 },
        { tileIndex: 17, type: 'challenge', label: 'Tebing Karang', value: 30 },
        { tileIndex: 21, type: 'second_chance', label: 'Perisai Samudra', value: 1 },
      ],
    },
  ];
  const insertPresetMap = db.prepare(`
    INSERT OR IGNORE INTO game_maps (
      id, teacher_id, name, theme, tile_count, track_shape, primary_color, accent_color, decor_density, special_tiles_json, created_at
    ) VALUES (?, 'system', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const pm of realisticPresetMaps) {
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
      nowEnsure,
    );
  }

  // Idempotently ensure all seeded system maps carry realistic environment references & metadata without overwriting user edits
  const systemMaps = db
    .prepare(`SELECT id, theme, description, environment_image_url FROM game_maps WHERE teacher_id = 'system'`)
    .all() as Array<{ id: string; theme: string; description: string; environment_image_url: string }>;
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

  // Ensure Bahasa Indonesia Kelas 5-6 question pack (ide pokok, sinonim, antonim, idiom, peribahasa, majas, akronim, singkatan, kalimat efektif, unsur intrinsik, kalimat majemuk)
  const indoPack: Array<{
    id: string;
    prompt: string;
    passage?: string;
    opts: Array<{ id: string; label: string; text: string }>;
    ans: string;
    expl: string;
    grade: number;
    topic: string;
    diff: 'mudah' | 'sedang' | 'sulit';
  }> = [
    { id: 'q_indo_1', prompt: '<p>Apa <strong>ide pokok</strong> dari paragraf di atas?</p>', passage: '<p><strong>Menanam pohon di sekitar sekolah</strong> sangat bermanfaat. Pohon membuat udara menjadi sejuk, mengurangi debu, serta menjadi tempat berteduh siswa saat jam istirahat.</p>', opts: [{ id: 'a', label: 'A', text: 'Jam istirahat di sekolah' }, { id: 'b', label: 'B', text: 'Manfaat menanam pohon di sekitar sekolah' }, { id: 'c', label: 'C', text: 'Cara menyiram tanaman' }, { id: 'd', label: 'D', text: 'Jenis debu di halaman' }], ans: 'b', expl: '<p>Kalimat utama membahas manfaat menanam pohon di sekitar sekolah.</p>', grade: 5, topic: 'Ide Pokok', diff: 'mudah' },
    { id: 'q_indo_2', prompt: '<p>Sinonim dari kata <strong>rajin</strong> adalah ...</p>', opts: [{ id: 'a', label: 'A', text: 'Malas' }, { id: 'b', label: 'B', text: 'Giat' }, { id: 'c', label: 'C', text: 'Lambat' }, { id: 'd', label: 'D', text: 'Lelah' }], ans: 'b', expl: '<p>Sinonim adalah persamaan makna; sinonim rajin adalah giat.</p>', grade: 5, topic: 'Sinonim', diff: 'mudah' },
    { id: 'q_indo_3', prompt: '<p>Antonim dari kata <strong>optimis</strong> adalah ...</p>', opts: [{ id: 'a', label: 'A', text: 'Yakin' }, { id: 'b', label: 'B', text: 'Pesimis' }, { id: 'c', label: 'C', text: 'Berani' }, { id: 'd', label: 'D', text: 'Semangat' }], ans: 'b', expl: '<p>Antonim adalah lawan kata; lawan kata optimis adalah pesimis.</p>', grade: 6, topic: 'Antonim', diff: 'mudah' },
    { id: 'q_indo_4', prompt: '<p>Arti idiom <strong>banting tulang</strong> pada kalimat "Ayah bekerja banting tulang demi keluarga" adalah ...</p>', opts: [{ id: 'a', label: 'A', text: 'Berolahraga keras' }, { id: 'b', label: 'B', text: 'Bekerja sangat keras' }, { id: 'c', label: 'C', text: 'Beristirahat sejenak' }, { id: 'd', label: 'D', text: 'Bermain bersama' }], ans: 'b', expl: '<p>Idiom banting tulang bermakna bekerja keras tanpa mengenal lelah.</p>', grade: 5, topic: 'Idiom', diff: 'mudah' },
    { id: 'q_indo_5', prompt: '<p>Peribahasa <strong>"Air beriak tanda tak dalam"</strong> bermakna ...</p>', opts: [{ id: 'a', label: 'A', text: 'Orang berilmu selalu tenang' }, { id: 'b', label: 'B', text: 'Orang yang banyak bicara biasanya kurang ilmunya' }, { id: 'c', label: 'C', text: 'Sungai yang dangkal berbahaya' }, { id: 'd', label: 'D', text: 'Air jernih menyehatkan' }], ans: 'b', expl: '<p>Peribahasa ini menasihati agar tidak sombong atau banyak bicara tanpa isi.</p>', grade: 6, topic: 'Peribahasa', diff: 'sedang' },
    { id: 'q_indo_6', prompt: '<p>Kalimat "<strong>Daun kelapa melambai-lambai</strong> di tepi pantai" menggunakan majas ...</p>', opts: [{ id: 'a', label: 'A', text: 'Hiperbola' }, { id: 'b', label: 'B', text: 'Personifikasi' }, { id: 'c', label: 'C', text: 'Metafora' }, { id: 'd', label: 'D', text: 'Simile' }], ans: 'b', expl: '<p>Personifikasi mengumpamakan benda mati seolah melakukan aktivitas manusia (melambai).</p>', grade: 6, topic: 'Majas', diff: 'sedang' },
    { id: 'q_indo_7', prompt: '<p>Kata <strong>Puskesmas</strong> merupakan contoh akronim dari ...</p>', opts: [{ id: 'a', label: 'A', text: 'Pusat Kesehatan Masyarakat' }, { id: 'b', label: 'B', text: 'Pusat Kegiatan Siswa' }, { id: 'c', label: 'C', text: 'Pustaka Keselamatan Umum' }, { id: 'd', label: 'D', text: 'Pusat Kebersihan Masjid' }], ans: 'a', expl: '<p>Puskesmas adalah akronim dari Pusat Kesehatan Masyarakat.</p>', grade: 5, topic: 'Akronim', diff: 'mudah' },
    { id: 'q_indo_8', prompt: '<p>Penulisan <strong>singkatan</strong> gelar sarjana pendidikan yang benar sesuai EYD adalah ...</p>', opts: [{ id: 'a', label: 'A', text: 'S,Pd.' }, { id: 'b', label: 'B', text: 'S.Pd.' }, { id: 'c', label: 'C', text: 'SPd' }, { id: 'd', label: 'D', text: 'S-Pd' }], ans: 'b', expl: '<p>Singkatan gelar akademik menggunakan tanda titik di antara hurufnya: S.Pd.</p>', grade: 6, topic: 'Singkatan', diff: 'sedang' },
    { id: 'q_indo_9', prompt: '<p>Manakah di bawah ini yang merupakan <strong>kalimat efektif</strong>?</p>', opts: [{ id: 'a', label: 'A', text: 'Para semua siswa-siswa berkumpul di lapangan.' }, { id: 'b', label: 'B', text: 'Semua siswa berkumpul di lapangan.' }, { id: 'c', label: 'C', text: 'Demi untuk kesehatan, kita harus olahraga.' }, { id: 'd', label: 'D', text: 'Dia sangat pandai sekali.' }], ans: 'b', expl: '<p>Kalimat efektif tidak mengulang kata jamak atau bermakna ganda seperti "para semua siswa-siswa".</p>', grade: 6, topic: 'Kalimat Efektif', diff: 'sedang' },
    { id: 'q_indo_10', prompt: '<p>Tempat, waktu, dan suasana terjadinya peristiwa dalam cerita disebut unsur intrinsik ...</p>', opts: [{ id: 'a', label: 'A', text: 'Alur' }, { id: 'b', label: 'B', text: 'Latar' }, { id: 'c', label: 'C', text: 'Amanat' }, { id: 'd', label: 'D', text: 'Sudut pandang' }], ans: 'b', expl: '<p>Latar (setting) menggambarkan tempat, waktu, dan suasana dalam cerita.</p>', grade: 5, topic: 'Unsur Intrinsik', diff: 'mudah' },
    { id: 'q_indo_11', prompt: '<p>Kalimat "Adik membaca buku <strong>sedangkan</strong> kakak menulis puisi" termasuk kalimat majemuk ...</p>', opts: [{ id: 'a', label: 'A', text: 'Setara berlawanan' }, { id: 'b', label: 'B', text: 'Setara sejalan' }, { id: 'c', label: 'C', text: 'Bertingkat sebab akibat' }, { id: 'd', label: 'D', text: 'Bertingkat tujuan' }], ans: 'a', expl: '<p>Konjungsi "sedangkan" menandai kalimat majemuk setara berlawanan.</p>', grade: 6, topic: 'Kalimat Majemuk', diff: 'sedang' },
    { id: 'q_indo_12', prompt: '<p>Pesan moral yang ingin disampaikan penulis kepada pembaca dalam sebuah cerita disebut ...</p>', opts: [{ id: 'a', label: 'A', text: 'Tema' }, { id: 'b', label: 'B', text: 'Tokoh' }, { id: 'c', label: 'C', text: 'Amanat' }, { id: 'd', label: 'D', text: 'Watak' }], ans: 'c', expl: '<p>Amanat adalah pesan kebaikan atau hikmah dari suatu cerita.</p>', grade: 5, topic: 'Unsur Intrinsik', diff: 'mudah' },
  ];
  const insertIndoQ = db.prepare(`
    INSERT OR IGNORE INTO questions (
      id, teacher_id, type, prompt_html, passage_html, media_url, media_type,
      options_json, correct_answer_json, accepted_variations_json, numeric_tolerance,
      matching_pairs_json, ordering_items_json, explanation_html, points, duration_sec,
      difficulty, subject, grade, semester, topic, subtopic, curriculum,
      learning_objective, tags_json, is_favorite, status, source, created_at, updated_at
    ) VALUES (?, 'system', ?, ?, ?, '', 'none', ?, ?, '[]', 0, '[]', '[]', ?, 100, 30, ?, 'Bahasa Indonesia', ?, 1, ?, '', 'Kurikulum Merdeka', '', '["bahasa indonesia","kelas 5-6"]', 1, 'verified', 'template', ?, ?)
  `);
  for (const iq of indoPack) {
    insertIndoQ.run(
      iq.id,
      iq.passage ? 'reading_passage' : 'multiple_choice',
      iq.prompt,
      iq.passage ?? '',
      JSON.stringify(iq.opts),
      JSON.stringify(iq.ans),
      iq.expl,
      iq.diff,
      iq.grade,
      iq.topic,
      nowEnsure,
      nowEnsure,
    );
  }
  db.prepare(`
    INSERT OR IGNORE INTO quizzes (
      id, teacher_id, title, description, grade, subject, semester, topic, difficulty,
      cover_image, default_mode, duration_minutes, shuffle_questions, shuffle_options,
      status, question_ids_json, created_at, updated_at
    ) VALUES ('quiz_indo_56', 'system', 'Master Bahasa Indonesia Kelas 5–6 SD', 'Latihan Ide Pokok, Sinonim, Antonim, Idiom, Peribahasa, Majas, Akronim, dan Kalimat Efektif.', 5, 'Bahasa Indonesia', 1, 'Literasi Kelas 5-6', 'sedang', '', 'first_to_finish', 15, 0, 0, 'published', ?, ?, ?)
  `).run(JSON.stringify(indoPack.map((q) => q.id)), nowEnsure, nowEnsure);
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
