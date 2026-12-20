// Task Poker UI: participant list and the AI-Fit readiness line.
import React from 'react';
import { Inline, Lozenge, Text, User } from '@forge/react';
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
      {r.gapCount > 0 && <Text size="small" color="color.text.subtle">The AI-Fit panel lists the gaps and how to fix them.</Text>}
    </Inline>
  ) : (
    <Text size="small" color="color.text.subtle">
      {note ?? 'No AI-Fit score yet.'}
    </Text>
  );

