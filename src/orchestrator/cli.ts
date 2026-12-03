import {randomUUID} from 'node:crypto';
import {fixtureSteps} from './fixtures.ts';
import {run} from './runtime.ts';

const [runId = randomUUID(), scenario = 'first', ...extra] = process.argv.slice(2);
try {
  if (extra.length || (scenario !== 'first' && scenario !== 'second' && scenario !== 'never')) {
    throw new Error('Usage: npm run orchestrator:fixture -- [run-id] [first|second|never]');
  }
  const result = run({
    runId, mode: 'SIMULATION', root: 'output/orchestrator-runs', policy: 'fixture-technical-v1',
    steps: fixtureSteps({alignment: scenario}),
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.steps.some((step) => step.state === 'BLOCKED' || step.state === 'FAILED')) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
