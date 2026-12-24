/** The marker of each `shape` number, in a 12 x 12 box: circle, square, triangle, diamond. */
export const SHAPE_PATHS = [
  'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9z',
  'M2 2h8v8H2z',
  'M6 1.2L11 10.3H1z',
  'M6 0.8L11.2 6L6 11.2L0.8 6z',
]

export const riderColor = (color: number) => `var(--rider-color-${color + 1})`
