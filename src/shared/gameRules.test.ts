import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gradeAnswer,
  evaluateMoveAndScore,
  determineWinnerIds,
  generateTrackCoordinates,
} from './gameRules';
import { BUILTIN_ENVIRONMENT_IMAGES, MAP_THEME_INFO, resolveMapSettings } from './avatars';
import type { GameMap, Question, RoomPlayer, RoomSettings } from './types';

const baseQuestion: Question = {
  id: 'q1',
  teacherId: 't1',
  type: 'multiple_choice',
  promptHtml: '<p>Berapa hasil 6 x 7?</p>',
  options: [
    { id: 'a', label: 'A', text: '36' },
    { id: 'b', label: 'B', text: '42' },
    { id: 'c', label: 'C', text: '48' },
  ],
  correctAnswer: 'b',
  points: 100,
  durationSec: 30,
  difficulty: 'mudah',
  subject: 'Matematika',
  grade: 3,
  semester: 1,
  topic: 'Perkalian',
  curriculum: 'Kurikulum Merdeka',
  tags: [],
  isFavorite: false,
  status: 'verified',
  createdAt: '',
  updatedAt: '',
};

const baseSettings: RoomSettings = {
  mode: 'first_to_finish',
  pacing: 'self_paced',
  stepsOnCorrect: 2,
  penaltyOnWrong: 1,
  speedBonusEnabled: true,
  specialTilesEnabled: true,
  powerUpsEnabled: true,
  maxPlayers: 35,
  maxAttempts: 1,
  shuffleQuestions: false,
  shuffleOptions: false,
  hideAnswerKeys: true,
  defaultTimeLimitSec: 30,
};

const baseMap: GameMap = {
  id: 'm1',
  teacherId: 't1',
  name: 'Peta Uji',
  theme: 'fantasy',
  tileCount: 24,
  trackShape: 'curved',
  primaryColor: '#2563eb',
  accentColor: '#f59e0b',
  decorDensity: 'normal',
  specialTiles: [
    { tileIndex: 2, type: 'bonus', value: 50 },
    { tileIndex: 4, type: 'forward', value: 3 },
    { tileIndex: 5, type: 'back', value: 2 },
  ],
  createdAt: '',
};

const basePlayer: RoomPlayer = {
  id: 'p1',
  name: 'Budi',
  avatarId: 'av_harimau',
  color: '#2563eb',
  position: 0,
  score: 0,
  correctCount: 0,
  wrongCount: 0,
  streak: 0,
  currentQuestionIndex: 0,
  connected: true,
  powerUps: {
    double_move: 1,
    extra_time: 1,
    shield: 1,
    skip_penalty: 1,
    bonus_points: 1,
  },
};

test('grades multiple choice, complex multiple choice, true/false, short answer, numeric, matching, ordering', () => {
  assert.equal(gradeAnswer(baseQuestion, 'b').isCorrect, true);
  assert.equal(gradeAnswer(baseQuestion, 'a').isCorrect, false);

  const cmc: Question = { ...baseQuestion, type: 'complex_multiple_choice', correctAnswer: ['a', 'c'] };
  assert.equal(gradeAnswer(cmc, ['c', 'a']).isCorrect, true);
  assert.equal(gradeAnswer(cmc, ['a']).isCorrect, false);

  const tf: Question = { ...baseQuestion, type: 'true_false', correctAnswer: true };
  assert.equal(gradeAnswer(tf, true).isCorrect, true);
  assert.equal(gradeAnswer(tf, false).isCorrect, false);

  const sa: Question = {
    ...baseQuestion,
    type: 'short_answer',
    correctAnswer: 'Jakarta',
    acceptedVariations: ['DKI Jakarta'],
  };
  assert.equal(gradeAnswer(sa, '  dki jakarta ').isCorrect, true);
  assert.equal(gradeAnswer(sa, 'Bandung').isCorrect, false);

  const num: Question = { ...baseQuestion, type: 'numeric', correctAnswer: 3.14, numericTolerance: 0.05 };
  assert.equal(gradeAnswer(num, '3.15').isCorrect, true);
  assert.equal(gradeAnswer(num, '3.50').isCorrect, false);

  const match: Question = {
    ...baseQuestion,
    type: 'matching',
    matchingPairs: [
      { id: '1', left: 'Segitiga', right: '3 sisi' },
      { id: '2', left: 'Persegi', right: '4 sisi' },
    ],
  };
  assert.equal(gradeAnswer(match, { Segitiga: '3 sisi', Persegi: '4 sisi' }).isCorrect, true);

  const order: Question = {
    ...baseQuestion,
    type: 'ordering',
    orderingItems: ['Akar', 'Batang', 'Daun'],
  };
  assert.equal(gradeAnswer(order, ['Akar', 'Batang', 'Daun']).isCorrect, true);
  assert.equal(gradeAnswer(order, ['Daun', 'Batang', 'Akar']).isCorrect, false);
});

test('evaluateMoveAndScore applies special tiles and double_move power-up', () => {
  const grade = gradeAnswer(baseQuestion, 'b');
  const res1 = evaluateMoveAndScore({
    player: basePlayer,
    question: baseQuestion,
    grade,
    elapsedSec: 5,
    settings: baseSettings,
    map: baseMap,
  });
  // moves 2 tiles -> lands on bonus tile (+50)
  assert.equal(res1.newPosition, 2);
  assert.ok(res1.pointsAwarded >= 150);
  assert.equal(res1.specialTileTriggered?.type, 'bonus');

  const res2 = evaluateMoveAndScore({
    player: basePlayer,
    question: baseQuestion,
    grade,
    elapsedSec: 5,
    usedPowerUp: 'double_move',
    settings: baseSettings,
    map: baseMap,
  });
  // double_move moves 4 tiles -> lands on forward (+3) -> position 7
  assert.equal(res2.newPosition, 7);
});

test('shield prevents wrong answer penalty', () => {
  const grade = gradeAnswer(baseQuestion, 'a');
  const res = evaluateMoveAndScore({
    player: { ...basePlayer, position: 5 },
    question: baseQuestion,
    grade,
    elapsedSec: 10,
    usedPowerUp: 'shield',
    settings: baseSettings,
    map: baseMap,
  });
  assert.equal(res.newPosition, 5);
  assert.equal(res.stepsMoved, 0);
});

test('determineWinnerIds ranks first_to_finish vs highest_score', () => {
  const pA: RoomPlayer = { ...basePlayer, id: 'a', position: 24, score: 200, finishedAt: '2026-01-01T10:00:05Z' };
  const pB: RoomPlayer = { ...basePlayer, id: 'b', position: 20, score: 500 };
  assert.deepEqual(determineWinnerIds([pB, pA], 'first_to_finish', 24), ['a', 'b']);
  assert.deepEqual(determineWinnerIds([pB, pA], 'highest_score', 24), ['b', 'a']);
});

test('generateTrackCoordinates generates bounded coordinates for all track shapes', () => {
  for (const shape of ['curved', 'spiral', 'island_loop', 'zigzag'] as const) {
    const coords = generateTrackCoordinates(30, shape);
    assert.equal(coords.length, 31);
    for (const c of coords) {
      assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z));
    }
  }
});

import {
  heuristicParseQuestions,
  processImportedDocuments,
  reconstructPdfPageLines,
} from '../../server/importer';
import { classifyGeminiError } from '../../server/geminiService';

test('heuristicParseQuestions parses template-free spreadsheet rows and numbered text blocks', () => {
  const rows = [
    {
      Pertanyaan: 'Ibu kota Indonesia adalah',
      'Opsi A': 'Bandung',
      'Opsi B': 'Jakarta',
      Kunci: 'Jakarta',
      Kelas: 'Kelas 4',
    },
  ];
  const parsedRows = heuristicParseQuestions('', rows, 4, 'Pendidikan Pancasila');
  assert.equal(parsedRows.length, 1);
  assert.equal(parsedRows[0].correctAnswer, 'b');
  assert.equal(parsedRows[0].extractionStatus, 'ok');

  const rawText = `1. Hasil 5 + 7 adalah...\nA. 10\nB. 12\nC. 14\nKunci: B\n2. Planet terdekat matahari adalah...\nA. Mars\nB. Merkurius`;
  const parsedText = heuristicParseQuestions(rawText, [], 3, 'Matematika');
  assert.equal(parsedText.length, 2);
  assert.equal(parsedText[0].correctAnswer, 'b');
  assert.equal(parsedText[1].extractionStatus, 'missing_key');
});

test('reconstructPdfPageLines sorts Y/X coordinates and heuristicParseQuestions extracts inline options + answer key section', () => {
  const reconstructed = reconstructPdfPageLines([
    { str: '1. Ibu kota Jawa Barat adalah...', transform: [1, 0, 0, 1, 50, 720] },
    { str: 'A. Surabaya   B. Bandung', transform: [1, 0, 0, 1, 50, 700] },
    { str: 'C. Medan      D. Semarang', transform: [1, 0, 0, 1, 50, 682] },
    { str: '2. Lambang sila ke-1 Pancasila adalah...', transform: [1, 0, 0, 1, 50, 650] },
    { str: 'a. Bintang  b. Rantai  c. Pohon Beringin', transform: [1, 0, 0, 1, 50, 632] },
    { str: 'Kunci Jawaban:', transform: [1, 0, 0, 1, 50, 590] },
    { str: '1. B   2. A', transform: [1, 0, 0, 1, 50, 572] },
  ]);

  assert.match(reconstructed, /1\. Ibu kota Jawa Barat/);
  const parsed = heuristicParseQuestions(reconstructed, [], 5, 'Pendidikan Pancasila');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].options.length, 4);
  assert.equal(parsed[0].correctAnswer, 'b');
  assert.equal(parsed[1].options.length, 3);
  assert.equal(parsed[1].correctAnswer, 'a');
});

test('processImportedDocuments parses semicolon CSV locally without needing Gemini', async () => {
  const csvContent = [
    'No;Soal;Pilihan A;Pilihan B;Pilihan C;Pilihan D;Jawaban',
    '1;Hewan pemakan tumbuhan disebut;Karnivora;Herbivora;Omnivora;Insektivora;B',
    '2;Hasil dari 12 x 4 adalah;36;44;48;52;C',
  ].join('\n');

  const result = await processImportedDocuments({
    files: [
      {
        originalname: 'latihan_ipa.csv',
        mimetype: 'text/csv',
        size: Buffer.byteLength(csvContent, 'utf8'),
        buffer: Buffer.from(csvContent, 'utf8'),
      },
    ],
    defaultGrade: 5,
    defaultSubject: 'IPAS (IPA & IPS)',
  });

  assert.equal(result.summary.totalDetected, 2);
  assert.equal(result.summary.successCount, 2);
  assert.equal(result.candidates[0].correctAnswer, 'b');
  assert.equal(result.candidates[1].correctAnswer, 'c');
});

test('classifyGeminiError detects 503 UNAVAILABLE and 429 quota limits cleanly', () => {
  const err503 = classifyGeminiError(
    new Error('503 UNAVAILABLE: This model is currently experiencing high demand.'),
  );
  assert.equal(err503.category, 'transient_503');
  assert.equal(err503.status, 503);

  const err429 = classifyGeminiError(
    new Error('429 RESOURCE_EXHAUSTED: Quota exceeded'),
  );
  assert.equal(err429.category, 'quota_429');
  assert.equal(err429.status, 429);
});

test('new realistic 3D map themes produce finite coordinates across all track shapes including straight', () => {
  for (const shape of ['curved', 'straight', 'spiral', 'island_loop', 'zigzag'] as const) {
    const coords = generateTrackCoordinates(28, shape, { tileSpacing: 1.15, elevation: 0.4 });
    assert.equal(coords.length, 29);
    assert.ok(coords.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z)));
  }

  const straight = generateTrackCoordinates(10, 'straight', { tileSpacing: 1.2, elevation: 0.5 });
  assert.ok(straight[10].x > straight[0].x);
  assert.ok(straight[10].y >= straight[0].y);
});

import fs from 'node:fs';
import path from 'node:path';

test('all 11 map themes and built-in environment assets resolve cleanly and exist on disk', () => {
  assert.ok(BUILTIN_ENVIRONMENT_IMAGES.length >= 9);
  for (const img of BUILTIN_ENVIRONMENT_IMAGES) {
    assert.ok(img.url.startsWith('/assets/') || img.url.startsWith('/src/assets/'));
    const diskPath = img.url.startsWith('/assets/')
      ? path.join(process.cwd(), 'public', img.url.slice(1))
      : path.join(process.cwd(), img.url.slice(1));
    assert.ok(fs.existsSync(diskPath), `Asset missing on disk: ${diskPath}`);
  }

  for (const [themeKey, info] of Object.entries(MAP_THEME_INFO)) {
    assert.ok(info.defaultEnvImageUrl.length > 0, `Missing defaultEnvImageUrl for ${themeKey}`);
    const resolved = resolveMapSettings({
      ...baseMap,
      theme: themeKey as GameMap['theme'],
    });
    assert.equal(resolved.environmentImageUrl, info.defaultEnvImageUrl);
    assert.equal(resolved.lightingSettings.preset, info.defaultLightingPreset);
    assert.equal(resolved.terrainSettings.surfaceStyle, info.defaultSurfaceStyle);
    assert.equal(resolved.pathSettings.materialFinish, info.defaultPathFinish);
    assert.equal(resolved.tileSettings.tileStyle, info.defaultTileStyle);
  }
});

test('evaluateMoveAndScore moves forward on correct answers and backward on wrong answers', () => {
  const startPlayer: RoomPlayer = {
    id: 'p_move',
    name: 'Siswa Uji',
    avatarId: 'av_harimau',
    color: '#2563EB',
    position: 0,
    score: 0,
    correctCount: 0,
    wrongCount: 0,
    streak: 0,
    currentQuestionIndex: 0,
    connected: true,
    powerUps: { double_move: 1, extra_time: 1, shield: 1, skip_penalty: 1, bonus_points: 1 },
  };
  const plainMap: GameMap = { ...baseMap, specialTiles: [] };

  const forwardMove = evaluateMoveAndScore({
    player: startPlayer,
    question: baseQuestion,
    grade: gradeAnswer(baseQuestion, 'b'),
    elapsedSec: 3,
    settings: baseSettings,
    map: plainMap,
  });
  assert.equal(forwardMove.stepsMoved, 2);
  assert.equal(forwardMove.newPosition, 2);

  const backwardMove = evaluateMoveAndScore({
    player: { ...startPlayer, position: forwardMove.newPosition },
    question: baseQuestion,
    grade: gradeAnswer(baseQuestion, 'a'),
    elapsedSec: 3,
    settings: baseSettings,
    map: plainMap,
  });
  assert.equal(backwardMove.stepsMoved, -1);
  assert.equal(backwardMove.newPosition, 1);

  const clampedAtZero = evaluateMoveAndScore({
    player: startPlayer,
    question: baseQuestion,
    grade: gradeAnswer(baseQuestion, 'a'),
    elapsedSec: 3,
    settings: baseSettings,
    map: plainMap,
  });
  assert.equal(clampedAtZero.stepsMoved, -1);
  assert.equal(clampedAtZero.newPosition, 0);
});
