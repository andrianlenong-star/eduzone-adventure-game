import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Gamepad2,
  GraduationCap,
  MonitorPlay,
  Sparkles,
} from 'lucide-react';
import { MAP_THEME_INFO } from '../shared/avatars';
import type { GameMap, GameMapTheme, RoomPlayer, UserProfile } from '../shared/types';
import { Board2DFallback } from './Board2DFallback';
import { Board3DCanvas } from './Board3DCanvas';

interface PortalLandingProps {
  currentUser: UserProfile | null;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onEnterTeacherWorkspace: () => void;
  onJoinRoomCode: (code: string) => void;
  onStartSoloPractice: () => void;
  onStartWhiteboardMode: () => void;
}

const HERO_THEME_CHOICES: Array<{ theme: GameMapTheme; label: string }> = [
  { theme: 'canyon_citadel', label: 'Ngarai Benteng' },
  { theme: 'enchanted_glade', label: 'Pondok Senja' },
  { theme: 'lantern_village', label: 'Desa Lentera' },
  { theme: 'forest', label: 'Hutan Rimba' },
  { theme: 'tropical', label: 'Pulau Tropis' },
  { theme: 'ocean', label: 'Terumbu Karang' },
];

const HERO_DEMO_PLAYERS: RoomPlayer[] = [
  {
    id: 'hero_1',
    name: 'Tim Garuda',
    avatarId: 'av_harimau',
    color: '#2563EB',
    position: 4,
    score: 200,
    correctCount: 2,
    wrongCount: 0,
    streak: 2,
    currentQuestionIndex: 2,
    connected: true,
    powerUps: { double_move: 1, extra_time: 1, shield: 1, skip_penalty: 1, bonus_points: 1 },
  },
  {
    id: 'hero_2',
    name: 'Tim Elang',
    avatarId: 'av_robo_emerald',
    color: '#059669',
    position: 7,
    score: 300,
    correctCount: 3,
    wrongCount: 0,
    streak: 3,
    currentQuestionIndex: 3,
    connected: true,
    powerUps: { double_move: 1, extra_time: 1, shield: 1, skip_penalty: 1, bonus_points: 1 },
  },
  {
    id: 'hero_3',
    name: 'Tim Bintang',
    avatarId: 'av_penyihir',
    color: '#EA580C',
    position: 10,
    score: 400,
    correctCount: 4,
    wrongCount: 0,
    streak: 2,
    currentQuestionIndex: 4,
    connected: true,
    powerUps: { double_move: 1, extra_time: 1, shield: 1, skip_penalty: 1, bonus_points: 1 },
  },
];

export const PortalLanding: React.FC<PortalLandingProps> = ({
  currentUser,
  onOpenAuth,
  onEnterTeacherWorkspace,
  onJoinRoomCode,
  onStartSoloPractice,
  onStartWhiteboardMode,
}) => {
  const [roomCode, setRoomCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [heroTheme, setHeroTheme] = useState<GameMapTheme>('canyon_citadel');
  const [heroUse2d, setHeroUse2d] = useState(false);

  const heroMap: GameMap = useMemo(() => {
    const info = MAP_THEME_INFO[heroTheme];
    return {
      id: `hero_${heroTheme}`,
      teacherId: 'seed',
      name: info.label,
      description: info.description,
      category: info.category,
      theme: heroTheme,
      tileCount: 24,
      trackShape:
        heroTheme === 'lantern_village'
          ? 'zigzag'
          : heroTheme === 'enchanted_glade'
            ? 'spiral'
            : heroTheme === 'forest'
              ? 'island_loop'
              : 'curved',
      primaryColor: info.tileColor,
      accentColor: info.accentColor,
      decorDensity: 'lush',
      environmentImageUrl: info.defaultEnvImageUrl,
      environmentType: 'builtin',
      specialTiles: [
        { tileIndex: 3, type: 'bonus', value: 50 },
        { tileIndex: 8, type: 'forward', value: 2 },
        { tileIndex: 13, type: 'gift', value: 75 },
        { tileIndex: 18, type: 'challenge', value: 100 },
      ],
      createdAt: '',
    };
  }, [heroTheme]);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setCodeError('Masukkan kode room minimal 4 karakter.');
      return;
    }
    setCodeError('');
    onJoinRoomCode(cleaned);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#beranda"
            className="text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            EduZone Quiz Arena
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#fitur" className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0">
              Fitur Utama
            </a>
            <button
              type="button"
              onClick={onStartWhiteboardMode}
              className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              Papan Tulis Kelas
            </button>
            <button
              type="button"
              onClick={onStartSoloPractice}
              className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              Latihan Mandiri
            </button>
            <button
              type="button"
              onClick={() => (currentUser ? onEnterTeacherWorkspace() : onOpenAuth('register'))}
              className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              Portal Guru
            </button>
          </nav>

          <div className="shrink-0">
            {currentUser ? (
              <button
                type="button"
                onClick={onEnterTeacherWorkspace}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                Buka Dashboard Guru
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                Masuk Guru
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Split Hero Section */}
      <main id="beranda" className="flex-1">
        <section className="max-w-7xl mx-auto px-6 py-10 lg:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-medium text-blue-600 dark:text-blue-400 mb-3">
                Platform Belajar Interaktif SD Kelas 1–6
              </p>
              <h1 className="text-4xl lg:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance] mb-4">
                Balapan Papan 3D &amp; Kuis Cerdas untuk Kelas SD yang Hidup
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-6">
                Mainkan langsung bersama satu kelas di papan tulis interaktif sekolah tanpa perlu gabung kode room, atau adakan kompetisi multiplayer real-time dengan 11 dunia kartun 3D &amp; 2D serta impor soal bebas template.
              </p>

              {/* Student Quick Join Form */}
              <form
                onSubmit={handleJoinSubmit}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 mb-5 max-w-xl"
              >
                <label
                  htmlFor="landing-room-code"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2"
                >
                  Siswa: Gabung ke Room Permainan
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="landing-room-code"
                    type="text"
                    maxLength={8}
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="Ketik kode room (mis. AB12CD)"
                    className="flex-1 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono uppercase tracking-wider text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Gabung Sekarang</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
                {codeError && (
                  <p className="mt-2 text-xs text-red-600 font-medium">{codeError}</p>
                )}
              </form>

              {/* Primary CTA Row */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onStartWhiteboardMode}
                  className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <MonitorPlay className="w-4 h-4" />
                  <span>Mode Papan Tulis Kelas</span>
                </button>
                <button
                  type="button"
                  data-start="true"
                  onClick={onStartSoloPractice}
                  className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <Gamepad2 className="w-4 h-4" />
                  <span>Main Latihan Mandiri (3D)</span>
                </button>
                <button
                  type="button"
                  onClick={() => (currentUser ? onEnterTeacherWorkspace() : onOpenAuth('register'))}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>{currentUser ? 'Dashboard Guru' : 'Portal Guru'}</span>
                </button>
              </div>
            </div>

            {/* Right Interactive 3D / 2D Stylized Cartoon Map Showcase */}
            <div className="lg:col-span-6 flex flex-col gap-3">
              {heroUse2d ? (
                <Board2DFallback
                  map={heroMap}
                  players={HERO_DEMO_PLAYERS}
                  heightClass="h-[340px] sm:h-[400px]"
                />
              ) : (
                <Board3DCanvas
                  map={heroMap}
                  players={HERO_DEMO_PLAYERS}
                  autoOrbit
                  heightClass="h-[340px] sm:h-[400px]"
                  onWebGLUnavailable={() => setHeroUse2d(true)}
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Pratinjau Peta Kartun:
                  </span>
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setHeroUse2d(false)}
                      className={`px-2 py-0.5 rounded-md ${
                        !heroUse2d
                          ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-sky-300 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      3D
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroUse2d(true)}
                      className={`px-2 py-0.5 rounded-md ${
                        heroUse2d
                          ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-sky-300 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      2D
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {HERO_THEME_CHOICES.map((opt) => (
                    <button
                      key={opt.theme}
                      type="button"
                      onClick={() => setHeroTheme(opt.theme)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        heroTheme === opt.theme
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 4-Column Capability Strip */}
          <div id="fitur" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-14 pt-10 border-t border-slate-200 dark:border-slate-800">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <Sparkles className="w-5 h-5 text-blue-600 mb-3" />
              <h2 className="font-bold text-base mb-1">Impor Dokumen Lokal + AI</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Ekstrak soal dari PDF, Word, Excel, dan CSV langsung secara lokal tanpa bergantung pada ketersediaan AI, ditambah generator Kurikulum Merdeka.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <BookOpen className="w-5 h-5 text-emerald-600 mb-3" />
              <h2 className="font-bold text-base mb-1">10+ Tipe Soal Interaktif</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Pilihan ganda, kompleks, benar/salah, isian singkat, angka, menjodohkan, mengurutkan, bacaan, dan uraian terbuka.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <Gamepad2 className="w-5 h-5 text-amber-600 mb-3" />
              <h2 className="font-bold text-base mb-1">11 Dunia Kartun 3D &amp; 2D</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Termasuk Ngarai Benteng &amp; Air Terjun, Pondok Rimba Senja, dan Desa Lentera Pegunungan bergaya 2D stylized cartoon art lengkap dengan 24 avatar.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <MonitorPlay className="w-5 h-5 text-indigo-600 mb-3" />
              <h2 className="font-bold text-base mb-1">Papan Tulis &amp; Multiplayer</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Bisa dimainkan bergiliran di papan tulis kelas tanpa perlu gabung room, atau live multiplayer real-time lewat kode dan QR Code.
              </p>
            </div>
          </div>

          {/* Modes Row */}
          <div id="mode-main" className="mt-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="text-lg font-bold mb-2">Mode Permainan Siap Pakai</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
              Sesuaikan suasana belajar untuk proyektor kelas, papan tulis interaktif, maupun perangkat siswa.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-sm">
              {[
                ['Papan Tulis Kelas', '2–8 tim bergiliran di 1 layar tanpa kode room'],
                ['First to Finish', 'Siapa tercepat ke finis menang'],
                ['Highest Score', 'Poin tertinggi menjadi juara'],
                ['Party Mode', 'Penuh petak kejutan & power-up'],
                ['Practice Mode', 'Latihan mandiri tanpa tekanan'],
                ['Assessment Mode', 'Evaluasi resmi dengan kunci terlindungi'],
              ].map(([title, desc]) => (
                <div
                  key={title}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                >
                  <div className="font-semibold text-slate-900 dark:text-white">{title}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{desc}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-5 px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>EduZone Quiz Arena — Platform Game Edukasi Interaktif SD</span>
          <span>Dirancang untuk Guru &amp; Siswa SD Kelas 1–6 Indonesia</span>
        </div>
      </footer>
    </div>
  );
};
