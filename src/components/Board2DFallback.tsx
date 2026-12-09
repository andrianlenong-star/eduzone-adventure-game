import React, { useMemo } from 'react';
import {
  getEnvironmentImagePresentation,
  MAP_THEME_INFO,
  resolveMapSettings,
} from '../shared/avatars';
import { generateTrackCoordinates } from '../shared/gameRules';
import type { GameMap, RoomPlayer, SpecialTileType } from '../shared/types';
import { AvatarGraphic } from './AvatarGraphic';

interface Board2DFallbackProps {
  map: GameMap;
  players: RoomPlayer[];
  focusPlayerId?: string | null;
  heightClass?: string;
}

const TILE_LABELS: Record<SpecialTileType, string> = {
  normal: '',
  bonus: 'Bonus',
  gift: 'Hadiah',
  challenge: 'Tantang',
  back: 'Mundur',
  forward: 'Maju',
  rest: 'Rehat',
  extra_question: 'Ekstra',
  second_chance: 'Perisai',
};

const SHAPE_LABELS: Record<string, string> = {
  curved: 'Jalur Berkelok',
  straight: 'Lintasan Lurus',
  spiral: 'Spiral Menanjak',
  island_loop: 'Lingkar Pulau',
  zigzag: 'Zig-Zag',
};

const TILE_STYLE_CLASSES: Record<SpecialTileType, string> = {
  normal: 'bg-amber-50 text-slate-900 border-slate-900',
  bonus: 'bg-amber-400 text-slate-950 border-slate-900',
  gift: 'bg-pink-500 text-white border-slate-900',
  challenge: 'bg-violet-600 text-white border-slate-900',
  back: 'bg-red-500 text-white border-slate-900',
  forward: 'bg-emerald-500 text-white border-slate-900',
  rest: 'bg-slate-600 text-white border-slate-900',
  extra_question: 'bg-sky-500 text-white border-slate-900',
  second_chance: 'bg-blue-600 text-white border-slate-900',
};

export const Board2DFallback: React.FC<Board2DFallbackProps> = React.memo(({
  map,
  players,
  focusPlayerId,
  heightClass = 'h-[400px] sm:h-[440px]',
}) => {
  const theme = MAP_THEME_INFO[map.theme] ?? MAP_THEME_INFO.fantasy;
  const resolved = resolveMapSettings(map);
  const imgPres = getEnvironmentImagePresentation(resolved.environmentImageUrl);

  const { projectedTiles, svgPath } = useMemo(() => {
    const raw = generateTrackCoordinates(map.tileCount, map.trackShape, {
      tileSpacing: resolved.pathSettings.tileSpacing,
      elevation: resolved.pathSettings.elevation,
    });
    if (raw.length === 0) {
      return { projectedTiles: [], svgPath: '' };
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const c of raw) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.z < minZ) minZ = c.z;
      if (c.z > maxZ) maxZ = c.z;
    }
    const spanX = Math.max(4, maxX - minX);
    const spanZ = Math.max(4, maxZ - minZ);

    const pts = raw.map((c, idx) => {
      const nx = ((c.x - minX) / spanX) * 76 + 12; // 12% .. 88%
      const nz = ((c.z - minZ) / spanZ) * 60 + 23; // 23% .. 83%
      return {
        index: idx,
        xPct: Math.max(8, Math.min(92, nx)),
        yPct: Math.max(18, Math.min(89, nz)),
      };
    });

    // Deterministic minimum-distance relaxation so tight S-curve hairpins never overlap tiles
    const minDist = map.tileCount > 34 ? 6.8 : 9.4;
    for (let iter = 0; iter < 14; iter++) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const dx = pts[j].xPct - pts[i].xPct;
          const dy = pts[j].yPct - pts[i].yPct;
          const dist = Math.hypot(dx, dy) || 0.01;
          if (dist < minDist) {
            const push = (minDist - dist) * 0.52;
            const ux = dx / dist;
            const uy = dy / dist;
            pts[i].xPct = Math.max(8, Math.min(92, pts[i].xPct - ux * push));
            pts[i].yPct = Math.max(18, Math.min(89, pts[i].yPct - uy * push));
            pts[j].xPct = Math.max(8, Math.min(92, pts[j].xPct + ux * push));
            pts[j].yPct = Math.max(18, Math.min(89, pts[j].yPct + uy * push));
          }
        }
      }
    }

    const d = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.xPct.toFixed(2)} ${p.yPct.toFixed(2)}`)
      .join(' ');

    return { projectedTiles: pts, svgPath: d };
  }, [map.tileCount, map.trackShape, resolved.pathSettings.tileSpacing, resolved.pathSettings.elevation]);

  const lightingTint =
    resolved.lightingSettings.preset === 'twilight'
      ? 'from-slate-950/45 via-transparent to-amber-950/25'
      : resolved.lightingSettings.preset === 'cosmic'
        ? 'from-indigo-950/45 via-transparent to-indigo-950/30'
        : resolved.lightingSettings.preset === 'golden_hour'
          ? 'from-sky-900/15 via-transparent to-amber-900/15'
          : 'from-slate-950/15 via-transparent to-slate-950/15';

  const compactTiles = map.tileCount > 34;

  return (
    <div
      data-testid="board-2d-fallback"
      className="w-full rounded-xl border-2 border-slate-900 dark:border-slate-700 bg-slate-900 overflow-hidden shadow-sm"
    >
      {/* Full-Bleed 2D Adventure Map Stage */}
      <div className={`relative w-full ${heightClass} overflow-hidden select-none`}>
        {resolved.environmentImageUrl && (
          <img
            src={resolved.environmentImageUrl}
            alt={map.name}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-300"
            style={{
              objectPosition: imgPres.isStockFooterClipped
                ? imgPres.objectPosition
                : `${50 + resolved.environmentSettings.offsetX * 40}% ${50 - resolved.environmentSettings.offsetY * 40}%`,
              transformOrigin: imgPres.isStockFooterClipped ? 'center top' : 'center center',
              transform: `scale(${Math.max(imgPres.scaleBoost, resolved.environmentSettings.scale)})`,
            }}
          />
        )}

        {/* Atmosphere lighting wash so foreground road & comic tiles pop crisply */}
        <div className={`absolute inset-0 bg-gradient-to-b ${lightingTint}`} />

        {/* Top HUD Banner inside stylized cartoon border */}
        <div className="relative z-20 flex items-center justify-between gap-2 p-3">
          <div className="bg-white/95 dark:bg-slate-900/95 border-2 border-slate-900 rounded-xl px-3 py-1.5 shadow-[0_3px_0_#0f172a] max-w-[72%]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-sky-300 truncate">
              {theme.label} · {SHAPE_LABELS[map.trackShape] ?? map.trackShape}
            </div>
            <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              {map.name}
            </div>
          </div>

          <span className="font-mono tabular-nums text-xs font-extrabold bg-amber-300 text-slate-950 px-2.5 py-1 rounded-xl border-2 border-slate-900 shadow-[0_3px_0_#0f172a] shrink-0">
            {map.tileCount} Petak
          </span>
        </div>

        {/* SVG Stylized Cartoon Trail */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full z-10 pointer-events-none"
        >
          {svgPath && (
            <>
              {/* Dark cartoon ink outer border */}
              <path
                d={svgPath}
                fill="none"
                stroke="#0f172a"
                strokeWidth={Math.max(2.6, 3.2 * resolved.pathSettings.width)}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Main pathway fill */}
              <path
                d={svgPath}
                fill="none"
                stroke={map.primaryColor || '#f59e0b'}
                strokeWidth={Math.max(1.8, 2.2 * resolved.pathSettings.width)}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Center storybook dashed highlight */}
              <path
                d={svgPath}
                fill="none"
                stroke="rgba(255,251,235,0.75)"
                strokeWidth="0.55"
                strokeDasharray="1.8 1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}
        </svg>

        {/* Interactive-Looking Outlined Adventure Tiles */}
        <div className="absolute inset-0 z-20 pointer-events-none">
          {projectedTiles.map((pt) => {
            const idx = pt.index;
            const special = map.specialTiles.find((s) => s.tileIndex === idx);
            const type: SpecialTileType = special?.type ?? 'normal';
            const isStart = idx === 0;
            const isFinish = idx === map.tileCount;

            let badgeClass = TILE_STYLE_CLASSES[type];
            if (isStart) {
              badgeClass = 'bg-emerald-500 text-white border-slate-900';
            } else if (isFinish) {
              badgeClass = 'bg-amber-400 text-slate-950 border-slate-900';
            }

            const sizeCls = compactTiles
              ? 'w-7 h-7 text-[10px]'
              : isStart || isFinish
                ? 'px-2 h-8 text-[11px]'
                : 'w-8 h-8 sm:w-9 sm:h-9 text-xs';

            return (
              <div
                key={idx}
                style={{ left: `${pt.xPct}%`, top: `${pt.yPct}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
              >
                <div
                  title={
                    isStart
                      ? 'MULAI'
                      : isFinish
                        ? 'FINIS'
                        : special && special.type !== 'normal'
                          ? `Petak #${idx}: ${special.label || TILE_LABELS[special.type]}`
                          : `Petak #${idx}`
                  }
                  className={`pointer-events-auto rounded-lg border-2 font-mono font-black flex flex-col items-center justify-center leading-none shadow-[0_3px_0_#0f172a] ${sizeCls} ${badgeClass}`}
                >
                  <span>{isStart ? 'MULAI' : isFinish ? 'FINIS' : idx}</span>
                  {!compactTiles && special && special.type !== 'normal' && !isStart && !isFinish && (
                    <span className="text-[7px] font-sans font-extrabold uppercase tracking-tighter mt-0.5">
                      {(special.label || TILE_LABELS[special.type]).slice(0, 6)}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Smoothly Animated Live Player Tokens with Expressions */}
        <div className="absolute inset-0 z-30 pointer-events-none">
          {players.map((p) => {
            const tileIdx = Math.max(0, Math.min(projectedTiles.length - 1, p.position));
            const pt = projectedTiles[tileIdx];
            if (!pt) return null;
            const peers = players.filter((x) => x.position === p.position);
            const slotIdx = peers.findIndex((x) => x.id === p.id);
            const spreadOffset =
              peers.length > 1 ? (slotIdx - (peers.length - 1) / 2) * 3.1 : 0;
            const mood =
              p.lastOutcome === 'correct'
                ? 'happy'
                : p.lastOutcome === 'wrong'
                  ? 'sad'
                  : 'neutral';
            return (
              <div
                key={p.id}
                title={`${p.name} — Petak ${p.position} (${p.score} poin)`}
                style={{
                  left: `${pt.xPct + spreadOffset}%`,
                  top: `${Math.max(10, pt.yPct - 5.2)}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-500 ease-out pointer-events-auto"
              >
                <div
                  className={`rounded-full p-0.5 bg-white border-2 shadow-[0_2px_0_#0f172a] ${
                    p.id === focusPlayerId
                      ? 'border-blue-600 scale-115 ring-2 ring-amber-300'
                      : 'border-slate-900'
                  }`}
                >
                  <AvatarGraphic
                    avatarId={p.avatarId}
                    customColor={p.color}
                    mood={mood}
                    size={26}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Compact Player & Special Tile Legend Strip */}
      <div className="bg-white dark:bg-slate-900 border-t-2 border-slate-900 dark:border-slate-700 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {players.slice(0, 4).map((p) => (
            <div
              key={p.id}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border ${
                p.id === focusPlayerId
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800'
              }`}
            >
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
                size={18}
              />
              <span className="font-semibold text-slate-900 dark:text-slate-100 max-w-[80px] truncate">
                {p.name}
              </span>
              <span className="font-mono text-[11px] font-bold text-blue-700 dark:text-sky-300">
                #{p.position}
              </span>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {map.specialTiles.slice(0, 4).map((s, i) => (
            <span
              key={i}
              className="px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 font-medium text-slate-700 dark:text-slate-200"
            >
              #{s.tileIndex} {s.label || TILE_LABELS[s.type]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
});
