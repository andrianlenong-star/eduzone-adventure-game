import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Plus,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import type { Question, QuestionStatus, QuestionType, Subject } from '../shared/types';
import { sanitizeHtml } from '../utils/api';

interface QuestionBankViewProps {
  questions: Question[];
  subjects: Subject[];
  onCreateNew: () => void;
  onEditQuestion: (q: Question) => void;
  onDuplicateQuestion: (id: string) => void;
  onDeleteQuestion: (id: string) => void;
  onUpdateStatus: (id: string, status: QuestionStatus) => void;
  onToggleFavorite: (q: Question) => void;
  onAddToQuiz: (questionIds: string[]) => void;
}

const TYPE_LABEL: Record<QuestionType, string> = {
  multiple_choice: 'Pilihan Ganda',
  complex_multiple_choice: 'PG Kompleks',
  true_false: 'Benar / Salah',
  short_answer: 'Jawaban Singkat',
  numeric: 'Jawaban Angka',
  matching: 'Menjodohkan',
  ordering: 'Mengurutkan',
  open_ended: 'Jawaban Terbuka',
  media_question: 'Soal Media',
  reading_passage: 'Soal Bacaan',
};

const STATUS_LABEL: Record<QuestionStatus, string> = {
  draft: 'Draft',
  needs_review: 'Perlu Diperiksa',
  verified: 'Terverifikasi',
  archived: 'Diarsipkan',
};

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({
  questions,
  subjects,
  onCreateNew,
  onEditQuestion,
  onDuplicateQuestion,
  onDeleteQuestion,
  onUpdateStatus,
  onToggleFavorite,
  onAddToQuiz,
}) => {
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const filtered = useMemo(() => {
    return questions.filter((q) => {
      if (onlyFavorites && !q.isFavorite) return false;
      if (gradeFilter !== 'all' && q.grade !== Number(gradeFilter)) return false;
      if (subjectFilter !== 'all' && q.subject !== subjectFilter) return false;
      if (typeFilter !== 'all' && q.type !== typeFilter) return false;
      if (statusFilter !== 'all' && q.status !== statusFilter) return false;
      if (search.trim()) {
        const hay = `${q.promptHtml} ${q.topic} ${q.subject} ${q.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(search.toLowerCase())) return false;
      }
      return true;
    });
  }, [questions, onlyFavorites, gradeFilter, subjectFilter, typeFilter, statusFilter, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const exportCsv = () => {
    const target =
      selectedIds.length > 0
        ? filtered.filter((q) => selectedIds.includes(q.id))
        : filtered;
    const header = ['ID', 'Tipe', 'Kelas', 'Mata Pelajaran', 'Topik', 'Pertanyaan', 'Kunci', 'Status'];
    const rows = target.map((q) => [
      q.id,
      TYPE_LABEL[q.type],
      `Kelas ${q.grade}`,
      q.subject,
      q.topic,
      q.promptHtml.replace(/<[^>]*>/g, ' ').replace(/"/g, '""').trim(),
      JSON.stringify(q.correctAnswer).replace(/"/g, '""'),
      STATUS_LABEL[q.status],
    ]);
    const csv = [header, ...rows].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eduzone-bank-soal-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Bank Soal</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Kelola soal terverifikasi, filter kurikulum SD kelas 1–6, dan gunakan kembali di berbagai kuis.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor CSV</span>
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Soal Baru</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-6 gap-3">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari pertanyaan, topik, atau tag..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>
        <select
          aria-label="Filter Kelas"
          value={gradeFilter}
          onChange={(e) => setGradeFilter(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          <option value="all">Semua Kelas</option>
          {[1, 2, 3, 4, 5, 6].map((g) => (
            <option key={g} value={g}>
              Kelas {g} SD
            </option>
          ))}
        </select>
        <select
          aria-label="Filter Mata Pelajaran"
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          <option value="all">Semua Mapel</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter Tipe Soal"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          <option value="all">Semua Tipe</option>
          {Object.entries(TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex-1 px-2.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="all">Semua Status</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setOnlyFavorites((f) => !f)}
            aria-label="Filter soal favorit"
            title="Hanya Favorit"
            className={`p-2 rounded-lg border ${
              onlyFavorites
                ? 'border-amber-400 bg-amber-50 text-amber-600'
                : 'border-slate-200 dark:border-slate-700 text-slate-400'
            }`}
          >
            <Star className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-medium text-blue-900 dark:text-blue-100">
            <strong className="font-mono tabular-nums">{selectedIds.length}</strong> soal dipilih
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onAddToQuiz(selectedIds);
                setSelectedIds([]);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
            >
              Tambahkan ke Kuis
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/60"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Question List */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300 mb-3">
            Belum ada soal yang cocok dengan filter saat ini.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
          >
            Buat Soal Pertama
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((q) => (
            <div
              key={q.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  aria-label={`Pilih soal ${q.topic}`}
                  checked={selectedIds.includes(q.id)}
                  onChange={() => toggleSelect(q.id)}
                  className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600"
                />
                <div className="flex-1 min-w-0">
                  {/* Unboxed clean metadata line */}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {TYPE_LABEL[q.type]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Kelas {q.grade} SD</span>
                    <span aria-hidden="true">·</span>
                    <span>{q.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{q.topic}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{q.points} poin</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        q.status === 'verified'
                          ? 'text-emerald-600 font-semibold'
                          : q.status === 'needs_review'
                            ? 'text-amber-600 font-semibold'
                            : 'text-slate-500 font-semibold'
                      }
                    >
                      {STATUS_LABEL[q.status]}
                    </span>
                  </div>

                  {q.passageHtml && (
                    <div
                      className="eduzone-prose text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-lg mb-2"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.passageHtml) }}
                    />
                  )}

                  <div
                    className="eduzone-prose text-sm text-slate-900 dark:text-slate-100 font-medium"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.promptHtml) }}
                  />

                  {q.options.length > 0 && (
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                      {q.options.map((o) => (
                        <div key={o.id} className="truncate">
                          <span className="font-semibold">{o.label}.</span> {o.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(q)}
                    aria-label={`Favoritkan soal ${q.topic}`}
                    className={`p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 ${
                      q.isFavorite ? 'text-amber-500' : 'text-slate-400'
                    }`}
                  >
                    <Star className="w-4 h-4" />
                  </button>
                  {q.status !== 'verified' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(q.id, 'verified')}
                      title="Verifikasi Soal"
                      aria-label={`Verifikasi soal ${q.topic}`}
                      className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onEditQuestion(q)}
                    title="Edit Soal"
                    aria-label={`Edit soal ${q.topic}`}
                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateQuestion(q.id)}
                    title="Duplikasi Soal"
                    aria-label={`Duplikasi soal ${q.topic}`}
                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteQuestion(q.id)}
                    title="Hapus Soal"
                    aria-label={`Hapus soal ${q.topic}`}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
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
