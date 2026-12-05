import path from 'path';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import WordExtractor from 'word-extractor';
import type {
  ImportedQuestionCandidate,
  ImportSummary,
  QuestionOption,
} from '../src/shared/types';
import {
  classifyGeminiError,
  interpretDocumentWithGemini,
  isGeminiConfigured,
} from './geminiService';

export interface UploadedDocFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.doc',
  '.xlsx',
  '.xls',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export function validateUploadedFile(file: UploadedDocFile): string | null {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return `Format file "${file.originalname}" tidak didukung. Gunakan PDF, DOCX, DOC, XLSX, XLS, CSV, atau gambar hasil pindai.`;
  }
  if (file.size > 15 * 1024 * 1024) {
    return `Ukuran file "${file.originalname}" melebihi batas maksimal 15 MB.`;
  }
  return null;
}

interface PdfTextItemLike {
  str: string;
  hasEOL?: boolean;
  transform?: number[];
  width?: number;
}

/**
 * Reconstruct readable lines and paragraph breaks from PDF.js text items
 * using Y/X coordinates and hasEOL flags so numbered questions and A/B/C/D options remain intact.
 */
export function reconstructPdfPageLines(items: PdfTextItemLike[]): string {
  const positioned = items
    .filter((it) => typeof it.str === 'string')
    .map((it) => ({
      str: it.str,
      hasEOL: Boolean(it.hasEOL),
      x: Array.isArray(it.transform) ? Number(it.transform[4] ?? 0) : 0,
      y: Array.isArray(it.transform) ? Number(it.transform[5] ?? 0) : 0,
    }));

  if (positioned.length === 0) return '';

  // Check whether coordinates are meaningful (non-zero Y variation)
  const hasCoords = positioned.some((p) => p.y !== positioned[0].y || p.x !== positioned[0].x);
  if (!hasCoords) {
    return positioned
      .map((p) => (p.hasEOL ? `${p.str}\n` : `${p.str} `))
      .join('')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // Group into horizontal lines by Y proximity
  const rows: Array<{ y: number; items: typeof positioned }> = [];
  for (const item of positioned) {
    if (!item.str.trim() && !item.hasEOL) continue;
    let targetRow = rows.find((r) => Math.abs(r.y - item.y) <= 3.5);
    if (!targetRow) {
      targetRow = { y: item.y, items: [] };
      rows.push(targetRow);
    }
    targetRow.items.push(item);
  }

  // PDF coordinate Y increases upward -> sort descending
  rows.sort((a, b) => b.y - a.y);

  const outputLines: string[] = [];
  let prevY: number | null = null;
  const gaps: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const gap = Math.abs(rows[i - 1].y - rows[i].y);
    if (gap > 4 && gap < 80) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 14;

  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    let lineText = '';
    for (let i = 0; i < row.items.length; i++) {
      const part = row.items[i].str;
      if (!part) continue;
      if (lineText && !lineText.endsWith(' ') && !part.startsWith(' ')) {
        lineText += ' ';
      }
      lineText += part;
    }
    const trimmed = lineText.replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;

    if (prevY !== null && Math.abs(prevY - row.y) > medianGap * 1.65) {
      outputLines.push('');
    }
    outputLines.push(trimmed);
    prevY = row.y;
  }

  return outputLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function extractPdfText(
  buffer: Buffer,
): Promise<{ text: string; isScanned: boolean; pageCount: number }> {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    useWorkerFetch: false,
    verbosity: 0,
  } as Parameters<typeof pdfjsLib.getDocument>[0]);

  const pdf = await loadingTask.promise;
  const pageTexts: string[] = [];
  const totalPages = Math.min(pdf.numPages, 40);

  for (let p = 1; p <= totalPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const reconstructed = reconstructPdfPageLines(
      content.items as unknown as PdfTextItemLike[],
    );
    if (reconstructed) {
      pageTexts.push(`--- Halaman ${p} ---\n${reconstructed}`);
    }
  }

  const combined = pageTexts.join('\n\n');
  const meaningfulChars = combined
    .replace(/---\s*Halaman\s*\d+\s*---/g, '')
    .replace(/\s/g, '').length;
  const isScanned = meaningfulChars < 30;
  return { text: combined, isScanned, pageCount: pdf.numPages };
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function extractHtmlTableRows(html: string): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  const tableMatches = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  for (const tbl of tableMatches) {
    const trMatches = tbl.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    if (trMatches.length < 2) continue;

    const matrix = trMatches.map((tr) => {
      const cells = tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) ?? [];
      return cells.map((cell) => stripHtmlTags(cell).replace(/\n+/g, ' ').trim());
    });

    const firstRow = matrix[0] ?? [];
    const headerLikely = firstRow.some((c) =>
      /(soal|pertanyaan|question|opsi|pilihan|kunci|jawaban|no)/i.test(c),
    );

    if (headerLikely) {
      for (let r = 1; r < matrix.length; r++) {
        const obj: Record<string, unknown> = {};
        firstRow.forEach((h, idx) => {
          obj[h || `col_${idx}`] = matrix[r][idx] ?? '';
        });
        rows.push(obj);
      }
    } else {
      for (const cells of matrix) {
        if (cells.filter(Boolean).length >= 2) {
          const obj: Record<string, unknown> = {};
          cells.forEach((val, idx) => {
            obj[`col_${idx}`] = val;
          });
          rows.push(obj);
        }
      }
    }
  }
  return rows;
}

function detectCsvDelimiter(sample: string): string {
  const firstLines = sample.split(/\r?\n/).filter((l) => l.trim()).slice(0, 5);
  const candidates = [';', ',', '\t', '|'];
  let bestDelim = ',';
  let bestScore = -1;
  for (const d of candidates) {
    const counts = firstLines.map((l) => l.split(d).length - 1);
    const total = counts.reduce((a, b) => a + b, 0);
    if (total > bestScore) {
      bestScore = total;
      bestDelim = d;
    }
  }
  return bestDelim;
}

function parseDelimitedTextToMatrix(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function extractSpreadsheetText(
  buffer: Buffer,
  fileName: string,
): {
  rawText: string;
  rows: Array<Record<string, unknown>>;
} {
  const ext = path.extname(fileName).toLowerCase();
  const textChunks: string[] = [];
  const allRows: Array<Record<string, unknown>> = [];

  if (ext === '.csv') {
    const csvStr = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const delim = detectCsvDelimiter(csvStr);
    const matrix = parseDelimitedTextToMatrix(csvStr, delim);
    if (matrix.length > 0) {
      const headers = matrix[0];
      const looksLikeHeader = headers.some((h) =>
        /(soal|pertanyaan|question|opsi|pilihan|kunci|jawaban|mapel|kelas|a|b|c|d)/i.test(h),
      );
      const startRow = looksLikeHeader ? 1 : 0;
      for (let r = startRow; r < matrix.length; r++) {
        const obj: Record<string, unknown> = {};
        matrix[r].forEach((val, idx) => {
          const key = looksLikeHeader && headers[idx] ? headers[idx] : `col_${idx}`;
          obj[key] = val;
        });
        allRows.push(obj);
      }
      const lines = matrix
        .map((row) => row.filter(Boolean).join(' | '))
        .filter(Boolean);
      if (lines.length > 0) {
        textChunks.push(`[CSV: ${fileName}]\n${lines.join('\n')}`);
      }
    }
    return { rawText: textChunks.join('\n\n'), rows: allRows };
  }

  const workbook = XLSX.read(buffer, { type: 'buffer' });
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    if (rows.length > 0) {
      allRows.push(...rows);
    }
    const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' });
    const lines = matrix
      .map((row) => row.map((c) => String(c ?? '').trim()).filter(Boolean).join(' | '))
      .filter(Boolean);
    if (lines.length > 0) {
      textChunks.push(`[Sheet: ${sheetName} - ${fileName}]\n${lines.join('\n')}`);
    }
  }

  return { rawText: textChunks.join('\n\n'), rows: allRows };
}

function parseSpreadsheetRows(
  spreadsheetRows: Array<Record<string, unknown>>,
  defaultGrade: number,
  defaultSubject: string,
): ImportedQuestionCandidate[] {
  const candidates: ImportedQuestionCandidate[] = [];

  for (let i = 0; i < spreadsheetRows.length; i++) {
    const row = spreadsheetRows[i];
    const entries = Object.entries(row);
    const findCol = (patterns: RegExp[]): string => {
      for (const [k, v] of entries) {
        if (patterns.some((re) => re.test(k.toLowerCase().trim())) && String(v).trim()) {
          return String(v).trim();
        }
      }
      return '';
    };

    let prompt = findCol([/soal/, /pertanyaan/, /question/, /tanya/, /item/, /prompt/]);
    let optA = findCol([/^a$/, /opsi.?a/, /pilihan.?a/, /option.?a/, /jawaban.?a/]);
    let optB = findCol([/^b$/, /opsi.?b/, /pilihan.?b/, /option.?b/, /jawaban.?b/]);
    let optC = findCol([/^c$/, /opsi.?c/, /pilihan.?c/, /option.?c/, /jawaban.?c/]);
    let optD = findCol([/^d$/, /opsi.?d/, /pilihan.?d/, /option.?d/, /jawaban.?d/]);
    let rawKey = findCol([/kunci/, /answer.?key/, /^jawaban$/, /^answer$/, /^key$/]);
    const explanation = findCol([/bahas/, /penjelasan/, /explanation/, /notes/]);
    const subject = findCol([/mapel/, /mata.?pelajaran/, /subject/]) || defaultSubject;
    const gradeStr = findCol([/kelas/, /grade/]);
    const gradeNum = Number(gradeStr.replace(/\D/g, '')) || defaultGrade;

    // Headerless fallback: [no?, prompt, A, B, C, D, key?]
    if (!prompt) {
      const vals = entries.map(([, v]) => String(v ?? '').trim()).filter(Boolean);
      const firstNonNumIdx = vals.findIndex((v) => !/^\d+[.)]?$/.test(v) && v.length > 8);
      if (firstNonNumIdx >= 0) {
        prompt = vals[firstNonNumIdx];
        if (!optA && vals.length >= firstNonNumIdx + 3) {
          optA = vals[firstNonNumIdx + 1] ?? '';
          optB = vals[firstNonNumIdx + 2] ?? '';
          optC = vals[firstNonNumIdx + 3] ?? '';
          optD = vals[firstNonNumIdx + 4] ?? '';
          rawKey = rawKey || vals[firstNonNumIdx + 5] || '';
        }
      }
    }

    if (!prompt || /^(no|nomor|pertanyaan|soal)$/i.test(prompt)) continue;

    const options: QuestionOption[] = [];
    if (optA) options.push({ id: 'a', label: 'A', text: optA });
    if (optB) options.push({ id: 'b', label: 'B', text: optB });
    if (optC) options.push({ id: 'c', label: 'C', text: optC });
    if (optD) options.push({ id: 'd', label: 'D', text: optD });

    const cleanKey = rawKey.trim().toLowerCase();
    const matchedOpt = options.find(
      (o) =>
        o.id === cleanKey ||
        o.label.toLowerCase() === cleanKey ||
        o.text.toLowerCase() === cleanKey,
    );
    const resolvedKey = matchedOpt ? matchedOpt.id : cleanKey;
    const hasKey = resolvedKey.length > 0;
    const type = options.length >= 2 ? 'multiple_choice' : 'short_answer';

    candidates.push({
      tempId: `imp_row_${Date.now()}_${i}`,
      numberLabel: String(candidates.length + 1),
      promptHtml: `<p>${escapeHtml(prompt)}</p>`,
      type,
      options,
      correctAnswer: hasKey ? resolvedKey : '',
      explanationHtml: explanation ? `<p>${escapeHtml(explanation)}</p>` : '',
      points: 100,
      durationSec: 30,
      difficulty: 'sedang',
      subject,
      grade: Math.max(1, Math.min(6, gradeNum)),
      topic: 'Impor Tabel',
      extractionStatus: hasKey ? 'ok' : 'missing_key',
      confidence: hasKey ? 92 : 78,
      warnings: hasKey ? [] : ['BELUM ADA KUNCI JAWABAN'],
      approved: hasKey,
    });
  }

  return candidates;
}

/**
 * Extract options whether multiline OR inline on the same line:
 * e.g. "A. Satu  B. Dua  C. Tiga  D. Empat"
 */
function extractOptionsFromBlock(body: string): {
  promptText: string;
  options: QuestionOption[];
  remainderAfterOptions: string;
} {
  // Strip trailing Kunci/Jawaban/Pembahasan lines before parsing options
  const footerSplit = body.split(
    /\n\s*(?:kunci(?:\s+jawaban)?|jawaban|pembahasan)\s*[:\-]/i,
  );
  const mainBody = footerSplit[0] ?? body;
  const footerPart = footerSplit.length > 1 ? body.slice(mainBody.length) : '';

  // Match option markers at start of line or after >= 1 space: A. / A) / (A) / a. / a)
  const markerRegex =
    /(?:^|\n|[ \t]{1,})[(]?([A-Ea-e])[.)]\s+/g;
  const markers: Array<{ letter: string; matchIndex: number; textStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(mainBody)) !== null) {
    const letter = m[1].toUpperCase();
    // Ensure sequence looks like A, B, C... rather than stray letter inside a sentence
    const expectedNext = String.fromCharCode(65 + markers.length);
    if (markers.length === 0 && letter !== 'A') continue;
    if (markers.length > 0 && letter !== expectedNext && letter.charCodeAt(0) <= markers[markers.length - 1].letter.charCodeAt(0)) {
      continue;
    }
    markers.push({
      letter,
      matchIndex: m.index,
      textStart: m.index + m[0].length,
    });
  }

  if (markers.length < 2) {
    return {
      promptText: mainBody.trim(),
      options: [],
      remainderAfterOptions: footerPart,
    };
  }

  const promptText = mainBody.slice(0, markers[0].matchIndex).trim();
  const options: QuestionOption[] = markers.map((mk, idx) => {
    const end = idx + 1 < markers.length ? markers[idx + 1].matchIndex : mainBody.length;
    const rawOpt = mainBody
      .slice(mk.textStart, end)
      .replace(/\s+/g, ' ')
      .trim();
    return {
      id: mk.letter.toLowerCase(),
      label: mk.letter,
      text: rawOpt,
    };
  });

  return {
    promptText,
    options,
    remainderAfterOptions: footerPart,
  };
}

/**
 * Deterministic local structural parser for PDF, Word, Excel, CSV, and plain text.
 * Runs BEFORE Gemini and guarantees readable documents produce actionable candidates.
 */
export function heuristicParseQuestions(
  rawText: string,
  spreadsheetRows: Array<Record<string, unknown>>,
  defaultGrade = 4,
  defaultSubject = 'Bahasa Indonesia',
): ImportedQuestionCandidate[] {
  const candidates: ImportedQuestionCandidate[] = [];

  // 1) Spreadsheet / DOCX table rows
  if (spreadsheetRows.length > 0) {
    const rowCandidates = parseSpreadsheetRows(
      spreadsheetRows,
      defaultGrade,
      defaultSubject,
    );
    candidates.push(...rowCandidates);
  }

  const cleanedText = rawText
    .replace(/\r\n/g, '\n')
    .replace(/^---\s*Halaman\s*\d+\s*---$/gm, '')
    .trim();

  if (!cleanedText) return candidates;

  // 2) Separate explicit Answer Key / Pembahasan section if present near end of document
  let bodyText = cleanedText;
  let keySectionText = '';
  const keyHeaderMatch = cleanedText.match(
    /(?:^|\n)\s*(?:kunci\s+jawaban|daftar\s+kunci|answer\s+key)\b[^\n]*/i,
  );
  if (keyHeaderMatch && keyHeaderMatch.index !== undefined) {
    keySectionText = cleanedText.slice(keyHeaderMatch.index);
    bodyText = cleanedText.slice(0, keyHeaderMatch.index).trim();
  }

  const keyMap = new Map<string, string>();
  const keySearchSource = keySectionText || cleanedText;
  const keyPairRegex =
    /(?:^|[\n,;\s])\s*(?:no\.?\s*)?(\d{1,3})\s*[.:)\-]\s*([A-Ea-e]|Benar|Salah)\b/gi;
  let km: RegExpExecArray | null;
  while ((km = keyPairRegex.exec(keySearchSource)) !== null) {
    // Only record from explicit key section or explicit Kunci lines
    const prefixWindow = keySearchSource.slice(Math.max(0, km.index - 24), km.index);
    if (keySectionText || /(?:kunci|jawaban)/i.test(prefixWindow)) {
      keyMap.set(km[1], km[2].toLowerCase());
    }
  }

  // 3) Split numbered question blocks: "1.", "1)", "(1)", "No. 1", "Soal 1"
  const numberedSplitRegex =
    /(?=(?:^|\n)\s*(?:(?:no\.?|soal)\s*)?(?:\(\d{1,3}\)|\d{1,3}\s*[.)])\s+)/gi;
  const rawBlocks = bodyText
    .split(numberedSplitRegex)
    .map((b) => b.trim())
    .filter((b) => b.length > 4);

  let activePassage = '';

  for (let i = 0; i < rawBlocks.length; i++) {
    const block = rawBlocks[i];

    // Check if this block is a standalone reading passage preamble before questions
    if (
      /^(?:bacalah\s+(?:teks|paragraf|cerita|bacaan)|teks\s+berikut\s+untuk\s+soal)/i.test(
        block,
      ) &&
      !/^\s*\d+[.)]/.test(block)
    ) {
      activePassage = block;
      continue;
    }

    const numMatch = block.match(
      /^(?:(?:no\.?|soal)\s*)?(?:\((\d{1,3})\)|(\d{1,3})\s*[.)])\s+([\s\S]*)/i,
    );
    if (!numMatch) continue;

    const num = numMatch[1] || numMatch[2];
    const body = numMatch[3].trim();
    if (!body) continue;

    const { promptText, options, remainderAfterOptions } = extractOptionsFromBlock(body);
    if (!promptText || promptText.length < 3) continue;

    // Inline key & explanation
    const inlineKeyMatch = (body + '\n' + remainderAfterOptions).match(
      /(?:kunci(?:\s+jawaban)?|jawaban)\s*[:\-]\s*([A-Ea-e]|Benar|Salah|[^\n]+)/i,
    );
    const explMatch = (body + '\n' + remainderAfterOptions).match(
      /pembahasan\s*[:\-]\s*([^\n]+)/i,
    );

    let keyVal = '';
    if (inlineKeyMatch) {
      const rawK = inlineKeyMatch[1].trim();
      const singleLetter = rawK.match(/^([A-Ea-e])\b/i);
      keyVal = singleLetter ? singleLetter[1].toLowerCase() : rawK.toLowerCase();
    } else {
      keyVal = keyMap.get(num) ?? '';
    }

    const hasKey = keyVal.length > 0;
    const isTrueFalse =
      /^(benar|salah)$/i.test(keyVal) ||
      (/\bbenar\b/i.test(promptText) && /\bsalah\b/i.test(promptText) && options.length === 0);

    const type = isTrueFalse
      ? 'true_false'
      : options.length >= 2
        ? activePassage
          ? 'reading_passage'
          : 'multiple_choice'
        : 'short_answer';

    let normalizedKey: unknown = hasKey ? keyVal : '';
    if (type === 'true_false' && hasKey) {
      normalizedKey = keyVal === 'benar' || keyVal === 'true' || keyVal === 'b';
    }

    const finalOptions: QuestionOption[] =
      type === 'true_false' && options.length === 0
        ? [
            { id: 'true', label: 'Benar', text: 'Benar' },
            { id: 'false', label: 'Salah', text: 'Salah' },
          ]
        : options;

    const lowConfidence = options.length === 0 && promptText.length < 15;
    const extractionStatus: ImportedQuestionCandidate['extractionStatus'] = !hasKey
      ? 'missing_key'
      : lowConfidence
        ? 'needs_review'
        : 'ok';

    const warnings: string[] = [];
    if (!hasKey) warnings.push('BELUM ADA KUNCI JAWABAN');
    if (lowConfidence) warnings.push('Teks soal terlalu singkat, mohon periksa kembali');

    candidates.push({
      tempId: `imp_txt_${Date.now()}_${candidates.length}`,
      numberLabel: num,
      promptHtml: `<p>${escapeHtml(promptText)}</p>`,
      passageHtml: activePassage ? `<p>${escapeHtml(activePassage)}</p>` : undefined,
      type,
      options: finalOptions,
      correctAnswer: normalizedKey,
      explanationHtml: explMatch ? `<p>${escapeHtml(explMatch[1].trim())}</p>` : '',
      points: 100,
      durationSec: 30,
      difficulty: 'sedang',
      subject: defaultSubject,
      grade: defaultGrade,
      topic: 'Hasil Impor Dokumen',
      extractionStatus,
      confidence: hasKey ? (lowConfidence ? 65 : 88) : 74,
      warnings,
      approved: extractionStatus === 'ok',
    });
  }

  // 4) Unnumbered fallback: never return 0 if readable question paragraphs exist!
  if (candidates.length === 0 && bodyText.length > 20) {
    const paragraphs = bodyText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 12 && !/^\[?(?:File|Sheet|CSV)/i.test(p));

    for (let i = 0; i < Math.min(paragraphs.length, 40); i++) {
      const p = paragraphs[i];
      const { promptText, options } = extractOptionsFromBlock(p);
      if (promptText.length < 8) continue;
      const looksQuestionLike =
        promptText.includes('?') ||
        promptText.includes('...') ||
        promptText.includes('___') ||
        options.length >= 2;
      if (!looksQuestionLike && paragraphs.length > 3) continue;

      candidates.push({
        tempId: `imp_para_${Date.now()}_${i}`,
        numberLabel: String(candidates.length + 1),
        promptHtml: `<p>${escapeHtml(promptText)}</p>`,
        type: options.length >= 2 ? 'multiple_choice' : 'short_answer',
        options,
        correctAnswer: '',
        explanationHtml: '',
        points: 100,
        durationSec: 30,
        difficulty: 'sedang',
        subject: defaultSubject,
        grade: defaultGrade,
        topic: 'Hasil Impor Dokumen',
        extractionStatus: 'needs_review',
        confidence: options.length >= 2 ? 72 : 58,
        warnings: [
          'Format tanpa nomor soal standar — PERLU PEMERIKSAAN',
          'BELUM ADA KUNCI JAWABAN',
        ],
        approved: false,
      });
    }
  }

  return candidates;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function processImportedDocuments(params: {
  files: UploadedDocFile[];
  defaultGrade?: number;
  defaultSubject?: string;
}): Promise<{
  candidates: ImportedQuestionCandidate[];
  summary: ImportSummary;
  usedAi: boolean;
  aiAvailable: boolean;
}> {
  const fileNames: string[] = [];
  const extractedSections: string[] = [];
  const spreadsheetRows: Array<Record<string, unknown>> = [];
  const binaryParts: Array<{ mimeType: string; base64: string; fileName: string }> = [];
  const embeddedImages: string[] = [];
  const diagnostics: string[] = [];
  let parsedFilesCount = 0;
  let ocrRequiredFilesCount = 0;

  for (const file of params.files) {
    const validationErr = validateUploadedFile(file);
    if (validationErr) {
      throw new Error(validationErr);
    }

    fileNames.push(file.originalname);
    const ext = path.extname(file.originalname).toLowerCase();

    if (ext === '.pdf') {
      try {
        const pdfRes = await extractPdfText(file.buffer);
        if (pdfRes.isScanned) {
          ocrRequiredFilesCount += 1;
          binaryParts.push({
            mimeType: 'application/pdf',
            base64: file.buffer.toString('base64'),
            fileName: file.originalname,
          });
          diagnostics.push(
            `PDF "${file.originalname}" (${pdfRes.pageCount} halaman) tidak memiliki lapisan teks yang dapat disalin (terdeteksi sebagai PDF pindai/gambar).`,
          );
          extractedSections.push(
            `[Dokumen PDF Pindai/Gambar: ${file.originalname} - memerlukan OCR]`,
          );
        } else {
          parsedFilesCount += 1;
          extractedSections.push(`[File PDF: ${file.originalname}]\n${pdfRes.text}`);
        }
      } catch (err) {
        const msg = (err as Error).message || '';
        if (/password|encrypted/i.test(msg)) {
          diagnostics.push(
            `PDF "${file.originalname}" dilindungi kata sandi/enkripsi sehingga tidak dapat dibaca.`,
          );
        } else {
          diagnostics.push(
            `PDF "${file.originalname}" mengalami kendala baca: ${msg}`,
          );
        }
      }
    } else if (ext === '.docx') {
      try {
        const htmlResult = await mammoth.convertToHtml(
          { buffer: file.buffer },
          {
            convertImage: mammoth.images.imgElement(async (image) => {
              const b64 = await image.read('base64');
              const url = `data:${image.contentType};base64,${b64}`;
              if (embeddedImages.length < 10) embeddedImages.push(url);
              return { src: url };
            }),
          },
        );
        const textResult = await mammoth.extractRawText({ buffer: file.buffer });
        const tableRows = extractHtmlTableRows(htmlResult.value);
        if (tableRows.length > 0) {
          spreadsheetRows.push(...tableRows);
        }
        if (textResult.value.trim() || tableRows.length > 0) {
          parsedFilesCount += 1;
        }
        extractedSections.push(
          `[File DOCX: ${file.originalname}]\n${textResult.value}`,
        );
      } catch (err) {
        diagnostics.push(
          `DOCX "${file.originalname}" gagal dibaca: ${(err as Error).message}`,
        );
      }
    } else if (ext === '.doc') {
      try {
        const extractor = new WordExtractor();
        const doc = await extractor.extract(file.buffer);
        const body = doc.getBody();
        if (body.trim()) {
          parsedFilesCount += 1;
          extractedSections.push(`[File DOC: ${file.originalname}]\n${body}`);
        } else {
          diagnostics.push(
            `File .doc "${file.originalname}" tidak berisi teks terbaca. Konversikan ke .docx atau .pdf jika dokumen memakai format biner lama.`,
          );
        }
      } catch (err) {
        diagnostics.push(
          `File .doc "${file.originalname}" gagal dibaca (${(err as Error).message}). Disarankan menyimpan ulang sebagai .docx.`,
        );
      }
    } else if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
      try {
        const sheetRes = extractSpreadsheetText(file.buffer, file.originalname);
        spreadsheetRows.push(...sheetRes.rows);
        if (sheetRes.rows.length > 0 || sheetRes.rawText.trim()) {
          parsedFilesCount += 1;
        }
        extractedSections.push(sheetRes.rawText);
      } catch (err) {
        diagnostics.push(
          `Spreadsheet "${file.originalname}" gagal dibaca: ${(err as Error).message}`,
        );
      }
    } else if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      ocrRequiredFilesCount += 1;
      const mime =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      binaryParts.push({
        mimeType: mime,
        base64: file.buffer.toString('base64'),
        fileName: file.originalname,
      });
      extractedSections.push(`[Gambar Soal OCR: ${file.originalname}]`);
    }
  }

  const combinedText = extractedSections.join('\n\n');
  const aiAvailable = isGeminiConfigured();

  // STEP 1 (PRIMARY): Always run local structural parser first!
  const localCandidates = heuristicParseQuestions(
    combinedText,
    spreadsheetRows,
    params.defaultGrade ?? 4,
    params.defaultSubject ?? 'Bahasa Indonesia',
  );

  let candidates: ImportedQuestionCandidate[] = localCandidates;
  let usedAi = false;
  let aiStatusNotice: string | undefined;
  let ocrNotice: string | undefined;

  if (ocrRequiredFilesCount > 0 && !aiAvailable) {
    ocrNotice =
      'Dokumen pindai/gambar memerlukan OCR melalui Gemini AI (GEMINI_API_KEY belum aktif pada Settings > Secrets).';
  }

  // STEP 2 (OPTIONAL AI ENHANCEMENT / OCR):
  // Call Gemini ONLY if configured AND (OCR binary parts exist OR local parser found 0 items on non-empty text)
  const shouldCallAi =
    aiAvailable &&
    (binaryParts.length > 0 ||
      (localCandidates.length === 0 && combinedText.trim().length > 25));

  if (shouldCallAi) {
    try {
      const aiCandidates = await interpretDocumentWithGemini({
        extractedText: combinedText,
        fileNames,
        binaryParts,
        defaultGrade: params.defaultGrade,
        defaultSubject: params.defaultSubject,
      });
      if (aiCandidates.length > 0) {
        // Merge: keep local candidates if local found more complete text items, or use AI for OCR/fallback
        if (localCandidates.length === 0 || binaryParts.length > 0) {
          candidates =
            localCandidates.length > 0
              ? [...localCandidates, ...aiCandidates]
              : aiCandidates;
        }
        usedAi = true;
      }
    } catch (err) {
      const classified = classifyGeminiError(err);
      aiStatusNotice = classified.userMessage;
      diagnostics.push(classified.userMessage);
      if (ocrRequiredFilesCount > 0 && localCandidates.length === 0) {
        ocrNotice =
          'File pindai/gambar membutuhkan layanan OCR Gemini, namun saat ini layanan AI tidak tersedia. Coba lagi beberapa saat atau unggah PDF teks/DOCX/Excel.';
      }
    }
  }

  if (candidates.length === 0 && diagnostics.length === 0) {
    diagnostics.push(
      'Tidak ada pola soal atau teks yang dapat diekstrak dari dokumen yang diunggah.',
    );
  }

  const summary: ImportSummary = {
    uploadedFilesCount: params.files.length,
    parsedFilesCount,
    ocrRequiredFilesCount,
    totalDetected: candidates.length,
    successCount: candidates.filter((c) => c.extractionStatus === 'ok').length,
    needsReviewCount: candidates.filter((c) => c.extractionStatus === 'needs_review').length,
    missingKeyCount: candidates.filter((c) => c.extractionStatus === 'missing_key').length,
    failedCount: candidates.filter((c) => c.extractionStatus === 'failed').length,
    savedCount: 0,
    fileNames,
    ocrNotice,
    aiStatusNotice,
    diagnostics,
  };

  return { candidates, summary, usedAi, aiAvailable };
}
