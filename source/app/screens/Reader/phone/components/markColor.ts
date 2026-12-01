/** `#RRGGBB` of a stored mark colour (a custom mark may carry an alpha byte: `#RRGGBBAA`); yellow when unreadable. */
export const hex6 = (hex: string) => (/^#[0-9a-f]{6}/i.test(hex) ? hex.slice(0, 7) : '#FFEB3B')
