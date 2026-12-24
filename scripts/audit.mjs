// Fails on any high or critical npm advisory that docs/SECURITY.md has not dealt with. Run in app/: node ../scripts/audit.mjs
import { spawnSync } from 'node:child_process';

const REVIEWED = new Set(['GHSA-42h4-gpjh-8xhf', 'GHSA-qx47-vpjg-465w', 'GHSA-f3vc-4w2g-4762', 'GHSA-67qx-9g9r-35qr']); // domutils: reached only through SVG stylesheets, which the app never loads

const run = spawnSync('npm audit --omit=dev --json', { shell: true, encoding: 'utf8', maxBuffer: 1 << 26 });
const report = JSON.parse(run.stdout);
if (!report.vulnerabilities) throw new Error(`npm audit gave no result: ${run.stdout.slice(0, 300)}`);
const found = Object.values(report.vulnerabilities).flatMap((v) => v.via.filter((x) => typeof x === 'object')).filter((x) => ['high', 'critical'].includes(x.severity));
const open = found.filter((x) => !REVIEWED.has(x.url.split('/').at(-1)));
for (const x of open) console.error(`${x.severity}: ${x.name}: ${x.title} ${x.url}`);
console.log(`${found.length} high or critical advisories, ${open.length} not reviewed`);
process.exit(open.length ? 1 : 0);
