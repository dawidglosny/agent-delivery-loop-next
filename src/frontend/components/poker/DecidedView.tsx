// Task Poker UI: the saved decision, the hand-off and the agent run.
import React, { useState } from 'react';
import { Button, Inline, Lozenge, SectionMessage, Stack, Text, User } from '@forge/react';
import { localDay } from '../../../shared/index-date';
import { isRoutable } from '../../../poker/domain/lanes';
import { laneFit } from '../../../poker/domain/fit';
import { decisionLabel } from '../../../poker/domain/property';
import { AgentBrief } from '../AgentBrief';
import { AgentRun } from '../AgentRun';
import { keyList, paramsText, type ViewProps } from './shared';
import { FitLine } from './editors';

export const DecidedView = ({ s, view, lanes, canFacilitate, busy, call, header, notice }: ViewProps) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const d = s.decision;
  const laneState = s.laneState;
  const routable = !laneState || isRoutable(laneState.status);
  return (
    <Stack space="space.150">
      {header}
      {d ? (
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance="success" isBold>
              {decisionLabel(d, true, lanes.find((l) => l.key === d.lane)?.name)}
            </Lozenge>
            <Text size="small" color="color.text.subtle">{`${d.consensusPct}% consensus · ${d.voteCount} ${d.voteCount === 1 ? 'vote' : 'votes'}`}</Text>
          </Inline>
          <Text>{paramsText(d, lanes)}</Text>
          {d.option !== 'human' && <FitLine fit={laneFit(lanes.find((l) => l.key === d.lane), view.readiness)} />}
          {d.note && <Text>{`Note: ${d.note}`}</Text>}
          <Inline space="space.050" alignBlock="center" shouldWrap>
            <Text size="small" color="color.text.subtle">
              Decided by
            </Text>
            <User accountId={d.decidedBy} />
            <Text size="small" color="color.text.subtle">{`on ${localDay(d.decidedAt)}`}</Text>
          </Inline>
        </Stack>
      ) : (
        <Text>Decided.</Text>
      )}
      {d && d.option !== 'human' && !!view.readiness?.blockers?.length && (
        <SectionMessage appearance="warning" title="Blocked by open work">
          <Text>{`Blocked by ${keyList(view.readiness.blockers)} (open). Finish the blocking work before handing this off.`}</Text>
        </SectionMessage>
      )}
      {laneState && !routable && laneState.reason && (
        <SectionMessage appearance="warning" title="Not ready to hand off">
          <Text>{laneState.reason}</Text>
          {canFacilitate && (
            <Button onClick={() => void call('reopen')} isDisabled={busy}>
              Re-decide
            </Button>
          )}
        </SectionMessage>
      )}
      {d && d.option !== 'human' && routable && <AgentBrief />}
      {d && d.option !== 'human' && <AgentRun decidedAt={d.decidedAt} />}
      {notice}
      {canFacilitate &&
        (confirmClear ? (
          // Clearing removes the decision for good: a confirm step that says what goes.
          <SectionMessage appearance="warning" title="Clear this decision?">
            <Text>
              The decision is removed from the work item, so it leaves JQL and the Delegation board. The session and its
              votes are deleted too. Recorded runs and reviews stay. This can't be undone.
            </Text>
            <Inline space="space.100" shouldWrap>
              <Button
                appearance="danger"
                isDisabled={busy}
                onClick={() => {
                  setConfirmClear(false);
                  void call('cancel', { clearDecision: true });
                }}
              >
                Clear decision
              </Button>
              <Button appearance="subtle" isDisabled={busy} onClick={() => setConfirmClear(false)}>
                Keep the decision
              </Button>
            </Inline>
          </SectionMessage>
        ) : (
          <Inline space="space.100" shouldWrap>
            <Button onClick={() => void call('reopen')} isDisabled={busy}>
              Reopen
            </Button>
            <Button appearance="subtle" onClick={() => setConfirmClear(true)} isDisabled={busy}>
              Cancel and clear decision
            </Button>
          </Inline>
        ))}
    </Stack>
  );
};
