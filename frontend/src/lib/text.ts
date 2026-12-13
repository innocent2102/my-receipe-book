/**
 * Upper-cases the first letter for display, leaving the rest as typed (so "pH" or "iPhone"-style
 * words keep their inner casing). Used for ingredient names and tags; stored values are untouched.
 */
export function capitalize(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  const [first] = trimmed;
  return first.toLocaleUpperCase() + trimmed.slice(first.length);
}
