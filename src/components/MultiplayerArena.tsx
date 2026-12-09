import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Copy,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  Shield,
  SkipForward,
  Sparkles,
  Trophy,
  Users,
  XCircle,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AVATAR_CATALOG,
  AVATAR_COLOR_PALETTE,
  type AvatarCategory,
} from '../shared/avatars';
import { determineWinnerIds } from '../shared/gameRules';
import type {
  AnswerResult,
  GameRoomState,
  PowerUpType,
  Question,
  RoomPlayer,
} from '../shared/types';
import { apiFetch, playGameSound, sanitizeHtml } from '../utils/api';
import { AvatarGraphic } from './AvatarGraphic';
import { Board2DFallback } from './Board2DFallback';
import { Board3DCanvas, type CameraPreset } from './Board3DCanvas';

interface MultiplayerArenaProps {
  initialRoomCode?: string;
  initialPlayer?: { id: string; token: string } | null;
  isHost: boolean;
  soloMode?: boolean;
  whiteboardMode?: boolean;
  prefer3d: boolean;
  soundEnabled: boolean;
  onExit: () => void;
}

const POWERUP_META: Record<
  PowerUpType,
  { label: string; desc: string }
> = {
  double_move: { label: 'Langkah 2x', desc: 'Maju 2x lipat jika benar' },
  extra_time: { label: '+15 Detik', desc: 'Tambah waktu jawab' },
  shield: { label: 'Perisai', desc: 'Kebal penalti salah' },
  skip_penalty: { label: 'Bebas Penalti', desc: 'Lewati hukuman mundur' },
  bonus_points: { label: '+50 Poin', desc: 'Tambahan poin jika benar' },
};

const QuestionTimerBadge: React.FC<{
  durationSec: number;
  extraSec: number;
  paused: boolean;
  resetKey: string;
}> = React.memo(({ durationSec, extraSec, paused, resetKey }) => {
  const [timeLeft, setTimeLeft] = useState(durationSec);

  useEffect(() => {
    setTimeLeft(durationSec);
  }, [durationSec, resetKey]);

  useEffect(() => {
    if (extraSec > 0) {
      setTimeLeft((prev) => prev + extraSec);
    }
  }, [extraSec]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [paused, resetKey]);

  return (
    <span
      className={`font-mono font-bold tabular-nums px-2.5 py-1 rounded-md ${
        timeLeft <= 5
          ? 'bg-red-100 text-red-700'
          : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
      }`}
    >
      Waktu: {timeLeft}s
    </span>
  );
});

export const MultiplayerArena: React.FC<MultiplayerArenaProps> = ({
  initialRoomCode = '',
  initialPlayer = null,
  isHost,
  soloMode = false,
  whiteboardMode = false,
  prefer3d,
  soundEnabled,
  onExit,
}) => {
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [roomState, setRoomState] = useState<GameRoomState | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [qrInfo, setQrInfo] = useState<{ joinUrl: string; qrDataUrl: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  // Student session identity
  const [playerId, setPlayerId] = useState<string>(initialPlayer?.id ?? '');
  const [playerToken, setPlayerToken] = useState<string>(initialPlayer?.token ?? '');
  const [joinName, setJoinName] = useState('');
  const [joinAvatarId, setJoinAvatarId] = useState(AVATAR_CATALOG[0].id);
  const [joinColor, setJoinColor] = useState(AVATAR_COLOR_PALETTE[0]);
  const [avatarCategory, setAvatarCategory] = useState<AvatarCategory | 'Semua'>('Semua');
  const [joinError, setJoinError] = useState('');
  const [joining, setJoining] = useState(false);

  // Board viewport state (start zoomed on the active player at Start so first moves are clearly visible)
  const [use3d, setUse3d] = useState(prefer3d);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('follow');
  const [zoomScale, setZoomScale] = useState(1);
  const [cameraResetSignal, setCameraResetSignal] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const handleWebGLUnavailable = useCallback(() => setUse3d(false), []);

  // Active question UI state
  const [selectedPowerUp, setSelectedPowerUp] = useState<PowerUpType | null>(null);
  const [singleAnswer, setSingleAnswer] = useState('');
  const [multiAnswer, setMultiAnswer] = useState<string[]>([]);
  const [matchingAnswer, setMatchingAnswer] = useState<Record<string, string>>({});
  const [orderingAnswer, setOrderingAnswer] = useState<string[]>([]);
  const [pendingChoice, setPendingChoice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<AnswerResult | null>(null);
  const [lastActedPlayerId, setLastActedPlayerId] = useState<string | null>(null);
  const [extraTimeCounter, setExtraTimeCounter] = useState(0);
  const questionStartRef = useRef<number>(Date.now());
  const arenaRootRef = useRef<HTMLDivElement | null>(null);

  // Persistent WebSocket + low-latency answer RPC queue
  const wsRef = useRef<WebSocket | null>(null);
  const pendingWsAnswersRef = useRef<
    Map<
      string,
      {
        resolve: (val: { result: AnswerResult; state: GameRoomState }) => void;
        reject: (err: Error) => void;
        timer: number;
      }
    >
  >(new Map());

  const isWhiteboard = Boolean(whiteboardMode || roomState?.settings.whiteboardMode);

  const currentPlayer: RoomPlayer | undefined = useMemo(
    () => roomState?.players.find((p) => p.id === playerId),
    [roomState, playerId],
  );

  const currentTurnPlayer: RoomPlayer | undefined = useMemo(() => {
    if (!roomState || roomState.players.length === 0) return undefined;
    const idx = (roomState.activeTurnPlayerIndex ?? 0) % roomState.players.length;
    return roomState.players[idx];
  }, [roomState]);

  const activePlayer = isWhiteboard ? currentTurnPlayer : currentPlayer;

  const activeQuestionIndex = useMemo(() => {
    if (!roomState) return 0;
    if (isWhiteboard || roomState.settings.pacing === 'host_paced') {
      return roomState.hostQuestionIndex;
    }
    return activePlayer?.currentQuestionIndex ?? 0;
  }, [roomState, isWhiteboard, activePlayer]);

  const activeQuestion: Question | undefined = questions[activeQuestionIndex];

  const roomMapSignature = roomState ? JSON.stringify(roomState.map) : '';
  const stableRoomMap = useMemo(
    () => roomState?.map ?? null,
    [roomMapSignature],
  );

  // Fetch room snapshot + QR when roomCode is present
  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await apiFetch<{ state: GameRoomState; questions: Question[] }>(
          `/api/rooms/${roomCode}`,
        );
        if (cancelled) return;
        setRoomState(snap.state);
        setQuestions(snap.questions);

        if (!snap.state.settings.whiteboardMode) {
          const qr = await apiFetch<{ joinUrl: string; qrDataUrl: string }>(
            `/api/rooms/${roomCode}/qr`,
          );
          if (!cancelled) setQrInfo(qr);
        }

        // Attempt automatic student token reconnect from sessionStorage for refresh recovery
        const savedRaw = sessionStorage.getItem(`eduzone_player_${roomCode}`);
        if (savedRaw && !isHost && !playerId && !snap.state.settings.whiteboardMode) {
          const saved = JSON.parse(savedRaw) as { id: string; token: string; name: string };
          const joined = await apiFetch<{
            player: RoomPlayer;
            playerToken: string;
            state: GameRoomState;
            questions: Question[];
          }>(`/api/rooms/${roomCode}/join`, {
            method: 'POST',
            body: JSON.stringify({
              name: saved.name,
              avatarId: joinAvatarId,
              color: joinColor,
              existingPlayerId: saved.id,
              existingPlayerToken: saved.token,
            }),
          });
          if (!cancelled) {
            setPlayerId(joined.player.id);
            setPlayerToken(joined.playerToken);
            setRoomState(joined.state);
            setQuestions(joined.questions);
          }
        }
      } catch (err) {
        if (!cancelled) setJoinError((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  // Real-time WebSocket connection with automatic reconnect + HTTP polling fallback
  useEffect(() => {
    if (!roomCode) return;
    let ws: WebSocket | null = null;
    let retryTimer: number | undefined;
    let closedByEffect = false;
    let everConnected = false;
    let failedAttempts = 0;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        everConnected = true;
        failedAttempts = 0;
        setWsConnected(true);
        ws?.send(
          JSON.stringify({
            type: 'room:subscribe',
            code: roomCode,
            role: isHost || isWhiteboard ? 'host' : 'player',
            playerId: playerId || undefined,
            playerToken: playerToken || undefined,
          }),
        );
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {
            type: string;
            requestId?: string;
            result?: AnswerResult;
            state?: GameRoomState;
            questions?: Question[];
            error?: string;
          };
          if (msg.type === 'room:state' && msg.state) {
            setRoomState(msg.state);
            if (msg.questions) setQuestions(msg.questions);
          } else if (msg.type === 'room:answer_result' && msg.requestId) {
            const pending = pendingWsAnswersRef.current.get(msg.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              pendingWsAnswersRef.current.delete(msg.requestId);
              if (msg.error) {
                pending.reject(new Error(msg.error));
              } else if (msg.result && msg.state) {
                pending.resolve({ result: msg.result, state: msg.state });
              }
            }
          }
        } catch {
          // ignore malformed packet
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (wsRef.current === ws) wsRef.current = null;
        if (!closedByEffect) {
          failedAttempts += 1;
          // In HTTP-only serverless deployments (e.g. Vercel), stop retrying WS after 2 failed attempts and rely on HTTP polling
          if (!everConnected && failedAttempts >= 2) {
            return;
          }
          retryTimer = window.setTimeout(connect, everConnected ? 1800 : 2500);
        }
      };
    };
    connect();

    return () => {
      closedByEffect = true;
      if (retryTimer) clearTimeout(retryTimer);
      for (const [, p] of pendingWsAnswersRef.current) {
        clearTimeout(p.timer);
      }
      pendingWsAnswersRef.current.clear();
      ws?.close();
      wsRef.current = null;
    };
  }, [roomCode, isHost, isWhiteboard, playerId, playerToken]);

  // HTTP polling fallback whenever WebSocket is not connected (e.g. serverless or strict school proxies)
  useEffect(() => {
    if (!roomCode || wsConnected || soloMode || isWhiteboard) return;
    if (roomState?.status === 'ended') return;
    let active = true;
    const poll = async () => {
      try {
        const snap = await apiFetch<{ state: GameRoomState; questions: Question[] }>(
          `/api/rooms/${roomCode}`,
        );
        if (!active) return;
        setRoomState(snap.state);
        if (snap.questions.length > 0) {
          setQuestions(snap.questions);
        }
      } catch {
        // ignore transient network errors during poll
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [roomCode, wsConnected, soloMode, isWhiteboard, roomState?.status]);

  // Reset per-question inputs when question changes
  useEffect(() => {
    setSingleAnswer('');
    setMultiAnswer([]);
    setMatchingAnswer({});
    setPendingChoice(null);
    if (activeQuestion?.type === 'ordering' && activeQuestion.orderingItems) {
      setOrderingAnswer([...activeQuestion.orderingItems].sort(() => Math.random() - 0.5));
    } else {
      setOrderingAnswer([]);
    }
    setSelectedPowerUp(null);
    setExtraTimeCounter(0);
    questionStartRef.current = Date.now();
  }, [activeQuestion?.id]);

  // Mirror state to document.body.dataset.state for game shell consistency
  useEffect(() => {
    if (!roomState) {
      document.body.dataset.state = 'title';
    } else if (roomState.status === 'playing') {
      document.body.dataset.state = 'playing';
    } else if (roomState.status === 'paused') {
      document.body.dataset.state = 'paused';
    } else if (roomState.status === 'ended') {
      document.body.dataset.state = 'gameover';
    }
    return () => {
      delete document.body.dataset.state;
    };
  }, [roomState?.status]);

  const handleStudentJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCode.trim().toUpperCase();
    if (!cleaned || !joinName.trim()) {
      setJoinError('Kode room dan nama siswa wajib diisi.');
      return;
    }
    setJoining(true);
    setJoinError('');
    try {
      const joined = await apiFetch<{
        player: RoomPlayer;
        playerToken: string;
        state: GameRoomState;
        questions: Question[];
      }>(`/api/rooms/${cleaned}/join`, {
        method: 'POST',
        body: JSON.stringify({
          name: joinName.trim(),
          avatarId: joinAvatarId,
          color: joinColor,
        }),
      });
      setRoomCode(cleaned);
      setPlayerId(joined.player.id);
      setPlayerToken(joined.playerToken);
      setRoomState(joined.state);
      setQuestions(joined.questions);
      sessionStorage.setItem(
        `eduzone_player_${cleaned}`,
        JSON.stringify({
          id: joined.player.id,
          token: joined.playerToken,
          name: joined.player.name,
        }),
      );
    } catch (err) {
      setJoinError((err as Error).message);
    } finally {
      setJoining(false);
    }
  };

  const handleHostAction = async (
    action:
      | 'start'
      | 'pause'
      | 'resume'
      | 'end'
      | 'reset'
      | 'next_question'
      | 'kick_player'
      | 'set_turn',
    targetPlayerId?: string,
  ) => {
    if (!roomState) return;
    const res = await apiFetch<{ state: GameRoomState }>(
      `/api/rooms/${roomState.code}/control`,
      {
        method: 'POST',
        body: JSON.stringify({
          action,
          targetPlayerId,
          soloMode,
          whiteboardMode: isWhiteboard,
        }),
      },
    );
    setRoomState(res.state);
    if (action === 'reset') {
      setLastFeedback(null);
      setLastActedPlayerId(null);
      setPendingChoice(null);
    }
  };

  const submitViaWsOrHttp = useCallback(
    async (payload: {
      roomCode: string;
      playerId: string;
      playerToken: string;
      questionId: string;
      questionIndex: number;
      answer: unknown;
      elapsedSec: number;
      usedPowerUp: PowerUpType | null;
      idempotencyKey: string;
    }): Promise<{ result: AnswerResult; state: GameRoomState }> => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        const requestId = `ans_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        try {
          return await new Promise<{ result: AnswerResult; state: GameRoomState }>(
            (resolve, reject) => {
              const timer = window.setTimeout(() => {
                pendingWsAnswersRef.current.delete(requestId);
                reject(new Error('ws_timeout'));
              }, 450);
              pendingWsAnswersRef.current.set(requestId, { resolve, reject, timer });
              ws.send(JSON.stringify({ type: 'room:answer', requestId, payload }));
            },
          );
        } catch (err) {
          if ((err as Error).message !== 'ws_timeout') {
            throw err;
          }
        }
      }

      return apiFetch<{ result: AnswerResult; state: GameRoomState }>(
        `/api/rooms/${payload.roomCode}/answer`,
        {
          method: 'POST',
          body: JSON.stringify({
            playerId: payload.playerId,
            playerToken: payload.playerToken,
            questionId: payload.questionId,
            questionIndex: payload.questionIndex,
            answer: payload.answer,
            elapsedSec: payload.elapsedSec,
            usedPowerUp: payload.usedPowerUp,
            idempotencyKey: payload.idempotencyKey,
          }),
        },
      );
    },
    [],
  );

  const handleSubmitAnswer = async (overrideAnswer?: unknown, choiceKey?: string) => {
    const responder = isWhiteboard ? currentTurnPlayer : currentPlayer;
    if (!roomState || !activeQuestion || !responder || submitting) return;

    let answerPayload: unknown = overrideAnswer ?? singleAnswer;
    if (activeQuestion.type === 'complex_multiple_choice') {
      answerPayload = multiAnswer;
    } else if (activeQuestion.type === 'true_false') {
      answerPayload = overrideAnswer ?? (singleAnswer === 'true');
    } else if (activeQuestion.type === 'matching') {
      answerPayload = matchingAnswer;
    } else if (activeQuestion.type === 'ordering') {
      answerPayload = orderingAnswer;
    }

    // Immediate 0ms visual highlight before network round-trip finishes
    setPendingChoice(
      choiceKey ?? (typeof overrideAnswer === 'string' || typeof overrideAnswer === 'boolean' ? String(overrideAnswer) : 'submitted'),
    );
    setSubmitting(true);

    try {
      const elapsedSec = Math.max(
        0.5,
        (Date.now() - questionStartRef.current) / 1000,
      );
      const idempotencyKey = `${roomState.code}_${responder.id}_${activeQuestion.id}_${activeQuestionIndex}`;
      const res = await submitViaWsOrHttp({
        roomCode: roomState.code,
        playerId: responder.id,
        playerToken: isWhiteboard ? '' : playerToken,
        questionId: activeQuestion.id,
        questionIndex: activeQuestionIndex,
        answer: answerPayload,
        elapsedSec,
        usedPowerUp: selectedPowerUp,
        idempotencyKey,
      });
      setRoomState(res.state);
      setLastActedPlayerId(responder.id);
      setLastFeedback(res.result);
      if (res.result.finished) {
        playGameSound('win', soundEnabled);
      } else if (res.result.isCorrect) {
        playGameSound('correct', soundEnabled);
      } else {
        playGameSound('wrong', soundEnabled);
      }
    } catch (err) {
      setPendingChoice(null);
      setJoinError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const rankedPlayers = useMemo(() => {
    if (!roomState) return [];
    const order = determineWinnerIds(
      roomState.players,
      roomState.settings.mode,
      roomState.map.tileCount,
    );
    return order
      .map((id) => roomState.players.find((p) => p.id === id))
      .filter((p): p is RoomPlayer => Boolean(p));
  }, [roomState]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement && arenaRootRef.current) {
      void arenaRootRef.current.requestFullscreen?.();
      setIsFullscreen(true);
    } else if (document.fullscreenElement) {
      void document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  // ========================
  // 1. STUDENT JOIN / AVATAR PICKER SCREEN
  // ========================
  if (!isHost && !soloMode && !whiteboardMode && (!playerId || !roomState)) {
    const filteredAvatars =
      avatarCategory === 'Semua'
        ? AVATAR_CATALOG
        : AVATAR_CATALOG.filter((a) => a.category === avatarCategory);

    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 py-8 px-4">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onExit}
              className="flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-600"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke Beranda</span>
            </button>
            <span className="text-sm font-bold">EduZone Quiz Arena</span>
          </div>

          <form
            onSubmit={handleStudentJoin}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5"
          >
            <div>
              <h1 className="text-2xl font-bold">Gabung ke Arena Permainan</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Masukkan kode permainan dari guru, tulis namamu, lalu pilih avatar favoritmu.
              </p>
            </div>

            {joinError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-medium text-red-700 dark:text-red-300">
                {joinError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="join-code" className="block text-xs font-semibold mb-1">
                  Kode Permainan
                </label>
                <input
                  id="join-code"
                  type="text"
                  required
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="Misal: AB12CD"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono uppercase tracking-wider text-sm"
                />
              </div>
              <div>
                <label htmlFor="join-name" className="block text-xs font-semibold mb-1">
                  Nama Panggilan Kamu
                </label>
                <input
                  id="join-name"
                  type="text"
                  required
                  maxLength={28}
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="Misal: Raka Kelas 4A"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                />
              </div>
            </div>

            {/* Color Swatches */}
            <div>
              <span className="block text-xs font-semibold mb-2">Warna Pion</span>
              <div className="flex flex-wrap gap-2">
                {AVATAR_COLOR_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Pilih warna ${hex}`}
                    onClick={() => setJoinColor(hex)}
                    className={`w-8 h-8 rounded-full border-2 ${
                      joinColor === hex
                        ? 'border-slate-900 dark:border-white scale-110'
                        : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {/* 24 Avatar Picker */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">
                  Pilih Avatar ({AVATAR_CATALOG.length} Karakter Orisinal)
                </span>
                <div className="flex flex-wrap gap-1">
                  {(['Semua', 'Hewan', 'Robot', 'Petualang', 'Fantasi', 'Sains', 'Edukasi'] as const).map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setAvatarCategory(cat)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                          avatarCategory === cat
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {cat}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 max-h-64 overflow-y-auto p-1">
                {filteredAvatars.map((av) => (
                  <button
                    key={av.id}
                    type="button"
                    onClick={() => setJoinAvatarId(av.id)}
                    className={`p-2 rounded-xl border flex flex-col items-center gap-1.5 transition-colors ${
                      joinAvatarId === av.id
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <AvatarGraphic avatarId={av.id} customColor={joinColor} size={44} />
                    <span className="text-[11px] font-medium truncate w-full text-center">
                      {av.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={joining}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-sm"
            >
              {joining ? 'Masuk ke Ruang Tunggu...' : 'Gabung Permainan Sekarang'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!roomState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="text-center space-y-3">
          <p className="text-sm font-medium">Memuat ruang permainan {roomCode}...</p>
          {joinError && <p className="text-xs text-red-600">{joinError}</p>}
          <button
            type="button"
            onClick={onExit}
            className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
          >
            Kembali
          </button>
        </div>
      </div>
    );
  }

  // ========================
  // 2. GAME SHELL (LOBBY / ACTIVE / PODIUM)
  // ========================
  return (
    <div
      ref={arenaRootRef}
      className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col"
    >
      {/* Top Game Bar */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExit}
            aria-label="Keluar dari arena"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="text-sm font-bold leading-tight flex items-center gap-2">
              <span>{roomState.quizTitle}</span>
              {isWhiteboard && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                  <MonitorPlay className="w-3 h-3" />
                  Papan Tulis Kelas
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 flex items-center gap-2">
              {!isWhiteboard && (
                <>
                  <span className="font-mono font-bold text-blue-600">
                    KODE: {roomState.code}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{roomState.players.length} {isWhiteboard ? 'Tim/Pemain' : 'Peserta'}</span>
              <span aria-hidden="true">·</span>
              <span>{wsConnected ? 'Terhubung Real-Time' : 'Mode Cepat HTTP'}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 3D / 2D Toggle */}
          <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setUse3d(true)}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                use3d ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-500'
              }`}
            >
              3D
            </button>
            <button
              type="button"
              onClick={() => setUse3d(false)}
              className={`px-2.5 py-1 rounded-md font-semibold ${
                !use3d ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-500'
              }`}
            >
              2D
            </button>
          </div>

          {/* Host, Solo, or Whiteboard Controls */}
          {(isHost || soloMode || isWhiteboard) && (
            <>
              {roomState.status === 'lobby' && (
                <button
                  type="button"
                  onClick={() => handleHostAction('start')}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{soloMode && !isHost ? 'Mulai Latihan' : 'Mulai Permainan'}</span>
                </button>
              )}
              {roomState.status === 'playing' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleHostAction('pause')}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Jeda</span>
                  </button>
                  {isHost && roomState.settings.pacing === 'host_paced' && (
                    <button
                      type="button"
                      onClick={() => handleHostAction('next_question')}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      <span>Soal Berikutnya</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleHostAction('end')}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold"
                  >
                    Akhiri
                  </button>
                </>
              )}
              {roomState.status === 'paused' && (
                <button
                  type="button"
                  onClick={() => handleHostAction('resume')}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Lanjutkan</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleHostAction('reset')}
                title="Atur ulang permainan"
                aria-label="Atur ulang permainan"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Mode Presentasi Layar Penuh"
            aria-label="Layar penuh"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* LOBBY VIEW */}
      {roomState.status === 'lobby' && (
        <main className="flex-1 max-w-6xl w-full mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div>
              <span className="text-xs font-semibold text-blue-600">Ruang Tunggu Permainan</span>
              <h1 className="text-3xl font-extrabold font-mono tracking-wider mt-1">
                {roomState.code}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Bagikan kode ini atau pindai QR Code agar siswa langsung masuk ke lobby.
              </p>
            </div>

            {qrInfo && (
              <div className="flex flex-col items-center bg-slate-50 dark:bg-slate-800 rounded-xl p-4 border border-slate-200 dark:border-slate-700">
                <img
                  src={qrInfo.qrDataUrl}
                  alt={`QR Code room ${roomState.code}`}
                  className="w-44 h-44 rounded-lg bg-white p-2"
                />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(qrInfo.joinUrl);
                    setCopiedLink(true);
                    window.setTimeout(() => setCopiedLink(false), 2000);
                  }}
                  className="mt-3 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedLink ? 'Tautan Tersalin!' : 'Salin Tautan Gabung'}</span>
                </button>
              </div>
            )}

            {isHost ? (
              <button
                type="button"
                onClick={() => handleHostAction('start')}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
              >
                Mulai Permainan Sekarang ({roomState.players.length} Peserta)
              </button>
            ) : soloMode ? (
              <button
                type="button"
                onClick={() => handleHostAction('start')}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
              >
                Mulai Latihan Mandiri Sekarang
              </button>
            ) : (
              <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200">
                Kamu sudah masuk sebagai <strong>{currentPlayer?.name}</strong>. Menunggu guru memulai permainan...
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Users className="w-5 h-5 text-blue-600" />
                <span>Daftar Peserta di Lobby ({roomState.players.length})</span>
              </h2>
              <QrCode className="w-4 h-4 text-slate-400" />
            </div>

            {roomState.players.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Belum ada siswa bergabung. Bagikan kode <strong>{roomState.code}</strong> kepada siswa!
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {roomState.players.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarGraphic avatarId={p.avatarId} customColor={p.color} size={36} />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{p.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.connected ? 'Siap' : 'Terputus'}
                        </div>
                      </div>
                    </div>
                    {isHost && (
                      <button
                        type="button"
                        aria-label={`Keluarkan ${p.name}`}
                        onClick={() => handleHostAction('kick_player', p.id)}
                        className="text-xs text-red-600 hover:underline shrink-0"
                      >
                        Keluarkan
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>
      )}

      {/* ACTIVE GAMEPLAY (PLAYING / PAUSED) */}
      {(roomState.status === 'playing' || roomState.status === 'paused') && (
        <main className="flex-1 max-w-7xl w-full mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left/Center: 3D/2D Board + Camera Bar + Question Deck */}
          <div className={isWhiteboard ? 'lg:col-span-8 space-y-2.5' : 'lg:col-span-8 space-y-4'}>
            <div className="relative">
              {use3d ? (
                <Board3DCanvas
                  map={stableRoomMap ?? roomState.map}
                  players={roomState.players}
                  focusPlayerId={
                    (lastFeedback && lastActedPlayerId) ||
                    activePlayer?.id ||
                    rankedPlayers[0]?.id
                  }
                  cameraPreset={cameraPreset}
                  zoomScale={zoomScale}
                  resetSignal={cameraResetSignal}
                  heightClass={isWhiteboard ? 'h-[205px] sm:h-[235px]' : 'h-[320px] sm:h-[380px]'}
                  onWebGLUnavailable={handleWebGLUnavailable}
                />
              ) : (
                <Board2DFallback
                  map={stableRoomMap ?? roomState.map}
                  players={roomState.players}
                  focusPlayerId={
                    (lastFeedback && lastActedPlayerId) || activePlayer?.id
                  }
                />
              )}

              {/* Bottom Camera Dock when 3D is active */}
              {use3d && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-slate-500" />
                    {(
                      [
                        ['isometric', 'Isometrik'],
                        ['follow', 'Ikuti Pemain'],
                        ['overview', 'Menyeluruh'],
                        ['free', 'Bebas'],
                      ] as const
                    ).map(([preset, lbl]) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setCameraPreset(preset);
                          if (preset !== 'free') {
                            setCameraResetSignal((c) => c + 1);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-md font-semibold ${
                          cameraPreset === preset
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setZoomScale(1);
                        setCameraPreset('isometric');
                        setCameraResetSignal((c) => c + 1);
                      }}
                      className="px-2 py-1 rounded-md font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Perbesar kamera"
                      onClick={() => setZoomScale((z) => Math.max(0.6, z - 0.15))}
                      className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Perkecil kamera"
                      onClick={() => setZoomScale((z) => Math.min(1.8, z + 0.15))}
                      className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {roomState.status === 'paused' && (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 text-sm font-semibold text-amber-900 dark:text-amber-200 text-center">
                Permainan sedang dijeda oleh guru.
              </div>
            )}

            {/* Whiteboard Turn Banner */}
            {isWhiteboard && roomState.players.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {currentTurnPlayer && (
                      <AvatarGraphic
                        avatarId={currentTurnPlayer.avatarId}
                        customColor={currentTurnPlayer.color}
                        mood={
                          currentTurnPlayer.lastOutcome === 'correct'
                            ? 'happy'
                            : currentTurnPlayer.lastOutcome === 'wrong'
                              ? 'sad'
                              : 'neutral'
                        }
                        size={32}
                      />
                    )}
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        Giliran Menjawab Sekarang
                      </div>
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {currentTurnPlayer?.name ?? 'Tim 1'}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs text-slate-500">
                    Klik tim di bawah untuk ganti giliran manual
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {roomState.players.map((p) => {
                    const isTurn = currentTurnPlayer?.id === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleHostAction('set_turn', p.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 ${
                          isTurn
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: isTurn ? '#ffffff' : p.color }}
                        />
                        <span>{p.name}</span>
                        <span className="font-mono text-[11px] opacity-85">
                          ({p.score})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Question Card (Student OR Whiteboard Mode) */}
            {activePlayer && (isWhiteboard || !isHost) && (
              <div
                className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl ${
                  isWhiteboard ? 'p-4 space-y-3' : 'p-5 space-y-4'
                }`}
              >
                {lastFeedback ? (
                  <div className="space-y-4">
                    <div
                      className={`p-4 rounded-xl border flex items-center gap-3.5 ${
                        lastFeedback.isCorrect
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 text-emerald-900 dark:text-emerald-200'
                          : 'bg-red-50 dark:bg-red-950/30 border-red-300 text-red-900 dark:text-red-200'
                      }`}
                    >
                      {(() => {
                        const fbPlayer =
                          roomState.players.find((p) => p.id === lastActedPlayerId) ??
                          activePlayer;
                        return fbPlayer ? (
                          <AvatarGraphic
                            avatarId={fbPlayer.avatarId}
                            customColor={fbPlayer.color}
                            mood={lastFeedback.isCorrect ? 'happy' : 'sad'}
                            size={50}
                          />
                        ) : lastFeedback.isCorrect ? (
                          <CheckCircle2 className="w-6 h-6 shrink-0 text-emerald-600" />
                        ) : (
                          <XCircle className="w-6 h-6 shrink-0 text-red-600" />
                        );
                      })()}
                      <div className="space-y-1 text-sm">
                        <div className="font-bold flex items-center gap-1.5">
                          {lastFeedback.isCorrect ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                          ) : (
                            <XCircle className="w-4 h-4 shrink-0 text-red-600" />
                          )}
                          <span>{lastFeedback.message}</span>
                        </div>
                        <div className="text-xs font-mono tabular-nums">
                          Posisi: Petak #{lastFeedback.previousPosition} → #{lastFeedback.newPosition}
                        </div>
                        {lastFeedback.correctAnswerDisplay && (
                          <div className="text-xs">
                            Kunci Jawaban: <strong>{lastFeedback.correctAnswerDisplay}</strong>
                          </div>
                        )}
                      </div>
                    </div>
                    {lastFeedback.explanationHtml && (
                      <div
                        className="eduzone-prose text-xs bg-slate-50 dark:bg-slate-800 p-3 rounded-lg"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeHtml(lastFeedback.explanationHtml),
                        }}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setLastFeedback(null);
                        setLastActedPlayerId(null);
                        setPendingChoice(null);
                      }}
                      className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
                    >
                      {isWhiteboard && currentTurnPlayer
                        ? `Lanjut · Giliran ${currentTurnPlayer.name}`
                        : 'Lanjut ke Soal Berikutnya'}
                    </button>
                  </div>
                ) : activeQuestion ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        Soal <strong className="font-mono">{activeQuestionIndex + 1}</strong> /{' '}
                        <strong className="font-mono">{questions.length}</strong> ·{' '}
                        {activeQuestion.subject} · {activeQuestion.points} poin
                      </span>
                      <QuestionTimerBadge
                        durationSec={activeQuestion.durationSec ?? 30}
                        extraSec={extraTimeCounter > 0 ? 15 : 0}
                        paused={roomState.status !== 'playing' || Boolean(lastFeedback)}
                        resetKey={activeQuestion.id}
                      />
                    </div>

                    {/* Power-Up Bar */}
                    {roomState.settings.powerUpsEnabled && (
                      <div className="flex flex-wrap gap-2">
                        {(Object.keys(POWERUP_META) as PowerUpType[]).map((pu) => {
                          const count = activePlayer.powerUps[pu] ?? 0;
                          const active = selectedPowerUp === pu;
                          return (
                            <button
                              key={pu}
                              type="button"
                              disabled={count <= 0}
                              onClick={() => {
                                if (pu === 'extra_time' && !active) {
                                  setExtraTimeCounter((c) => c + 1);
                                }
                                setSelectedPowerUp(active ? null : pu);
                                playGameSound('powerup', soundEnabled);
                              }}
                              title={POWERUP_META[pu].desc}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 disabled:opacity-40 ${
                                active
                                  ? 'border-amber-500 bg-amber-50 text-amber-800'
                                  : 'border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {pu === 'shield' ? (
                                <Shield className="w-3.5 h-3.5" />
                              ) : pu === 'double_move' ? (
                                <Zap className="w-3.5 h-3.5" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {POWERUP_META[pu].label} ({count})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Reading Passage */}
                    {activeQuestion.passageHtml && (
                      <div
                        className="eduzone-prose text-xs bg-slate-50 dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 max-h-40 overflow-y-auto"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeHtml(activeQuestion.passageHtml),
                        }}
                      />
                    )}

                    {/* Media */}
                    {activeQuestion.mediaUrl && activeQuestion.mediaType === 'image' && (
                      <img
                        src={activeQuestion.mediaUrl}
                        alt="Media soal"
                        referrerPolicy="no-referrer"
                        className="max-h-48 rounded-xl object-contain border border-slate-200"
                      />
                    )}
                    {activeQuestion.mediaUrl && activeQuestion.mediaType === 'audio' && (
                      <audio controls src={activeQuestion.mediaUrl} className="w-full" />
                    )}

                    {/* Prompt */}
                    <div
                      className="eduzone-prose text-base sm:text-lg font-semibold text-slate-900 dark:text-white"
                      dangerouslySetInnerHTML={{
                        __html: sanitizeHtml(activeQuestion.promptHtml),
                      }}
                    />

                    {/* Type-Specific Interactive Inputs */}
                    {(activeQuestion.type === 'multiple_choice' ||
                      activeQuestion.type === 'media_question' ||
                      activeQuestion.type === 'reading_passage') && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {activeQuestion.options.map((opt) => {
                          const isPicked = pendingChoice === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={submitting || roomState.status !== 'playing'}
                              onClick={() => void handleSubmitAnswer(opt.id, opt.id)}
                              className={`min-h-[54px] p-3.5 rounded-xl border text-left text-sm sm:text-base font-medium flex items-center gap-3 transition-transform active:scale-[0.99] ${
                                isPicked
                                  ? 'border-blue-600 bg-blue-100 dark:bg-blue-900/50 ring-2 ring-blue-500'
                                  : 'border-slate-200 dark:border-slate-700 hover:border-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/30'
                              }`}
                            >
                              <span
                                className={`w-8 h-8 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 ${
                                  isPicked
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800'
                                }`}
                              >
                                {opt.label}
                              </span>
                              <span>{opt.text}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {activeQuestion.type === 'complex_multiple_choice' && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {activeQuestion.options.map((opt) => {
                            const checked = multiAnswer.includes(opt.id);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setMultiAnswer((prev) =>
                                    checked
                                      ? prev.filter((x) => x !== opt.id)
                                      : [...prev, opt.id],
                                  )
                                }
                                className={`min-h-[50px] p-3 rounded-xl border text-left text-sm font-medium flex items-center gap-2.5 ${
                                  checked
                                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                                    : 'border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                <span className="font-bold">{opt.label}.</span>
                                <span>{opt.text}</span>
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSubmitAnswer()}
                          disabled={multiAnswer.length === 0 || submitting}
                          className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold disabled:opacity-50"
                        >
                          Kirim Pilihan Ganda Kompleks
                        </button>
                      </div>
                    )}

                    {activeQuestion.type === 'true_false' && (
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          disabled={submitting || roomState.status !== 'playing'}
                          onClick={() => void handleSubmitAnswer(true, 'true')}
                          className={`min-h-[54px] py-3.5 rounded-xl border font-bold text-sm transition-transform active:scale-[0.99] ${
                            pendingChoice === 'true'
                              ? 'border-emerald-600 bg-emerald-200 ring-2 ring-emerald-500 text-emerald-950'
                              : 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          Benar
                        </button>
                        <button
                          type="button"
                          disabled={submitting || roomState.status !== 'playing'}
                          onClick={() => void handleSubmitAnswer(false, 'false')}
                          className={`min-h-[54px] py-3.5 rounded-xl border font-bold text-sm transition-transform active:scale-[0.99] ${
                            pendingChoice === 'false'
                              ? 'border-red-600 bg-red-200 ring-2 ring-red-500 text-red-950'
                              : 'border-red-300 bg-red-50 hover:bg-red-100 text-red-900'
                          }`}
                        >
                          Salah
                        </button>
                      </div>
                    )}

                    {(activeQuestion.type === 'short_answer' ||
                      activeQuestion.type === 'numeric' ||
                      activeQuestion.type === 'open_ended') && (
                      <div className="space-y-3">
                        {activeQuestion.type === 'open_ended' ? (
                          <textarea
                            rows={3}
                            value={singleAnswer}
                            onChange={(e) => setSingleAnswer(e.target.value)}
                            placeholder="Tulis jawaban uraianmu dengan jelas..."
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                          />
                        ) : (
                          <input
                            type={activeQuestion.type === 'numeric' ? 'number' : 'text'}
                            step="any"
                            value={singleAnswer}
                            onChange={(e) => setSingleAnswer(e.target.value)}
                            placeholder={
                              activeQuestion.type === 'numeric'
                                ? 'Ketik jawaban angka...'
                                : 'Ketik jawaban singkat...'
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => handleSubmitAnswer()}
                          disabled={!singleAnswer.trim() || submitting}
                          className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold disabled:opacity-50"
                        >
                          Kirim Jawaban
                        </button>
                      </div>
                    )}

                    {activeQuestion.type === 'matching' &&
                      activeQuestion.matchingPairs && (
                        <div className="space-y-3">
                          {activeQuestion.matchingPairs.map((pair) => (
                            <div
                              key={pair.id}
                              className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center text-sm"
                            >
                              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 font-semibold">
                                {pair.left}
                              </div>
                              <select
                                aria-label={`Pasangan untuk ${pair.left}`}
                                value={matchingAnswer[pair.left] ?? ''}
                                onChange={(e) =>
                                  setMatchingAnswer((prev) => ({
                                    ...prev,
                                    [pair.left]: e.target.value,
                                  }))
                                }
                                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                              >
                                <option value="">-- Pilih pasangan --</option>
                                {activeQuestion.matchingPairs!.map((opt) => (
                                  <option key={opt.id} value={opt.right}>
                                    {opt.right}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => handleSubmitAnswer()}
                            disabled={submitting}
                            className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold"
                          >
                            Kirim Pasangan
                          </button>
                        </div>
                      )}

                    {activeQuestion.type === 'ordering' && (
                      <div className="space-y-3">
                        <p className="text-xs text-slate-500">
                          Klik panah untuk menyusun urutan yang benar:
                        </p>
                        {orderingAnswer.map((item, idx) => (
                          <div
                            key={`${item}_${idx}`}
                            className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm"
                          >
                            <span>
                              <strong className="font-mono mr-2">{idx + 1}.</strong>
                              {item}
                            </span>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => {
                                  const next = [...orderingAnswer];
                                  [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                  setOrderingAnswer(next);
                                }}
                                className="px-2 py-1 text-xs rounded border border-slate-300 disabled:opacity-30"
                              >
                                Naik
                              </button>
                              <button
                                type="button"
                                disabled={idx === orderingAnswer.length - 1}
                                onClick={() => {
                                  const next = [...orderingAnswer];
                                  [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                                  setOrderingAnswer(next);
                                }}
                                className="px-2 py-1 text-xs rounded border border-slate-300 disabled:opacity-30"
                              >
                                Turun
                              </button>
                            </div>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => handleSubmitAnswer()}
                          disabled={submitting}
                          className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold"
                        >
                          Kirim Urutan
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center py-6 space-y-2">
                    <p className="font-bold">Semua soal telah kamu selesaikan!</p>
                    <p className="text-xs text-slate-500">
                      Menunggu peserta lain menyelesaikan balapan atau guru mengakhiri sesi.
                    </p>
                  </div>
                )}
              </div>
            )}

            {isHost && !isWhiteboard && activeQuestion && roomState.settings.pacing === 'host_paced' && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                <div className="text-xs font-semibold text-blue-600 mb-1">
                  Tampilan Proyektor Soal {activeQuestionIndex + 1}/{questions.length}
                </div>
                <div
                  className="eduzone-prose text-lg font-bold"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeHtml(activeQuestion.promptHtml),
                  }}
                />
              </div>
            )}
          </div>

          {/* Right Column: Real-Time Leaderboard */}
          <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-500" />
                <span>Papan Peringkat Langsung</span>
              </h2>
              <span className="text-xs font-mono text-slate-500">
                Finis: #{roomState.map.tileCount}
              </span>
            </div>

            <div className="space-y-2 max-h-[540px] overflow-y-auto">
              {rankedPlayers.map((p, idx) => (
                <div
                  key={p.id}
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                    p.id === activePlayer?.id
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 text-xs font-mono font-bold text-slate-500">
                      #{idx + 1}
                    </span>
                    <AvatarGraphic
                      avatarId={p.avatarId}
                      customColor={p.color}
                      mood={
                        p.lastOutcome === 'correct'
                          ? 'happy'
                          : p.lastOutcome === 'wrong'
                            ? 'sad'
                            : 'neutral'
                      }
                      size={32}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate flex items-center gap-1.5">
                        <span>{p.name}</span>
                        {isWhiteboard && p.id === activePlayer?.id && (
                          <span className="text-[10px] font-bold text-emerald-600">GILIRAN</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Petak {p.position}/{roomState.map.tileCount} · {p.correctCount}B/{p.wrongCount}S
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums font-bold text-sm text-blue-600">
                    {p.score}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </main>
      )}

      {/* PODIUM / ENDED VIEW */}
      {roomState.status === 'ended' && (
        <main className="flex-1 max-w-4xl w-full mx-auto p-6 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-6">
            <div>
              <Trophy className="w-10 h-10 text-amber-500 mx-auto mb-2" />
              <h1 className="text-2xl font-extrabold">Podium Juara Arena</h1>
              <p className="text-sm text-slate-500">
                Selamat kepada seluruh peserta yang telah berjuang di {roomState.quizTitle}!
              </p>
            </div>

            {/* Top 3 Podium */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end pt-4">
              {[1, 0, 2].map((rankIdx) => {
                const winner = rankedPlayers[rankIdx];
                if (!winner) return <div key={rankIdx} className="hidden sm:block" />;
                const place = rankIdx + 1;
                return (
                  <div
                    key={winner.id}
                    className={`rounded-2xl border p-4 flex flex-col items-center gap-2 ${
                      place === 1
                        ? 'border-amber-400 bg-amber-50/70 dark:bg-amber-950/30 sm:pb-8'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'
                    }`}
                  >
                    <span className="text-xs font-mono font-bold text-amber-600">
                      JUARA {place}
                    </span>
                    <AvatarGraphic
                      avatarId={winner.avatarId}
                      customColor={winner.color}
                      size={place === 1 ? 68 : 52}
                    />
                    <div className="font-bold text-base">{winner.name}</div>
                    <div className="font-mono tabular-nums font-bold text-lg text-blue-600">
                      {winner.score} poin
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      Petak {winner.position}/{roomState.map.tileCount} · {winner.correctCount} Benar
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Full Rankings */}
            <div className="text-left border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
              <h2 className="text-sm font-bold">Rekap Peringkat Lengkap</h2>
              {rankedPlayers.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between text-xs py-2 border-b border-slate-100 dark:border-slate-800 last:border-0"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold w-6">#{idx + 1}</span>
                    <span className="font-semibold">{p.name}</span>
                  </div>
                  <div className="font-mono tabular-nums">
                    Petak {p.position} · {p.correctCount} Benar / {p.wrongCount} Salah ·{' '}
                    <strong>{p.score} poin</strong>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {(isHost || soloMode || isWhiteboard) && (
                <button
                  type="button"
                  onClick={async () => {
                    await handleHostAction('reset');
                    if (isWhiteboard || soloMode) {
                      await handleHostAction('start');
                    }
                  }}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
                >
                  Main Lagi (Reset Room)
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold"
              >
                Keluar dari Arena
              </button>
            </div>
          </div>
        </main>
      )}
    </div>
  );
};
