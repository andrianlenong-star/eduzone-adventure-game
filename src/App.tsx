/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { MultiplayerArena } from './components/MultiplayerArena';
import { PortalLanding } from './components/PortalLanding';
import { TeacherWorkspace } from './components/TeacherWorkspace';
import {
  WhiteboardSetupModal,
  type WhiteboardTeamDraft,
} from './components/WhiteboardSetupModal';
import { AVATAR_CATALOG, AVATAR_COLOR_PALETTE } from './shared/avatars';
import type { GameMap, GameRoomState, Quiz, RoomPlayer, RoomSettings, UserProfile } from './shared/types';
import { apiFetch, setAuthToken } from './utils/api';

type AppView = 'landing' | 'teacher' | 'arena';

interface ArenaLaunchConfig {
  code: string;
  isHost: boolean;
  soloMode: boolean;
  whiteboardMode: boolean;
  initialPlayer?: { id: string; token: string } | null;
}

export default function App() {
  const [view, setView] = useState<AppView>('landing');
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | null>(null);
  const [whiteboardModalOpen, setWhiteboardModalOpen] = useState(false);
  const [whiteboardDefaults, setWhiteboardDefaults] = useState<{
    quizId?: string;
    mapId?: string;
  }>({});

  const [darkMode, setDarkMode] = useState(false);
  const [prefer3d, setPrefer3d] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [arenaConfig, setArenaConfig] = useState<ArenaLaunchConfig>({
    code: '',
    isHost: false,
    soloMode: false,
    whiteboardMode: false,
    initialPlayer: null,
  });
  const [launchingSolo, setLaunchingSolo] = useState(false);
  const [soloError, setSoloError] = useState('');
  const autostartDoneRef = useRef(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const loadUserSettings = useCallback(async () => {
    try {
      const s = await apiFetch<{
        darkMode: boolean;
        prefer3d: boolean;
        soundEnabled: boolean;
      }>('/api/settings');
      setDarkMode(s.darkMode);
      setPrefer3d(s.prefer3d);
      setSoundEnabled(s.soundEnabled);
    } catch {
      // Ignore if unauthenticated
    }
  }, []);

  const persistSettings = useCallback(
    async (next: { darkMode: boolean; prefer3d: boolean; soundEnabled: boolean }) => {
      if (!currentUser) return;
      try {
        await apiFetch('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({
            ...next,
            schoolName: currentUser.schoolName ?? '',
          }),
        });
      } catch {
        // ignore transient
      }
    },
    [currentUser],
  );

  const handleStartSoloPractice = useCallback(async () => {
    if (launchingSolo) return;
    setLaunchingSolo(true);
    setSoloError('');
    try {
      const [quizzes, maps] = await Promise.all([
        apiFetch<Quiz[]>('/api/quizzes').catch(() => [] as Quiz[]),
        apiFetch<GameMap[]>('/api/maps').catch(() => [] as GameMap[]),
      ]);

      const quizId = quizzes[0]?.id ?? 'quiz_seed_1';
      const mapId = maps[0]?.id ?? 'map_fantasy_1';

      const settings: RoomSettings = {
        mode: 'practice',
        pacing: 'self_paced',
        stepsOnCorrect: 2,
        penaltyOnWrong: 1,
        speedBonusEnabled: true,
        specialTilesEnabled: true,
        powerUpsEnabled: true,
        maxPlayers: 10,
        maxAttempts: 1,
        shuffleQuestions: false,
        shuffleOptions: false,
        hideAnswerKeys: false,
        defaultTimeLimitSec: 30,
      };

      const created = await apiFetch<{ room: GameRoomState }>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          quizId,
          mapId,
          settings,
          soloMode: true,
        }),
      });

      const joined = await apiFetch<{
        player: RoomPlayer;
        playerToken: string;
      }>(`/api/rooms/${created.room.code}/join`, {
        method: 'POST',
        body: JSON.stringify({
          name: 'Siswa Latihan',
          avatarId: AVATAR_CATALOG[0].id,
          color: AVATAR_COLOR_PALETTE[0],
        }),
      });

      await apiFetch(`/api/rooms/${created.room.code}/control`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'start',
          soloMode: true,
        }),
      });

      sessionStorage.setItem(
        `eduzone_player_${created.room.code}`,
        JSON.stringify({
          id: joined.player.id,
          token: joined.playerToken,
          name: joined.player.name,
        }),
      );

      setArenaConfig({
        code: created.room.code,
        isHost: false,
        soloMode: true,
        whiteboardMode: false,
        initialPlayer: { id: joined.player.id, token: joined.playerToken },
      });
      setView('arena');
    } catch (err) {
      setSoloError((err as Error).message || 'Gagal memulai latihan mandiri.');
    } finally {
      setLaunchingSolo(false);
    }
  }, [launchingSolo]);

  const handleLaunchWhiteboardRoom = useCallback(
    async (params: { quizId: string; mapId: string; teams: WhiteboardTeamDraft[] }) => {
      const settings: RoomSettings = {
        mode: 'first_to_finish',
        pacing: 'host_paced',
        stepsOnCorrect: 2,
        penaltyOnWrong: 1,
        speedBonusEnabled: true,
        specialTilesEnabled: true,
        powerUpsEnabled: true,
        maxPlayers: 10,
        maxAttempts: 1,
        shuffleQuestions: false,
        shuffleOptions: false,
        hideAnswerKeys: false,
        defaultTimeLimitSec: 35,
        whiteboardMode: true,
      };

      const created = await apiFetch<{ room: GameRoomState }>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          quizId: params.quizId,
          mapId: params.mapId,
          settings,
          whiteboardMode: true,
        }),
      });

      for (const team of params.teams) {
        await apiFetch(`/api/rooms/${created.room.code}/join`, {
          method: 'POST',
          body: JSON.stringify({
            name: team.name,
            avatarId: team.avatarId,
            color: team.color,
          }),
        });
      }

      await apiFetch(`/api/rooms/${created.room.code}/control`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'start',
          whiteboardMode: true,
        }),
      });

      setWhiteboardModalOpen(false);
      setArenaConfig({
        code: created.room.code,
        isHost: true,
        soloMode: false,
        whiteboardMode: true,
        initialPlayer: null,
      });
      setView('arena');
    },
    [],
  );

  // Handle ?join=CODE or ?autostart=1 on initial load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get('join');
    const autostart = params.get('autostart');

    if (joinCode && joinCode.trim().length >= 4) {
      setArenaConfig({
        code: joinCode.trim().toUpperCase(),
        isHost: false,
        soloMode: false,
        whiteboardMode: false,
        initialPlayer: null,
      });
      setView('arena');
      return;
    }

    if (autostart === '1' && !autostartDoneRef.current) {
      autostartDoneRef.current = true;
      void handleStartSoloPractice();
    }
  }, [handleStartSoloPractice]);

  const handleAuthenticated = (user: UserProfile, token: string) => {
    setAuthToken(token);
    setCurrentUser(user);
    setAuthModalMode(null);
    setView('teacher');
    void loadUserSettings();
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setCurrentUser(null);
    setView('landing');
  };

  return (
    <>
      {soloError && view === 'landing' && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 max-w-sm bg-red-600 text-white px-4 py-3 rounded-xl text-xs font-semibold shadow-lg flex items-center justify-between gap-3"
        >
          <span>{soloError}</span>
          <button
            type="button"
            onClick={() => setSoloError('')}
            className="underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {view === 'landing' && (
        <PortalLanding
          currentUser={currentUser}
          onOpenAuth={(mode) => setAuthModalMode(mode)}
          onEnterTeacherWorkspace={() => setView('teacher')}
          onJoinRoomCode={(code) => {
            setArenaConfig({
              code,
              isHost: false,
              soloMode: false,
              whiteboardMode: false,
              initialPlayer: null,
            });
            setView('arena');
          }}
          onStartSoloPractice={() => {
            void handleStartSoloPractice();
          }}
          onStartWhiteboardMode={() => {
            setWhiteboardDefaults({});
            setWhiteboardModalOpen(true);
          }}
        />
      )}

      {view === 'teacher' && currentUser && (
        <TeacherWorkspace
          user={currentUser}
          darkMode={darkMode}
          prefer3d={prefer3d}
          soundEnabled={soundEnabled}
          onToggleDarkMode={(val) => {
            setDarkMode(val);
            void persistSettings({ darkMode: val, prefer3d, soundEnabled });
          }}
          onTogglePrefer3d={(val) => {
            setPrefer3d(val);
            void persistSettings({ darkMode, prefer3d: val, soundEnabled });
          }}
          onToggleSound={(val) => {
            setSoundEnabled(val);
            void persistSettings({ darkMode, prefer3d, soundEnabled: val });
          }}
          onUserUpdated={(updated) => setCurrentUser(updated)}
          onLogout={() => {
            void handleLogout();
          }}
          onBackHome={() => setView('landing')}
          onOpenRoomAsHost={(code) => {
            setArenaConfig({
              code,
              isHost: true,
              soloMode: false,
              whiteboardMode: false,
              initialPlayer: null,
            });
            setView('arena');
          }}
          onStartWhiteboard={(quizId, mapId) => {
            setWhiteboardDefaults({ quizId, mapId });
            setWhiteboardModalOpen(true);
          }}
        />
      )}

      {view === 'arena' && (
        <MultiplayerArena
          initialRoomCode={arenaConfig.code}
          initialPlayer={arenaConfig.initialPlayer}
          isHost={arenaConfig.isHost}
          soloMode={arenaConfig.soloMode}
          whiteboardMode={arenaConfig.whiteboardMode}
          prefer3d={prefer3d}
          soundEnabled={soundEnabled}
          onExit={() => {
            setView(arenaConfig.isHost && currentUser ? 'teacher' : 'landing');
          }}
        />
      )}

      {whiteboardModalOpen && (
        <WhiteboardSetupModal
          defaultQuizId={whiteboardDefaults.quizId}
          defaultMapId={whiteboardDefaults.mapId}
          onClose={() => setWhiteboardModalOpen(false)}
          onLaunch={handleLaunchWhiteboardRoom}
        />
      )}

      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onAuthenticated={handleAuthenticated}
        />
      )}
    </>
  );
}
