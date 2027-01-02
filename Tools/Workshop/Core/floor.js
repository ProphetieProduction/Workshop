'use strict';

// A presentation of a complete, supplied Workshop snapshot. The state owner
// (statut-bots.deriver) has already interpreted leases, questions and tasks.
// Never infer availability from a window, a job title or an assignment count.
const {STATUT_BOT: S} = require('./etats');
const stateOf = new Map([[S.TRAVAILLE,'working'],[S.ATTENTE,'waiting'],[S.REPOS,'idle']]);
const record = x => x && typeof x === 'object' && !Array.isArray(x);

function preview(snapshot) {
  if (!record(snapshot) || snapshot.ok === false || !record(snapshot.bots) ||
      snapshot.complet === false || ('cause' in snapshot && snapshot.complet !== true)) {
    throw Error('Supply a complete Workshop status snapshot');
  }
  const result = {total:0,working:0,waiting:0,idle:0,unknown:0,unconfirmed:0,blocked:0,questions:0,review:0};
  const groups = new Map();
  function count(field,value = 0) {
    if (!Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(result[field] + value))
      throw Error('Invalid Workshop status count');
    result[field] += value;
    return value > 0;
  }
  // Never return names, arrival order, arbitrary phase labels or task text.
  for (const row of Object.values(snapshot.bots)) {
    const b = record(row) ? row : {};
    const status = b.statut ?? (b.statutSource === 'taches.db' ? b.etat : null);
    const unconfirmed = b.phase === 'reservation' || b.phase === 'reception';
    const state = !S.connu(status) ? 'unknown' : unconfirmed ? 'waiting' : stateOf.get(status);
    result.total++;
    result[state]++;
    if (state === 'waiting' && unconfirmed) result.unconfirmed++;
    const flags = {
      state, unconfirmed: state === 'waiting' && unconfirmed,
      blocked:count('blocked',b.nBloquees),
      questions:count('questions',b.nQuestions),
      review:count('review',b.nFinies)
    };
    const key = JSON.stringify(flags);
    if (!groups.has(key)) groups.set(key,{...flags,count:0});
    groups.get(key).count++;
  }
  result.stations = [...groups.keys()].sort().map(key => groups.get(key));
  return result;
}

module.exports = {preview};
