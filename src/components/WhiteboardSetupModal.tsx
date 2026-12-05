import React, { useEffect, useState } from 'react';
import { MonitorPlay, Play, Plus, Trash2, X } from 'lucide-react';
import { AVATAR_CATALOG, AVATAR_COLOR_PALETTE, MAP_THEME_INFO } from '../shared/avatars';
import type { GameMap, Quiz } from '../shared/types';
import { apiFetch } from '../utils/api';
import { AvatarGraphic } from './AvatarGraphic';

export interface WhiteboardTeamDraft {
  name: string;
  avatarId: string;
  color: string;
}

interface WhiteboardSetupModalProps {
  onClose: () => void;
  onLaunch: (params: {
    quizId: string;
    mapId: string;
    teams: WhiteboardTeamDraft[];
  }) => Promise<void>;
  defaultQuizId?: string;
  defaultMapId?: string;
}

const DEFAULT_TEAMS: WhiteboardTeamDraft[] = [
  { name: 'Tim Garuda', avatarId: 'av_harimau', color: AVATAR_COLOR_PALETTE[0] },
  { name: 'Tim Elang', avatarId: 'av_robo_emerald', color: AVATAR_COLOR_PALETTE[1] },
  { name: 'Tim Bintang', avatarId: 'av_penyihir', color: AVATAR_COLOR_PALETTE[2] },
];

export const WhiteboardSetupModal: React.FC<WhiteboardSetupModalProps> = ({
  onClose,
  onLaunch,
  defaultQuizId,
  defaultMapId,
}) => {
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [maps, setMaps] = useState<GameMap[]>([]);
  const [quizId, setQuizId] = useState(defaultQuizId ?? '');
  const [mapId, setMapId] = useState(defaultMapId ?? '');
  const [teams, setTeams] = useState<WhiteboardTeamDraft[]>(DEFAULT_TEAMS);
  const [loadingData, setLoadingData] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [qzRes, mpRes] = await Promise.all([
          apiFetch<Quiz[]>('/api/quizzes'),
          apiFetch<GameMap[]>('/api/maps'),
        ]);
        if (cancelled) return;
        setQuizzes(qzRes);
        setMaps(mpRes);
        if (!defaultQuizId && qzRes[0]) setQuizId(qzRes[0].id);
        if (!defaultMapId) {
          const preferred =
            mpRes.find((m) => m.theme === 'canyon_citadel') ?? mpRes[0];
          if (preferred) setMapId(preferred.id);
        }
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [defaultQuizId, defaultMapId]);

  const handleAddTeam = () => {
    if (teams.length >= 8) return;
    const idx = teams.length;
    setTeams((prev) => [
      ...prev,
      {
        name: `Tim ${idx + 1}`,
        avatarId: AVATAR_CATALOG[idx % AVATAR_CATALOG.length].id,
        color: AVATAR_COLOR_PALETTE[idx % AVATAR_COLOR_PALETTE.length],
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quizId || !mapId) {
      setError('Pilih kuis dan peta 3D terlebih dahulu.');
      return;
    }
    const validTeams = teams
      .map((t, i) => ({ ...t, name: t.name.trim() || `Tim ${i + 1}` }))
      .slice(0, 8);
    if (validTeams.length < 2) {
      setError('Tambahkan minimal 2 tim atau pemain untuk bermain bergiliran.');
      return;
    }
    setLaunching(true);
    setError('');
    try {
      await onLaunch({ quizId, mapId, teams: validTeams });
    } catch (err) {
      setError((err as Error).message);
      setLaunching(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wb-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
              <MonitorPlay className="w-5 h-5" />
            </div>
            <div>
              <h2 id="wb-modal-title" className="text-lg font-extrabold">
                Mode Papan Tulis Interaktif Kelas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mainkan bersama satu kelas di 1 layar proyektor atau smartboard tanpa siswa perlu memasukkan kode room.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal papan tulis"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="wb-quiz" className="block text-xs font-semibold mb-1">
                Pilih Kuis Soal
              </label>
              <select
                id="wb-quiz"
                disabled={loadingData}
                value={quizId}
                onChange={(e) => setQuizId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {quizzes.map((qz) => (
                  <option key={qz.id} value={qz.id}>
                    {qz.title} ({qz.questionIds.length} soal)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="wb-map" className="block text-xs font-semibold mb-1">
                Pilih Dunia Papan 3D
              </label>
              <select
                id="wb-map"
                disabled={loadingData}
                value={mapId}
                onChange={(e) => setMapId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({MAP_THEME_INFO[m.theme]?.label ?? m.theme})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">
                Daftar Tim / Kelompok Bermain ({teams.length}/8)
              </span>
              {teams.length < 8 && (
                <button
                  type="button"
                  onClick={handleAddTeam}
                  className="text-xs font-semibold text-blue-600 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Tim</span>
                </button>
              )}
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {teams.map((team, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center gap-2.5"
                >
                  <AvatarGraphic
                    avatarId={team.avatarId}
                    customColor={team.color}
                    size={34}
                  />
                  <input
                    type="text"
                    maxLength={24}
                    aria-label={`Nama tim ${idx + 1}`}
                    value={team.name}
                    onChange={(e) =>
                      setTeams((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, name: e.target.value } : t,
                        ),
                      )
                    }
                    className="flex-1 min-w-[140px] px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                  <select
                    aria-label={`Avatar tim ${idx + 1}`}
                    value={team.avatarId}
                    onChange={(e) =>
                      setTeams((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, avatarId: e.target.value } : t,
                        ),
                      )
                    }
                    className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  >
                    {AVATAR_CATALOG.map((av) => (
                      <option key={av.id} value={av.id}>
                        {av.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="color"
                    aria-label={`Warna pion tim ${idx + 1}`}
                    value={team.color}
                    onChange={(e) =>
                      setTeams((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, color: e.target.value } : t,
                        ),
                      )
                    }
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer"
                  />
                  {teams.length > 2 && (
                    <button
                      type="button"
                      aria-label={`Hapus tim ${idx + 1}`}
                      onClick={() =>
                        setTeams((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={launching || loadingData}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold flex items-center gap-2"
            >
              <Play className="w-4 h-4" />
              <span>{launching ? 'Menyiapkan Arena...' : 'Mulai di Papan Tulis Sekarang'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
