import React, { useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  ClipboardList,
  Download,
  FileUp,
  Gamepad2,
  Home,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Moon,
  Plus,
  PlusCircle,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { AVATAR_CATALOG } from '../shared/avatars';
import type {
  AchievementDef,
  Classroom,
  GameMap,
  GameMode,
  GameRoomState,
  PacingMode,
  Question,
  QuestionStatus,
  Quiz,
  RoomSettings,
  StudentRecord,
  Subject,
  UserProfile,
} from '../shared/types';
import { apiFetch, sanitizeHtml } from '../utils/api';
import { AiGeneratorView } from './AiGeneratorView';
import { AvatarGraphic } from './AvatarGraphic';
import { MapBuilderView } from './MapBuilderView';
import { QuestionBankView } from './QuestionBankView';
import { QuestionEditorView } from './QuestionEditorView';
import { QuizBuilderView } from './QuizBuilderView';
import { SmartImporterView } from './SmartImporterView';

export type TeacherMenuKey =
  | 'dashboard'
  | 'classrooms'
  | 'students'
  | 'question_bank'
  | 'create_question'
  | 'ai_generator'
  | 'importer'
  | 'quiz_builder'
  | 'map_builder'
  | 'games'
  | 'analytics'
  | 'achievements'
  | 'profile'
  | 'settings';

interface TeacherWorkspaceProps {
  user: UserProfile;
  darkMode: boolean;
  prefer3d: boolean;
  soundEnabled: boolean;
  onToggleDarkMode: (val: boolean) => void;
  onTogglePrefer3d: (val: boolean) => void;
  onToggleSound: (val: boolean) => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
  onBackHome: () => void;
  onOpenRoomAsHost: (code: string) => void;
  onStartWhiteboard: (quizId?: string, mapId?: string) => void;
}

const MENU_ITEMS: Array<{ key: TeacherMenuKey; label: string; icon: React.ReactNode }> = [
  { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { key: 'classrooms', label: 'Kelas Saya', icon: <BookOpen className="w-4 h-4" /> },
  { key: 'students', label: 'Siswa', icon: <Users className="w-4 h-4" /> },
  { key: 'question_bank', label: 'Bank Soal', icon: <ClipboardList className="w-4 h-4" /> },
  { key: 'create_question', label: 'Buat Soal', icon: <PlusCircle className="w-4 h-4" /> },
  { key: 'ai_generator', label: 'AI Question Generator', icon: <Sparkles className="w-4 h-4" /> },
  { key: 'importer', label: 'Impor Soal', icon: <FileUp className="w-4 h-4" /> },
  { key: 'quiz_builder', label: 'Quiz Builder', icon: <Plus className="w-4 h-4" /> },
  { key: 'map_builder', label: 'Game Map Builder', icon: <MapIcon className="w-4 h-4" /> },
  { key: 'games', label: 'Permainan', icon: <Gamepad2 className="w-4 h-4" /> },
  { key: 'analytics', label: 'Laporan dan Analitik', icon: <BarChart3 className="w-4 h-4" /> },
  { key: 'achievements', label: 'Pencapaian', icon: <Award className="w-4 h-4" /> },
  { key: 'profile', label: 'Profil', icon: <User className="w-4 h-4" /> },
  { key: 'settings', label: 'Pengaturan', icon: <Settings className="w-4 h-4" /> },
];

export const TeacherWorkspace: React.FC<TeacherWorkspaceProps> = ({
  user,
  darkMode,
  prefer3d,
  soundEnabled,
  onToggleDarkMode,
  onTogglePrefer3d,
  onToggleSound,
  onUserUpdated,
  onLogout,
  onBackHome,
  onOpenRoomAsHost,
  onStartWhiteboard,
}) => {
  const [activeMenu, setActiveMenu] = useState<TeacherMenuKey>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [healthInfo, setHealthInfo] = useState<{
    ok: boolean;
    runtime?: string;
    database: { engine: string; connected: boolean; questionsCount?: number; mapsCount?: number };
    ai?: { geminiConfigured: boolean; ocrMode: string };
  } | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [maps, setMaps] = useState<GameMap[]>([]);
  const [rooms, setRooms] = useState<GameRoomState[]>([]);
  const [achievements, setAchievements] = useState<AchievementDef[]>([]);
  const [analytics, setAnalytics] = useState<{
    rooms: GameRoomState[];
    recentAttempts: Array<Record<string, unknown>>;
    questionStats: Array<Record<string, unknown>>;
    openPending: Array<Record<string, unknown>>;
  }>({ rooms: [], recentAttempts: [], questionStats: [], openPending: [] });

  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);

  // Classroom & Student form states
  const [newClassName, setNewClassName] = useState('');
  const [newClassGrade, setNewClassGrade] = useState(4);
  const [newClassYear, setNewClassYear] = useState('2026/2027');
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentClassId, setNewStudentClassId] = useState('');
  const [newStudentNis, setNewStudentNis] = useState('');
  const [newSubjectName, setNewSubjectName] = useState('');

  // Room launcher config
  const [launchQuizId, setLaunchQuizId] = useState('');
  const [launchMapId, setLaunchMapId] = useState('');
  const [launchMode, setLaunchMode] = useState<GameMode>('first_to_finish');
  const [launchPacing, setLaunchPacing] = useState<PacingMode>('self_paced');
  const [stepsOnCorrect, setStepsOnCorrect] = useState(2);
  const [penaltyOnWrong, setPenaltyOnWrong] = useState(1);
  const [speedBonus, setSpeedBonus] = useState(true);
  const [specialTiles, setSpecialTiles] = useState(true);
  const [powerUps, setPowerUps] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState('');

  // Profile form
  const [profName, setProfName] = useState(user.name);
  const [profSchool, setProfSchool] = useState(user.schoolName ?? '');
  const [profBio, setProfBio] = useState(user.bio ?? '');
  const [profSaved, setProfSaved] = useState('');

  const loadAllData = async () => {
    try {
      const [
        statusRes,
        subjRes,
        clsRes,
        stdRes,
        qRes,
        qzRes,
        mapRes,
        rmRes,
        achRes,
        anaRes,
        healthRes,
      ] = await Promise.all([
        apiFetch<{ geminiConfigured: boolean }>('/api/status'),
        apiFetch<Subject[]>('/api/subjects'),
        apiFetch<Classroom[]>('/api/classrooms'),
        apiFetch<StudentRecord[]>('/api/students'),
        apiFetch<Question[]>('/api/questions'),
        apiFetch<Quiz[]>('/api/quizzes'),
        apiFetch<GameMap[]>('/api/maps'),
        apiFetch<GameRoomState[]>('/api/rooms'),
        apiFetch<AchievementDef[]>('/api/achievements'),
        apiFetch<{
          rooms: GameRoomState[];
          recentAttempts: Array<Record<string, unknown>>;
          questionStats: Array<Record<string, unknown>>;
          openPending: Array<Record<string, unknown>>;
        }>('/api/analytics'),
        apiFetch<{
          ok: boolean;
          runtime?: string;
          database: { engine: string; connected: boolean; questionsCount?: number; mapsCount?: number };
          ai?: { geminiConfigured: boolean; ocrMode: string };
        }>('/api/health').catch(() => null),
      ]);
      setGeminiConfigured(statusRes.geminiConfigured);
      setSubjects(subjRes);
      setClassrooms(clsRes);
      if (clsRes[0] && !newStudentClassId) setNewStudentClassId(clsRes[0].id);
      setStudents(stdRes);
      setQuestions(qRes);
      setQuizzes(qzRes);
      if (qzRes[0] && !launchQuizId) setLaunchQuizId(qzRes[0].id);
      setMaps(mapRes);
      if (mapRes[0] && !launchMapId) setLaunchMapId(mapRes[0].id);
      setRooms(rmRes);
      setAchievements(achRes);
      setAnalytics(anaRes);
      if (healthRes) setHealthInfo(healthRes);
    } catch {
      // ignore transient
    }
  };

  useEffect(() => {
    void loadAllData();
  }, []);

  const handleSaveQuestion = async (payload: Partial<Question>, existingId?: string) => {
    if (existingId) {
      const updated = await apiFetch<Question>(`/api/questions/${existingId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setQuestions((prev) => prev.map((q) => (q.id === existingId ? updated : q)));
    } else {
      const created = await apiFetch<Question>('/api/questions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setQuestions((prev) => [created, ...prev]);
    }
    setEditingQuestion(null);
    setActiveMenu('question_bank');
  };

  const handleCreateClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    const created = await apiFetch<Classroom>('/api/classrooms', {
      method: 'POST',
      body: JSON.stringify({
        name: newClassName,
        grade: newClassGrade,
        academicYear: newClassYear,
      }),
    });
    setClassrooms((prev) => [...prev, created]);
    setNewClassName('');
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStudentName.trim() || !newStudentClassId) return;
    const created = await apiFetch<StudentRecord>('/api/students', {
      method: 'POST',
      body: JSON.stringify({
        classroomId: newStudentClassId,
        name: newStudentName,
        nis: newStudentNis,
        grade: classrooms.find((c) => c.id === newStudentClassId)?.grade ?? 4,
        avatarId:
          AVATAR_CATALOG[Math.floor(Math.random() * AVATAR_CATALOG.length)].id,
      }),
    });
    setStudents((prev) => [...prev, created]);
    setNewStudentName('');
    setNewStudentNis('');
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!launchQuizId || !launchMapId) {
      setLaunchError('Pilih kuis dan peta 3D terlebih dahulu.');
      return;
    }
    setLaunching(true);
    setLaunchError('');
    try {
      const settings: RoomSettings = {
        mode: launchMode,
        pacing: launchPacing,
        stepsOnCorrect,
        penaltyOnWrong,
        speedBonusEnabled: speedBonus,
        specialTilesEnabled: specialTiles,
        powerUpsEnabled: powerUps,
        maxPlayers: 40,
        maxAttempts: 1,
        shuffleQuestions: launchMode === 'assessment',
        shuffleOptions: launchMode === 'assessment',
        hideAnswerKeys: launchMode === 'assessment',
        defaultTimeLimitSec: 30,
      };
      const res = await apiFetch<{ room: GameRoomState }>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          quizId: launchQuizId,
          mapId: launchMapId,
          settings,
        }),
      });
      setRooms((prev) => [res.room, ...prev]);
      onOpenRoomAsHost(res.room.code);
    } catch (err) {
      setLaunchError((err as Error).message);
    } finally {
      setLaunching(false);
    }
  };

  const exportAnalyticsCsv = () => {
    const header = ['Waktu', 'Room', 'Siswa', 'Tipe Soal', 'Benar', 'Poin', 'Durasi (dtk)'];
    const rows = analytics.recentAttempts.map((a) => [
      String(a.created_at),
      String(a.room_code),
      String(a.player_name),
      String(a.question_type),
      a.is_correct ? 'Benar' : 'Salah',
      String(a.points_awarded),
      String(Number(a.elapsed_sec ?? 0).toFixed(1)),
    ]);
    const csv = [header, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `eduzone-laporan-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackHome}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-white text-left"
          >
            EduZone Guru
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Tutup menu"
            className="lg:hidden p-1 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {MENU_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                if (item.key === 'create_question') setEditingQuestion(null);
                setActiveMenu(item.key);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeMenu === item.key
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
          <button
            type="button"
            onClick={onBackHome}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Home className="w-4 h-4" />
            <span>Beranda Utama</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
              Portal Guru /{' '}
              <strong className="text-slate-900 dark:text-white">
                {MENU_ITEMS.find((m) => m.key === activeMenu)?.label}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onToggleDarkMode(!darkMode)}
              aria-label="Ubah tema gelap atau terang"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setActiveMenu('games')}
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              Buat Room Permainan
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 overflow-y-auto">
          {activeMenu === 'dashboard' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold">Halo, {user.name}</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Ringkasan kelas, bank soal, kuis, dan aktivitas permainan EduZone Quiz Arena.
                </p>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                {[
                  ['Jumlah Kelas', classrooms.length],
                  ['Total Siswa', students.length],
                  ['Bank Soal', questions.length],
                  ['Total Kuis', quizzes.length],
                  ['Sesi Permainan', rooms.length],
                ].map(([label, val]) => (
                  <div
                    key={String(label)}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
                  >
                    <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
                    <div className="text-2xl font-bold font-mono tabular-nums mt-1">{val}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h2 className="text-base font-bold">Aksi Cepat Guru</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveMenu('ai_generator')}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-left"
                    >
                      <div className="font-semibold text-sm">AI Question Generator</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Buat soal SD otomatis dengan Gemini
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveMenu('importer')}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-left"
                    >
                      <div className="font-semibold text-sm">Impor Soal Cerdas</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        PDF, Word, Excel, CSV bebas template
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveMenu('map_builder')}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-left"
                    >
                      <div className="font-semibold text-sm">3D Game Map Builder</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Desain lintasan balapan 11 tema realistis
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveMenu('games')}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-left"
                    >
                      <div className="font-semibold text-sm">Selenggarakan Live Game</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Bagikan kode &amp; QR ke 30+ siswa
                      </div>
                    </button>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h2 className="text-base font-bold">Aktivitas &amp; Performa Siswa Terbaru</h2>
                  {analytics.recentAttempts.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Belum ada riwayat jawaban permainan. Mulai permainan pertama Anda dari menu Permainan atau Quiz Builder.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {analytics.recentAttempts.slice(0, 8).map((att, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between text-xs py-2 border-b border-slate-100 dark:border-slate-800 last:border-0"
                        >
                          <div>
                            <span className="font-semibold">{String(att.player_name)}</span>{' '}
                            <span className="text-slate-500">({String(att.room_code)})</span>
                          </div>
                          <div className="font-mono tabular-nums">
                            {att.is_correct ? (
                              <span className="text-emerald-600 font-semibold">
                                Benar · +{String(att.points_awarded)}
                              </span>
                            ) : (
                              <span className="text-red-600 font-semibold">Salah</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeMenu === 'classrooms' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h1 className="text-2xl font-bold">Kelas Saya (Kelas 1–6 SD)</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Kelola rombongan belajar dan pantau jumlah siswa setiap kelas.
                </p>
              </div>
              <form
                onSubmit={handleCreateClassroom}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div className="sm:col-span-2">
                  <label htmlFor="cls-name" className="block text-xs font-semibold mb-1">
                    Nama Kelas
                  </label>
                  <input
                    id="cls-name"
                    type="text"
                    required
                    value={newClassName}
                    onChange={(e) => setNewClassName(e.target.value)}
                    placeholder="Contoh: Kelas 4B — SD Merdeka"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label htmlFor="cls-grade" className="block text-xs font-semibold mb-1">
                    Tingkat
                  </label>
                  <select
                    id="cls-grade"
                    value={newClassGrade}
                    onChange={(e) => setNewClassGrade(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {[1, 2, 3, 4, 5, 6].map((g) => (
                      <option key={g} value={g}>
                        Kelas {g} SD
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Tambah Kelas
                </button>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {classrooms.map((c) => (
                  <div
                    key={c.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs text-slate-500">
                        Kelas {c.grade} SD · Tahun {c.academicYear}
                      </div>
                      <h2 className="font-bold text-base">{c.name}</h2>
                      <div className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                        {c.studentCount ?? 0} Siswa
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus kelas ${c.name}`}
                      onClick={async () => {
                        await apiFetch(`/api/classrooms/${c.id}`, { method: 'DELETE' });
                        setClassrooms((prev) => prev.filter((x) => x.id !== c.id));
                      }}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeMenu === 'students' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h1 className="text-2xl font-bold">Daftar Siswa</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Catat profil siswa, kelas, avatar favorit, dan rekap skor permainan.
                </p>
              </div>
              <form
                onSubmit={handleCreateStudent}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label htmlFor="std-cls" className="block text-xs font-semibold mb-1">
                    Kelas
                  </label>
                  <select
                    id="std-cls"
                    value={newStudentClassId}
                    onChange={(e) => setNewStudentClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {classrooms.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="std-name" className="block text-xs font-semibold mb-1">
                    Nama Siswa
                  </label>
                  <input
                    id="std-name"
                    type="text"
                    required
                    value={newStudentName}
                    onChange={(e) => setNewStudentName(e.target.value)}
                    placeholder="Nama lengkap siswa"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label htmlFor="std-nis" className="block text-xs font-semibold mb-1">
                    NIS (Opsional)
                  </label>
                  <input
                    id="std-nis"
                    type="text"
                    value={newStudentNis}
                    onChange={(e) => setNewStudentNis(e.target.value)}
                    placeholder="2026xxxx"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Tambah Siswa
                </button>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Siswa</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3 text-right">Total Poin</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((s) => (
                      <tr
                        key={s.id}
                        className="border-b border-slate-100 dark:border-slate-800 last:border-0"
                      >
                        <td className="px-4 py-2.5 flex items-center gap-2.5">
                          <AvatarGraphic avatarId={s.avatarId} size={30} />
                          <div>
                            <div className="font-semibold">{s.name}</div>
                            {s.nis && <div className="text-xs text-slate-400 font-mono">{s.nis}</div>}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                          {s.classroomName || `Kelas ${s.grade}`}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                          {s.totalPoints}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            aria-label={`Hapus ${s.name}`}
                            onClick={async () => {
                              await apiFetch(`/api/students/${s.id}`, { method: 'DELETE' });
                              setStudents((prev) => prev.filter((x) => x.id !== s.id));
                            }}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeMenu === 'question_bank' && (
            <QuestionBankView
              questions={questions}
              subjects={subjects}
              onCreateNew={() => {
                setEditingQuestion(null);
                setActiveMenu('create_question');
              }}
              onEditQuestion={(q) => {
                setEditingQuestion(q);
                setActiveMenu('create_question');
              }}
              onDuplicateQuestion={async (id) => {
                const dup = await apiFetch<Question>(`/api/questions/${id}/duplicate`, {
                  method: 'POST',
                });
                setQuestions((prev) => [dup, ...prev]);
              }}
              onDeleteQuestion={async (id) => {
                await apiFetch(`/api/questions/${id}`, { method: 'DELETE' });
                setQuestions((prev) => prev.filter((x) => x.id !== id));
              }}
              onUpdateStatus={async (id, status: QuestionStatus) => {
                const upd = await apiFetch<Question>(`/api/questions/${id}`, {
                  method: 'PUT',
                  body: JSON.stringify({ status }),
                });
                setQuestions((prev) => prev.map((x) => (x.id === id ? upd : x)));
              }}
              onToggleFavorite={async (q) => {
                const upd = await apiFetch<Question>(`/api/questions/${q.id}`, {
                  method: 'PUT',
                  body: JSON.stringify({ isFavorite: !q.isFavorite }),
                });
                setQuestions((prev) => prev.map((x) => (x.id === q.id ? upd : x)));
              }}
              onAddToQuiz={async (ids) => {
                const target = quizzes[0];
                if (!target) {
                  setActiveMenu('quiz_builder');
                  return;
                }
                const merged = Array.from(new Set([...target.questionIds, ...ids]));
                const upd = await apiFetch<Quiz>(`/api/quizzes/${target.id}`, {
                  method: 'PUT',
                  body: JSON.stringify({ questionIds: merged }),
                });
                setQuizzes((prev) => prev.map((x) => (x.id === upd.id ? upd : x)));
                setActiveMenu('quiz_builder');
              }}
            />
          )}

          {activeMenu === 'create_question' && (
            <QuestionEditorView
              initialQuestion={editingQuestion}
              subjects={subjects}
              onSave={handleSaveQuestion}
              onCancel={() => {
                setEditingQuestion(null);
                setActiveMenu('question_bank');
              }}
            />
          )}

          {activeMenu === 'ai_generator' && (
            <AiGeneratorView
              subjects={subjects}
              geminiConfigured={geminiConfigured}
              onSavedQuestions={(saved) => {
                setQuestions((prev) => [...saved, ...prev]);
                setActiveMenu('question_bank');
              }}
            />
          )}

          {activeMenu === 'importer' && (
            <SmartImporterView
              subjects={subjects}
              quizzes={quizzes}
              onSavedToBank={(saved) => setQuestions((prev) => [...saved, ...prev])}
              onCreateQuizFromImported={async (ids, title) => {
                const created = await apiFetch<Quiz>('/api/quizzes', {
                  method: 'POST',
                  body: JSON.stringify({
                    title,
                    grade: 4,
                    subject: subjects[0]?.name ?? 'Bahasa Indonesia',
                    questionIds: ids,
                    status: 'published',
                  }),
                });
                setQuizzes((prev) => [created, ...prev]);
              }}
              onAddToExistingQuiz={async (quizId, ids) => {
                const qz = quizzes.find((x) => x.id === quizId);
                if (!qz) return;
                const upd = await apiFetch<Quiz>(`/api/quizzes/${quizId}`, {
                  method: 'PUT',
                  body: JSON.stringify({
                    questionIds: Array.from(new Set([...qz.questionIds, ...ids])),
                  }),
                });
                setQuizzes((prev) => prev.map((x) => (x.id === upd.id ? upd : x)));
              }}
            />
          )}

          {activeMenu === 'quiz_builder' && (
            <QuizBuilderView
              quizzes={quizzes}
              questions={questions}
              subjects={subjects}
              onSaveQuiz={async (payload, existingId) => {
                if (existingId) {
                  const upd = await apiFetch<Quiz>(`/api/quizzes/${existingId}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                  });
                  setQuizzes((prev) => prev.map((x) => (x.id === existingId ? upd : x)));
                } else {
                  const created = await apiFetch<Quiz>('/api/quizzes', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                  setQuizzes((prev) => [created, ...prev]);
                }
              }}
              onDeleteQuiz={async (id) => {
                await apiFetch(`/api/quizzes/${id}`, { method: 'DELETE' });
                setQuizzes((prev) => prev.filter((x) => x.id !== id));
              }}
              onLaunchGame={(qzId) => {
                setLaunchQuizId(qzId);
                setActiveMenu('games');
              }}
            />
          )}

          {activeMenu === 'map_builder' && (
            <MapBuilderView
              maps={maps}
              currentUserId={user.id}
              onSaveMap={async (payload, existingId) => {
                if (existingId) {
                  const updated = await apiFetch<GameMap>(`/api/maps/${existingId}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                  });
                  setMaps((prev) => prev.map((x) => (x.id === existingId ? updated : x)));
                } else {
                  const created = await apiFetch<GameMap>('/api/maps', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                  setMaps((prev) => [created, ...prev]);
                }
              }}
              onDeleteMap={async (id) => {
                await apiFetch(`/api/maps/${id}`, { method: 'DELETE' });
                setMaps((prev) => prev.filter((x) => x.id !== id));
              }}
            />
          )}

          {activeMenu === 'games' && (
            <div className="space-y-6 max-w-5xl">
              <div>
                <h1 className="text-2xl font-bold">Selenggarakan Permainan Live</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Pilih kuis, peta 3D, mode permainan, dan aturan pergerakan untuk membuka room multiplayer real-time.
                </p>
              </div>

              {launchError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {launchError}
                </div>
              )}

              <form
                onSubmit={handleCreateRoom}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="gm-quiz" className="block text-xs font-semibold mb-1">
                      Pilih Kuis
                    </label>
                    <select
                      id="gm-quiz"
                      value={launchQuizId}
                      onChange={(e) => setLaunchQuizId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      {quizzes.map((qz) => (
                        <option key={qz.id} value={qz.id}>
                          {qz.title} ({qz.questionIds.length} soal)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="gm-map" className="block text-xs font-semibold mb-1">
                      Pilih Peta 3D
                    </label>
                    <select
                      id="gm-map"
                      value={launchMapId}
                      onChange={(e) => setLaunchMapId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      {maps.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.tileCount} petak)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="gm-mode" className="block text-xs font-semibold mb-1">
                      Mode Permainan
                    </label>
                    <select
                      id="gm-mode"
                      value={launchMode}
                      onChange={(e) => setLaunchMode(e.target.value as GameMode)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="first_to_finish">First to Finish</option>
                      <option value="highest_score">Highest Score</option>
                      <option value="party">Party Mode</option>
                      <option value="practice">Practice Mode</option>
                      <option value="homework">Homework Mode</option>
                      <option value="assessment">Assessment Mode</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="gm-pacing" className="block text-xs font-semibold mb-1">
                      Kontrol Tempo
                    </label>
                    <select
                      id="gm-pacing"
                      value={launchPacing}
                      onChange={(e) => setLaunchPacing(e.target.value as PacingMode)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="self_paced">Self-Paced (Siswa Maju Sendiri)</option>
                      <option value="host_paced">Host-Paced (Dipandu Guru)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="gm-steps" className="block text-xs font-semibold mb-1">
                      Langkah Jawaban Benar
                    </label>
                    <input
                      id="gm-steps"
                      type="number"
                      min={1}
                      max={6}
                      value={stepsOnCorrect}
                      onChange={(e) => setStepsOnCorrect(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>

                  <div>
                    <label htmlFor="gm-pen" className="block text-xs font-semibold mb-1">
                      Penalti Salah (Mundur)
                    </label>
                    <input
                      id="gm-pen"
                      type="number"
                      min={0}
                      max={4}
                      value={penaltyOnWrong}
                      onChange={(e) => setPenaltyOnWrong(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-5 pt-2 text-xs font-medium">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={speedBonus}
                      onChange={(e) => setSpeedBonus(e.target.checked)}
                    />
                    <span>Bonus Kecepatan</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={specialTiles}
                      onChange={(e) => setSpecialTiles(e.target.checked)}
                    />
                    <span>Aktifkan Petak Spesial</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={powerUps}
                      onChange={(e) => setPowerUps(e.target.checked)}
                    />
                    <span>Aktifkan Power-Up</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={launching}
                    className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                  >
                    {launching ? 'Membuat Room...' : 'Buka Room & Tampilkan Kode / QR'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartWhiteboard(launchQuizId, launchMapId)}
                    className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                  >
                    Mainkan di Papan Tulis Kelas (Tanpa Kode Room)
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                <h2 className="text-base font-bold">Riwayat Room Permainan ({rooms.length})</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {rooms.map((rm) => (
                    <div
                      key={rm.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono font-bold text-blue-600">
                          KODE: {rm.code} · {rm.status.toUpperCase()}
                        </div>
                        <div className="font-bold text-sm truncate">{rm.quizTitle}</div>
                        <div className="text-xs text-slate-500">
                          {rm.players.length} pemain · {rm.settings.mode}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenRoomAsHost(rm.code)}
                        className="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold shrink-0"
                      >
                        Masuk Host
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeMenu === 'analytics' && (
            <div className="space-y-6 max-w-5xl">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold">Laporan &amp; Analitik Pembelajaran</h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Pantau akurasi tiap soal, nilai jawaban terbuka manual, dan unduh laporan kelas CSV.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={exportAnalyticsCsv}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  <span>Ekspor Laporan CSV</span>
                </button>
              </div>

              {analytics.openPending.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h2 className="text-base font-bold">
                    Antrean Penilaian Manual (Jawaban Terbuka)
                  </h2>
                  {analytics.openPending.map((item) => (
                    <div
                      key={String(item.id)}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold">{String(item.player_name)}</div>
                        <div
                          className="text-slate-500"
                          dangerouslySetInnerHTML={{
                            __html: sanitizeHtml(String(item.prompt_html || '')),
                          }}
                        />
                        <div className="mt-1 font-medium text-slate-800 dark:text-slate-200">
                          Jawaban: {String(item.submitted_answer_json)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch('/api/analytics/grade-open', {
                              method: 'POST',
                              body: JSON.stringify({
                                attemptId: item.id,
                                isCorrect: true,
                                bonusPoints: 50,
                              }),
                            });
                            void loadAllData();
                          }}
                          className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold"
                        >
                          Tandai Benar (+50)
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch('/api/analytics/grade-open', {
                              method: 'POST',
                              body: JSON.stringify({
                                attemptId: item.id,
                                isCorrect: false,
                                bonusPoints: 0,
                              }),
                            });
                            void loadAllData();
                          }}
                          className="px-3 py-1.5 rounded border border-red-300 text-red-600 font-semibold"
                        >
                          Kurang Tepat
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Pertanyaan</th>
                      <th className="px-4 py-3">Mapel</th>
                      <th className="px-4 py-3 text-right">Dijawab</th>
                      <th className="px-4 py-3 text-right">Akurasi</th>
                      <th className="px-4 py-3 text-right">Rata Waktu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.questionStats.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                          Belum ada data analitik soal. Jalankan sesi permainan untuk mengumpulkan data.
                        </td>
                      </tr>
                    ) : (
                      analytics.questionStats.map((st, idx) => {
                        const tot = Number(st.total_attempts ?? 0);
                        const cor = Number(st.correct_attempts ?? 0);
                        const acc = tot > 0 ? Math.round((cor / tot) * 100) : 0;
                        return (
                          <tr
                            key={idx}
                            className="border-b border-slate-100 dark:border-slate-800 last:border-0 text-xs"
                          >
                            <td className="px-4 py-3 max-w-md truncate font-medium">
                              {String(st.prompt_html || '').replace(/<[^>]*>/g, ' ').trim()}
                            </td>
                            <td className="px-4 py-3 text-slate-500">{String(st.subject || '-')}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{tot}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                              {acc}%
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {Number(st.avg_sec ?? 0).toFixed(1)}s
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeMenu === 'achievements' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h1 className="text-2xl font-bold">Pencapaian &amp; Lencana</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Tonggak capaian aktivitas pengajaran guru dan partisipasi siswa.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {achievements.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-4 ${
                      a.unlocked
                        ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-slate-500">{a.category}</span>
                      <span
                        className={`font-mono font-bold ${
                          a.unlocked ? 'text-amber-600' : 'text-slate-400'
                        }`}
                      >
                        {a.unlocked ? 'TERBUKA' : `${a.progress ?? 0}/${a.targetValue}`}
                      </span>
                    </div>
                    <h2 className="font-bold text-base">{a.title}</h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      {a.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeMenu === 'profile' && (
            <div className="max-w-xl space-y-6">
              <div>
                <h1 className="text-2xl font-bold">Profil Guru</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Perbarui identitas pengajar dan informasi sekolah Anda.
                </p>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
                    method: 'PUT',
                    body: JSON.stringify({
                      name: profName,
                      schoolName: profSchool,
                      bio: profBio,
                    }),
                  });
                  onUserUpdated(res.user);
                  setProfSaved('Profil berhasil diperbarui.');
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                {profSaved && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 font-semibold">
                    {profSaved}
                  </div>
                )}
                <div>
                  <label htmlFor="pf-name" className="block text-xs font-semibold mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    id="pf-name"
                    type="text"
                    required
                    value={profName}
                    onChange={(e) => setProfName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label htmlFor="pf-school" className="block text-xs font-semibold mb-1">
                    Sekolah / Instansi
                  </label>
                  <input
                    id="pf-school"
                    type="text"
                    value={profSchool}
                    onChange={(e) => setProfSchool(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label htmlFor="pf-bio" className="block text-xs font-semibold mb-1">
                    Catatan Mengajar
                  </label>
                  <textarea
                    id="pf-bio"
                    rows={3}
                    value={profBio}
                    onChange={(e) => setProfBio(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Simpan Perubahan
                </button>
              </form>
            </div>
          )}

          {activeMenu === 'settings' && (
            <div className="max-w-2xl space-y-6">
              <div>
                <h1 className="text-2xl font-bold">Pengaturan Platform</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Sesuaikan tampilan, mode papan permainan, audio, dan mata pelajaran kustom.
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <label className="flex items-center justify-between text-sm font-medium">
                  <span>Mode Gelap (Dark Mode)</span>
                  <input
                    type="checkbox"
                    checked={darkMode}
                    onChange={(e) => onToggleDarkMode(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-sm font-medium">
                  <span>Utamakan Papan Permainan 3D (WebGL)</span>
                  <input
                    type="checkbox"
                    checked={prefer3d}
                    onChange={(e) => onTogglePrefer3d(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-sm font-medium">
                  <span>Efek Suara Permainan (Web Audio)</span>
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => onToggleSound(e.target.checked)}
                  />
                </label>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newSubjectName.trim()) return;
                  const created = await apiFetch<Subject>('/api/subjects', {
                    method: 'POST',
                    body: JSON.stringify({ name: newSubjectName }),
                  });
                  setSubjects((prev) => [...prev, created]);
                  setNewSubjectName('');
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
              >
                <h2 className="text-sm font-bold">Tambah Mata Pelajaran Kustom</h2>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubjectName}
                    onChange={(e) => setNewSubjectName(e.target.value)}
                    placeholder="Misal: Muatan Lokal Bahasa Jawa"
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                  >
                    Tambah
                  </button>
                </div>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5 text-xs">
                <h2 className="text-sm font-bold">Status Integrasi &amp; Kesehatan Sistem</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="font-semibold">Penyimpanan Data</div>
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                      {healthInfo?.database?.connected
                        ? `${healthInfo.database.engine} — Aktif & Siap`
                        : 'Penyimpanan Lokal Aktif'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="font-semibold">Parser Dokumen Lokal</div>
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                      PDF.js, Mammoth (DOCX), WordExtractor (DOC), SheetJS (XLSX/CSV) Siap
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="font-semibold">Gemini AI &amp; OCR Gambar</div>
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                      {geminiConfigured
                        ? 'GEMINI_API_KEY aktif (opsional untuk generator & OCR gambar)'
                        : 'GEMINI_API_KEY belum diatur — impor teks PDF/DOCX/XLSX/CSV tetap berjalan lokal'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="font-semibold">Mode Runtime &amp; Hosting</div>
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                      {healthInfo?.runtime ?? 'Mandiri Siap Pakai (AI Studio / Vercel / Node.js)'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
