import { describe, expect, it } from 'vitest';
import {
  detectDurations,
  detectRecipeTimers,
  formatCountdown,
  formatDuration,
  reconcileStepTimers,
  recipeTimers,
  splitInstruction,
  timerLabelFrom,
} from '@/lib/durations';

const seconds = (text: string) => detectDurations(text).map((match) => [match.text, match.seconds, match.maxSeconds]);

describe('detectDurations', () => {
  it.each([
    ['Whisk for 30 seconds.', [['30 seconds', 30, undefined]]],
    ['Simmer for 20 minutes.', [['20 minutes', 1200, undefined]]],
    ['Refrigerate for 2 hours.', [['2 hours', 7200, undefined]]],
    ['Cook for 15 min.', [['15 min', 900, undefined]]],
    ['Rest 10 mins, then slice.', [['10 mins', 600, undefined]]],
    ['Bake for 1 hour and 30 minutes.', [['1 hour and 30 minutes', 5400, undefined]]],
    ['Roast 1 h 15 min', [['1 h 15 min', 4500, undefined]]],
    ['Bake for 20–25 minutes.', [['20–25 minutes', 1200, 1500]]],
    ['Bake for 20-25 minutes.', [['20-25 minutes', 1200, 1500]]],
    ['Boil 8 to 10 minutes', [['8 to 10 minutes', 480, 600]]],
    ['Let it rise for an hour and a half.', [['an hour and a half', 5400, undefined]]],
    ['Chill for half an hour', [['half an hour', 1800, undefined]]],
    ['Steam for five minutes', [['five minutes', 300, undefined]]],
    ['Microwave 1½ minutes', [['1½ minutes', 90, undefined]]],
    ['Prepare a 10-minute marinade', [['10-minute', 600, undefined]]],
  ])('reads "%s" in English', (text, expected) => {
    expect(seconds(text)).toEqual(expected);
  });

  it.each([
    ['Gotuj przez 20 minut.', [['20 minut', 1200, undefined]]],
    ['Piecz 1 godz. i 15 min.', [['1 godz. i 15 min', 4500, undefined]]],
    ['Odstaw na godzinę.', [['godzinę', 3600, undefined]]],
    ['Smaż przez minutę', [['minutę', 60, undefined]]],
    ['Piecz 25–30 minut', [['25–30 minut', 1500, 1800]]],
    ['Gotuj 2 godziny', [['2 godziny', 7200, undefined]]],
    ['Ubijaj 30 sekund', [['30 sekund', 30, undefined]]],
    ['Odstaw na półtorej godziny', [['półtorej godziny', 5400, undefined]]],
    ['Duś przez kwadrans', [['kwadrans', 900, undefined]]],
    ['Mieszaj 3 min', [['3 min', 180, undefined]]],
  ])('reads "%s" in Polish', (text, expected) => {
    expect(seconds(text)).toEqual(expected);
  });

  it('finds every duration of a step in order', () => {
    expect(seconds('Fry for 5 minutes, then bake 20 minutes at 180°C.')).toEqual([
      ['5 minutes', 300, undefined],
      ['20 minutes', 1200, undefined],
    ]);
  });

  it('ignores temperatures, quantities and other numbers', () => {
    expect(detectDurations('Preheat the oven to 200°C and add 2 cups of flour.')).toEqual([]);
    expect(detectDurations('Add 350 g of sugar and 4 eggs; makes 12 muffins.')).toEqual([]);
    expect(detectDurations('Use 2 small onions and 1 minced garlic clove.')).toEqual([]);
    expect(detectDurations('Dodaj 2 łyżki mąki i 3 jajka, piecz w 180 stopniach.')).toEqual([]);
    expect(detectDurations('Step 3: cut into 4 cm pieces.')).toEqual([]);
  });

  it('does not join durations that are unrelated', () => {
    expect(seconds('Bake 30 minutes and cool 2 hours')).toEqual([
      ['30 minutes', 1800, undefined],
      ['2 hours', 7200, undefined],
    ]);
  });

  it('drops durations beyond the longest timer', () => {
    expect(detectDurations('Ferment for 100 hours')).toEqual([]);
  });
});

describe('recipe timers', () => {
  it('detects the timers of every step with its index', () => {
    expect(detectRecipeTimers(['Mix', 'Bake 20-25 min', 'Rest 5 minutes'])).toEqual([
      { step: 1, seconds: 1200, maxSeconds: 1500, text: '20-25 min' },
      { step: 2, seconds: 300, text: '5 minutes' },
    ]);
  });

  it('prefers saved timers, also when the user removed all of them', () => {
    expect(recipeTimers({ instructions: ['Boil 5 minutes'], timers: [] })).toEqual([]);
    expect(recipeTimers({ instructions: ['Boil 5 minutes'] })).toEqual([{ step: 0, seconds: 300, text: '5 minutes' }]);
  });
});

describe('reconcileStepTimers', () => {
  it('adds timers for new phrases and drops detected timers whose phrase is gone', () => {
    const timers = reconcileStepTimers('Bake 20 minutes', 'Bake 25 minutes', [{ seconds: 1200, text: '20 minutes' }]);
    expect(timers).toEqual([{ seconds: 1500, text: '25 minutes' }]);
  });

  it('keeps manual and edited timers', () => {
    const timers = reconcileStepTimers('Bake 20 minutes', 'Bake 20 minutes until golden', [
      { seconds: 1320, text: '20 minutes', label: 'Oven' },
      { seconds: 60, label: 'Check' },
    ]);
    expect(timers).toEqual([
      { seconds: 1320, text: '20 minutes', label: 'Oven' },
      { seconds: 60, label: 'Check' },
    ]);
  });

  it('does not bring back a timer the user removed while its phrase stays', () => {
    expect(reconcileStepTimers('Bake 20 minutes', 'Bake 20 minutes, covered', [])).toEqual([]);
  });
});

describe('splitInstruction', () => {
  it('places timers on their phrases and lists the rest separately', () => {
    const detected = { step: 0, seconds: 300, text: '5 minutes' };
    const manual = { step: 0, seconds: 60, label: 'Stir' };
    const stale = { step: 0, seconds: 120, text: '2 minutes' };
    expect(splitInstruction('Fry 5 minutes, then serve.', [detected, manual, stale])).toEqual({
      parts: [{ text: 'Fry ' }, { text: '5 minutes', timer: detected }, { text: ', then serve.' }],
      loose: [manual, stale],
    });
  });

  it('places repeated phrases on separate occurrences', () => {
    const first = { step: 0, seconds: 60, text: '1 minute' };
    const second = { step: 0, seconds: 60, text: '1 minute' };
    const { parts } = splitInstruction('Stir 1 minute, rest 1 minute', [first, second]);
    expect(parts.filter((part) => part.timer).map((part) => part.timer)).toEqual([first, second]);
  });
});

describe('formatting', () => {
  it('formats durations compactly', () => {
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(1200)).toBe('20 min');
    expect(formatDuration(5430)).toBe('1 h 30 min 30 s');
    expect(formatDuration(0)).toBe('0 s');
  });

  it('formats countdowns, rounding up to whole seconds', () => {
    expect(formatCountdown(249_001)).toBe('4:10');
    expect(formatCountdown(3_909_000)).toBe('1:05:09');
    expect(formatCountdown(-5)).toBe('0:00');
  });

  it('shortens long instructions into labels at a word', () => {
    expect(timerLabelFrom('Bake until golden')).toBe('Bake until golden');
    expect(timerLabelFrom('Bake the bread in the preheated oven until golden', 30)).toBe('Bake the bread in the…');
  });
});
