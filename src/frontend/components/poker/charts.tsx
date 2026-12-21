// Task Poker UI: the small charts of the results (share bars, the effort scale, a dot column per value).
// UI Kit has no free positioning, so the charts are rows of boxes sized in percent.
import React from 'react';
import { Box, Inline, Stack, Text, xcss } from '@forge/react';
import { SIZES, type Size } from '../../../poker/domain/segments';

type Tone = 'proposal' | 'other' | 'na' | 'human' | 'agent';
const TONE_BG: Record<Tone, 'color.background.brand.bold' | 'color.background.neutral.bold' | 'color.background.neutral' | 'color.background.discovery.bold'> = {
  proposal: 'color.background.brand.bold',
  other: 'color.background.neutral.bold',
  na: 'color.background.neutral',
  human: 'color.background.brand.bold',
  agent: 'color.background.discovery.bold',
};

const barPart = (pct: number, tone: Tone) =>
  xcss({ width: `${Math.max(2, Math.round(pct))}%`, height: '8px', borderRadius: 'border.radius.100', backgroundColor: TONE_BG[tone] });

/** One horizontal bar split into parts by share. Decorative: the text next to it says the numbers. */
export const ShareBar = ({ parts }: { parts: { pct: number; tone: Tone; key: string }[] }) => (
  <Inline space="space.025" alignBlock="center">
    {parts
      .filter((x) => x.pct > 0)
      .map((x) => (
        <Box key={x.key} xcss={barPart(x.pct, x.tone)} />
      ))}
  </Inline>
);

const SIZE_BG: Record<Size, 'color.background.accent.green.subtler' | 'color.background.accent.teal.subtler' | 'color.background.accent.yellow.subtler' | 'color.background.accent.magenta.subtler' | 'color.background.accent.red.subtler'> = {
  XS: 'color.background.accent.green.subtler',
  S: 'color.background.accent.teal.subtler',
  M: 'color.background.accent.yellow.subtler',
  L: 'color.background.accent.magenta.subtler',
  XL: 'color.background.accent.red.subtler',
};

// A dot is a 12px circle: filled for a binding vote, a ring for an advisory one.
const dotBox = (binding: boolean) =>
  xcss({
    width: '12px',
    minWidth: '12px',
    height: '12px',
    borderRadius: 'radius.full',
    borderStyle: 'solid',
    borderWidth: 'border.width.selected',
    borderColor: binding ? 'color.border.brand' : 'color.border.bold',
    backgroundColor: binding ? 'color.background.brand.bold' : 'elevation.surface',
  });
export const Dot = ({ binding }: { binding: boolean }) => <Box xcss={dotBox(binding)} />;

// The middle half of the votes: an outline drawn around the columns it covers.
const pillIcon = xcss({ width: '20px', height: '10px', borderRadius: 'radius.full', borderStyle: 'solid', borderWidth: 'border.width.selected', borderColor: 'color.border.brand' });

/** The legend under the effort scale. */
export const DotLegend = ({ middle }: { middle: string | null }) => (
  <Inline space="space.200" alignBlock="center" shouldWrap>
    <Inline space="space.075" alignBlock="center">
      <Dot binding />
      <Text as="span" size="small" color="color.text.subtle">Binding vote</Text>
    </Inline>
    <Inline space="space.075" alignBlock="center">
      <Dot binding={false} />
      <Text as="span" size="small" color="color.text.subtle">Advisory vote</Text>
    </Inline>
    {middle && (
      <Inline space="space.075" alignBlock="center">
        <Box xcss={pillIcon} />
        <Text as="span" size="small" color="color.text.subtle">{`Middle half of votes (${middle})`}</Text>
      </Inline>
    )}
  </Inline>
);

const pct = (n: number, of: number) => `${(n / of) * 100}%`;
const colBox = (width: string) => xcss({ width, paddingBlock: 'space.050' });
// Runtime UI Kit drops a 'transparent' border colour, so groups without the outline get a padding
// of the same 2px instead, which keeps every column at the same height.
const groupBox = (width: string, outlined: boolean) =>
  outlined
    ? xcss({ width, borderStyle: 'solid', borderWidth: 'border.width.selected', borderRadius: 'radius.full', borderColor: 'color.border.brand' })
    : xcss({ width, paddingBlock: 'space.025' });

/**
 * A row of `n` columns with dots, the columns `from`–`to` outlined as one pill. UI Kit has no free
 * positioning, so the row is three groups of percent-wide columns.
 */
const DotRow = ({ n, dots, from, to, stacked }: { n: number; dots: { col: number; id: string; binding: boolean }[]; from: number | null; to: number | null; stacked?: boolean }) => {
  const groups: [number, number, boolean][] =
    from === null || to === null ? [[0, n - 1, false]] : ([[0, from - 1, false], [from, to, true], [to + 1, n - 1, false]] as [number, number, boolean][]).filter(([a, b]) => b >= a);
  return (
    <Inline space="space.0" alignBlock="end">
      {groups.map(([a, b, outlined]) => (
        <Box key={a} xcss={groupBox(pct(b - a + 1, n), outlined)}>
          <Inline space="space.0" alignBlock="end">
            {Array.from({ length: b - a + 1 }, (_, i) => a + i).map((c) => {
              const here = dots.filter((d) => d.col === c);
              return (
                <Box key={c} xcss={colBox(pct(1, b - a + 1))}>
                  {stacked ? (
                    <Stack space="space.025" alignInline="center">
                      {here.map((d) => <Dot key={d.id} binding={d.binding} />)}
                    </Stack>
                  ) : (
                    <Inline space="space.0" alignInline="center">
                      {here.map((d) => <Dot key={d.id} binding={d.binding} />)}
                    </Inline>
                  )}
                </Box>
              );
            })}
          </Inline>
        </Box>
      ))}
    </Inline>
  );
};

const COLS = 30;
const XL_TOP = 89;
/** Where a number of points sits on the XS–XL track, 0–1: each size gets a fifth. */
const trackPos = (points: number) => {
  let lo = 1;
  for (const [i, { max }] of SIZES.entries()) {
    if (points <= max || i === SIZES.length - 1) {
      const hi = Number.isFinite(max) ? max : XL_TOP;
      const f = hi > lo ? Math.min(1, Math.max(0, (points - lo) / (hi - lo))) : 0.5;
      return (i + 0.15 + 0.7 * f) / SIZES.length;
    }
    lo = max + 1;
  }
  return 1;
};
const colOf = (points: number) => Math.min(COLS - 1, Math.floor(trackPos(points) * COLS));

const trackPart = (size: Size) => xcss({ width: '20%', height: '8px', borderRadius: 'border.radius.100', backgroundColor: SIZE_BG[size] });
// The dots sit on the track: the track is drawn first, the dots row is pulled up over it.
const trackRow = xcss({ marginBlockStart: 'space.100' });
const overTrack = xcss({ marginBlockStart: 'space.negative.200' });
const spacer = (width: string) => xcss({ width });
const centered = (width: string) => xcss({ width, textAlign: 'center' });

/**
 * The XS–XL track: a dot per vote at its effort points, the middle half of the votes outlined,
 * the proposal named above it.
 */
export const EffortScale = ({
  votes,
  proposal,
  middle,
  bindingId,
}: {
  votes: { voterId: string; points: number; size: Size }[];
  proposal: { size: Size; points: number } | null;
  middle: { from: number; to: number } | null;
  bindingId?: string;
}) => {
  const at = proposal ? (colOf(proposal.points) + 0.5) / COLS : 0;
  return (
    <Stack space="space.0">
      {proposal && (
        <Inline space="space.0">
          <Box xcss={spacer(`${Math.max(0, at * 100 - 6)}%`)} />
          <Box xcss={centered('12%')}>
            <Text as="span" size="small" weight="bold" color="color.text.brand">{`${proposal.size} · ${proposal.points}`}</Text>
          </Box>
        </Inline>
      )}
      <Box xcss={trackRow}>
        <Inline space="space.025">
          {SIZES.map(({ size }) => (
            <Box key={size} xcss={trackPart(size)} />
          ))}
        </Inline>
      </Box>
      <Box xcss={overTrack}>
        <DotRow
          n={COLS}
          dots={votes.map((v) => ({ col: colOf(v.points), id: v.voterId, binding: v.voterId === bindingId }))}
          // At least three columns wide, so a middle half on one value still reads as an outline.
          from={middle ? Math.max(0, Math.min(colOf(middle.from), colOf(middle.to) - 1)) : null}
          to={middle ? Math.min(COLS - 1, Math.max(colOf(middle.to), colOf(middle.from) + 1)) : null}
        />
      </Box>
      <Inline space="space.025">
        {SIZES.map(({ size }) => (
          <Box key={size} xcss={centered('20%')}>
            <Text as="span" size="small" weight={proposal?.size === size ? 'bold' : 'regular'} color={proposal?.size === size ? 'color.text' : 'color.text.subtle'}>
              {size}
            </Text>
          </Box>
        ))}
      </Inline>
    </Stack>
  );
};

const axisLine = (width: string) => xcss({ width, height: '2px', backgroundColor: 'color.border' });
const axisPill = (width: string) =>
  xcss({ width, height: '12px', borderRadius: 'radius.full', borderStyle: 'solid', borderWidth: 'border.width.selected', borderColor: 'color.border.brand', backgroundColor: 'color.background.selected' });
/** The axis in parts: [columns, is the middle-half pill]. */
const axisParts = (n: number, from: number, to: number): [number, boolean][] =>
  from < 0 || to < from ? [[n, false]] : ([[from, false], [to - from + 1, true], [n - 1 - to, false]] as [number, boolean][]).filter(([w]) => w > 0);

/**
 * The human effort deck as a number line: a dot per vote above its card, the middle half of the
 * votes outlined, the proposal in bold.
 */
export const DotColumns = ({
  buckets,
  proposal,
  bindingId,
  middle,
}: {
  buckets: { value: string | number; voterIds: string[] }[];
  proposal: string | number | null;
  bindingId?: string;
  middle?: { from: number; to: number } | null;
}) => {
  const n = buckets.length;
  const idx = (v: number) => buckets.findIndex((b) => b.value === v);
  return (
    <Stack space="space.0">
      <DotRow
        n={n}
        stacked
        dots={buckets.flatMap((b, i) => b.voterIds.map((id) => ({ col: i, id, binding: id === bindingId })))}
        from={null}
        to={null}
      />
      <Inline space="space.0" alignBlock="center">
        {axisParts(n, middle ? idx(middle.from) : -1, middle ? idx(middle.to) : -1).map(([w, pill], i) => (
          <Box key={i} xcss={pill ? axisPill(pct(w, n)) : axisLine(pct(w, n))} />
        ))}
      </Inline>
      <Inline space="space.0">
        {buckets.map((b) => (
          <Box key={String(b.value)} xcss={centered(pct(1, n))}>
            <Text as="span" size="small" weight={b.value === proposal ? 'bold' : 'regular'} color={b.value === proposal ? 'color.text' : 'color.text.subtle'}>
              {String(b.value)}
            </Text>
          </Box>
        ))}
      </Inline>
    </Stack>
  );
};
