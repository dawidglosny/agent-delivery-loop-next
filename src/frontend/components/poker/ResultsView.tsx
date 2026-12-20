// Task Poker UI: the revealed votes and the facilitator's decision form.
import React from 'react';
import { Badge, Box, Button, Heading, Inline, Label, Lozenge, ProgressBar, SectionMessage, Stack, Text, Textfield, User, xcss } from '@forge/react';
import { hasHumanEffort, type Option } from '../../../poker/domain/types';
import type { LaneEvidenceView } from '../../../poker/resolvers';
import { suggestionFromReadiness } from '../../../shared/suggestion';
import { type Params, payloadOf, OPTION_LABEL, CONSENSUS, shareBox, blockerOf, paramsText, type ViewProps } from './shared';
import { OptionCards, ParamsEditor } from './editors';

export const ResultsView = ({ s, view, lanes, guardReadiness, canFacilitate, busy, call, header, notice, cancel, records, final, setFinal, note, setNote, evidence }: ViewProps & {
  final: Params | null;
  setFinal: (p: Params) => void;
  note: string;
  setNote: (n: string) => void;
  evidence: LaneEvidenceView | null;
}) => {
  const r = s.result!;
  const consensus = CONSENSUS[r.consensusLabel]!;
  const aiFit = suggestionFromReadiness(view.readiness);
  return (
    <Stack space="space.200">
      {header}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Heading size="xsmall">Results</Heading>
        <Lozenge appearance={consensus.appearance}>{`${r.winner ? `${r.consensusPct}% ` : ''}${consensus.label}`}</Lozenge>
        {!r.winner && <Lozenge appearance="removed">Tie</Lozenge>}
      </Inline>
      {r.consensusLabel === 'split' && (
        <Text size="small" color="color.text.subtle">
          Consider a revote.
        </Text>
      )}
      {(r.notCounted?.length ?? 0) > 0 && (
        <Stack space="space.050">
          <Text size="small" color="color.text.subtle">
            {r.notCounted!.length === 1
              ? 'Not counted: this voter no longer has Edit permission on this work item.'
              : `Not counted: these ${r.notCounted!.length} voters no longer have Edit permission on this work item.`}
          </Text>
          <Inline space="space.100" shouldWrap>
            {r.notCounted!.map((id) => (
              <User key={id} accountId={id} />
            ))}
          </Inline>
        </Stack>
      )}
      <Stack space="space.075">
        {(['agent', 'hybrid', 'human'] as Option[]).map((o) => (
          <Inline key={o} space="space.100" alignBlock="center" shouldWrap>
            <Box xcss={xcss({ width: '64px' })}>
              <Text>{OPTION_LABEL[o]}</Text>
            </Box>
            <Box xcss={shareBox}>
              <ProgressBar value={r.totalVotes ? r.distribution[o] / r.totalVotes : 0} ariaLabel={`${OPTION_LABEL[o]} votes`} />
            </Box>
            <Badge>{r.distribution[o]}</Badge>
          </Inline>
        ))}
      </Stack>
      {r.suggested.storyPoints !== null && (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text size="small" weight="medium">
            {r.suggested.option === 'human' ? 'Human estimates' : `Human effort estimates (${OPTION_LABEL[r.suggested.option ?? 'agent']} votes)`}
          </Text>
          {(s.votes ?? [])
            .filter((v) => v.option === r.suggested.option && hasHumanEffort(v) && typeof v.storyPoints === 'number')
            .map((v) => (
              <Badge key={v.voterId}>{v.storyPoints as number}</Badge>
            ))}
          <Text size="small" color="color.text.subtle">{`→ suggested ${r.suggested.storyPoints} SP`}</Text>
        </Inline>
      )}
      {lanes.length > 0 && (s.votes ?? []).some((v) => v.lane) && (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text size="small" weight="medium">
            Lanes
          </Text>
          {lanes
            .map((l) => ({ l, n: (s.votes ?? []).filter((v) => v.option !== 'human' && v.lane === l.key).length }))
            .filter((x) => x.n > 0)
            .map((x) => (
              <Lozenge key={x.l.key}>{`${x.l.name} ${x.n}`}</Lozenge>
            ))}
          {r.suggested.lane ? (
            <Text size="small" color="color.text.subtle">{`→ suggested ${lanes.find((l) => l.key === r.suggested.lane)?.name ?? r.suggested.lane}`}</Text>
          ) : (
            <Text size="small" color="color.text.subtle">
              → no lane suggested; pick one
            </Text>
          )}
        </Inline>
      )}
      {lanes.length > 0 && evidence && (
        <Text size="small" color="color.text.subtle">
          {evidence.text}
        </Text>
      )}
      {aiFit && (
        <SectionMessage appearance="discovery">
          <Text>{aiFit.text}</Text>
        </SectionMessage>
      )}
      <Stack space="space.075">
        {(s.votes ?? []).map((v) => (
          <Inline key={v.voterId} space="space.100" alignBlock="center" shouldWrap>
            <User accountId={v.voterId} />
            <Lozenge appearance="inprogress">{OPTION_LABEL[v.option]}</Lozenge>
            <Text size="small" color="color.text.subtle">
              {paramsText(v, lanes)}
            </Text>
          </Inline>
        ))}
      </Stack>
      {notice}
      {canFacilitate && final ? (
        <Stack space="space.150">
          <Heading size="xsmall">Suggested decision</Heading>
          <OptionCards label="Who builds it?" value={final.option} onChange={(o) => setFinal({ ...final, option: o })} disabled={busy} />
          {!final.option && (
            <Text size="small" color="color.text.danger">
              It's a tie. Pick the option.
            </Text>
          )}
          <ParamsEditor p={final} onChange={setFinal} disabled={busy} lanes={lanes} readiness={guardReadiness} fit={view.readiness} records={records} />
          <Stack space="space.050">
            <Label labelFor="tp-note">Note (optional)</Label>
            <Textfield id="tp-note" value={note} maxLength={280} onChange={(e) => setNote(String(e.target.value ?? ''))} />
          </Stack>
          <Inline space="space.100" shouldWrap>
            <Button
              appearance="primary"
              isDisabled={busy || !final.option || blockerOf(final, lanes, guardReadiness) !== null}
              onClick={() => void call('finalize', { round: s.round, ...payloadOf(final), note })}
            >
              Finalize decision
            </Button>
            <Button onClick={() => void call('revote')} isDisabled={busy}>
              Revote
            </Button>
          </Inline>
        </Stack>
      ) : (
        <Text size="small" color="color.text.subtle">
          Waiting for the facilitator to finalize.
        </Text>
      )}
      {cancel}
    </Stack>
  );
};
