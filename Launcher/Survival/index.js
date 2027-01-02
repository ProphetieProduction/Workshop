'use strict';

const axes = Object.freeze(['nutrition', 'fatigue', 'stress', 'hygiene']);

/**
 * Scores are percentages. High nutrition and hygiene are good, high fatigue
 * and stress are bad. Hosts own elapsed time, resource costs and rescue.
 * An empty food reserve affects performance only, never life status.
 */
function evaluateSurvival(state) {
  for (const axis of axes) {
    const value = state?.[axis];
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new RangeError(`${axis} must be a number from 0 to 100`);
    }
  }
  const { nutrition, fatigue, stress, hygiene } = state;
  let testPenalty = 0;
  if (nutrition < 30) testPenalty--;
  if (nutrition < 10) testPenalty--;
  if (fatigue > 70) testPenalty--;
  if (fatigue > 90) testPenalty--;
  if (stress > 75) testPenalty--;
  testPenalty = Math.max(-4, testPenalty);

  let moraleModifier = 0;
  if (nutrition >= 75 && hygiene >= 70) moraleModifier++;
  if (hygiene < 30) moraleModifier--;
  if (hygiene < 10) moraleModifier--;

  // Work in percentage points to keep each step exact before division.
  const efficiency = 100 + 10 * testPenalty + (moraleModifier > 0 ? 5 : 0);
  const efficiencyMultiplier = Math.min(105, Math.max(55, efficiency)) / 100;
  return { testPenalty, moraleModifier, efficiencyMultiplier };
}

module.exports = { axes, evaluateSurvival };
