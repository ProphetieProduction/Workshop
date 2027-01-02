'use strict';

// node Launcher/Survival/example.js
// node Launcher/Survival/example.js '{"nutrition":0,"fatigue":80,"stress":40,"hygiene":20}' --keep
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { axes, evaluateSurvival } = require('./index');

const version = '1.0.0';
const sample = { nutrition: 85, fatigue: 20, stress: 40, hygiene: 70 };

function run(state = sample, keep = false) {
  const modifiers = evaluateSurvival(state);
  const parameters = Object.fromEntries(axes.map(axis => [axis, state[axis]]));
  const result = { state: parameters, modifiers };
  if (!keep) return result;

  // Each explicit Keep gets a new directory. Callers cannot choose a write path.
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'grok-survival-'));
  const filename = 'survival.json';
  const provenance = {
    schema: 'grok.provenance/1', tool: 'Survival', version,
    recipe: 'evaluateSurvival', mode: 'standalone', createdAt: new Date().toISOString(),
    parameters, inputs: { source: state === sample ? 'example' : 'inline' },
    output: { filename, format: 'json' }
  };
  fs.writeFileSync(path.join(directory, filename), JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(directory, filename + '.provenance.json'), JSON.stringify(provenance, null, 2));
  return { ...result, directory };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const keep = args.at(-1) === '--keep';
  if (keep) args.pop();
  if (args.length > 1) throw new Error('Expected [state JSON] [--keep]');
  console.log(JSON.stringify(run(args.length ? JSON.parse(args[0]) : undefined, keep), null, 2));
}

module.exports = { run, version };
