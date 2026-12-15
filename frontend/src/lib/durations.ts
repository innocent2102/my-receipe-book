/**
 * Finds cooking durations in recipe instructions ("Simmer for 20 minutes", "Piecz 1 godz.
 * i 15 min") and turns them into timer definitions. Deterministic and offline: plain
 * pattern matching for English and Polish, the languages the app supports. Numbers that
 * are not followed by a time unit (temperatures, quantities, step numbers) are ignored.
 */

/** A cooking timer of a recipe step, as saved with the recipe. */
export type RecipeTimer = {
  /** 0-based index of the step in the recipe's instructions. */
  step: number;
  /** Suggested duration; the lower bound of a range such as "20-25 minutes". */
  seconds: number;
  /** Upper bound of a range. */
  maxSeconds?: number;
  /** The phrase the timer was detected from; absent for timers added by hand. */
  text?: string;
  /** Optional name given by the user. */
  label?: string;
};

export type DetectedDuration = {
  /** The phrase as written in the instruction, e.g. "20–25 minutes". */
  text: string;
  /** Where the phrase starts in the instruction. */
  index: number;
  seconds: number;
  maxSeconds?: number;
};

/** Longest timer the app accepts (also enforced by the backend). */
export const MAX_TIMER_SECONDS = 48 * 60 * 60;

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  'forty-five': 45,
  fifty: 50,
  sixty: 60,
  ninety: 90,
  'half a': 0.5,
  'half an': 0.5,
  jeden: 1,
  jedna: 1,
  jedną: 1,
  dwa: 2,
  dwie: 2,
  trzy: 3,
  cztery: 4,
  pięć: 5,
  sześć: 6,
  siedem: 7,
  osiem: 8,
  dziewięć: 9,
  dziesięć: 10,
  piętnaście: 15,
  dwadzieścia: 20,
  trzydzieści: 30,
  czterdzieści: 40,
  pół: 0.5,
  półtorej: 1.5,
  półtora: 1.5,
};

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75 };

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const WORDS = Object.keys(WORD_NUMBERS)
  .sort((a, b) => b.length - a.length)
  .map((word) => escape(word).replace(/ /g, '\\s+'))
  .join('|');

const NUMBER = String.raw`(?:\d+(?:[.,]\d+)?(?:\s*[½¼¾]|\s+\d\/\d)?|\d\/\d|[½¼¾]|(?:${WORDS})(?![\p{L}]))`;
const RANGE = String.raw`(?:\s*[-–—]\s*|\s+(?:to|do|or|lub|albo)\s+)`;
const UNIT = String.raw`(hours?|hrs?\.?|h\.?|godz(?:in\p{L}*|\.)?|minut\p{L}*|mins?\.?|second\p{L}*|secs?\.?|sekund\p{L}*|sek\.?|s|kwadrans\p{L}*)`;
const HALF = String.raw`(\s+(?:and\s+a\s+half|i\s+pół))?`;

const AMOUNT = new RegExp(
  String.raw`(?<![\p{L}\d.,/])(${NUMBER})(?:${RANGE}(${NUMBER}))?\s*(?:-\s*)?${UNIT}(?![\p{L}])${HALF}`,
  'giu'
);

/** "na godzinę", "przez minutę", "po kwadransie": a Polish unit standing for one of it. */
const BARE = /(?<![\p{L}])(?:na|przez|po|około|ok\.)\s+(godzinę|minutę|sekundę|kwadrans\p{L}*)(?![\p{L}])/giu;

const JOINER = /^\s*,?\s*(?:(?:and|i|plus|\+)\s*)?$/iu;

function unitSeconds(unit: string): number {
  const value = unit.toLowerCase();
  if (value.startsWith('kwadrans')) return 15 * 60;
  if (value.startsWith('h') || value.startsWith('godz')) return 60 * 60;
  if (value.startsWith('min')) return 60;
  return 1;
}

function parseNumber(raw: string): number | null {
  const value = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (value in WORD_NUMBERS) return WORD_NUMBERS[value];
  if (value in FRACTIONS) return FRACTIONS[value];
  const simpleFraction = /^(\d)\/(\d)$/.exec(value);
  if (simpleFraction) return Number(simpleFraction[1]) / Number(simpleFraction[2]);
  const mixed = /^(\d+(?:[.,]\d+)?)\s*(?:([½¼¾])|(\d)\/(\d))?$/.exec(value);
  if (!mixed) return null;
  let total = Number(mixed[1].replace(',', '.'));
  if (mixed[2]) total += FRACTIONS[mixed[2]];
  if (mixed[3] && mixed[4] && Number(mixed[4]) !== 0) total += Number(mixed[3]) / Number(mixed[4]);
  return Number.isFinite(total) ? total : null;
}

type Match = DetectedDuration & { end: number; unit: number; ranged: boolean };

/** "min." at the end of a sentence: the full stop is not part of the duration. */
function trimTrailingDot(text: string): string {
  return /\s(?:min|sec|sek|godz|hrs?|h|s)\.$/i.test(text) || /\d(?:min|sec|sek|godz|hrs?|h|s)\.$/i.test(text)
    ? text.slice(0, -1)
    : text;
}

function amountMatches(text: string): Match[] {
  const matches: Match[] = [];
  for (const found of text.matchAll(AMOUNT)) {
    const [whole, low, high, unit, half] = found;
    const perUnit = unitSeconds(unit);
    const lowValue = parseNumber(low);
    const highValue = high ? parseNumber(high) : null;
    if (lowValue === null || (high && highValue === null)) continue;
    const extra = half ? 0.5 * perUnit : 0;
    const phrase = half ? whole : trimTrailingDot(whole);
    const seconds = Math.round(lowValue * perUnit + extra);
    const maxSeconds = highValue !== null ? Math.round(highValue * perUnit + extra) : undefined;
    matches.push({
      text: phrase,
      index: found.index ?? 0,
      end: (found.index ?? 0) + phrase.length,
      seconds,
      ...(maxSeconds !== undefined && maxSeconds > seconds ? { maxSeconds } : {}),
      unit: perUnit,
      ranged: highValue !== null,
    });
  }
  return matches;
}

function bareMatches(text: string): Match[] {
  const matches: Match[] = [];
  for (const found of text.matchAll(BARE)) {
    const noun = found[1];
    const index = (found.index ?? 0) + found[0].length - noun.length;
    const perUnit = unitSeconds(noun);
    matches.push({ text: noun, index, end: index + noun.length, seconds: perUnit, unit: perUnit, ranged: false });
  }
  return matches;
}

/** The text between two durations; the dot of an abbreviation ("1 godz. i 15 min") is not a gap. */
function gapAfter(previous: Match, match: Match, text: string): string {
  const gap = text.slice(previous.end, match.index);
  return gap.startsWith('.') && /(?:godz|min|sec|sek|hrs?|h|s)$/i.test(previous.text) ? gap.slice(1) : gap;
}

/** Joins "1 hour" + "and 30 minutes" into one 90-minute duration. */
function combine(matches: Match[], text: string): Match[] {
  const combined: Match[] = [];
  for (const match of matches) {
    const previous = combined[combined.length - 1];
    if (
      previous &&
      !previous.ranged &&
      !match.ranged &&
      match.unit < previous.unit &&
      JOINER.test(gapAfter(previous, match, text))
    ) {
      previous.seconds += match.seconds;
      previous.end = match.end;
      previous.unit = match.unit;
      previous.text = text.slice(previous.index, match.end);
      continue;
    }
    combined.push({ ...match });
  }
  return combined;
}

/** Every cooking duration mentioned in one instruction, in reading order. */
export function detectDurations(text: string): DetectedDuration[] {
  if (!text) return [];
  const amounts = amountMatches(text);
  const bare = bareMatches(text).filter(
    (match) => !amounts.some((amount) => match.index < amount.end && amount.index < match.end)
  );
  return combine([...amounts, ...bare].sort((a, b) => a.index - b.index), text)
    .filter((match) => match.seconds > 0 && match.seconds <= MAX_TIMER_SECONDS)
    .map(({ text: phrase, index, seconds, maxSeconds }) => ({
      text: phrase,
      index,
      seconds,
      ...(maxSeconds !== undefined && maxSeconds <= MAX_TIMER_SECONDS ? { maxSeconds } : {}),
    }));
}

/** Timers for every step of a recipe, as detected from the text. */
export function detectRecipeTimers(instructions: string[]): RecipeTimer[] {
  return instructions.flatMap((instruction, step) =>
    detectDurations(instruction).map(({ text, seconds, maxSeconds }) => ({
      step,
      seconds,
      ...(maxSeconds !== undefined ? { maxSeconds } : {}),
      text,
    }))
  );
}

/**
 * The timers of a recipe: the saved definitions, or — for recipes saved before timers
 * existed — the ones detected from the instructions.
 */
export function recipeTimers(recipe: { instructions?: string[]; timers?: RecipeTimer[] }): RecipeTimer[] {
  return recipe.timers ?? detectRecipeTimers(recipe.instructions ?? []);
}

type StepTimer = Omit<RecipeTimer, 'step'>;

/**
 * Keeps a step's timers in line with an edited instruction: timers added or changed by
 * the user are kept, detected timers whose phrase disappeared are dropped, and phrases
 * that are new in the text get a timer. A timer the user removed stays removed as long as
 * its phrase is unchanged.
 */
export function reconcileStepTimers(previousText: string, nextText: string, timers: StepTimer[]): StepTimer[] {
  const previous = detectDurations(previousText).map((match) => match.text);
  const next = detectDurations(nextText);
  const available = next.map((match) => match.text);

  const kept = timers.filter((timer) => {
    if (!timer.text) return true;
    const at = available.indexOf(timer.text);
    if (at === -1) return false;
    available.splice(at, 1);
    return true;
  });

  const known = [...previous];
  const added: StepTimer[] = [];
  for (const match of next) {
    const at = known.indexOf(match.text);
    if (at !== -1) {
      known.splice(at, 1);
      continue;
    }
    if (kept.some((timer) => timer.text === match.text)) continue;
    added.push({
      seconds: match.seconds,
      ...(match.maxSeconds !== undefined ? { maxSeconds: match.maxSeconds } : {}),
      text: match.text,
    });
  }
  return [...kept, ...added];
}

/** A piece of an instruction: plain text, or a detected duration with its timer. */
export type InstructionPart = { text: string; timer?: RecipeTimer };

/**
 * Splits an instruction so each timer that was detected from it sits on its phrase.
 * Returns the parts plus the timers without a phrase in the text (added by hand, or
 * left behind after an edit), which are shown next to the instruction instead.
 */
export function splitInstruction(
  text: string,
  timers: RecipeTimer[]
): { parts: InstructionPart[]; loose: RecipeTimer[] } {
  const placed: { index: number; end: number; timer: RecipeTimer }[] = [];
  const loose: RecipeTimer[] = [];
  for (const timer of timers) {
    if (!timer.text) {
      loose.push(timer);
      continue;
    }
    let from = 0;
    let index = text.indexOf(timer.text, from);
    while (index !== -1 && placed.some((p) => index < p.end && p.index < index + timer.text!.length)) {
      from = index + 1;
      index = text.indexOf(timer.text, from);
    }
    if (index === -1) loose.push(timer);
    else placed.push({ index, end: index + timer.text.length, timer });
  }
  placed.sort((a, b) => a.index - b.index);

  const parts: InstructionPart[] = [];
  let cursor = 0;
  for (const { index, end, timer } of placed) {
    if (index > cursor) parts.push({ text: text.slice(cursor, index) });
    parts.push({ text: text.slice(index, end), timer });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return { parts, loose };
}

/** "1 h 30 min", "45 s": compact and the same in both languages. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const parts = [
    hours ? `${hours} h` : '',
    minutes ? `${minutes} min` : '',
    rest || (!hours && !minutes) ? `${rest} s` : '',
  ].filter(Boolean);
  return parts.join(' ');
}

/** A countdown such as "4:09" or "1:05:09"; rounds up so "0:00" only shows when time is up. */
export function formatCountdown(milliseconds: number): string {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** A timer name taken from its instruction, cut at a word near `max` characters. */
export function timerLabelFrom(instruction: string, max = 60): string {
  const text = instruction.replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}
