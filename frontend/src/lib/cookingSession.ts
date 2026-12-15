/**
 * Cooking mode support: the cooking session saved on the device (so the user can leave
 * and come back, even offline), matching ingredients to steps, keeping the screen on and
 * hands-free voice commands. Wake lock and voice are progressive enhancements: without
 * browser support cooking mode simply works without them.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { readLocal, writeLocal } from './localDb';

export type CookingSession = {
  recipeId: string;
  /** Servings the ingredient amounts are scaled to; null when the recipe does not say. */
  servings: number | null;
  /** 0-based index of the current step among the recipe's non-empty steps. */
  step: number;
  /** Steps marked as completed. */
  done: number[];
  /** Ingredients (by index) marked as prepared or used. */
  prepared: number[];
  startedAt: string;
  updatedAt: string;
};

const sessionKey = (recipeId: string) => `cooking.${recipeId}`;

const indexList = (value: unknown): number[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((item): item is number => Number.isSafeInteger(item) && item >= 0))]
    : [];

/** Reads a saved session, or null when there is none or it is malformed. */
export function parseCookingSession(value: unknown, recipeId: string): CookingSession | null {
  if (!value || typeof value !== 'object') return null;
  const session = value as Record<string, unknown>;
  if (session.recipeId !== recipeId) return null;
  const step = Number.isSafeInteger(session.step) && (session.step as number) >= 0 ? (session.step as number) : 0;
  const servings =
    Number.isSafeInteger(session.servings) && (session.servings as number) > 0 ? (session.servings as number) : null;
  const now = new Date().toISOString();
  return {
    recipeId,
    servings,
    step,
    done: indexList(session.done),
    prepared: indexList(session.prepared),
    startedAt: typeof session.startedAt === 'string' ? session.startedAt : now,
    updatedAt: typeof session.updatedAt === 'string' ? session.updatedAt : now,
  };
}

export function newCookingSession(recipeId: string, servings: number | null): CookingSession {
  const now = new Date().toISOString();
  return { recipeId, servings, step: 0, done: [], prepared: [], startedAt: now, updatedAt: now };
}

export async function loadCookingSession(userId: string, recipeId: string): Promise<CookingSession | null> {
  return parseCookingSession(await readLocal<unknown>(userId, sessionKey(recipeId)), recipeId);
}

export function saveCookingSession(userId: string, session: CookingSession): Promise<void> {
  return writeLocal(userId, sessionKey(session.recipeId), { ...session, updatedAt: new Date().toISOString() });
}

export function clearCookingSession(userId: string, recipeId: string): Promise<void> {
  return writeLocal(userId, sessionKey(recipeId), null);
}

const IGNORED_WORDS = new Set([
  'and', 'or', 'the', 'for', 'with', 'fresh', 'freshly', 'large', 'small', 'medium', 'ground',
  'whole', 'dried', 'chopped', 'sliced', 'diced', 'minced', 'optional', 'some', 'taste',
  'oraz', 'lub', 'dla', 'świeży', 'świeża', 'świeże', 'duży', 'duża', 'duże', 'mały', 'mała',
  'małe', 'mielony', 'mielona', 'suszony', 'suszona', 'posiekany', 'posiekana', 'opcjonalnie',
]);

const wordsOf = (text: string) => text.toLocaleLowerCase().match(/\p{L}+/gu) ?? [];

/**
 * The ingredients a step mentions, by index. Steps rarely repeat a name word for word
 * ("cebulę" for "cebula", "eggs" for "egg"), so a word matches on its stem — the word
 * without its last two letters, at least three letters long.
 */
export function ingredientsForStep(step: string, ingredients: { name: string }[]): number[] {
  const stepWords = wordsOf(step);
  if (stepWords.length === 0) return [];
  return ingredients.flatMap((ingredient, index) => {
    const stems = wordsOf(ingredient.name)
      .filter((word) => word.length >= 3 && !IGNORED_WORDS.has(word))
      .map((word) => word.slice(0, Math.max(3, word.length - 2)));
    return stems.some((stem) => stepWords.some((word) => word.startsWith(stem))) ? [index] : [];
  });
}

/** Keeps the screen on while `active`, re-acquiring the lock when the page is shown again. */
export function useWakeLock(active: boolean): boolean {
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const wakeLock = typeof navigator !== 'undefined' ? navigator.wakeLock : undefined;
    if (!active || !wakeLock) return;
    let sentinel: WakeLockSentinel | null = null;
    let released = false;

    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
      try {
        const lock = await wakeLock.request('screen');
        if (released) {
          void lock.release();
          return;
        }
        sentinel = lock;
        setLocked(true);
        lock.addEventListener('release', () => setLocked(false));
      } catch {
        // Battery saver or a hidden page refused it; cooking mode works without.
      }
    };
    const onVisibility = () => void acquire();

    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
      setLocked(false);
    };
  }, [active]);

  return locked;
}

export type VoiceCommand = 'next' | 'previous' | 'repeat' | 'ingredients';

const VOICE_PATTERNS: [VoiceCommand, RegExp][] = [
  ['previous', /(?<!\p{L})(previous|back|poprzedn\p{L}*|wstecz|cofnij|wróć)(?!\p{L})/iu],
  ['next', /(?<!\p{L})(next|forward|continue|dalej|następn\p{L}*|kolejn\p{L}*)(?!\p{L})/iu],
  ['repeat', /(?<!\p{L})(repeat|again|powtórz|jeszcze raz)(?!\p{L})/iu],
  ['ingredients', /(?<!\p{L})(ingredients?|składnik\p{L}*)(?!\p{L})/iu],
];

/** Recognises a spoken command in English or Polish, e.g. "next step" or "powtórz". */
export function matchVoiceCommand(transcript: string): VoiceCommand | null {
  const text = transcript.trim();
  if (!text) return null;
  for (const [command, pattern] of VOICE_PATTERNS) {
    if (pattern.test(text)) return command;
  }
  return null;
}

type RecognitionResultEvent = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export const isVoiceSupported = () => recognitionConstructor() !== null;

/**
 * Listens for cooking commands while `enabled`. Recognition stops by itself after a
 * pause, so it is restarted until the user turns voice navigation off.
 */
export function useVoiceCommands({
  enabled,
  locale,
  onCommand,
}: {
  enabled: boolean;
  locale: string;
  onCommand: (command: VoiceCommand) => void;
}): { supported: boolean; error: string | null } {
  const [supported, setSupported] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handler = useRef(onCommand);
  handler.current = onCommand;

  useEffect(() => setSupported(isVoiceSupported()), []);

  useEffect(() => {
    const Constructor = recognitionConstructor();
    if (!enabled || !Constructor) return;
    let active = true;
    setError(null);
    const recognition = new Constructor();
    recognition.lang = locale === 'pl' ? 'pl-PL' : 'en-US';
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (!result.isFinal) continue;
        const command = matchVoiceCommand(result[0]?.transcript ?? '');
        if (command) handler.current(command);
      }
    };
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'audio-capture') {
        active = false;
        setError(event.error);
      }
    };
    recognition.onend = () => {
      if (!active) return;
      try {
        recognition.start();
      } catch {
        // Already started.
      }
    };
    try {
      recognition.start();
    } catch {
      setError('start-failed');
    }
    return () => {
      active = false;
      recognition.onend = null;
      try {
        recognition.abort();
      } catch {
        // Already stopped.
      }
    };
  }, [enabled, locale]);

  return { supported, error };
}

/** Reads a step aloud for the "repeat" command, where speech synthesis exists. */
export function useSpeak(locale: string) {
  return useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = locale === 'pl' ? 'pl-PL' : 'en-US';
        window.speechSynthesis.speak(utterance);
      } catch {
        // No speech output; the step is on screen anyway.
      }
    },
    [locale]
  );
}
