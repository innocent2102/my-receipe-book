import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const publicDir = path.resolve(__dirname, '../../public');

type ManifestIcon = { src: string; sizes: string; type: string; purpose?: string };
const manifest = JSON.parse(readFileSync(path.join(publicDir, 'manifest.json'), 'utf8')) as {
  icons: ManifestIcon[];
};

/** Width and height from the PNG IHDR chunk. */
function pngSize(file: Buffer) {
  expect(file.subarray(1, 4).toString('ascii')).toBe('PNG');
  return `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`;
}

describe('web app manifest icons', () => {
  it.each(manifest.icons.map((icon) => [icon.src, icon] as const))(
    '%s exists in public/ with the declared size',
    (_src, icon) => {
      const file = readFileSync(path.join(publicDir, icon.src));
      expect(icon.type).toBe('image/png');
      expect(pngSize(file)).toBe(icon.sizes);
    }
  );

  // Chrome's install criteria need a 192px and a 512px icon usable as "any".
  it.each(['192x192', '512x512'])('declares a %s "any" icon', (size) => {
    expect(
      manifest.icons.some((icon) => icon.sizes === size && (icon.purpose ?? 'any').split(' ').includes('any'))
    ).toBe(true);
  });
});
