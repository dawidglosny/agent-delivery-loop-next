import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, Inline, SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';
import type { ProjectView } from '../project/resolvers';
import type { IntroView } from '../project/intro';
import { showIntro, stepsOpen } from '../project/domain';
import { BoardIntro } from './components/AppIntro';
import { AgentBoard } from './components/AgentBoard';
import { WorkItems } from './components/WorkItems';

// minWidth 0: a flex child would otherwise grow to its widest table and push the page past a narrow screen.
const panel = xcss({ paddingBlockStart: 'space.200', width: '100%', minWidth: '0' });

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

const App = () => {
  const [res, setRes] = useState<Envelope<ProjectView> | null>(null);
  const [tab, setTab] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Null until loaded or when it failed: the board then shows without the introduction.
  const [intro, setIntro] = useState<IntroView | null>(null);

  const loadIntro = useCallback(async () => {
    try {
      const r = (await invoke('project.intro')) as Envelope<IntroView>;
      setIntro(r.ok ? r.data : null);
      // Stored for the next visit only: this one keeps the steps as they opened.
      if (r.ok && !r.data.seen) void invoke('project.markIntroSeen').catch(() => undefined);
    } catch {
      setIntro(null);
    }
  }, []);

  const setHidden = (hidden: boolean) => {
    if (intro) setIntro({ ...intro, hidden });
    // Best effort: the choice still holds on this page if it couldn't be saved.
    void invoke('project.setIntroHidden', { hidden }).catch(() => undefined);
  };

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setRes((await invoke('project.list')) as Envelope<ProjectView>);
    } catch {
      setRes({ ok: false, error: { code: 'INTERNAL', message: "Couldn't load work items. Retry." } });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadIntro();
  }, [load, loadIntro]);

  const demoCreated = () => {
    void loadIntro();
    // Scoring runs in the background; by then most demo items have a score.
    setTimeout(() => void load(), 5000);
  };

  const scoreMissing = async () => {
    setBusy(true);
    try {
      const r = (await invoke('project.scoreMissing')) as Envelope<{ queued: number }>;
      setNotice(r.ok ? r.data.queued === 0 ? 'Nothing to score: every listed work item is up to date.' : `Scoring ${r.data.queued} ${r.data.queued === 1 ? 'work item' : 'work items'} in the background. Refresh in a few seconds.` : r.error.message);
    } catch {
      setNotice("Couldn't start scoring. Retry.");
    } finally {
      setBusy(false);
    }
  };

  if (!res) return <Spinner label="Loading work items" />;
  if (!res.ok) {
    return (
      <SectionMessage appearance="error" title="Couldn't load work items">
        <Text>{res.error.message}</Text>
        <Button onClick={() => void load()}>Retry</Button>
      </SectionMessage>
    );
  }

  const { rows } = res.data;
  // A work type AI-Fit doesn't score is never queued (the job would skip it).
  const unscored = rows.filter((r) => r.group === 'unscored' && r.scoredType).length;
  const stale = rows.filter((r) => r.stale).length;
  const toScore = unscored + stale;
  const introOpen = intro !== null && showIntro(intro.hidden, rows.length);

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center" space="space.100" shouldWrap>
        {/* Jira already shows the page title above, so no second heading here. */}
        <Text as="span" color="color.text.subtle">
          Which open work items are ready to hand to an AI agent, what to fix first, and what the team decided in Task Poker.
        </Text>
        <Inline space="space.100">
          {intro && !introOpen && (
            <Button appearance="subtle" iconBefore="question-circle" onClick={() => setHidden(false)}>
              How it works
            </Button>
          )}
          {toScore > 0 && (
            <Button onClick={() => void scoreMissing()} isDisabled={busy}>
              {unscored === 0 ? `Re-score ${stale} outdated` : stale === 0 ? `Score ${unscored} unscored` : `Score ${toScore} unscored or outdated`}
            </Button>
          )}
          <Button appearance="subtle" iconBefore="refresh" onClick={() => void load()} isDisabled={busy}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      {introOpen && (
        <BoardIntro intro={intro} stepsOpenAtStart={stepsOpen(intro.seen, rows.length)} projectKey={res.data.projectKey} onHide={rows.length ? () => setHidden(true) : null} onDemoCreated={demoCreated} />
      )}

      {notice && (
        <SectionMessage appearance="information">
          <Text>{notice}</Text>
        </SectionMessage>
      )}

      <Tabs id="board-tabs" selected={tab} onChange={(i: number) => setTab(i)}>
        <TabList>
          <Tab>Work items</Tab>
          <Tab>Agent work</Tab>
        </TabList>
        <TabPanel>
          <Box xcss={panel}>
            <WorkItems view={res.data} busy={busy} onOpenAgentWork={() => setTab(1)} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panel}>
            <AgentBoard board={res.data.board} byLane={res.data.outcomes?.byLane ?? null} />
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
