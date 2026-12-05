import { GoogleGenAI, Type } from '@google/genai';
import type {
  DifficultyLevel,
  ImportedQuestionCandidate,
  QuestionType,
} from '../src/shared/types';

export type GeminiErrorCategory =
  | 'transient_503'
  | 'quota_429'
  | 'auth_invalid'
  | 'model_unavailable'
  | 'network'
  | 'unknown';

export interface ClassifiedGeminiError {
  category: GeminiErrorCategory;
  status?: number;
  userMessage: string;
  rawMessage: string;
}

export function classifyGeminiError(err: unknown): ClassifiedGeminiError {
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = rawMessage.toLowerCase();
  const statusMatch = rawMessage.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : undefined;

  if (
    status === 503 ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return {
      category: 'transient_503',
      status: 503,
      rawMessage,
      userMessage:
        'Layanan Gemini AI sedang mengalami lonjakan permintaan (503 UNAVAILABLE). Hasil ekstraksi parser lokal tetap dipertahankan sepenuhnya.',
    };
  }

  if (
    status === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      category: 'quota_429',
      status: 429,
      rawMessage,
      userMessage:
        'Kuota Gemini AI sedang habis (429 RESOURCE_EXHAUSTED). Parser struktur lokal tetap digunakan.',
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('belum dikonfigurasi')
  ) {
    return {
      category: 'auth_invalid',
      status,
      rawMessage,
      userMessage:
        'API key Gemini tidak valid atau belum dikonfigurasi pada Settings > Secrets.',
    };
  }

  if (status === 404 || lower.includes('not_found')) {
    return {
      category: 'model_unavailable',
      status: 404,
      rawMessage,
      userMessage: 'Model Gemini yang diminta tidak tersedia (404).',
    };
  }

  if (lower.includes('fetch') || lower.includes('network') || lower.includes('timeout')) {
    return {
      category: 'network',
      rawMessage,
      userMessage: 'Koneksi ke layanan Gemini AI terganggu atau waktu habis.',
    };
  }

  return {
    category: 'unknown',
    status,
    rawMessage,
    userMessage: rawMessage,
  };
}

async function withTransient503Retry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [600, 1200];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const classified = classifyGeminiError(err);
      if (classified.category !== 'transient_503' || attempt === delays.length) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
  throw lastErr;
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  return key.length > 10 && key !== 'MY_GEMINI_API_KEY';
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi pada panel Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface GenerateQuestionsInput {
  subject: string;
  grade: number;
  topic: string;
  learningObjective: string;
  count: number;
  questionType: QuestionType | 'mixed';
  difficulty: DifficultyLevel;
  sourceMaterial: string;
  language: string;
}

export interface GeneratedQuestionOutput {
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
}

export async function generateQuestionsWithAI(
  input: GenerateQuestionsInput,
): Promise<GeneratedQuestionOutput[]> {
  const ai = getClient();
  const safeCount = Math.max(1, Math.min(15, Number(input.count) || 5));

  const systemInstruction = `Anda adalah ahli kurikulum dan pembuat soal profesional untuk Sekolah Dasar (SD Kelas 1-6) di Indonesia.
Tugas Anda adalah membuat soal edukatif yang jelas, tidak ambigu, sesuai usia siswa SD kelas ${input.grade}, dan memiliki kunci jawaban serta pembahasan yang akurat.
Jangan mengarang fakta atau sumber palsu. Gunakan bahasa ${input.language || 'Bahasa Indonesia'} yang baik, ramah siswa, dan komunikatif.`;

  const prompt = `Buatkan tepat ${safeCount} soal untuk:
- Mata Pelajaran: ${input.subject}
- Kelas: ${input.grade} SD
- Topik: ${input.topic}
- Tujuan Pembelajaran: ${input.learningObjective || 'Memahami konsep inti topik ini'}
- Jenis Soal: ${input.questionType === 'mixed' ? 'Campuran (multiple_choice, true_false, short_answer, numeric)' : input.questionType}
- Tingkat Kesulitan: ${input.difficulty}
${input.sourceMaterial ? `- Materi Sumber:\n${input.sourceMaterial.slice(0, 6000)}` : ''}

Aturan format jawaban JSON:
- type salah satu dari: "multiple_choice", "complex_multiple_choice", "true_false", "short_answer", "numeric", "matching", "ordering", "open_ended", "reading_passage".
- Untuk "multiple_choice" / "reading_passage": isi options 4 item (id "a","b","c","d", label "A","B","C","D") dan correctAnswerString berisi "a"/"b"/"c"/"d".
- Untuk "complex_multiple_choice": isi options 4 item dan correctAnswerArray berisi array id jawaban benar (misal ["a","c"]).
- Untuk "true_false": isi options [{"id":"true","label":"Benar","text":"Benar"},{"id":"false","label":"Salah","text":"Salah"}] dan correctAnswerBoolean true atau false.
- Untuk "short_answer": correctAnswerString adalah jawaban singkat utama, acceptedVariations berisi variasi jawaban yang diterima.
- Untuk "numeric": correctAnswerNumber adalah angka kunci, numericTolerance adalah toleransi (0 jika eksak).
- Untuk "matching": matchingPairs berisi 3-4 pasangan {left, right}.
- Untuk "ordering": orderingItems berisi 3-4 item berurutan dari awal ke akhir.
- Untuk "open_ended": correctAnswerString berisi rubrik/contoh jawaban benar.`;

  const response = await withTransient503Retry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: { type: Type.STRING },
              promptHtml: { type: Type.STRING },
              passageHtml: { type: Type.STRING },
              options: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    text: { type: Type.STRING },
                  },
                  required: ['id', 'label', 'text'],
                },
              },
              correctAnswerString: { type: Type.STRING },
              correctAnswerArray: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              correctAnswerBoolean: { type: Type.BOOLEAN },
              correctAnswerNumber: { type: Type.NUMBER },
              acceptedVariations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              numericTolerance: { type: Type.NUMBER },
              matchingPairs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    left: { type: Type.STRING },
                    right: { type: Type.STRING },
                  },
                  required: ['left', 'right'],
                },
              },
              orderingItems: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              explanationHtml: { type: Type.STRING },
              difficulty: { type: Type.STRING },
              points: { type: Type.INTEGER },
              durationSec: { type: Type.INTEGER },
              topic: { type: Type.STRING },
              learningObjective: { type: Type.STRING },
            },
            required: ['type', 'promptHtml', 'explanationHtml'],
          },
        },
      },
    }),
  );

  const raw = JSON.parse(response.text || '[]') as Array<Record<string, unknown>>;
  return raw.map((item) => {
    const type = normalizeQuestionType(String(item.type || 'multiple_choice'));
    let correctAnswer: unknown = item.correctAnswerString ?? '';
    if (type === 'complex_multiple_choice') {
      correctAnswer = Array.isArray(item.correctAnswerArray)
        ? item.correctAnswerArray
        : ['a'];
    } else if (type === 'true_false') {
      correctAnswer =
        typeof item.correctAnswerBoolean === 'boolean'
          ? item.correctAnswerBoolean
          : true;
    } else if (type === 'numeric') {
      correctAnswer =
        typeof item.correctAnswerNumber === 'number'
          ? item.correctAnswerNumber
          : Number(item.correctAnswerString || 0);
    } else if (type === 'ordering') {
      correctAnswer = Array.isArray(item.orderingItems) ? item.orderingItems : [];
    }

    const pairs = Array.isArray(item.matchingPairs)
      ? (item.matchingPairs as Array<{ left: string; right: string }>).map((p, idx) => ({
          id: `mp_${idx + 1}`,
          left: String(p.left || ''),
          right: String(p.right || ''),
        }))
      : [];

    return {
      type,
      promptHtml: String(item.promptHtml || ''),
      passageHtml: item.passageHtml ? String(item.passageHtml) : '',
      options: Array.isArray(item.options)
        ? (item.options as Array<{ id: string; label: string; text: string }>)
        : [],
      correctAnswer,
      acceptedVariations: Array.isArray(item.acceptedVariations)
        ? (item.acceptedVariations as string[])
        : [],
      numericTolerance: Number(item.numericTolerance ?? 0),
      matchingPairs: pairs,
      orderingItems: Array.isArray(item.orderingItems)
        ? (item.orderingItems as string[])
        : [],
      explanationHtml: String(item.explanationHtml || ''),
      difficulty: normalizeDifficulty(String(item.difficulty || input.difficulty)),
      points: Number(item.points || 100),
      durationSec: Number(item.durationSec || 30),
      topic: String(item.topic || input.topic),
      learningObjective: String(item.learningObjective || input.learningObjective || ''),
    };
  });
}

export async function interpretDocumentWithGemini(params: {
  extractedText: string;
  fileNames: string[];
  binaryParts?: Array<{ mimeType: string; base64: string; fileName: string }>;
  defaultGrade?: number;
  defaultSubject?: string;
}): Promise<ImportedQuestionCandidate[]> {
  const ai = getClient();

  const systemInstruction = `Anda adalah sistem ekstraksi soal cerdas EduZone untuk dokumen soal sekolah (SD/umum) tanpa template khusus.
Tugas Anda:
1. Baca teks hasil ekstraksi dokumen (dan gambar/PDF jika dilampirkan sebagai OCR) secara menyeluruh.
2. Identifikasi setiap soal, bacaan bersama (jika beberapa soal merujuk satu teks bacaan, sertakan passageHtml pada masing-masing soal yang merujuknya), pilihan jawaban (A/B/C/D atau angka), kunci jawaban yang benar-benar ada di dokumen, serta pembahasan jika ada.
3. JANGAN MENGARANG kunci jawaban jika kunci tidak ada dalam dokumen!
   - Jika kunci jawaban ditemukan eksplisit di dokumen/tabel kunci/bagian akhir: isi hasExplicitKey = true dan isi correctAnswer.
   - Jika kunci jawaban TIDAK ditemukan dalam dokumen: isi hasExplicitKey = false, kosongkan correctAnswer, dan boleh isi aiSuggestedAnswer sebagai saran terpisah.
4. Pertahankan makna pertanyaan dan format penting (daftar, tebal/miring HTML sederhana, angka, simbol).
5. Beri confidence (0-100) dan warnings jika soal buram, terpotong, atau meragukan.`;

  const parts: Array<Record<string, unknown>> = [];
  if (params.binaryParts && params.binaryParts.length > 0) {
    for (const bp of params.binaryParts.slice(0, 3)) {
      parts.push({
        inlineData: {
          mimeType: bp.mimeType,
          data: bp.base64,
        },
      });
    }
  }
  parts.push({
    text: `Dokumen yang diunggah: ${params.fileNames.join(', ')}
Default Kelas (jika tidak disebut di dokumen): ${params.defaultGrade ?? 4}
Default Mata Pelajaran (jika tidak disebut): ${params.defaultSubject ?? 'Umum'}

Teks & struktur hasil ekstraksi parser:
${params.extractedText.slice(0, 28000)}`,
  });

  const response = await withTransient503Retry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            numberLabel: { type: Type.STRING },
            promptHtml: { type: Type.STRING },
            passageHtml: { type: Type.STRING },
            type: { type: Type.STRING },
            options: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  label: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
                required: ['id', 'label', 'text'],
              },
            },
            hasExplicitKey: { type: Type.BOOLEAN },
            explicitKeyString: { type: Type.STRING },
            explicitKeyArray: { type: Type.ARRAY, items: { type: Type.STRING } },
            aiSuggestedKeyString: { type: Type.STRING },
            explanationHtml: { type: Type.STRING },
            subject: { type: Type.STRING },
            grade: { type: Type.INTEGER },
            topic: { type: Type.STRING },
            difficulty: { type: Type.STRING },
            confidence: { type: Type.INTEGER },
            warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['numberLabel', 'promptHtml', 'type', 'hasExplicitKey', 'confidence'],
        },
      },
    },
  }));

  const parsed = JSON.parse(response.text || '[]') as Array<Record<string, unknown>>;
  return parsed.map((item, idx) => {
    const type = normalizeQuestionType(String(item.type || 'multiple_choice'));
    const hasKey = Boolean(item.hasExplicitKey);
    const confidence = Math.max(0, Math.min(100, Number(item.confidence ?? 80)));
    const warnings = Array.isArray(item.warnings) ? item.warnings.map(String) : [];

    let correctAnswer: unknown = '';
    if (hasKey) {
      if (type === 'complex_multiple_choice') {
        correctAnswer = Array.isArray(item.explicitKeyArray)
          ? item.explicitKeyArray.map((x) => String(x).toLowerCase())
          : [String(item.explicitKeyString || '').toLowerCase()].filter(Boolean);
      } else if (type === 'true_false') {
        const s = String(item.explicitKeyString || '').toLowerCase();
        correctAnswer = s === 'true' || s === 'benar' || s === 'b';
      } else if (type === 'numeric') {
        correctAnswer = Number(String(item.explicitKeyString || '').replace(',', '.'));
      } else {
        correctAnswer = String(item.explicitKeyString || '').trim().toLowerCase();
      }
    }

    const aiSuggested = !hasKey && item.aiSuggestedKeyString
      ? String(item.aiSuggestedKeyString).trim().toLowerCase()
      : undefined;

    let extractionStatus: ImportedQuestionCandidate['extractionStatus'] = 'ok';
    if (!hasKey && type !== 'open_ended') {
      extractionStatus = 'missing_key';
    } else if (confidence < 70 || warnings.length > 0) {
      extractionStatus = 'needs_review';
    }

    return {
      tempId: `imp_${Date.now()}_${idx}`,
      numberLabel: String(item.numberLabel || idx + 1),
      promptHtml: String(item.promptHtml || ''),
      passageHtml: item.passageHtml ? String(item.passageHtml) : '',
      type,
      options: Array.isArray(item.options)
        ? (item.options as Array<{ id: string; label: string; text: string }>)
        : [],
      correctAnswer: hasKey ? correctAnswer : '',
      aiSuggestedAnswer: aiSuggested,
      aiSuggestionNotice: aiSuggested
        ? 'SARAN AI — BELUM DIVERIFIKASI'
        : undefined,
      explanationHtml: item.explanationHtml ? String(item.explanationHtml) : '',
      points: 100,
      durationSec: 30,
      difficulty: normalizeDifficulty(String(item.difficulty || 'sedang')),
      subject: String(item.subject || params.defaultSubject || 'Bahasa Indonesia'),
      grade: Math.max(1, Math.min(6, Number(item.grade || params.defaultGrade || 4))),
      topic: String(item.topic || 'Hasil Impor Dokumen'),
      extractionStatus,
      confidence,
      warnings,
      approved: extractionStatus === 'ok',
    };
  });
}

function normalizeQuestionType(raw: string): QuestionType {
  const valid: QuestionType[] = [
    'multiple_choice',
    'complex_multiple_choice',
    'true_false',
    'short_answer',
    'numeric',
    'matching',
    'ordering',
    'open_ended',
    'media_question',
    'reading_passage',
  ];
  return valid.includes(raw as QuestionType)
    ? (raw as QuestionType)
    : 'multiple_choice';
}

function normalizeDifficulty(raw: string): DifficultyLevel {
  if (raw === 'mudah' || raw === 'sedang' || raw === 'sulit') return raw;
  return 'sedang';
}
