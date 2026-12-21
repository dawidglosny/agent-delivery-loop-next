// Task Poker UI: participant list and the AI-Fit readiness line.
import React from 'react';
import { Box, Inline, Lozenge, Text, User, xcss } from '@forge/react';
import { domainList } from '../../../aifit/copy';
import type { SessionView } from '../../../poker/domain/view';

export const Participants = ({ s }: { s: NonNullable<SessionView['session']> }) => (
  <Inline space="space.150" shouldWrap>
    {s.participants.map((p) => (
      <Inline key={p.accountId} space="space.050" alignBlock="center" shouldWrap>
        <User accountId={p.accountId} />
        <Lozenge appearance={p.hasVoted ? 'success' : 'default'}>{p.hasVoted ? 'Voted' : 'Waiting'}</Lozenge>
      </Inline>
    ))}
  </Inline>
);

/** "KAN-28" or "KAN-28 and KAN-29". */

export const ReadinessLine = ({ r, note }: { r: SessionView['readiness']; note: SessionView['readinessNote'] }) =>
  r ? (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge appearance={r.band === 'agent' ? 'success' : r.band === 'hybrid' ? 'moved' : 'removed'}>{`AI-Fit ${r.score}/100`}</Lozenge>
      {r.gapCount > 0 && <Lozenge appearance="removed">{`${r.gapCount} gap${r.gapCount === 1 ? '' : 's'}`}</Lozenge>}
      {r.bandCapped && <Lozenge appearance="removed">Capped by risk</Lozenge>}
      {r.bandCapped && (r.capDomains?.length ?? 0) > 0 && (
        <Text size="small" color="color.text.subtle">{`Touches ${domainList(r.capDomains ?? [])}: a person reviews it.`}</Text>
      )}
      {r.gapCount > 0 && <Text as="span" size="small" color="color.text.subtle">The AI-Fit panel lists the gaps and how to fix them.</Text>}
    </Inline>
  ) : (
    <Text size="small" color="color.text.subtle">
      {note ?? 'No AI-Fit score yet.'}
    </Text>
  );


const STEPS = ['Vote', 'Resolve', 'Hand off', 'Review'] as const;
const stepOf = (state: NonNullable<SessionView['session']>['state']) => (state === 'VOTING' ? 0 : state === 'REVEALED' ? 1 : 2);
const STATE_WORD = { VOTING: 'Voting', REVEALED: 'Revealed', DECIDED: 'Decided' } as const;
const headerBox = xcss({ paddingBlockEnd: 'space.050' });

/** Where the session is (Vote › Resolve › Hand off › Review), the round, and who has voted. */
export const StepHeader = ({ s }: { s: NonNullable<SessionView['session']> }) => {
  const at = stepOf(s.state);
  const binding = s.result?.binding;
  const bindingVoted = binding && s.votes?.some((v) => v.voterId === binding.executorId) ? 1 : 0;
  return (
    <Box xcss={headerBox}>
      <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
        <Inline space="space.075" alignBlock="center" shouldWrap>
          {STEPS.flatMap((step, i) => [
            ...(i > 0 ? [<Text key={`${step}-sep`} as="span" color="color.text.subtlest">›</Text>] : []),
            // As spans: Jira gives every paragraph after the first a top margin, which tilts the row.
            <Text key={step} as="span" weight={i === at ? 'bold' : 'regular'} color={i < at ? 'color.text.success' : i === at ? 'color.text.brand' : 'color.text.subtle'}>
              {i < at ? `✓ ${step}` : step}
            </Text>,
          ])}
        </Inline>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {s.state !== 'VOTING' && (
            <Text as="span" size="small" color="color.text.subtle">
              {`${s.votedCount} of ${s.participantCount} voted${binding ? ` · ${bindingVoted} binding` : ''}`}
            </Text>
          )}
          <Lozenge appearance={s.state === 'DECIDED' ? 'success' : 'inprogress'}>{`Round ${s.round} · ${STATE_WORD[s.state]}`}</Lozenge>
        </Inline>
      </Inline>
    </Box>
  );
};
