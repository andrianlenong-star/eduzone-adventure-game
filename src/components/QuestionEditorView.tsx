import React, { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import type {
  DifficultyLevel,
  MatchingPair,
  Question,
  QuestionOption,
  QuestionStatus,
  QuestionType,
  Subject,
} from '../shared/types';
import { RichTextEditor } from './RichTextEditor';

interface QuestionEditorViewProps {
  initialQuestion?: Question | null;
  subjects: Subject[];
  onSave: (payload: Partial<Question>, existingId?: string) => Promise<void>;
  onCancel: () => void;
}

const QUESTION_TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: 'multiple_choice', label: '1. Pilihan Ganda' },
  { value: 'complex_multiple_choice', label: '2. Pilihan Ganda Kompleks' },
  { value: 'true_false', label: '3. Benar atau Salah' },
  { value: 'short_answer', label: '4. Jawaban Singkat' },
  { value: 'numeric', label: '5. Jawaban Angka (+ Toleransi)' },
  { value: 'matching', label: '6. Menjodohkan' },
  { value: 'ordering', label: '7. Mengurutkan' },
  { value: 'open_ended', label: '8. Jawaban Terbuka / Uraian' },
  { value: 'media_question', label: '9. Soal dengan Gambar / Audio' },
  { value: 'reading_passage', label: '10. Soal Berbasis Bacaan / Teks' },
];

export const QuestionEditorView: React.FC<QuestionEditorViewProps> = ({
  initialQuestion,
  subjects,
  onSave,
  onCancel,
}) => {
  const [type, setType] = useState<QuestionType>(initialQuestion?.type ?? 'multiple_choice');
  const [promptHtml, setPromptHtml] = useState(initialQuestion?.promptHtml ?? '');
  const [passageHtml, setPassageHtml] = useState(initialQuestion?.passageHtml ?? '');
  const [mediaUrl, setMediaUrl] = useState(initialQuestion?.mediaUrl ?? '');
  const [mediaType, setMediaType] = useState<'image' | 'audio' | 'none'>(
    initialQuestion?.mediaType ?? 'none',
  );
  const [options, setOptions] = useState<QuestionOption[]>(
    initialQuestion?.options?.length
      ? initialQuestion.options
      : [
          { id: 'a', label: 'A', text: '' },
          { id: 'b', label: 'B', text: '' },
          { id: 'c', label: 'C', text: '' },
          { id: 'd', label: 'D', text: '' },
        ],
  );
  const [singleKey, setSingleKey] = useState<string>(
    typeof initialQuestion?.correctAnswer === 'string'
      ? initialQuestion.correctAnswer
      : 'a',
  );
  const [multiKey, setMultiKey] = useState<string[]>(
    Array.isArray(initialQuestion?.correctAnswer)
      ? (initialQuestion?.correctAnswer as string[])
      : ['a'],
  );
  const [boolKey, setBoolKey] = useState<boolean>(
    typeof initialQuestion?.correctAnswer === 'boolean'
      ? initialQuestion.correctAnswer
      : true,
  );
  const [variationsText, setVariationsText] = useState<string>(
    (initialQuestion?.acceptedVariations ?? []).join(', '),
  );
  const [numericValue, setNumericValue] = useState<string>(
    initialQuestion?.type === 'numeric' ? String(initialQuestion.correctAnswer ?? '') : '0',
  );
  const [numericTolerance, setNumericTolerance] = useState<number>(
    initialQuestion?.numericTolerance ?? 0,
  );
  const [matchingPairs, setMatchingPairs] = useState<MatchingPair[]>(
    initialQuestion?.matchingPairs?.length
      ? initialQuestion.matchingPairs
      : [
          { id: 'm1', left: '', right: '' },
          { id: 'm2', left: '', right: '' },
        ],
  );
  const [orderingItems, setOrderingItems] = useState<string[]>(
    initialQuestion?.orderingItems?.length
      ? initialQuestion.orderingItems
      : ['Langkah 1', 'Langkah 2', 'Langkah 3'],
  );
  const [explanationHtml, setExplanationHtml] = useState(
    initialQuestion?.explanationHtml ?? '',
  );
  const [subject, setSubject] = useState(
    initialQuestion?.subject ?? subjects[0]?.name ?? 'Matematika',
  );
  const [grade, setGrade] = useState<number>(initialQuestion?.grade ?? 4);
  const [semester, setSemester] = useState<1 | 2>(initialQuestion?.semester ?? 1);
  const [topic, setTopic] = useState(initialQuestion?.topic ?? '');
  const [learningObjective, setLearningObjective] = useState(
    initialQuestion?.learningObjective ?? '',
  );
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(
    initialQuestion?.difficulty ?? 'sedang',
  );
  const [points, setPoints] = useState(initialQuestion?.points ?? 100);
  const [durationSec, setDurationSec] = useState(initialQuestion?.durationSec ?? 30);
  const [status, setStatus] = useState<QuestionStatus>(
    initialQuestion?.status ?? 'verified',
  );
  const [tagsText, setTagsText] = useState((initialQuestion?.tags ?? []).join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptHtml.replace(/<[^>]*>/g, '').trim()) {
      setError('Teks pertanyaan wajib diisi.');
      return;
    }

    let finalCorrectAnswer: unknown = singleKey;
    let finalOptions = options;
    if (type === 'complex_multiple_choice') {
      finalCorrectAnswer = multiKey;
    } else if (type === 'true_false') {
      finalCorrectAnswer = boolKey;
      finalOptions = [
        { id: 'true', label: 'Benar', text: 'Benar' },
        { id: 'false', label: 'Salah', text: 'Salah' },
      ];
    } else if (type === 'short_answer' || type === 'open_ended') {
      finalCorrectAnswer = singleKey;
      finalOptions = [];
    } else if (type === 'numeric') {
      finalCorrectAnswer = Number(numericValue.replace(',', '.'));
      finalOptions = [];
    } else if (type === 'matching') {
      finalCorrectAnswer = {};
      finalOptions = [];
    } else if (type === 'ordering') {
      finalCorrectAnswer = orderingItems;
      finalOptions = [];
    }

    setError('');
    setSaving(true);
    try {
      await onSave(
        {
          type,
          promptHtml,
          passageHtml: type === 'reading_passage' ? passageHtml : '',
          mediaUrl: type === 'media_question' ? mediaUrl : '',
          mediaType: type === 'media_question' ? mediaType : 'none',
          options: finalOptions,
          correctAnswer: finalCorrectAnswer,
          acceptedVariations: variationsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          numericTolerance,
          matchingPairs,
          orderingItems,
          explanationHtml,
          subject,
          grade,
          semester,
          topic: topic.trim() || 'Umum',
          learningObjective,
          difficulty,
          points,
          durationSec,
          status,
          tags: tagsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          source: 'manual',
        },
        initialQuestion?.id,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {initialQuestion ? 'Edit Soal' : 'Buat Soal Manual'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Mendukung 10+ tipe soal interaktif dengan editor teks kaya format dan metadata Kurikulum Merdeka.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Soal'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Curriculum & Classification */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sm:col-span-2">
          <label htmlFor="qe-type" className="block text-xs font-semibold mb-1">
            Jenis Soal
          </label>
          <select
            id="qe-type"
            value={type}
            onChange={(e) => setType(e.target.value as QuestionType)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            {QUESTION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="qe-subject" className="block text-xs font-semibold mb-1">
            Mata Pelajaran
          </label>
          <select
            id="qe-subject"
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
          <label htmlFor="qe-grade" className="block text-xs font-semibold mb-1">
            Kelas SD
          </label>
          <select
            id="qe-grade"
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
          <label htmlFor="qe-topic" className="block text-xs font-semibold mb-1">
            Topik / Materi
          </label>
          <input
            id="qe-topic"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Misal: Pecahan Senilai"
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>

        <div>
          <label htmlFor="qe-semester" className="block text-xs font-semibold mb-1">
            Semester
          </label>
          <select
            id="qe-semester"
            value={semester}
            onChange={(e) => setSemester(Number(e.target.value) as 1 | 2)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value={1}>Semester 1</option>
            <option value={2}>Semester 2</option>
          </select>
        </div>

        <div>
          <label htmlFor="qe-difficulty" className="block text-xs font-semibold mb-1">
            Kesulitan
          </label>
          <select
            id="qe-difficulty"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="mudah">Mudah</option>
            <option value="sedang">Sedang</option>
            <option value="sulit">Sulit</option>
          </select>
        </div>

        <div>
          <label htmlFor="qe-status" className="block text-xs font-semibold mb-1">
            Status Verifikasi
          </label>
          <select
            id="qe-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as QuestionStatus)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="verified">Terverifikasi</option>
            <option value="needs_review">Perlu Diperiksa</option>
            <option value="draft">Draft</option>
            <option value="archived">Diarsipkan</option>
          </select>
        </div>

        <div>
          <label htmlFor="qe-points" className="block text-xs font-semibold mb-1">
            Poin Soal
          </label>
          <input
            id="qe-points"
            type="number"
            min={10}
            max={1000}
            value={points}
            onChange={(e) => setPoints(Number(e.target.value))}
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>

        <div>
          <label htmlFor="qe-duration" className="block text-xs font-semibold mb-1">
            Durasi (Detik)
          </label>
          <input
            id="qe-duration"
            type="number"
            min={10}
            max={300}
            value={durationSec}
            onChange={(e) => setDurationSec(Number(e.target.value))}
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="qe-objective" className="block text-xs font-semibold mb-1">
            Tujuan Pembelajaran
          </label>
          <input
            id="qe-objective"
            type="text"
            value={learningObjective}
            onChange={(e) => setLearningObjective(e.target.value)}
            placeholder="Siswa mampu..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>
      </div>

      {/* Reading Passage (if reading_passage) */}
      {type === 'reading_passage' && (
        <RichTextEditor
          label="Teks Bacaan / Wacana Terkait"
          value={passageHtml}
          onChange={setPassageHtml}
          placeholder="Tulis teks bacaan panjang yang akan dirujuk oleh pertanyaan..."
        />
      )}

      {/* Media Section (if media_question) */}
      {type === 'media_question' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="qe-media-type" className="block text-xs font-semibold mb-1">
                Jenis Media
              </label>
              <select
                id="qe-media-type"
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as 'image' | 'audio' | 'none')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="image">Gambar</option>
                <option value="audio">Audio (MP3/WAV)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="qe-media-url" className="block text-xs font-semibold mb-1">
                URL Media
              </label>
              <input
                id="qe-media-url"
                type="text"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="/src/assets/images/... atau https://..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Prompt Rich Text */}
      <RichTextEditor
        label="Pertanyaan Utama"
        value={promptHtml}
        onChange={setPromptHtml}
        placeholder="Ketik pertanyaan di sini..."
      />

      {/* Type-Specific Answer Configuration */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          Konfigurasi Pilihan &amp; Kunci Jawaban
        </h2>

        {(type === 'multiple_choice' ||
          type === 'complex_multiple_choice' ||
          type === 'media_question' ||
          type === 'reading_passage') && (
          <div className="space-y-2.5">
            {options.map((opt, idx) => {
              const isChecked =
                type === 'complex_multiple_choice'
                  ? multiKey.includes(opt.id)
                  : singleKey === opt.id;
              return (
                <div key={opt.id} className="flex items-center gap-2.5">
                  <input
                    type={type === 'complex_multiple_choice' ? 'checkbox' : 'radio'}
                    name="correct-option"
                    aria-label={`Kunci opsi ${opt.label}`}
                    checked={isChecked}
                    onChange={() => {
                      if (type === 'complex_multiple_choice') {
                        setMultiKey((prev) =>
                          prev.includes(opt.id)
                            ? prev.filter((x) => x !== opt.id)
                            : [...prev, opt.id],
                        );
                      } else {
                        setSingleKey(opt.id);
                      }
                    }}
                    className="w-4 h-4 text-blue-600"
                  />
                  <span className="w-7 text-xs font-bold text-slate-600 dark:text-slate-300">
                    {opt.label}.
                  </span>
                  <input
                    type="text"
                    value={opt.text}
                    onChange={(e) => {
                      const next = [...options];
                      next[idx] = { ...opt, text: e.target.value };
                      setOptions(next);
                    }}
                    placeholder={`Pilihan ${opt.label}`}
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => {
                const nextChar = String.fromCharCode(97 + options.length);
                setOptions([
                  ...options,
                  { id: nextChar, label: nextChar.toUpperCase(), text: '' },
                ]);
              }}
              className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Pilihan</span>
            </button>
          </div>
        )}

        {type === 'true_false' && (
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="radio"
                checked={boolKey === true}
                onChange={() => setBoolKey(true)}
              />
              <span>Benar</span>
            </label>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="radio"
                checked={boolKey === false}
                onChange={() => setBoolKey(false)}
              />
              <span>Salah</span>
            </label>
          </div>
        )}

        {type === 'short_answer' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="qe-short-key" className="block text-xs font-semibold mb-1">
                Kunci Jawaban Utama
              </label>
              <input
                id="qe-short-key"
                type="text"
                value={singleKey}
                onChange={(e) => setSingleKey(e.target.value)}
                placeholder="Misal: Garuda Pancasila"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label htmlFor="qe-short-var" className="block text-xs font-semibold mb-1">
                Variasi Jawaban Diterima (pisahkan koma)
              </label>
              <input
                id="qe-short-var"
                type="text"
                value={variationsText}
                onChange={(e) => setVariationsText(e.target.value)}
                placeholder="Burung Garuda, Garuda"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>
        )}

        {type === 'numeric' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="qe-num-key" className="block text-xs font-semibold mb-1">
                Nilai Angka Kunci
              </label>
              <input
                id="qe-num-key"
                type="number"
                step="any"
                value={numericValue}
                onChange={(e) => setNumericValue(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label htmlFor="qe-num-tol" className="block text-xs font-semibold mb-1">
                Toleransi (±)
              </label>
              <input
                id="qe-num-tol"
                type="number"
                step="any"
                min={0}
                value={numericTolerance}
                onChange={(e) => setNumericTolerance(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>
        )}

        {type === 'matching' && (
          <div className="space-y-2.5">
            {matchingPairs.map((pair, idx) => (
              <div key={pair.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={pair.left}
                  onChange={(e) => {
                    const next = [...matchingPairs];
                    next[idx] = { ...pair, left: e.target.value };
                    setMatchingPairs(next);
                  }}
                  placeholder={`Pernyataan Kiri ${idx + 1}`}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={pair.right}
                    onChange={(e) => {
                      const next = [...matchingPairs];
                      next[idx] = { ...pair, right: e.target.value };
                      setMatchingPairs(next);
                    }}
                    placeholder={`Pasangan Kanan ${idx + 1}`}
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  {matchingPairs.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setMatchingPairs(matchingPairs.filter((_, i) => i !== idx))
                      }
                      aria-label="Hapus pasangan"
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setMatchingPairs([
                  ...matchingPairs,
                  { id: `m_${Date.now()}`, left: '', right: '' },
                ])
              }
              className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Pasangan</span>
            </button>
          </div>
        )}

        {type === 'ordering' && (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">
              Tuliskan urutan dari yang paling awal ke akhir (sistem akan mengacak saat dimainkan):
            </p>
            {orderingItems.map((item, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-6 text-xs font-mono font-bold text-slate-500">
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  value={item}
                  onChange={(e) => {
                    const next = [...orderingItems];
                    next[idx] = e.target.value;
                    setOrderingItems(next);
                  }}
                  className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() => setOrderingItems([...orderingItems, 'Langkah berikutnya'])}
              className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Urutan</span>
            </button>
          </div>
        )}

        {type === 'open_ended' && (
          <div>
            <label htmlFor="qe-open-rubric" className="block text-xs font-semibold mb-1">
              Rubrik / Contoh Jawaban Ideal (Dinilai Manual oleh Guru)
            </label>
            <textarea
              id="qe-open-rubric"
              rows={3}
              value={singleKey}
              onChange={(e) => setSingleKey(e.target.value)}
              placeholder="Pedoman penilaian guru..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        )}
      </div>

      {/* Explanation & Tags */}
      <RichTextEditor
        label="Pembahasan Soal"
        value={explanationHtml}
        onChange={setExplanationHtml}
        placeholder="Tulis penjelasan singkat agar siswa belajar dari pembahasan..."
        minHeightClass="min-h-[84px]"
      />

      <div>
        <label htmlFor="qe-tags" className="block text-xs font-semibold mb-1">
          Tag Pencarian (pisahkan dengan koma)
        </label>
        <input
          id="qe-tags"
          type="text"
          value={tagsText}
          onChange={(e) => setTagsText(e.target.value)}
          placeholder="pecahan, hots, semester 1"
          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
        />
      </div>
    </form>
  );
};
