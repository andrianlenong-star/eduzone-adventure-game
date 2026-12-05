import crypto from 'crypto';
import type { Server as HttpServer } from 'http';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import {
  determineWinnerIds,
  evaluateMoveAndScore,
  generateRoomCode,
  gradeAnswer,
} from '../src/shared/gameRules';
import type {
  AnswerResult,
  AnswerSubmissionPayload,
  GameMap,
  GameRoomState,
  PowerUpType,
  Question,
  RoomPlayer,
  RoomSettings,
} from '../src/shared/types';
import { db, rowToGameMap, rowToQuestion, rowToQuiz } from './db';

interface ActiveRoom {
  state: GameRoomState;
  questions: Question[];
  playerTokens: Map<string, string>; // playerId -> secret student session token
  processedKeys: Set<string>;
}

const activeRooms = new Map<string, ActiveRoom>();
const roomSockets = new Map<string, Set<WebSocket>>();
const socketMeta = new Map<
  WebSocket,
  { roomCode: string; role: 'host' | 'player'; playerId?: string }
>();

let wss: WebSocketServer | null = null;

function sanitizeQuestionsForClient(
  questions: Question[],
  hideAnswerKeys: boolean,
): Question[] {
  if (!hideAnswerKeys) return questions;
  return questions.map((q) => ({
    ...q,
    correctAnswer: q.type === 'open_ended' ? '' : null,
    acceptedVariations: [],
    explanationHtml: '',
  }));
}

function saveRoomStateToDb(room: ActiveRoom): void {
  db.prepare(
    `UPDATE game_rooms SET status = ?, state_json = ?, ended_at = ? WHERE code = ?`,
  ).run(
    room.state.status,
    JSON.stringify({
      state: room.state,
      playerTokens: Array.from(room.playerTokens.entries()),
    }),
    room.state.endedAt ?? null,
    room.state.code,
  );
}

function loadRoomFromDb(code: string): ActiveRoom | null {
  const existing = activeRooms.get(code.toUpperCase());
  if (existing) return existing;

  const row = db
    .prepare(`SELECT * FROM game_rooms WHERE code = ?`)
    .get(code.toUpperCase()) as Record<string, unknown> | undefined;
  if (!row) return null;

  const parsed = JSON.parse(String(row.state_json)) as {
    state: GameRoomState;
    playerTokens?: Array<[string, string]>;
  };

  const questions: Question[] = [];
  for (const qId of parsed.state.questionIds) {
    const qRow = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(qId) as
      | Record<string, unknown>
      | undefined;
    if (qRow) questions.push(rowToQuestion(qRow));
  }

  const attemptRows = db
    .prepare(`SELECT idempotency_key FROM answer_attempts WHERE room_code = ?`)
    .all(code.toUpperCase()) as Array<{ idempotency_key: string }>;

  const room: ActiveRoom = {
    state: parsed.state,
    questions,
    playerTokens: new Map(parsed.playerTokens ?? []),
    processedKeys: new Set(attemptRows.map((r) => r.idempotency_key)),
  };
  activeRooms.set(code.toUpperCase(), room);
  return room;
}

function broadcastRoomState(code: string, includeQuestions = false): void {
  const room = activeRooms.get(code);
  const clients = roomSockets.get(code);
  if (!room || !clients) return;

  const payloadObj: Record<string, unknown> = {
    type: 'room:state',
    state: room.state,
  };
  if (includeQuestions) {
    payloadObj.questions = sanitizeQuestionsForClient(
      room.questions,
      room.state.settings.hideAnswerKeys,
    );
  }
  const payload = JSON.stringify(payloadObj);

  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

export function createGameRoom(params: {
  quizId: string;
  mapId: string;
  hostId: string;
  hostName: string;
  settings: RoomSettings;
}): { room: GameRoomState; questions: Question[] } {
  const quizRow = db.prepare(`SELECT * FROM quizzes WHERE id = ?`).get(params.quizId) as
    | Record<string, unknown>
    | undefined;
  if (!quizRow) throw new Error('Kuis tidak ditemukan.');
  const quiz = rowToQuiz(quizRow);

  const mapRow = db.prepare(`SELECT * FROM game_maps WHERE id = ?`).get(params.mapId) as
    | Record<string, unknown>
    | undefined;
  if (!mapRow) throw new Error('Peta permainan 3D tidak ditemukan.');
  const map: GameMap = rowToGameMap(mapRow);

  const questions: Question[] = [];
  for (const qId of quiz.questionIds) {
    const qRow = db.prepare(`SELECT * FROM questions WHERE id = ?`).get(qId) as
      | Record<string, unknown>
      | undefined;
    if (qRow) questions.push(rowToQuestion(qRow));
  }
  if (questions.length === 0) {
    throw new Error('Kuis belum memiliki soal. Tambahkan minimal 1 soal terlebih dahulu.');
  }

  let orderedQuestions = [...questions];
  if (params.settings.shuffleQuestions) {
    orderedQuestions.sort(() => Math.random() - 0.5);
  }
  if (params.settings.shuffleOptions) {
    orderedQuestions = orderedQuestions.map((q) => {
      if (q.type === 'multiple_choice' || q.type === 'complex_multiple_choice') {
        const opts = [...q.options].sort(() => Math.random() - 0.5);
        return { ...q, options: opts };
      }
      return q;
    });
  }

  let code = generateRoomCode();
  while (db.prepare(`SELECT 1 FROM game_rooms WHERE code = ?`).get(code)) {
    code = generateRoomCode();
  }

  const now = new Date().toISOString();
  const state: GameRoomState = {
    id: `room_${crypto.randomBytes(6).toString('hex')}`,
    code,
    quizId: quiz.id,
    quizTitle: quiz.title,
    mapId: map.id,
    map,
    hostId: params.hostId,
    hostName: params.hostName,
    status: 'lobby',
    settings: {
      ...params.settings,
      maxPlayers: Math.max(1, Math.min(60, params.settings.maxPlayers || 35)),
    },
    hostQuestionIndex: 0,
    totalQuestions: orderedQuestions.length,
    players: [],
    activeTurnPlayerIndex: 0,
    questionIds: orderedQuestions.map((q) => q.id),
    createdAt: now,
  };

  const activeRoom: ActiveRoom = {
    state,
    questions: orderedQuestions,
    playerTokens: new Map(),
    processedKeys: new Set(),
  };

  db.prepare(
    `INSERT INTO game_rooms (id, code, quiz_id, map_id, host_id, host_name, status, settings_json, state_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    state.id,
    state.code,
    state.quizId,
    state.mapId,
    state.hostId,
    state.hostName,
    state.status,
    JSON.stringify(state.settings),
    JSON.stringify({ state, playerTokens: [] }),
    now,
  );

  activeRooms.set(code, activeRoom);
  return {
    room: state,
    questions: sanitizeQuestionsForClient(orderedQuestions, state.settings.hideAnswerKeys),
  };
}

export async function generateRoomQrDataUrl(joinUrl: string): Promise<string> {
  return QRCode.toDataURL(joinUrl, {
    width: 280,
    margin: 2,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
}

export function getRoomSnapshot(code: string): {
  state: GameRoomState;
  questions: Question[];
} | null {
  const room = loadRoomFromDb(code);
  if (!room) return null;
  return {
    state: room.state,
    questions: sanitizeQuestionsForClient(
      room.questions,
      room.state.settings.hideAnswerKeys,
    ),
  };
}

export function joinGameRoom(params: {
  code: string;
  name: string;
  avatarId: string;
  color: string;
  existingPlayerId?: string;
  existingPlayerToken?: string;
}): {
  player: RoomPlayer;
  playerToken: string;
  state: GameRoomState;
  questions: Question[];
} {
  const room = loadRoomFromDb(params.code);
  if (!room) {
    throw new Error('Kode room tidak ditemukan. Periksa kembali kode permainan.');
  }

  // Reconnect flow with valid student token
  if (params.existingPlayerId && params.existingPlayerToken) {
    const savedToken = room.playerTokens.get(params.existingPlayerId);
    const found = room.state.players.find((p) => p.id === params.existingPlayerId);
    if (savedToken && savedToken === params.existingPlayerToken && found) {
      found.connected = true;
      saveRoomStateToDb(room);
      broadcastRoomState(room.state.code);
      return {
        player: found,
        playerToken: savedToken,
        state: room.state,
        questions: sanitizeQuestionsForClient(
          room.questions,
          room.state.settings.hideAnswerKeys,
        ),
      };
    }
  }

  if (room.state.status === 'ended') {
    throw new Error('Permainan ini telah berakhir.');
  }
  if (room.state.players.length >= room.state.settings.maxPlayers) {
    throw new Error('Room sudah penuh. Hubungi guru untuk kapasitas tambahan.');
  }

  const cleanBaseName = params.name.trim().slice(0, 28);
  if (!cleanBaseName) {
    throw new Error('Nama siswa tidak boleh kosong.');
  }

  // Duplicate name prevention: append numeric suffix if taken
  let finalName = cleanBaseName;
  let suffix = 2;
  const existingNames = new Set(
    room.state.players.map((p) => p.name.toLowerCase()),
  );
  while (existingNames.has(finalName.toLowerCase())) {
    finalName = `${cleanBaseName} (${suffix})`;
    suffix++;
  }

  const playerId = `pl_${crypto.randomBytes(5).toString('hex')}`;
  const playerToken = crypto.randomBytes(16).toString('hex');
  const powerUpCount = room.state.settings.powerUpsEnabled ? 1 : 0;

  const newPlayer: RoomPlayer = {
    id: playerId,
    name: finalName,
    avatarId: params.avatarId || 'av_harimau',
    color: params.color || '#2563EB',
    position: 0,
    score: 0,
    correctCount: 0,
    wrongCount: 0,
    streak: 0,
    currentQuestionIndex: 0,
    finishedAt: null,
    connected: true,
    restNextTurn: false,
    hasSecondChance: false,
    powerUps: {
      double_move: powerUpCount,
      extra_time: powerUpCount,
      shield: powerUpCount,
      skip_penalty: powerUpCount,
      bonus_points: powerUpCount,
    },
    lastEvent: 'Bergabung ke arena',
    lastOutcome: null,
  };

  room.state.players.push(newPlayer);
  room.playerTokens.set(playerId, playerToken);
  saveRoomStateToDb(room);
  broadcastRoomState(room.state.code);

  return {
    player: newPlayer,
    playerToken,
    state: room.state,
    questions: sanitizeQuestionsForClient(
      room.questions,
      room.state.settings.hideAnswerKeys,
    ),
  };
}

export function updatePlayerProfileInRoom(params: {
  code: string;
  playerId: string;
  playerToken: string;
  avatarId?: string;
  color?: string;
}): RoomPlayer {
  const room = loadRoomFromDb(params.code);
  if (!room) throw new Error('Room tidak ditemukan.');
  if (room.playerTokens.get(params.playerId) !== params.playerToken) {
    throw new Error('Identitas pemain tidak valid.');
  }
  const player = room.state.players.find((p) => p.id === params.playerId);
  if (!player) throw new Error('Pemain tidak ditemukan.');

  if (params.avatarId) player.avatarId = params.avatarId;
  if (params.color) player.color = params.color;
  saveRoomStateToDb(room);
  broadcastRoomState(room.state.code);
  return player;
}

export function hostControlRoom(params: {
  code: string;
  hostId: string;
  action: 'start' | 'pause' | 'resume' | 'end' | 'reset' | 'next_question' | 'kick_player' | 'set_turn';
  targetPlayerId?: string;
}): GameRoomState {
  const room = loadRoomFromDb(params.code);
  if (!room) throw new Error('Room tidak ditemukan.');
  if (room.state.hostId !== params.hostId && params.hostId !== 'solo' && params.hostId !== 'whiteboard') {
    throw new Error('Hanya guru pembuat room yang dapat mengontrol permainan.');
  }

  const now = new Date().toISOString();
  switch (params.action) {
    case 'start':
      room.state.status = 'playing';
      room.state.startedAt = room.state.startedAt ?? now;
      room.state.activeTurnPlayerIndex = 0;
      break;
    case 'pause':
      if (room.state.status === 'playing') room.state.status = 'paused';
      break;
    case 'resume':
      if (room.state.status === 'paused') room.state.status = 'playing';
      break;
    case 'end':
      room.state.status = 'ended';
      room.state.endedAt = now;
      break;
    case 'reset':
      room.state.status = 'lobby';
      room.state.startedAt = null;
      room.state.endedAt = null;
      room.state.hostQuestionIndex = 0;
      room.state.activeTurnPlayerIndex = 0;
      room.processedKeys.clear();
      room.state.players = room.state.players.map((p) => ({
        ...p,
        position: 0,
        score: 0,
        correctCount: 0,
        wrongCount: 0,
        streak: 0,
        currentQuestionIndex: 0,
        finishedAt: null,
        restNextTurn: false,
        hasSecondChance: false,
        lastEvent: 'Permainan diatur ulang',
        lastOutcome: null,
      }));
      break;
    case 'next_question':
      if (room.state.hostQuestionIndex < room.questions.length - 1) {
        room.state.hostQuestionIndex += 1;
      } else {
        room.state.status = 'ended';
        room.state.endedAt = now;
      }
      break;
    case 'set_turn':
      if (params.targetPlayerId) {
        const idx = room.state.players.findIndex((p) => p.id === params.targetPlayerId);
        if (idx >= 0) room.state.activeTurnPlayerIndex = idx;
      }
      break;
    case 'kick_player':
      if (params.targetPlayerId) {
        room.state.players = room.state.players.filter(
          (p) => p.id !== params.targetPlayerId,
        );
        room.playerTokens.delete(params.targetPlayerId);
        if ((room.state.activeTurnPlayerIndex ?? 0) >= room.state.players.length) {
          room.state.activeTurnPlayerIndex = 0;
        }
      }
      break;
  }

  saveRoomStateToDb(room);
  broadcastRoomState(room.state.code, params.action === 'reset');
  return room.state;
}

export function submitPlayerAnswer(payload: AnswerSubmissionPayload): {
  result: AnswerResult;
  state: GameRoomState;
} {
  const room = loadRoomFromDb(payload.roomCode);
  if (!room) throw new Error('Room tidak ditemukan.');

  const expectedToken = room.playerTokens.get(payload.playerId);
  const isWhiteboard = Boolean(room.state.settings.whiteboardMode);
  if (!isWhiteboard && (!expectedToken || expectedToken !== payload.playerToken)) {
    throw new Error('Token pemain tidak sah.');
  }

  if (room.state.status !== 'playing') {
    throw new Error('Permainan sedang tidak aktif atau dijeda.');
  }

  // Idempotency guard against double submit / reconnect replay
  if (room.processedKeys.has(payload.idempotencyKey)) {
    const player = room.state.players.find((p) => p.id === payload.playerId);
    return {
      result: {
        accepted: true,
        duplicate: true,
        isCorrect: false,
        pointsAwarded: 0,
        stepsMoved: 0,
        previousPosition: player?.position ?? 0,
        newPosition: player?.position ?? 0,
        message: 'Jawaban sudah diproses sebelumnya.',
      },
      state: room.state,
    };
  }

  const player = room.state.players.find((p) => p.id === payload.playerId);
  if (!player) throw new Error('Pemain tidak ditemukan dalam room.');

  const question = room.questions.find((q) => q.id === payload.questionId);
  if (!question) throw new Error('Soal tidak ditemukan.');

  // Consume power-up if requested & available
  let usedPowerUp: PowerUpType | null = null;
  if (
    payload.usedPowerUp &&
    room.state.settings.powerUpsEnabled &&
    player.powerUps[payload.usedPowerUp] > 0
  ) {
    player.powerUps[payload.usedPowerUp] -= 1;
    usedPowerUp = payload.usedPowerUp;
  }

  const grade = gradeAnswer(question, payload.answer);
  const move = evaluateMoveAndScore({
    player,
    question,
    grade,
    elapsedSec: payload.elapsedSec,
    usedPowerUp,
    settings: room.state.settings,
    map: room.state.map,
  });

  const previousPosition = player.position;
  player.score = Math.max(0, player.score + move.pointsAwarded);
  player.position = move.newPosition;
  if (grade.isCorrect) {
    player.correctCount += 1;
    player.streak += 1;
  } else if (!grade.pendingManualReview) {
    player.wrongCount += 1;
    player.streak = 0;
  }
  if (move.grantSecondChance) player.hasSecondChance = true;
  if (move.consumedSecondChance) player.hasSecondChance = false;
  player.restNextTurn = move.restNextTurn;
  player.lastEvent = move.message;
  player.lastOutcome = grade.pendingManualReview
    ? 'pending'
    : grade.isCorrect
      ? 'correct'
      : 'wrong';

  if (room.state.settings.whiteboardMode) {
    player.currentQuestionIndex = Math.min(
      room.questions.length,
      player.currentQuestionIndex + 1,
    );
    if (room.state.players.length > 0) {
      room.state.activeTurnPlayerIndex =
        ((room.state.activeTurnPlayerIndex ?? 0) + 1) % room.state.players.length;
    }
    if (room.state.hostQuestionIndex < room.questions.length - 1) {
      room.state.hostQuestionIndex += 1;
    } else if (room.state.status === 'playing') {
      room.state.status = 'ended';
      room.state.endedAt = new Date().toISOString();
    }
  } else if (room.state.settings.pacing === 'self_paced') {
    player.currentQuestionIndex = Math.min(
      room.questions.length,
      player.currentQuestionIndex + 1,
    );
  }

  if (move.finished && !player.finishedAt) {
    player.finishedAt = new Date().toISOString();
    if (room.state.settings.mode === 'first_to_finish') {
      room.state.status = 'ended';
      room.state.endedAt = new Date().toISOString();
    }
  }

  // Also end room automatically if all players finished all questions in self-paced mode
  if (
    !room.state.settings.whiteboardMode &&
    room.state.settings.pacing === 'self_paced' &&
    room.state.players.length > 0 &&
    room.state.players.every((p) => p.currentQuestionIndex >= room.questions.length)
  ) {
    room.state.status = 'ended';
    room.state.endedAt = new Date().toISOString();
  }

  room.processedKeys.add(payload.idempotencyKey);
  db.prepare(
    `INSERT OR IGNORE INTO answer_attempts (
      id, room_id, room_code, player_id, player_name, question_id, question_type,
      submitted_answer_json, is_correct, pending_manual_review, points_awarded, elapsed_sec, idempotency_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `att_${crypto.randomBytes(6).toString('hex')}`,
    room.state.id,
    room.state.code,
    player.id,
    player.name,
    question.id,
    question.type,
    JSON.stringify(payload.answer),
    grade.isCorrect ? 1 : 0,
    grade.pendingManualReview ? 1 : 0,
    move.pointsAwarded,
    payload.elapsedSec,
    payload.idempotencyKey,
    new Date().toISOString(),
  );

  saveRoomStateToDb(room);
  broadcastRoomState(room.state.code);

  const winners = determineWinnerIds(
    room.state.players,
    room.state.settings.mode,
    room.state.map.tileCount,
  );
  void winners;

  return {
    result: {
      accepted: true,
      isCorrect: grade.isCorrect,
      pendingManualReview: grade.pendingManualReview,
      pointsAwarded: move.pointsAwarded,
      stepsMoved: move.stepsMoved,
      previousPosition,
      newPosition: move.newPosition,
      specialTileTriggered: move.specialTileTriggered,
      message: move.message,
      explanationHtml: room.state.settings.hideAnswerKeys
        ? undefined
        : question.explanationHtml,
      correctAnswerDisplay: room.state.settings.hideAnswerKeys
        ? undefined
        : grade.correctAnswerDisplay,
      finished: move.finished,
    },
    state: room.state,
  };
}

export function attachWebSocketServer(server: HttpServer): void {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          code?: string;
          role?: 'host' | 'player';
          playerId?: string;
          playerToken?: string;
          requestId?: string;
          payload?: AnswerSubmissionPayload;
        };

        if (msg.type === 'room:subscribe' && msg.code) {
          const code = msg.code.toUpperCase();
          const room = loadRoomFromDb(code);
          if (!room) {
            ws.send(JSON.stringify({ type: 'room:error', error: 'Room tidak ditemukan.' }));
            return;
          }

          if (!roomSockets.has(code)) {
            roomSockets.set(code, new Set());
          }
          roomSockets.get(code)!.add(ws);
          socketMeta.set(ws, {
            roomCode: code,
            role: msg.role === 'host' ? 'host' : 'player',
            playerId: msg.playerId,
          });

          if (msg.playerId && msg.playerToken) {
            if (room.playerTokens.get(msg.playerId) === msg.playerToken) {
              const player = room.state.players.find((p) => p.id === msg.playerId);
              if (player) {
                player.connected = true;
                saveRoomStateToDb(room);
              }
            }
          }

          ws.send(
            JSON.stringify({
              type: 'room:state',
              state: room.state,
              questions: sanitizeQuestionsForClient(
                room.questions,
                room.state.settings.hideAnswerKeys,
              ),
            }),
          );
          broadcastRoomState(code, false);
        } else if (msg.type === 'room:answer' && msg.payload) {
          try {
            const outcome = submitPlayerAnswer(msg.payload);
            ws.send(
              JSON.stringify({
                type: 'room:answer_result',
                requestId: msg.requestId,
                result: outcome.result,
                state: outcome.state,
              }),
            );
          } catch (ansErr) {
            ws.send(
              JSON.stringify({
                type: 'room:answer_result',
                requestId: msg.requestId,
                error: (ansErr as Error).message,
              }),
            );
          }
        }
      } catch {
        ws.send(JSON.stringify({ type: 'room:error', error: 'Format pesan WebSocket tidak valid.' }));
      }
    });

    ws.on('close', () => {
      const meta = socketMeta.get(ws);
      if (!meta) return;
      socketMeta.delete(ws);
      const set = roomSockets.get(meta.roomCode);
      if (set) {
        set.delete(ws);
      }
      if (meta.role === 'player' && meta.playerId) {
        const room = activeRooms.get(meta.roomCode);
        if (room && !room.state.settings.whiteboardMode) {
          const player = room.state.players.find((p) => p.id === meta.playerId);
          if (player) {
            player.connected = false;
            saveRoomStateToDb(room);
            broadcastRoomState(meta.roomCode, false);
          }
        }
      }
    });
  });
}
