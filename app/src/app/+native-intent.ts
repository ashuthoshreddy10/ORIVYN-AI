/** Files opened with ORIVYN and shares arrive as addresses too. They are not screens: _layout.tsx saves them, and the current screen stays. */
export const redirectSystemPath = ({ path, initial }: { path: string; initial: boolean }): string => (/^file:|dataUrl=/.test(path) ? (initial ? '/' : '') : path);
