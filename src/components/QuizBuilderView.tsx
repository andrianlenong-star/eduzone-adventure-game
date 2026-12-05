import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Play,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  DifficultyLevel,
  GameMode,
  Question,
  Quiz,
  Subject,
} from '../shared/types';
import { sanitizeHtml } from '../utils/api';

interface QuizBuilderViewProps {
  quizzes: Quiz[];
  questions: Question[];
  subjects: Subject[];
  onSaveQuiz: (payload: Partial<Quiz>, existingId?: string) => Promise<void>;
  onDeleteQuiz: (id: string) => Promise<void>;
  onLaunchGame: (quizId: string) => void;
}

export const QuizBuilderView: React.FC<QuizBuilderViewProps> = ({
  quizzes,
  questions,
  subjects,
  onSaveQuiz,
  onDeleteQuiz,
  onLaunchGame,
}) => {
  const [editingQuizId, setEditingQuizId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [grade, setGrade] = useState(4);
  const [subject, setSubject] = useState(subjects[0]?.name ?? 'Matematika');
  const [semester, setSemester] = useState<1 | 2>(1);
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('sedang');
  const [defaultMode, setDefaultMode] = useState<GameMode>('first_to_finish');
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [status, setStatus] = useState<'draft' | 'published' | 'archived'>('published');
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const openEditor = (qz?: Quiz) => {
    if (qz) {
      setEditingQuizId(qz.id);
      setTitle(qz.title);
      setDescription(qz.description);
      setGrade(qz.grade);
      setSubject(qz.subject);
      setSemester(qz.semester);
      setTopic(qz.topic);
      setDifficulty(qz.difficulty);
      setDefaultMode(qz.defaultMode);
      setDurationMinutes(qz.durationMinutes);
      setShuffleQuestions(qz.shuffleQuestions);
      setShuffleOptions(qz.shuffleOptions);
      setStatus(qz.status);
      setQuestionIds(qz.questionIds);
    } else {
      setEditingQuizId(null);
      setTitle('');
      setDescription('');
      setGrade(4);
      setSubject(subjects[0]?.name ?? 'Matematika');
      setSemester(1);
      setTopic('');
      setDifficulty('sedang');
      setDefaultMode('first_to_finish');
      setDurationMinutes(15);
      setShuffleQuestions(false);
      setShuffleOptions(false);
      setStatus('published');
      setQuestionIds([]);
    }
    setError('');
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Judul kuis wajib diisi.');
      return;
    }
    if (questionIds.length === 0) {
      setError('Pilih minimal 1 soal terverifikasi dari Bank Soal.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSaveQuiz(
        {
          title,
          description,
          grade,
          subject,
          semester,
          topic: topic || 'Umum',
          difficulty,
          defaultMode,
          durationMinutes,
          shuffleQuestions,
          shuffleOptions,
          status,
          questionIds,
        },
        editingQuizId ?? undefined,
      );
      setShowForm(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questionIds.length) return;
    const copy = [...questionIds];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setQuestionIds(copy);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Quiz Builder</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Rangkai soal dari Bank Soal, atur urutan, pengacakan, dan publikasikan menjadi kuis siap main.
          </p>
        </div>
        {!showForm && (
          <button
            type="button"
            onClick={() => openEditor()}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Kuis Baru</span>
          </button>
        )}
      </div>

      {showForm ? (
        <form onSubmit={handleSubmit} className="space-y-5 max-w-4xl">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="qb-title" className="block text-xs font-semibold mb-1">
                Judul Kuis
              </label>
              <input
                id="qb-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Misal: Evaluasi Matematika Pecahan Kelas 4"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="qb-desc" className="block text-xs font-semibold mb-1">
                Deskripsi Kuis
              </label>
              <input
                id="qb-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Penjelasan singkat materi kuis..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor="qb-subject" className="block text-xs font-semibold mb-1">
                Mata Pelajaran
              </label>
              <select
                id="qb-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="qb-grade" className="block text-xs font-semibold mb-1">
                Kelas
              </label>
              <select
                id="qb-grade"
                value={grade}
                onChange={(e) => setGrade(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {[1, 2, 3, 4, 5, 6].map((g) => (
                  <option key={g} value={g}>
                    Kelas {g} SD
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="qb-mode" className="block text-xs font-semibold mb-1">
                Mode Permainan Default
              </label>
              <select
                id="qb-mode"
                value={defaultMode}
                onChange={(e) => setDefaultMode(e.target.value as GameMode)}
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
              <label htmlFor="qb-dur" className="block text-xs font-semibold mb-1">
                Durasi (Menit)
              </label>
              <input
                id="qb-dur"
                type="number"
                min={1}
                max={120}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor="qb-status" className="block text-xs font-semibold mb-1">
                Status Kuis
              </label>
              <select
                id="qb-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'draft' | 'published' | 'archived')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="published">Dipublikasikan</option>
                <option value="draft">Draft</option>
                <option value="archived">Diarsipkan</option>
              </select>
            </div>

            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={shuffleQuestions}
                  onChange={(e) => setShuffleQuestions(e.target.checked)}
                />
                <span>Acak Urutan Soal</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                />
                <span>Acak Pilihan Jawaban</span>
              </label>
            </div>
          </div>

          {/* Selected Questions Order */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold">
              Soal Terpilih ({questionIds.length} soal)
            </h2>
            {questionIds.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada soal dipilih. Klik tombol &ldquo;Tambah&rdquo; pada daftar Bank Soal di bawah.
              </p>
            ) : (
              <div className="space-y-2">
                {questionIds.map((qId, idx) => {
                  const q = questions.find((x) => x.id === qId);
                  if (!q) return null;
                  return (
                    <div
                      key={`${qId}_${idx}`}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-bold text-slate-500">#{idx + 1}</span>
                        <span className="truncate font-medium">
                          {q.promptHtml.replace(/<[^>]*>/g, ' ').trim()}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveQuestion(idx, -1)}
                          aria-label="Naikkan urutan"
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveQuestion(idx, 1)}
                          aria-label="Turunkan urutan"
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setQuestionIds((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Hapus dari kuis"
                          className="p-1 rounded text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold mb-2">
                Tambahkan Soal dari Bank Soal:
              </p>
              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {questions.map((q) => {
                  const already = questionIds.includes(q.id);
                  const unverified = q.status !== 'verified';
                  return (
                    <div
                      key={q.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="text-slate-500">
                          Kelas {q.grade} · {q.subject} · {q.status}
                        </span>
                        <div
                          className="eduzone-prose truncate font-medium"
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.promptHtml) }}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={already || unverified}
                        onClick={() => setQuestionIds((prev) => [...prev, q.id])}
                        className="px-2.5 py-1 rounded bg-blue-600 disabled:opacity-40 text-white font-semibold shrink-0"
                      >
                        {already ? 'Dipilih' : unverified ? 'Belum Verif' : 'Tambah'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Kuis'}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {quizzes.map((qz) => (
            <div
              key={qz.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Kelas {qz.grade} SD · {qz.subject} · {qz.questionIds.length} Soal ·{' '}
                  <span className="font-semibold text-emerald-600">{qz.status}</span>
                </div>
                <h2 className="font-bold text-base text-slate-900 dark:text-white mb-1">
                  {qz.title}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                  {qz.description || 'Siap dimainkan dalam mode papan 3D multiplayer.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onLaunchGame(qz.id)}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Mainkan</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditor(qz)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    title="Duplikasi Kuis"
                    aria-label={`Duplikasi ${qz.title}`}
                    onClick={() =>
                      onSaveQuiz({
                        ...qz,
                        title: `${qz.title} (Salinan)`,
                        status: 'draft',
                      })
                    }
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Hapus Kuis"
                    aria-label={`Hapus ${qz.title}`}
                    onClick={() => onDeleteQuiz(qz.id)}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
