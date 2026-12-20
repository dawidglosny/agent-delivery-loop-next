// Layout pieces shared by the board tabs. UI Kit has no media queries, so narrow screens are handled by
// wrapping and by letting wide tables scroll on their own instead of pushing the whole page wider.
import React from 'react';
import { Box, xcss } from '@forge/react';

const scroller = xcss({ width: '100%', maxWidth: '100%', minWidth: '0', overflowX: 'auto' });
/** Below this width the columns would crush their text; the table scrolls sideways instead. */
const MIN = { wide: xcss({ minWidth: '640px' }), compact: xcss({ minWidth: '440px' }) };

/** `compact`: a table with few columns, which stays readable down to a narrower width. */
export const TableScroll = ({ children, compact = false }: { children: React.ReactNode; compact?: boolean }) => (
  <Box xcss={scroller}>
    <Box xcss={compact ? MIN.compact : MIN.wide}>{children}</Box>
  </Box>
);

/** Tiles grow to share a row evenly and wrap two per row on a phone. */
export const tileBase = {
  borderRadius: 'border.radius',
  padding: 'space.150',
  flexGrow: '1',
  // A Pressable is a button: without this, wrapped text is centred.
  textAlign: 'start',
  // The starting width before growing (flex-basis follows it): small enough that 5 fit in a 768px screen
  // and 2 per row on a phone. Without it each tile starts at its text's width and the row wraps early.
  width: '96px',
} as const;
