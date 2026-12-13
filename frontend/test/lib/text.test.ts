import { describe, expect, it } from 'vitest';
import { capitalize } from '../../src/lib/text';

describe('capitalize', () => {
  it('upper-cases only the first letter and keeps the rest as typed', () => {
    expect(capitalize('flour')).toBe('Flour');
    expect(capitalize('olive oil')).toBe('Olive oil');
    expect(capitalize('pH-neutral salt')).toBe('PH-neutral salt');
  });

  it('handles Polish letters, surrounding whitespace and empty input', () => {
    expect(capitalize('  ćwikła ')).toBe('Ćwikła');
    expect(capitalize('łosoś')).toBe('Łosoś');
    expect(capitalize('   ')).toBe('');
  });

  it('leaves names starting with a non-letter unchanged', () => {
    expect(capitalize('7-grain bread')).toBe('7-grain bread');
  });
});
