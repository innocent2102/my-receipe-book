import { describe, expect, it } from 'vitest';
import {
  clearCookingSession,
  ingredientsForStep,
  loadCookingSession,
  matchVoiceCommand,
  newCookingSession,
  parseCookingSession,
  saveCookingSession,
} from '@/lib/cookingSession';

describe('cooking session', () => {
  it('is kept on the device until cleared', async () => {
    const session = { ...newCookingSession('r1', 4), step: 2, done: [0, 1], prepared: [3] };
    await saveCookingSession('u1', session);

    expect(await loadCookingSession('u1', 'r1')).toMatchObject({ recipeId: 'r1', servings: 4, step: 2, done: [0, 1], prepared: [3] });
    expect(await loadCookingSession('u1', 'r2')).toBeNull();
    expect(await loadCookingSession('u2', 'r1')).toBeNull();

    await clearCookingSession('u1', 'r1');
    expect(await loadCookingSession('u1', 'r1')).toBeNull();
  });

  it('repairs malformed saved values', () => {
    expect(parseCookingSession({ recipeId: 'r1', step: -3, servings: 0, done: [1, 1, 'x', -1], prepared: 'no' }, 'r1')).toMatchObject({
      step: 0,
      servings: null,
      done: [1],
      prepared: [],
    });
    expect(parseCookingSession({ recipeId: 'other' }, 'r1')).toBeNull();
    expect(parseCookingSession('broken', 'r1')).toBeNull();
  });
});

describe('ingredientsForStep', () => {
  const ingredients = [
    { name: 'Onion' },
    { name: 'Fresh basil' },
    { name: 'Eggs' },
    { name: 'cebula' },
    { name: 'mąka pszenna' },
    { name: 'oil' },
  ];

  it('matches ingredient names, also in other word forms', () => {
    expect(ingredientsForStep('Chop the onions and fry them in oil.', ingredients)).toEqual([0, 5]);
    expect(ingredientsForStep('Whisk the egg with the basil.', ingredients)).toEqual([1, 2]);
    expect(ingredientsForStep('Pokrój cebulę i wsyp mąkę.', ingredients)).toEqual([3, 4]);
  });

  it('ignores descriptive words and parts of other words', () => {
    expect(ingredientsForStep('Bring fresh water to a boil.', ingredients)).toEqual([]);
  });
});

describe('matchVoiceCommand', () => {
  it.each([
    ['Next step', 'next'],
    ['go back', 'previous'],
    ['previous', 'previous'],
    ['repeat that', 'repeat'],
    ['show ingredients', 'ingredients'],
    ['dalej', 'next'],
    ['następny krok', 'next'],
    ['wstecz', 'previous'],
    ['powtórz', 'repeat'],
    ['pokaż składniki', 'ingredients'],
  ])('understands "%s"', (transcript, command) => {
    expect(matchVoiceCommand(transcript)).toBe(command);
  });

  it('ignores anything else', () => {
    expect(matchVoiceCommand('what a nice day')).toBeNull();
    expect(matchVoiceCommand('')).toBeNull();
  });
});
