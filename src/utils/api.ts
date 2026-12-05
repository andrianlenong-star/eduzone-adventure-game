import DOMPurify from 'dompurify';

let authTokenMemory: string | null = null;

export function setAuthToken(token: string | null): void {
  authTokenMemory = token;
}

export function getAuthToken(): string | null {
  return authTokenMemory;
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (authTokenMemory && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${authTokenMemory}`);
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || `HTTP ${res.status}` };
  }

  if (!res.ok) {
    const errMsg =
      (data as { error?: string }).error || `Permintaan gagal (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function sanitizeHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      'ul',
      'ol',
      'li',
      'sup',
      'sub',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'img',
      'span',
      'div',
      'blockquote',
    ],
    ALLOWED_ATTR: ['src', 'alt', 'class', 'style', 'colspan', 'rowspan'],
  });
}

// Procedural Web Audio sound effects (zero external MP3 dependencies)
let audioCtx: AudioContext | null = null;

export function playGameSound(
  type: 'correct' | 'wrong' | 'move' | 'powerup' | 'win',
  enabled = true,
): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    const playTone = (
      freq: number,
      startOffset: number,
      dur: number,
      wave: OscillatorType = 'sine',
      gainVal = 0.08,
    ) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(gainVal, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur);
    };

    if (type === 'correct') {
      playTone(523.25, 0, 0.12, 'triangle', 0.1);
      playTone(659.25, 0.09, 0.14, 'triangle', 0.1);
      playTone(783.99, 0.18, 0.22, 'triangle', 0.1);
    } else if (type === 'wrong') {
      playTone(260, 0, 0.15, 'sawtooth', 0.06);
      playTone(196, 0.14, 0.25, 'sawtooth', 0.06);
    } else if (type === 'move') {
      playTone(440, 0, 0.07, 'sine', 0.06);
    } else if (type === 'powerup') {
      playTone(587.33, 0, 0.08, 'sine', 0.09);
      playTone(880, 0.08, 0.18, 'sine', 0.09);
    } else if (type === 'win') {
      playTone(523.25, 0, 0.14, 'triangle', 0.11);
      playTone(659.25, 0.12, 0.14, 'triangle', 0.11);
      playTone(783.99, 0.24, 0.14, 'triangle', 0.11);
      playTone(1046.5, 0.36, 0.38, 'triangle', 0.12);
    }
  } catch {
    // Ignore audio context blocks
  }
}
