'use strict';
// Optional workshop.json capacity. A worker reserves every listed pool on each live lease.
// Example {"capacity":{"account":{"limit":4,"workers":{"member":4,"worker":1}},"gpu":{"limit":1,"workers":{"worker":1}}}}
// Count the parent plus its maximum delegated workers against an account. GPU weights
// can differ. Zero pauses a pool. Restart all dispatchers with the same configuration.
const byWorker = new Map();
const pools = require('./chemins').CONFIG.capacity;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
if (pools !== undefined && !record(pools)) throw Error('Invalid Workshop capacity');
for (const [key, config] of Object.entries(pools || {})) {
  if (!key || !record(config?.workers) || !Object.keys(config.workers).length)
    throw Error('Missing workers in Workshop capacity ' + key);
  // Missing or invalid quotas keep affected workers waiting. Never guess an allowance.
  const limit = Number.isSafeInteger(config.limit) && config.limit >= 0 ? config.limit : 0;
  const weights = Object.create(null);
  for (const [name, units] of Object.entries(config.workers)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name) || !Number.isSafeInteger(units) || units < 1)
      throw Error('Invalid worker or weight in Workshop capacity ' + key);
    weights[name] = units;
  }
  const members = JSON.stringify(weights);
  for (const [name, units] of Object.entries(weights)) {
    if (!byWorker.has(name)) byWorker.set(name, []);
    byWorker.get(name).push({key, limit, units, members});
  }
}

function plan(live) {
  if (!byWorker.size) return null;
  const used = new Map();
  function book(name, count = 1) {
    for (const {key, units} of byWorker.get(name) || [])
      used.set(key, (used.get(key) || 0) + units * count);
  }
  for (const [name, leases] of live) book(name, leases.length);
  function blocked(name) {
    return byWorker.get(name)?.find(p => (used.get(p.key) || 0) + p.units > p.limit)?.key;
  }
  return {blocked, book};
}

// Runs inside the existing BEGIN IMMEDIATE. Never trust a plan made before a competing claim.
// Use the active lease index for each configured member. A release or expiry frees all its units.
function guard(db, name, now) {
  for (const p of byWorker.get(name) || []) {
    const {used} = db.prepare(`SELECT coalesce(sum(w.value),0) AS used
      FROM json_each(?) w JOIN passes a ON a.bot=w.key
      WHERE a.fin IS NULL AND a.bail>?`).get(p.members,now);
    if (used + p.units > p.limit)
      throw Object.assign(Error('Capacité partagée épuisée : ' + p.key), {statut:409,code_sortie:4});
  }
}
module.exports = {plan, guard};
