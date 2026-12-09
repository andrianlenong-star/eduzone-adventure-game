import React, { useState } from 'react';
import { Check, CheckCircle2, Sparkles, Trash2 } from 'lucide-react';
import type {
  DifficultyLevel,
  Question,
  QuestionType,
  Subject,
} from '../shared/types';
import { apiFetch, sanitizeHtml } from '../utils/api';

interface AiGeneratorViewProps {
  subjects: Subject[];
  geminiConfigured: boolean;
  onSavedQuestions: (saved: Question[]) => void;
}

interface GeneratedDraft {
  tempId: string;
  type: QuestionType;
  promptHtml: string;
  passageHtml?: string;
  options: Array<{ id: string; label: string; text: string }>;
  correctAnswer: unknown;
  acceptedVariations?: string[];
  numericTolerance?: number;
  matchingPairs?: Array<{ id: string; left: string; right: string }>;
  orderingItems?: string[];
  explanationHtml: string;
  difficulty: DifficultyLevel;
  points: number;
  durationSec: number;
  topic: string;
  learningObjective: string;
  approved: boolean;
}

export const AiGeneratorView: React.FC<AiGeneratorViewProps> = ({
  subjects,
  geminiConfigured,
  onSavedQuestions,
}) => {
  const [subject, setSubject] = useState(subjects[0]?.name ?? 'Matematika');
  const [grade, setGrade] = useState(4);
  const [topic, setTopic] = useState('');
  const [learningObjective, setLearningObjective] = useState('');
  const [count, setCount] = useState(5);
  const [questionType, setQuestionType] = useState<QuestionType | 'mixed'>('multiple_choice');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('sedang');
  const [sourceMaterial, setSourceMaterial] = useState('');
  const [language, setLanguage] = useState('Bahasa Indonesia');

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<GeneratedDraft[]>([]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) {
      setError('Topik pembelajaran wajib diisi.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        configured: boolean;
        questions: Array<Omit<GeneratedDraft, 'tempId' | 'approved'>>;
      }>('/api/ai/generate-questions', {
        method: 'POST',
        body: JSON.stringify({
          subject,
          grade,
          topic,
          learningObjective,
          count,
          questionType,
          difficulty,
          sourceMaterial,
          language,
        }),
      });
      setDrafts(
        res.questions.map((q, idx) => ({
          ...q,
          tempId: `gen_${Date.now()}_${idx}`,
          approved: true,
        })),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveApproved = async () => {
    const selected = drafts.filter((d) => d.approved);
    if (selected.length === 0) return;
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch<{ savedCount: number; questions: Question[] }>(
        '/api/questions/bulk-save',
        {
          method: 'POST',
          body: JSON.stringify({
            items: selected.map((d) => ({
              type: d.type,
              promptHtml: d.promptHtml,
              passageHtml: d.passageHtml ?? '',
              options: d.options,
              correctAnswer: d.correctAnswer,
              acceptedVariations: d.acceptedVariations ?? [],
              numericTolerance: d.numericTolerance ?? 0,
              matchingPairs: d.matchingPairs ?? [],
              orderingItems: d.orderingItems ?? [],
              explanationHtml: d.explanationHtml,
              points: d.points,
              durationSec: d.durationSec,
              difficulty: d.difficulty,
              subject,
              grade,
              semester: 1,
              topic: d.topic || topic,
              learningObjective: d.learningObjective || learningObjective,
              status: 'verified',
              source: 'ai_generator',
            })),
          }),
        },
      );
      onSavedQuestions(res.questions);
      setDrafts((prev) => prev.filter((d) => !d.approved));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          AI Question Generator
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Buat soal SD kelas 1–6 secara otomatis bersama Gemini AI, lalu periksa dan setujui sebelum disimpan ke Bank Soal.
        </p>
      </div>

      {!geminiConfigured && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200">
          <p className="font-semibold mb-1">Status Integrasi Gemini: Belum Dikonfigurasi</p>
          <p className="text-xs">
            Untuk mengaktifkan AI Question Generator, tambahkan <code className="font-mono">GEMINI_API_KEY</code> pada <strong>Settings &gt; Secrets</strong> (AI Studio) atau <strong>Environment Variables</strong> (Vercel). Fitur lain termasuk impor dokumen PDF/DOCX/XLSX/CSV tetap berjalan penuh tanpa AI key.
          </p>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <form
        onSubmit={handleGenerate}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="ai-subject" className="block text-xs font-semibold mb-1">
              Mata Pelajaran
            </label>
            <select
              id="ai-subject"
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
            <label htmlFor="ai-grade" className="block text-xs font-semibold mb-1">
              Kelas SD
            </label>
            <select
              id="ai-grade"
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
            <label htmlFor="ai-type" className="block text-xs font-semibold mb-1">
              Jenis Soal
            </label>
            <select
              id="ai-type"
              value={questionType}
              onChange={(e) => setQuestionType(e.target.value as QuestionType | 'mixed')}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="multiple_choice">Pilihan Ganda</option>
              <option value="complex_multiple_choice">Pilihan Ganda Kompleks</option>
              <option value="true_false">Benar / Salah</option>
              <option value="short_answer">Jawaban Singkat</option>
              <option value="numeric">Jawaban Angka</option>
              <option value="matching">Menjodohkan</option>
              <option value="ordering">Mengurutkan</option>
              <option value="reading_passage">Soal Bacaan</option>
              <option value="mixed">Campuran Otomatis</option>
            </select>
          </div>
          <div>
            <label htmlFor="ai-count" className="block text-xs font-semibold mb-1">
              Jumlah Soal
            </label>
            <input
              id="ai-count"
              type="number"
              min={1}
              max={15}
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="ai-topic" className="block text-xs font-semibold mb-1">
              Topik / Materi Pokok
            </label>
            <input
              id="ai-topic"
              type="text"
              required
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Misal: Siklus Air, Perkalian Pecahan, atau Keberagaman Budaya"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label htmlFor="ai-diff" className="block text-xs font-semibold mb-1">
              Tingkat Kesulitan
            </label>
            <select
              id="ai-diff"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="mudah">Mudah</option>
              <option value="sedang">Sedang</option>
              <option value="sulit">Sulit (HOTS)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="ai-obj" className="block text-xs font-semibold mb-1">
              Tujuan Pembelajaran (Opsional)
            </label>
            <input
              id="ai-obj"
              type="text"
              value={learningObjective}
              onChange={(e) => setLearningObjective(e.target.value)}
              placeholder="Peserta didik dapat menjelaskan..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label htmlFor="ai-lang" className="block text-xs font-semibold mb-1">
              Bahasa Soal
            </label>
            <input
              id="ai-lang"
              type="text"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ai-material" className="block text-xs font-semibold mb-1">
            Materi Sumber / Ringkasan Teks (Opsional)
          </label>
          <textarea
            id="ai-material"
            rows={3}
            value={sourceMaterial}
            onChange={(e) => setSourceMaterial(e.target.value)}
            placeholder="Tempel ringkasan materi buku paket atau catatan guru di sini agar AI mengacu tepat pada materi tersebut..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2"
          >
            <Sparkles className="w-4 h-4" />
            <span>{loading ? 'Menghasilkan Soal...' : 'Buat Soal dengan AI'}</span>
          </button>
        </div>
      </form>

      {drafts.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">
              Tinjau Soal Hasil AI ({drafts.filter((d) => d.approved).length}/{drafts.length} disetujui)
            </h2>
            <button
              type="button"
              disabled={saving || drafts.filter((d) => d.approved).length === 0}
              onClick={handleSaveApproved}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Soal Disetujui ke Bank Soal'}</span>
            </button>
          </div>

          {drafts.map((d, idx) => (
            <div
              key={d.tempId}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Soal #{idx + 1} · {d.type} · {d.difficulty} · {d.points} poin
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDrafts((prev) =>
                        prev.map((x) =>
                          x.tempId === d.tempId ? { ...x, approved: !x.approved } : x,
                        ),
                      )
                    }
                    className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                      d.approved
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-600'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{d.approved ? 'Disetujui' : 'Setujui'}</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Hapus draf"
                    onClick={() =>
                      setDrafts((prev) => prev.filter((x) => x.tempId !== d.tempId))
                    }
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                className="eduzone-prose text-sm font-medium"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(d.promptHtml) }}
              />

              <textarea
                rows={2}
                aria-label={`Edit teks soal ${idx + 1}`}
                value={d.promptHtml.replace(/<[^>]*>/g, '')}
                onChange={(e) =>
                  setDrafts((prev) =>
                    prev.map((x) =>
                      x.tempId === d.tempId
                        ? { ...x, promptHtml: `<p>${e.target.value}</p>` }
                        : x,
                    ),
                  )
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />

              {d.options.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {d.options.map((o) => (
                    <div
                      key={o.id}
                      className={`p-2 rounded-lg border ${
                        String(d.correctAnswer) === o.id ||
                        (Array.isArray(d.correctAnswer) &&
                          d.correctAnswer.includes(o.id))
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30 font-semibold'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {o.label}. {o.text}
                    </div>
                  ))}
                </div>
              )}

              <div className="text-xs text-slate-600 dark:text-slate-400">
                <strong>Kunci:</strong> {JSON.stringify(d.correctAnswer)} ·{' '}
                <strong>Pembahasan:</strong> {d.explanationHtml.replace(/<[^>]*>/g, '')}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
