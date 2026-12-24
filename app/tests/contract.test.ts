import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCHEMA } from '../core/schema';

const HUB = process.env.ORIVYN_HUB ?? 'http://127.0.0.1:8000';
const live = await fetch(`${HUB}/healthz`).then((r) => r.ok, () => false);

describe('app and hub agree', () => {
  it('on the extraction form', () => {
    const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8')) as unknown;
    expect(read('../core/contract.json')).toEqual(read('../../hub/orivyn/contract.json'));
  });
  it.runIf(live)('on every synced table and column', async () => {
    const hub = (await (await fetch(`${HUB}/v1/schema`)).json()) as unknown;
    expect(hub).toEqual(Object.fromEntries(Object.entries(SCHEMA).map(([k, f]) => [k, Object.keys(f).sort()])));
  });
});
