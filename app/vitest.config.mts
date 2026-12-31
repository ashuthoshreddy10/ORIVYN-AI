import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
/** The names of tsconfig.json, for tests of what the app itself does. */
export default { resolve: { alias: { '@core': here('./core'), '@native': here('./modules/orivyn-native/index.ts'), '@': here('./src') } } };
