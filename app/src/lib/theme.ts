import { useColorScheme } from 'react-native';
import { useApp } from './app';

const light = {
  dark: false, paper: '#F6F7F5', raised: '#FFFFFF', sunk: '#ECEEEA', ink: '#14181A', soft: '#535C5E', faint: '#6B7375', line: '#DDE1DC',
  accent: '#0F6B5C', onAccent: '#FFFFFF', wash: '#DFEDE8', due: '#96530A', dueWash: '#F8EBD8', bad: '#A93226', badWash: '#F7E3E0',
};
const dark: typeof light = {
  dark: true, paper: '#0E1213', raised: '#171D1E', sunk: '#1F2627', ink: '#E8ECEA', soft: '#A9B3B2', faint: '#8A9594', line: '#2A3334',
  accent: '#6FD3BE', onAccent: '#06231D', wash: '#16302B', due: '#EDB15F', dueWash: '#33270F', bad: '#F0958A', badWash: '#3A1D1A',
};
export type Theme = typeof light;
export function useTheme(): Theme {
  const system = useColorScheme(), choice = useApp((s) => s.settings.theme);
  return (choice === 'system' ? system === 'dark' : choice === 'dark') ? dark : light;
}
export const font = { regular: 'HankenGrotesk_400Regular', medium: 'HankenGrotesk_500Medium', semi: 'HankenGrotesk_600SemiBold', bold: 'HankenGrotesk_700Bold' } as const;
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 36 } as const;
export const radius = { s: 8, m: 12, l: 18, full: 999 } as const;
