/** Lifetime, cumulative credit. Only an increase in the best banked
 * chain can earn the difference between two tiers. */
export const skillPrizes = [
  { target: 500, kr: 250 },
  { target: 1500, kr: 700 },
  { target: 3000, kr: 1400 }
] as const

export function skillReward(points: number): number {
  if (!Number.isSafeInteger(points)) return 0
  for (let i = skillPrizes.length - 1; i >= 0; i--)
    if (points >= skillPrizes[i].target) return skillPrizes[i].kr
  return 0
}
