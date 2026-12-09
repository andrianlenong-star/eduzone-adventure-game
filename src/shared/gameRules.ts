import type {
  GameMap,
  GameMode,
  PowerUpType,
  Question,
  RoomPlayer,
  RoomSettings,
  SpecialTileConfig,
  TrackShape,
} from './types';

export interface GradeOutcome {
  isCorrect: boolean;
  pendingManualReview: boolean;
  scoreRatio: number; // 0..1
  correctAnswerDisplay: string;
}

function normalizeText(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function gradeAnswer(question: Question, submitted: unknown): GradeOutcome {
  const type = question.type;

  if (type === 'open_ended') {
    const text = String(submitted ?? '').trim();
    return {
      isCorrect: text.length > 0,
      pendingManualReview: true,
      scoreRatio: text.length > 0 ? 0.5 : 0,
      correctAnswerDisplay: 'Dinilai manual oleh guru',
    };
  }

  if (type === 'true_false') {
    const expected = Boolean(
      question.correctAnswer === true ||
        normalizeText(question.correctAnswer) === 'true' ||
        normalizeText(question.correctAnswer) === 'benar',
    );
    const actual = Boolean(
      submitted === true ||
        normalizeText(submitted) === 'true' ||
        normalizeText(submitted) === 'benar',
    );
    return {
      isCorrect: actual === expected,
      pendingManualReview: false,
      scoreRatio: actual === expected ? 1 : 0,
      correctAnswerDisplay: expected ? 'Benar' : 'Salah',
    };
  }

  if (type === 'complex_multiple_choice') {
    const expectedArr = Array.isArray(question.correctAnswer)
      ? question.correctAnswer.map(String).sort()
      : [String(question.correctAnswer ?? '')].filter(Boolean);
    const actualArr = Array.isArray(submitted)
      ? submitted.map(String).sort()
      : [];
    const exact =
      expectedArr.length > 0 &&
      expectedArr.length === actualArr.length &&
      expectedArr.every((v, idx) => v === actualArr[idx]);
    return {
      isCorrect: exact,
      pendingManualReview: false,
      scoreRatio: exact ? 1 : 0,
      correctAnswerDisplay: expectedArr.join(', '),
    };
  }

  if (type === 'short_answer') {
    const actual = normalizeText(submitted);
    const candidates = [
      normalizeText(question.correctAnswer),
      ...(question.acceptedVariations ?? []).map(normalizeText),
    ].filter(Boolean);
    const isCorrect = actual.length > 0 && candidates.includes(actual);
    return {
      isCorrect,
      pendingManualReview: false,
      scoreRatio: isCorrect ? 1 : 0,
      correctAnswerDisplay: String(question.correctAnswer ?? ''),
    };
  }

  if (type === 'numeric') {
    const expectedNum = Number(
      typeof question.correctAnswer === 'object' && question.correctAnswer !== null
        ? (question.correctAnswer as { value?: unknown }).value
        : question.correctAnswer,
    );
    const tolerance = Number(
      question.numericTolerance ??
        (typeof question.correctAnswer === 'object' && question.correctAnswer !== null
          ? (question.correctAnswer as { tolerance?: unknown }).tolerance ?? 0
          : 0),
    );
    const actualNum = Number(String(submitted ?? '').replace(',', '.'));
    const isCorrect =
      Number.isFinite(expectedNum) &&
      Number.isFinite(actualNum) &&
      Math.abs(actualNum - expectedNum) <= Math.max(0, tolerance);
    return {
      isCorrect,
      pendingManualReview: false,
      scoreRatio: isCorrect ? 1 : 0,
      correctAnswerDisplay:
        tolerance > 0 ? `${expectedNum} (±${tolerance})` : String(expectedNum),
    };
  }

  if (type === 'matching') {
    const pairs = question.matchingPairs ?? [];
    const submittedMap =
      typeof submitted === 'object' && submitted !== null
        ? (submitted as Record<string, string>)
        : {};
    let matches = 0;
    for (const pair of pairs) {
      if (normalizeText(submittedMap[pair.left]) === normalizeText(pair.right)) {
        matches++;
      }
    }
    const isCorrect = pairs.length > 0 && matches === pairs.length;
    return {
      isCorrect,
      pendingManualReview: false,
      scoreRatio: pairs.length > 0 ? matches / pairs.length : 0,
      correctAnswerDisplay: pairs.map((p) => `${p.left} → ${p.right}`).join('; '),
    };
  }

  if (type === 'ordering') {
    const expectedOrder = (question.orderingItems ?? []).map(normalizeText);
    const actualOrder = Array.isArray(submitted)
      ? submitted.map(normalizeText)
      : [];
    const isCorrect =
      expectedOrder.length > 0 &&
      expectedOrder.length === actualOrder.length &&
      expectedOrder.every((item, idx) => item === actualOrder[idx]);
    return {
      isCorrect,
      pendingManualReview: false,
      scoreRatio: isCorrect ? 1 : 0,
      correctAnswerDisplay: (question.orderingItems ?? []).join(' → '),
    };
  }

  // multiple_choice, media_question, reading_passage
  const expected = normalizeText(question.correctAnswer);
  const actual = normalizeText(submitted);
  const isCorrect = expected.length > 0 && actual === expected;
  const opt = question.options.find((o) => normalizeText(o.id) === expected);
  return {
    isCorrect,
    pendingManualReview: false,
    scoreRatio: isCorrect ? 1 : 0,
    correctAnswerDisplay: opt ? `${opt.label}. ${stripHtml(opt.text)}` : String(question.correctAnswer ?? ''),
  };
}

export function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export interface MoveEvaluationInput {
  player: RoomPlayer;
  question: Question;
  grade: GradeOutcome;
  elapsedSec: number;
  usedPowerUp?: PowerUpType | null;
  settings: RoomSettings;
  map: GameMap;
}

export interface MoveEvaluationResult {
  pointsAwarded: number;
  stepsMoved: number;
  newPosition: number;
  specialTileTriggered: SpecialTileConfig | null;
  restNextTurn: boolean;
  grantSecondChance: boolean;
  consumedSecondChance: boolean;
  message: string;
  finished: boolean;
}

export function evaluateMoveAndScore(input: MoveEvaluationInput): MoveEvaluationResult {
  const { player, question, grade, elapsedSec, usedPowerUp, settings, map } = input;
  const tileCount = map.tileCount;
  const basePoints = Math.max(10, question.points || 100);

  let pointsAwarded = 0;
  let stepsMoved = 0;
  let restNextTurn = false;
  let grantSecondChance = false;
  let consumedSecondChance = false;
  let message = '';

  const safeStepsOnCorrect = Math.max(1, Number(settings.stepsOnCorrect ?? 2) || 2);
  const safePenaltyOnWrong = Math.max(0, Number(settings.penaltyOnWrong ?? 1) || 0);

  if (grade.pendingManualReview) {
    pointsAwarded = Math.round(basePoints * 0.5);
    stepsMoved = Math.max(1, Math.floor(safeStepsOnCorrect / 2));
    message = 'Jawaban terbuka tersimpan dan menunggu penilaian guru.';
  } else if (grade.isCorrect) {
    let speedBonus = 0;
    if (settings.speedBonusEnabled && question.durationSec > 0) {
      const ratio = Math.max(0, 1 - elapsedSec / question.durationSec);
      speedBonus = Math.round(basePoints * 0.3 * ratio);
    }
    const streakBonus = Math.min(50, player.streak * 10);
    pointsAwarded = basePoints + speedBonus + streakBonus;
    stepsMoved = safeStepsOnCorrect;

    if (usedPowerUp === 'double_move') {
      stepsMoved *= 2;
      message = 'Double Move aktif! Melaju dua kali lebih jauh.';
    } else if (usedPowerUp === 'bonus_points') {
      pointsAwarded += 50;
      message = 'Bonus Poin +50 aktif!';
    } else {
      message = `Jawaban benar! +${pointsAwarded} poin & maju ${stepsMoved} petak.`;
    }
  } else {
    const protectedByPowerUp =
      usedPowerUp === 'shield' || usedPowerUp === 'skip_penalty';
    if (protectedByPowerUp) {
      stepsMoved = 0;
      message = 'Perisai aktif! Kamu terhindar dari penalti mundur.';
    } else if (player.hasSecondChance) {
      consumedSecondChance = true;
      stepsMoved = 0;
      message = 'Kesempatan Kedua melindungimu dari penalti mundur!';
    } else {
      stepsMoved = -Math.abs(safePenaltyOnWrong);
      message =
        stepsMoved < 0
          ? `Jawaban kurang tepat. Mundur ${Math.abs(stepsMoved)} petak.`
          : 'Jawaban kurang tepat. Tetap di petak saat ini.';
    }
  }

  let newPosition = Math.max(0, Math.min(tileCount, player.position + stepsMoved));
  let specialTileTriggered: SpecialTileConfig | null = null;

  if (settings.specialTilesEnabled && newPosition > 0 && newPosition < tileCount) {
    const found = map.specialTiles.find((t) => t.tileIndex === newPosition);
    if (found && found.type !== 'normal') {
      specialTileTriggered = found;
      switch (found.type) {
        case 'bonus':
          pointsAwarded += found.value ?? 50;
          message += ` Petak Bonus: +${found.value ?? 50} poin!`;
          break;
        case 'gift':
          pointsAwarded += found.value ?? 75;
          message += ` Petak Hadiah: +${found.value ?? 75} poin!`;
          break;
        case 'forward': {
          const jump = found.value ?? 2;
          newPosition = Math.min(tileCount, newPosition + jump);
          stepsMoved += jump;
          message += ` Petak Maju: melompat +${jump} petak!`;
          break;
        }
        case 'back': {
          if (usedPowerUp !== 'shield') {
            const back = found.value ?? 2;
            newPosition = Math.max(0, newPosition - back);
            stepsMoved -= back;
            message += ` Petak Mundur: turun ${back} petak!`;
          } else {
            message += ' Perisai menahan efek Petak Mundur!';
          }
          break;
        }
        case 'challenge':
          pointsAwarded += 25;
          message += ' Petak Tantangan: +25 poin keberanian!';
          break;
        case 'rest':
          restNextTurn = true;
          message += ' Petak Istirahat: beristirahat sebentar!';
          break;
        case 'extra_question':
          pointsAwarded += 30;
          message += ' Petak Pertanyaan Tambahan: +30 poin!';
          break;
        case 'second_chance':
          grantSecondChance = true;
          message += ' Petak Kesempatan Kedua: perisai cadangan aktif!';
          break;
      }
    }
  }

  const finished = newPosition >= tileCount;
  if (finished) {
    message += ' Mencapai garis akhir!';
  }

  return {
    pointsAwarded,
    stepsMoved,
    newPosition,
    specialTileTriggered,
    restNextTurn,
    grantSecondChance,
    consumedSecondChance,
    message,
    finished,
  };
}

export function determineWinnerIds(
  players: RoomPlayer[],
  mode: GameMode,
  tileCount: number,
): string[] {
  if (players.length === 0) return [];
  const sorted = [...players].sort((a, b) => {
    if (mode === 'first_to_finish') {
      const aFin = a.position >= tileCount ? 1 : 0;
      const bFin = b.position >= tileCount ? 1 : 0;
      if (aFin !== bFin) return bFin - aFin;
      if (a.finishedAt && b.finishedAt) {
        return a.finishedAt.localeCompare(b.finishedAt);
      }
      if (b.position !== a.position) return b.position - a.position;
      return b.score - a.score;
    }
    if (b.score !== a.score) return b.score - a.score;
    return b.position - a.position;
  });
  return sorted.map((p) => p.id);
}

export interface TileCoord {
  index: number; // 0..tileCount (0 is start pad)
  x: number;
  y: number;
  z: number;
  angle: number;
}

export function generateTrackCoordinates(
  tileCount: number,
  shape: TrackShape,
  options?: { tileSpacing?: number; elevation?: number },
): TileCoord[] {
  const count = Math.max(20, Math.min(60, tileCount));
  const spacing = Math.max(0.75, Math.min(1.4, options?.tileSpacing ?? 1.0));
  const baseElevation = Math.max(0.02, Math.min(1.5, options?.elevation ?? 0.14));
  const coords: TileCoord[] = [];

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    let x = 0;
    let y = 0;
    let z = 0;

    if (shape === 'spiral') {
      const angle = t * Math.PI * 3.5;
      const radius = (14 - t * 9.5) * spacing;
      x = Math.cos(angle) * radius;
      z = Math.sin(angle) * radius;
      y = baseElevation + t * 2.2;
    } else if (shape === 'island_loop') {
      const angle = t * Math.PI * 1.92 - Math.PI / 2;
      x = (Math.cos(angle) * 12 + Math.sin(angle * 3) * 1.8) * spacing;
      z = (Math.sin(angle) * 9.5 + Math.cos(angle * 2) * 1.5) * spacing;
      y = baseElevation + Math.sin(t * Math.PI) * 1.35;
    } else if (shape === 'zigzag') {
      const cols = 6;
      const row = Math.floor(i / cols);
      const colRaw = i % cols;
      const col = row % 2 === 0 ? colRaw : cols - 1 - colRaw;
      x = (col - (cols - 1) / 2) * 4.2 * spacing;
      z = (row - Math.floor(count / cols) / 2) * 3.6 * spacing;
      y = baseElevation + (row % 2) * 0.22 + Math.sin(t * Math.PI) * 0.55;
    } else if (shape === 'straight') {
      x = Math.sin(t * Math.PI) * 1.4;
      z = (0.5 - t) * 28 * spacing;
      y = baseElevation + Math.sin(t * Math.PI) * 0.55;
    } else {
      // 'curved' S-curve winding path
      x = Math.sin(t * Math.PI * 3) * 9.5 * spacing;
      z = (t - 0.5) * 28 * spacing;
      y = baseElevation + Math.sin(t * Math.PI * 2) * 0.45 + t * 0.95;
    }

    coords.push({ index: i, x, y, z, angle: 0 });
  }

  for (let i = 0; i < coords.length; i++) {
    const curr = coords[i];
    const next = coords[Math.min(coords.length - 1, i + 1)];
    const prev = coords[Math.max(0, i - 1)];
    curr.angle = Math.atan2(next.x - prev.x, next.z - prev.z);
  }

  return coords;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function sanitizeBasicHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/javascript:/gi, '');
}
