/** Half an emoji, which is what cutting a text can leave, and NUL: the database of a hub takes neither, and with one of them it would refuse everything sent along. */
export const sound = (s: string): string => s.replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]|\0/g, (c) => (c.length === 2 ? c : ''));
/** The same for all texts in a value, as the second argument of JSON.stringify. */
export const soundly = (_key: string, v: unknown): unknown => (typeof v === 'string' ? sound(v) : v);
