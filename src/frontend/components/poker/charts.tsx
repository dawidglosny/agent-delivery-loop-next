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

const SIZE_BG: Record<Size, 'color.background.accent.green.subtlest' | 'color.background.accent.teal.subtlest' | 'color.background.accent.yellow.subtlest' | 'color.background.accent.magenta.subtlest' | 'color.background.accent.red.subtlest'> = {
  XS: 'color.background.accent.green.subtlest',
  S: 'color.background.accent.teal.subtlest',
  M: 'color.background.accent.yellow.subtlest',
  L: 'color.background.accent.magenta.subtlest',
  XL: 'color.background.accent.red.subtlest',
};
const sizeCell = (size: Size, middle: boolean) =>
  xcss({
    width: '20%',
    minHeight: '32px',
    padding: 'space.050',
    backgroundColor: SIZE_BG[size],
    borderRadius: 'border.radius.100',
    borderStyle: 'solid',
    borderWidth: 'border.width.selected',
    borderColor: middle ? 'color.border.selected' : 'color.border.disabled',
  });

/** A filled dot for a binding vote, a ring for an advisory one. */
export const Dot = ({ binding }: { binding: boolean }) => (
  <Text color={binding ? 'color.text.brand' : 'color.text.subtle'}>{binding ? '●' : '○'}</Text>
);

/**
 * The XS–XL scale: one cell per size with a dot per vote; the sizes the middle half of the
 * votes fall in are outlined, the proposal's size is named above.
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
  let lower = 0;
  return (
    <Inline space="space.050" alignBlock="end">
      {SIZES.map(({ size, max }) => {
        const from = lower + 1;
        lower = max;
        const inMiddle = !!middle && middle.from <= max && middle.to >= from;
        const here = votes.filter((v) => v.size === size);
        return (
          <Box key={size} xcss={sizeCell(size, inMiddle)}>
            <Stack space="space.025" alignInline="center">
              {proposal?.size === size && (
                <Text size="small" weight="bold" color="color.text.brand">{`${size} · ${proposal.points}`}</Text>
              )}
              <Inline space="space.025" shouldWrap alignInline="center">
                {here.map((v) => (
                  <Dot key={v.voterId} binding={v.voterId === bindingId} />
                ))}
              </Inline>
              <Text size="small" weight={proposal?.size === size ? 'bold' : 'regular'} color="color.text.subtle">
                {size}
              </Text>
            </Stack>
          </Box>
        );
      })}
    </Inline>
  );
};

const column = xcss({ minWidth: '20px' });

/** A dot column per allowed value (the human effort deck); the proposal's value in bold. */
export const DotColumns = ({
  buckets,
  proposal,
  bindingId,
}: {
  buckets: { value: string | number; voterIds: string[] }[];
  proposal: string | number | null;
  bindingId?: string;
}) => (
  <Inline space="space.075" alignBlock="end">
    {buckets.map((b) => (
      <Box key={String(b.value)} xcss={column}>
        <Stack space="space.0" alignInline="center">
          {b.voterIds.map((id) => (
            <Dot key={id} binding={id === bindingId} />
          ))}
          <Text size="small" weight={b.value === proposal ? 'bold' : 'regular'} color={b.value === proposal ? 'color.text.brand' : 'color.text.subtle'}>
            {String(b.value)}
          </Text>
        </Stack>
      </Box>
    ))}
  </Inline>
);
