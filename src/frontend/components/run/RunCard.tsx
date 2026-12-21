// Agent run UI: one recorded run and its review state.
import React from 'react';
import { Inline, Link, Lozenge, Stack, Text, User } from '@forge/react';
import { localDay } from '../../../shared/index-date';
import type { ReviewState } from '../../../review/domain';
import type { RunView } from '../../../run/domain';

export const RunCard = ({ r, children }: { r: RunView; children?: React.ReactNode }) => (
  <Stack space="space.075">
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge appearance={r.appearance} isBold>
        {r.statusLabel}
      </Lozenge>
      <Text as="span" size="small" color="color.text.subtle">{`Recorded on ${localDay(r.recordedAt)}`}</Text>
    </Inline>
    <Inline space="space.050" alignBlock="center">
      <Text as="span" size="small" color="color.text.subtle">
        by
      </Text>
      <User accountId={r.recordedBy} />
    </Inline>
    {r.sourceText && (
      <Text size="small" color="color.text.subtle">
        {r.sourceText}
      </Text>
    )}
    {r.outsideText && (
      <Text size="small" color="color.text.warning">
        {r.outsideText}
      </Text>
    )}
    <Text>{r.summary}</Text>
    {r.gates.length > 0 && (
      <Stack space="space.025">
        <Text weight="medium">Gates</Text>
        {r.gates.map((g) => (
          <Text key={g.name} size="small" color={g.failed ? 'color.text.danger' : undefined}>{`${g.name}: ${g.text}`}</Text>
        ))}
      </Stack>
    )}
    <Stack space="space.025">
      <Text weight="medium">Files touched</Text>
      {r.filesText ? (
        <Text size="small" color="color.text.subtle">
          {r.filesText}
        </Text>
      ) : (
        <>
          {r.files.map((f) => (
            <Text key={f} size="small">
              {f}
            </Text>
          ))}
          {r.moreFiles > 0 && (
            <Text size="small" color="color.text.subtle">{`+${r.moreFiles} more`}</Text>
          )}
        </>
      )}
    </Stack>
    <Inline space="space.050" alignBlock="center">
      <Text as="span" weight="medium">Pull request:</Text>
      {r.pullRequest ? (
        <Link href={r.pullRequest} openNewTab>
          {r.pullRequest}
        </Link>
      ) : (
        <Text size="small" color="color.text.subtle">
          Not reported
        </Text>
      )}
    </Inline>
    {r.openQuestions && <Text>{`Open questions: ${r.openQuestions}`}</Text>}
    {children}
  </Stack>
);

/** The review line of a run: state, who and when, the note, and superseded verdicts. */
export const ReviewLine = ({ s, hideText = false }: { s: ReviewState; hideText?: boolean }) => (
  <Stack space="space.050">
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Text as="span" weight="medium">Review:</Text>
      <Lozenge appearance={s.appearance}>{s.label}</Lozenge>
      {!hideText && (
        <Text size="small" color="color.text.subtle">
          {s.text}
        </Text>
      )}
    </Inline>
    {s.reviewedBy && (
      <Inline space="space.050" alignBlock="center">
        <Text as="span" size="small" color="color.text.subtle">
          by
        </Text>
        <User accountId={s.reviewedBy} />
      </Inline>
    )}
    {s.note && <Text>{`Reviewer's note: ${s.note}`}</Text>}
    {s.earlier > 0 && (
      <Text size="small" color="color.text.subtle">{`${s.earlier} earlier ${s.earlier === 1 ? 'verdict' : 'verdicts'} on this run`}</Text>
    )}
  </Stack>
);
