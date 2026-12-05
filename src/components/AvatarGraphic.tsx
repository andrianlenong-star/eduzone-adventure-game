import React from 'react';
import { getAvatarById } from '../shared/avatars';

export type AvatarMood = 'neutral' | 'happy' | 'sad';

interface AvatarGraphicProps {
  avatarId: string;
  customColor?: string;
  size?: number;
  className?: string;
  mood?: AvatarMood;
}

export const AvatarGraphic: React.FC<AvatarGraphicProps> = ({
  avatarId,
  customColor,
  size = 44,
  className = '',
  mood = 'neutral',
}) => {
  const def = getAvatarById(avatarId);
  const bodyColor = customColor || def.primaryColor;
  const secondary = def.secondaryColor;
  const accent = def.accentColor;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-label={`${def.name}${mood === 'happy' ? ' (Senang)' : mood === 'sad' ? ' (Sedih)' : ''}`}
      data-mood={mood}
      className={`shrink-0 ${className}`}
    >
      {/* Background badge */}
      <circle
        cx="32"
        cy="32"
        r="30"
        fill={mood === 'happy' ? '#ECFDF5' : mood === 'sad' ? '#FEF2F2' : secondary}
        stroke={mood === 'happy' ? '#10B981' : mood === 'sad' ? '#EF4444' : bodyColor}
        strokeWidth="2.5"
      />

      {/* Accessory behind/top */}
      {def.accessory === 'ears' && (
        <>
          <circle cx="17" cy="18" r="7" fill={bodyColor} />
          <circle cx="47" cy="18" r="7" fill={bodyColor} />
          <circle cx="17" cy="18" r="3.5" fill={secondary} />
          <circle cx="47" cy="18" r="3.5" fill={secondary} />
        </>
      )}
      {def.accessory === 'antenna' && (
        <>
          <line x1="32" y1="14" x2="32" y2="6" stroke={accent} strokeWidth="3" strokeLinecap="round" />
          <circle cx="32" cy="6" r="4" fill={mood === 'happy' ? '#10B981' : mood === 'sad' ? '#EF4444' : accent} />
        </>
      )}
      {def.accessory === 'crown' && (
        <path
          d="M20 20L24 9L32 16L40 9L44 20H20Z"
          fill={accent}
          stroke="#0F172A"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      )}
      {def.accessory === 'hat' && (
        <>
          <path d="M16 21H48" stroke={accent} strokeWidth="4" strokeLinecap="round" />
          <path d="M22 20L26 10H38L42 20H22Z" fill={accent} />
        </>
      )}
      {def.accessory === 'cap' && (
        <>
          <path d="M16 17L32 10L48 17L32 23L16 17Z" fill={accent} />
          <circle cx="46" cy="21" r="2.2" fill={bodyColor} />
        </>
      )}

      {/* Shoulders */}
      <path
        d="M15 55C15 44 22 39 32 39C42 39 49 44 49 55"
        fill={bodyColor}
      />

      {/* Head */}
      {def.archetype === 'robot' ? (
        <rect x="17" y="16" width="30" height="26" rx="7" fill={bodyColor} />
      ) : (
        <circle cx="32" cy="29" r="14" fill={bodyColor} />
      )}

      {/* Face plate */}
      {def.archetype === 'robot' ? (
        <rect x="21" y="21" width="22" height="14" rx="4" fill="#0F172A" />
      ) : (
        <ellipse cx="32" cy="31" rx="10.5" ry="9.5" fill={secondary} />
      )}

      {/* Goggles if scientist/astronaut */}
      {def.accessory === 'goggles' && (
        <>
          <circle cx="26.5" cy="28" r="5" fill="#E0F2FE" stroke={accent} strokeWidth="2.2" />
          <circle cx="37.5" cy="28" r="5" fill="#E0F2FE" stroke={accent} strokeWidth="2.2" />
          <line x1="31.5" y1="28" x2="32.5" y2="28" stroke={accent} strokeWidth="2" />
        </>
      )}

      {/* Eyes & Brows by mood */}
      {def.archetype === 'robot' ? (
        mood === 'happy' ? (
          <>
            <path d="M24.5 27.5Q27 24 29.5 27.5" stroke="#34D399" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M34.5 27.5Q37 24 39.5 27.5" stroke="#34D399" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M27.5 31.5Q32 35 36.5 31.5" stroke="#34D399" strokeWidth="2" strokeLinecap="round" />
          </>
        ) : mood === 'sad' ? (
          <>
            <path d="M24.5 25.5L29.5 28.5M29.5 25.5L24.5 28.5" stroke="#F87171" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M34.5 25.5L39.5 28.5M39.5 25.5L34.5 28.5" stroke="#F87171" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M28 33Q32 30.2 36 33" stroke="#F87171" strokeWidth="2" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="27" cy="28" r="2.5" fill="#38BDF8" />
            <circle cx="37" cy="28" r="2.5" fill="#38BDF8" />
          </>
        )
      ) : mood === 'happy' ? (
        <>
          {/* Rosy cheeks */}
          <circle cx="24" cy="32.5" r="2.1" fill="#FB7185" opacity="0.55" />
          <circle cx="40" cy="32.5" r="2.1" fill="#FB7185" opacity="0.55" />
          {/* Happy ^ ^ eyes */}
          <path d="M24.5 28.5Q27 24.5 29.5 28.5" stroke="#0F172A" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M34.5 28.5Q37 24.5 39.5 28.5" stroke="#0F172A" strokeWidth="2.3" strokeLinecap="round" />
          {/* Big happy open smile */}
          <path d="M26.5 33.2C27.8 38.2 36.2 38.2 37.5 33.2Z" fill="#0F172A" />
          <path d="M29 35.8C30.8 37.2 33.2 37.2 35 35.8" stroke="#FB7185" strokeWidth="2" strokeLinecap="round" />
        </>
      ) : mood === 'sad' ? (
        <>
          {/* Worried angled eyebrows */}
          <path d="M24 25.2L29 23.6" stroke="#0F172A" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M40 25.2L35 23.6" stroke="#0F172A" strokeWidth="1.9" strokeLinecap="round" />
          {/* Droopy/dizzy eyes */}
          <circle cx="27" cy="28.6" r="2.1" fill="#0F172A" />
          <circle cx="37" cy="28.6" r="2.1" fill="#0F172A" />
          <circle cx="27.5" cy="28" r="0.7" fill="#FFFFFF" />
          <circle cx="37.5" cy="28" r="0.7" fill="#FFFFFF" />
          {/* Tear / sweatdrop */}
          <path d="M41.5 27.5C41.5 27.5 44 30.8 44 32.3C44 33.6 42.9 34.6 41.5 34.6C40.1 34.6 39 33.6 39 32.3C39 30.8 41.5 27.5 41.5 27.5Z" fill="#38BDF8" />
          {/* Sad downturn frown */}
          <path d="M27.2 36.8C29.2 34 34.8 34 36.8 36.8" stroke="#0F172A" strokeWidth="2.2" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="27" cy="28" r="2.3" fill="#0F172A" />
          <circle cx="37" cy="28" r="2.3" fill="#0F172A" />
          <circle cx="27.8" cy="27.2" r="0.8" fill="#FFFFFF" />
          <circle cx="37.8" cy="27.2" r="0.8" fill="#FFFFFF" />
          <path
            d="M27.5 34.5C29 36.8 35 36.8 36.5 34.5"
            stroke="#0F172A"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      )}

      {/* Happy sparkle stars */}
      {mood === 'happy' && (
        <>
          <path d="M12 16L13.2 13L14.4 16L17.4 17.2L14.4 18.4L13.2 21.4L12 18.4L9 17.2L12 16Z" fill="#F59E0B" />
          <path d="M51 14L52 11.8L53 14L55.2 15L53 16L52 18.2L51 16L48.8 15L51 14Z" fill="#F59E0B" />
        </>
      )}

      {/* Collar / Emblem */}
      <circle cx="32" cy="48" r="4" fill={accent} />
    </svg>
  );
};
