import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileUp,
  GitMerge,
  Split,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ImportedQuestionCandidate,
  ImportSummary,
  Question,
  QuestionType,
  Quiz,
  Subject,
} from '../shared/types';
import { apiFetch, sanitizeHtml } from '../utils/api';

interface SmartImporterViewProps {
  subjects: Subject[];
  quizzes: Quiz[];
  onSavedToBank: (saved: Question[]) => void;
  onCreateQuizFromImported: (questionIds: string[], title: string) => Promise<void>;
  onAddToExistingQuiz: (quizId: string, questionIds: string[]) => Promise<void>;
}

export const SmartImporterView: React.FC<SmartImporterViewProps> = ({
  subjects,
  quizzes,
  onSavedToBank,
  onCreateQuizFromImported,
  onAddToExistingQuiz,
}) => {
  const [files, setFiles] = useState<File[]>([]);
  const [defaultGrade, setDefaultGrade] = useState(4);
  const [defaultSubject, setDefaultSubject] = useState(
    subjects[0]?.name ?? 'Bahasa Indonesia',
  );
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [candidates, setCandidates] = useState<ImportedQuestionCandidate[]>([]);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [usedAi, setUsedAi] = useState(false);
  const [postAction, setPostAction] = useState<'bank' | 'new_quiz' | 'existing_quiz'>('bank');
  const [newQuizTitle, setNewQuizTitle] = useState('Kuis Hasil Impor Dokumen');
  const [targetQuizId, setTargetQuizId] = useState(quizzes[0]?.id ?? '');
  const [saveDoneMsg, setSaveDoneMsg] = useState('');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length > 0) {
      setFiles(picked);
      setError('');
      setSaveDoneMsg('');
    }
  };

  const handleUploadAndParse = async () => {
    if (files.length === 0) {
      setError('Pilih minimal satu file soal (PDF, DOCX, DOC, XLSX, XLS, CSV, atau gambar).');
      return;
    }
    setParsing(true);
    setError('');
    setSaveDoneMsg('');
    try {
      const formData = new FormData();
      for (const f of files) {
        formData.append('files', f);
      }
      formData.append('defaultGrade', String(defaultGrade));
      formData.append('defaultSubject', defaultSubject);

      const res = await apiFetch<{
        candidates: ImportedQuestionCandidate[];
        summary: ImportSummary;
        usedAi: boolean;
      }>('/api/importer/parse', {
        method: 'POST',
        body: formData,
      });

      setCandidates(res.candidates);
      setSummary(res.summary);
      setUsedAi(res.usedAi);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setParsing(false);
    }
  };

  const approveAllReady = () => {
    setCandidates((prev) =>
      prev.map((c) =>
        c.extractionStatus === 'ok' || String(c.correctAnswer).trim().length > 0
          ? { ...c, approved: true }
          : c,
      ),
    );
  };

  const mergeWithNext = (idx: number) => {
    if (idx >= candidates.length - 1) return;
    const curr = candidates[idx];
    const next = candidates[idx + 1];
    const merged: ImportedQuestionCandidate = {
      ...curr,
      promptHtml: `${curr.promptHtml} ${next.promptHtml}`,
      options: curr.options.length > 0 ? curr.options : next.options,
      warnings: [...curr.warnings, 'Digabungkan dari dua blok soal'],
    };
    setCandidates((prev) => [
      ...prev.slice(0, idx),
      merged,
      ...prev.slice(idx + 2),
    ]);
  };

  const splitItem = (idx: number) => {
    const curr = candidates[idx];
    const plain = curr.promptHtml.replace(/<[^>]*>/g, '\n').trim();
    const mid = Math.ceil(plain.length / 2);
    const first: ImportedQuestionCandidate = {
      ...curr,
      promptHtml: `<p>${plain.slice(0, mid)}</p>`,
    };
    const second: ImportedQuestionCandidate = {
      ...curr,
      tempId: `${curr.tempId}_split_${Date.now()}`,
      numberLabel: `${curr.numberLabel}b`,
      promptHtml: `<p>${plain.slice(mid)}</p>`,
      approved: false,
      extractionStatus: 'needs_review',
    };
    setCandidates((prev) => [
      ...prev.slice(0, idx),
      first,
      second,
      ...prev.slice(idx + 1),
    ]);
  };

  const handleSaveApproved = async () => {
    const approved = candidates.filter((c) => c.approved);
    if (approved.length === 0) {
      setError('Setujui minimal satu soal terlebih dahulu.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch<{
        savedCount: number;
        skippedDuplicates?: number;
        questions: Question[];
      }>('/api/questions/bulk-save', {
        method: 'POST',
        body: JSON.stringify({
          items: approved.map((c) => ({
            type: c.type,
            promptHtml: c.promptHtml,
            passageHtml: c.passageHtml ?? '',
            options: c.options,
            correctAnswer: c.correctAnswer,
            explanationHtml: c.explanationHtml ?? '',
            points: c.points,
            durationSec: c.durationSec,
            difficulty: c.difficulty,
            subject: c.subject,
            grade: c.grade,
            semester: 1,
            topic: c.topic,
            status:
              c.extractionStatus === 'ok' || String(c.correctAnswer).trim()
                ? 'verified'
                : 'needs_review',
            source: 'smart_import',
          })),
        }),
      });

      onSavedToBank(res.questions);
      const savedIds = res.questions.map((q) => q.id);

      if (postAction === 'new_quiz' && savedIds.length > 0) {
        await onCreateQuizFromImported(savedIds, newQuizTitle || 'Kuis Hasil Impor');
      } else if (postAction === 'existing_quiz' && targetQuizId && savedIds.length > 0) {
        await onAddToExistingQuiz(targetQuizId, savedIds);
      }

      setSummary((prev) =>
        prev ? { ...prev, savedCount: prev.savedCount + res.savedCount } : prev,
      );
      const dupNote =
        res.skippedDuplicates && res.skippedDuplicates > 0
          ? ` (${res.skippedDuplicates} soal duplikat dilewati)`
          : '';
      setSaveDoneMsg(
        `Berhasil menyimpan ${res.savedCount} soal${dupNote}${
          postAction === 'new_quiz' && savedIds.length > 0
            ? ' dan membuat kuis baru!'
            : postAction === 'existing_quiz' && savedIds.length > 0
              ? ' dan menambahkannya ke kuis terpilih!'
              : ' ke Bank Soal!'
        }`,
      );
      setCandidates((prev) => prev.filter((c) => !c.approved));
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
          Impor Soal Cerdas Bebas Template
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Unggah dokumen soal Anda (PDF, DOCX, DOC, XLSX, XLS, CSV, atau gambar pindai). Sistem memprioritaskan parser struktur dokumen lokal agar ekstraksi tetap berjalan cepat meskipun layanan AI sedang sibuk.
        </p>
      </div>

      {/* Upload Box */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="imp-subject" className="block text-xs font-semibold mb-1">
              Mata Pelajaran Default
            </label>
            <select
              id="imp-subject"
              value={defaultSubject}
              onChange={(e) => setDefaultSubject(e.target.value)}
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
            <label htmlFor="imp-grade" className="block text-xs font-semibold mb-1">
              Kelas Default
            </label>
            <select
              id="imp-grade"
              value={defaultGrade}
              onChange={(e) => setDefaultGrade(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              {[1, 2, 3, 4, 5, 6].map((g) => (
                <option key={g} value={g}>
                  Kelas {g} SD
                </option>
              ))}
            </select>
          </div>
        </div>

        <label
          htmlFor="imp-file-input"
          className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center cursor-pointer hover:border-blue-500 transition-colors"
        >
          <Upload className="w-7 h-7 mx-auto text-blue-600 mb-2" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Klik untuk memilih satu atau banyak file soal
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Mendukung .pdf, .docx, .doc, .xlsx, .xls, .csv, .png, .jpg (Maks. 15 MB per file)
          </p>
          <input
            id="imp-file-input"
            type="file"
            multiple
            accept=".pdf,.docx,.doc,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>

        {files.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              {files.length} file siap diproses:{' '}
              <strong>{files.map((f) => f.name).join(', ')}</strong>
            </div>
            <button
              type="button"
              onClick={handleUploadAndParse}
              disabled={parsing}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <FileUp className="w-4 h-4" />
              <span>{parsing ? 'Mengekstrak Dokumen...' : 'Proses & Ekstrak Soal'}</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {saveDoneMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
          {saveDoneMsg}
        </div>
      )}

      {/* Extraction Summary */}
      {summary && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">
              Ringkasan Ekstraksi ({usedAi ? 'Parser Lokal + Gemini AI' : 'Parser Struktur Dokumen Lokal'})
            </h2>
            <span className="text-xs text-slate-500">
              File: {summary.fileNames.join(', ')}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-center">
            {[
              ['File Diunggah', summary.uploadedFilesCount ?? summary.fileNames.length],
              ['Berhasil Diparse', summary.parsedFilesCount ?? summary.fileNames.length],
              ['Butuh OCR', summary.ocrRequiredFilesCount ?? 0],
              ['Terdeteksi', summary.totalDetected],
              ['Berhasil Dibaca', summary.successCount],
              ['Perlu Pemeriksaan', summary.needsReviewCount],
              ['Tanpa Kunci', summary.missingKeyCount],
              ['Tersimpan', summary.savedCount],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                <div className="text-lg font-mono tabular-nums font-bold">{val}</div>
                <div className="text-[11px] text-slate-500">{label}</div>
              </div>
            ))}
          </div>
          {summary.aiStatusNotice && (
            <div className="p-3 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-sky-600" />
              <span>{summary.aiStatusNotice}</span>
            </div>
          )}
          {summary.ocrNotice && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{summary.ocrNotice}</span>
            </div>
          )}
          {summary.diagnostics && summary.diagnostics.length > 0 && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                Catatan Diagnostik Parser:
              </div>
              <ul className="list-disc pl-4 space-y-0.5">
                {summary.diagnostics.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Candidate Review List */}
      {candidates.length > 0 && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={approveAllReady}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Setujui Semua yang Siap
              </button>
              <select
                aria-label="Tindakan setelah impor"
                value={postAction}
                onChange={(e) =>
                  setPostAction(e.target.value as 'bank' | 'new_quiz' | 'existing_quiz')
                }
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="bank">1. Simpan ke Bank Soal</option>
                <option value="new_quiz">2. Simpan &amp; Buat Kuis Baru</option>
                <option value="existing_quiz">3. Tambahkan ke Kuis yang Ada</option>
              </select>

              {postAction === 'new_quiz' && (
                <input
                  type="text"
                  value={newQuizTitle}
                  onChange={(e) => setNewQuizTitle(e.target.value)}
                  placeholder="Judul kuis baru..."
                  className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              )}
              {postAction === 'existing_quiz' && (
                <select
                  aria-label="Pilih kuis tujuan"
                  value={targetQuizId}
                  onChange={(e) => setTargetQuizId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  {quizzes.map((qz) => (
                    <option key={qz.id} value={qz.id}>
                      {qz.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleSaveApproved}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {saving
                  ? 'Menyimpan...'
                  : `Simpan ${candidates.filter((c) => c.approved).length} Soal Disetujui`}
              </span>
            </button>
          </div>

          {candidates.map((c, idx) => (
            <div
              key={c.tempId}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold">No. {c.numberLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>Keyakinan: {c.confidence}%</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      c.extractionStatus === 'ok'
                        ? 'text-emerald-600 font-semibold'
                        : c.extractionStatus === 'missing_key'
                          ? 'text-red-600 font-semibold'
                          : 'text-amber-600 font-semibold'
                    }
                  >
                    {c.extractionStatus === 'ok'
                      ? 'Terbaca Baik'
                      : c.extractionStatus === 'missing_key'
                        ? 'BELUM ADA KUNCI JAWABAN'
                        : 'PERLU PEMERIKSAAN'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => mergeWithNext(idx)}
                    title="Gabungkan dengan soal berikutnya"
                    className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => splitItem(idx)}
                    title="Pisahkan soal"
                    className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50"
                  >
                    <Split className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCandidates((prev) =>
                        prev.map((x) =>
                          x.tempId === c.tempId ? { ...x, approved: !x.approved } : x,
                        ),
                      )
                    }
                    className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 ${
                      c.approved
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-300 text-slate-600'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{c.approved ? 'Disetujui' : 'Setujui'}</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Hapus kandidat soal"
                    onClick={() =>
                      setCandidates((prev) => prev.filter((x) => x.tempId !== c.tempId))
                    }
                    className="p-1.5 rounded text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {c.passageHtml && (
                <div
                  className="eduzone-prose text-xs bg-slate-50 dark:bg-slate-800 p-2.5 rounded-lg"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.passageHtml) }}
                />
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Teks Pertanyaan (dapat disunting langsung)
                </label>
                <textarea
                  rows={2}
                  value={c.promptHtml.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}
                  onChange={(e) =>
                    setCandidates((prev) =>
                      prev.map((x) =>
                        x.tempId === c.tempId
                          ? { ...x, promptHtml: `<p>${e.target.value}</p>` }
                          : x,
                      ),
                    )
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Tipe Soal</label>
                  <select
                    value={c.type}
                    onChange={(e) =>
                      setCandidates((prev) =>
                        prev.map((x) =>
                          x.tempId === c.tempId
                            ? { ...x, type: e.target.value as QuestionType }
                            : x,
                        ),
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="multiple_choice">Pilihan Ganda</option>
                    <option value="complex_multiple_choice">PG Kompleks</option>
                    <option value="true_false">Benar / Salah</option>
                    <option value="short_answer">Jawaban Singkat</option>
                    <option value="numeric">Jawaban Angka</option>
                    <option value="open_ended">Jawaban Terbuka</option>
                    <option value="reading_passage">Soal Bacaan</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Kunci Jawaban</label>
                  <input
                    type="text"
                    value={String(c.correctAnswer ?? '')}
                    onChange={(e) =>
                      setCandidates((prev) =>
                        prev.map((x) =>
                          x.tempId === c.tempId
                            ? {
                                ...x,
                                correctAnswer: e.target.value,
                                extractionStatus: e.target.value.trim()
                                  ? 'ok'
                                  : 'missing_key',
                              }
                            : x,
                        ),
                      )
                    }
                    placeholder="Isi kunci jawaban (mis. a, b, atau teks)"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">Pembahasan</label>
                  <input
                    type="text"
                    value={(c.explanationHtml ?? '').replace(/<[^>]*>/g, '')}
                    onChange={(e) =>
                      setCandidates((prev) =>
                        prev.map((x) =>
                          x.tempId === c.tempId
                            ? { ...x, explanationHtml: `<p>${e.target.value}</p>` }
                            : x,
                        ),
                      )
                    }
                    placeholder="Tambahkan pembahasan..."
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              {c.aiSuggestedAnswer !== undefined && !String(c.correctAnswer).trim() && (
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>SARAN AI — BELUM DIVERIFIKASI:</strong> Jawaban yang disarankan AI adalah{' '}
                    <code className="font-mono font-bold">{String(c.aiSuggestedAnswer)}</code>. Mohon guru memeriksa kebenarannya.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCandidates((prev) =>
                        prev.map((x) =>
                          x.tempId === c.tempId
                            ? {
                                ...x,
                                correctAnswer: c.aiSuggestedAnswer,
                                extractionStatus: 'ok',
                                approved: true,
                              }
                            : x,
                        ),
                      )
                    }
                    className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold"
                  >
                    Pakai Saran Ini
                  </button>
                </div>
              )}

              {c.options.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
                  {c.options.map((o, oIdx) => (
                    <div key={o.id} className="flex items-center gap-1.5">
                      <strong className="w-5 shrink-0">{o.label}.</strong>
                      <input
                        type="text"
                        value={o.text}
                        onChange={(e) =>
                          setCandidates((prev) =>
                            prev.map((x) =>
                              x.tempId === c.tempId
                                ? {
                                    ...x,
                                    options: x.options.map((optItem, oi) =>
                                      oi === oIdx ? { ...optItem, text: e.target.value } : optItem,
                                    ),
                                  }
                                : x,
                            ),
                          )
                        }
                        className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
