# Agent Delivery Loop (working name)

Forge app for Jira Cloud, built for Codegeist 2026. One app, three parts:

- **AI-Fit**: a deterministic readiness score (0–100) for delegating a work item to an AI coding agent.
- **Task Poker**: the team votes on human / agent / hybrid, model tier, budget, iterations and **who reviews** the result.
- **Delegation advisor**: a Rovo agent that answers "what can we delegate this sprint?".

Specs: `AI-Fit-implementation-spec.md`, `Task-Poker-implementation-spec.md` and `Integrated-app-spec-delta.md` (the delta wins where they differ).

## Layout

```
src/
  aifit/engine/    pure scoring engine (no Forge imports): adf → features → rubric → result
  poker/domain/    pure Task Poker logic: state machine, aggregation, validation, property
  shared/          cross-module helpers (AI-Fit suggestion for Task Poker)
  frontend/        UI Kit entry points (placeholders in the D1 build)
  index.ts         Forge handlers named in manifest.yml
test/
  aifit/           engine tests + golden fixtures F01–F14 (golden/*.result.json)
  poker/           domain tests + aggregation fixtures A–F
```

## Develop

```bash
npm install
npm test            # unit tests
npm run coverage    # engine ≥ 95%, poker domain ≥ 90% (enforced)
npm run typecheck
```

Golden results are in `test/aifit/golden/`. After an intended rubric change, bump `RUBRIC_CODE_VERSION` in `src/aifit/engine/settings.ts` and run `npx vitest run -u`, then review the JSON diff.

## Deploy (first time)

```bash
npm install -g @forge/cli@latest
forge login
forge register          # writes the real app id into manifest.yml
forge lint
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

## Day 1 checks (spec delta §7, IA-FR-22)

1. **Installation link:** deploy to production, create the link (developer console → Distribution → Start sharing), install it on a **clean** site. Check that the `llm` module does not block the install. If it does, remove the `llm` module from `manifest.yml`.
2. **Development info:** check whether a supported API gives a Forge app the work item's pull requests and commits. This decides whether Agent Review is built.
