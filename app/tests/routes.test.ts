import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const DIR = 'src/app', files = (readdirSync(DIR, { recursive: true }) as string[]).map((f) => f.replace(/\\/g, '/')).filter((f) => f.endsWith('.tsx'));
const all = files.filter((f) => !f.includes('_layout')).map((f) => f.replace(/\.tsx$/, ''));

it('every screen is behind the introduction and the lock', () => {
  const layout = readFileSync(join(DIR, '_layout.tsx'), 'utf8');
  for (const r of all.filter((x) => !x.startsWith('(tabs)'))) expect(layout, r).toMatch(new RegExp(`['"]${r.replace(/[[\]]/g, '\\$&')}['"]`));
});
it('every link leads to a screen', () => {
  const code = [...files.map((f) => join(DIR, f)), ...['src/ui', 'src/lib'].flatMap((d) => readdirSync(d).map((f) => join(d, f)))].map((f) => readFileSync(f, 'utf8')).join('\n');
  const targets = [...code.matchAll(/(?:push|replace|navigate)\(\s*(?:[^()'"`]*\?\s*)?['"`](\/[^'"`]*)/g)].map((m) => m[1]!.replace(/\$\{[^}]*\}+/g, 'X').split('?')[0]!);
  expect(targets.length).toBeGreaterThan(25);
  const known = all.map((r) => new RegExp(`^/${r.replace('(tabs)/', '').replace(/(^|\/)index$/, '').replace(/\[id\]/g, '[^/]+')}/?$`));
  for (const to of targets) expect(known.some((k) => k.test(to)), to).toBe(true);
});
it('no plugin option switches off the microphone for the whole app', () => {
  // expo-image-picker and expo-camera remove RECORD_AUDIO from the merged manifest when they are told not to use it.
  const config = readFileSync('app.config.ts', 'utf8');
  expect(config).toContain("'RECORD_AUDIO'");
  expect(config).not.toMatch(/microphonePermission: false/);
});
