// Built by tools/sound/dispatch.py. [start seconds, duration seconds, subtitle].
export const dispatchBank = {
  human: {
    deploy: [
      [0.010, 2.330, "Skylark, you're on. Keep the island ours."],
      [2.350, 1.865, "Guard, check in. Let's move."],
    ],
    move: [
      [4.225, 1.430, "Copy. Moving on your mark."],
      [5.665, 1.330, "Skylark pushing up."],
      [7.005, 0.975, "We'll take it."],
    ],
    hold: [
      [7.990, 1.425, "Understood. We'll hold it."],
      [9.425, 1.275, "We'll cover that sector."],
    ],
    regroup: [
      [10.710, 1.000, "Coming to you."],
      [11.720, 1.235, "We'll form up on you."],
    ],
    secured: [
      [12.965, 1.185, "Sector secure."],
      [14.160, 1.125, "We've got the point."],
      [15.295, 1.375, "That's ours. Hold it."],
    ],
    lost: [
      [16.680, 1.400, "We've lost the sector."],
      [18.090, 1.625, "Point lost. Pull together."],
    ],
    defend: [
      [19.725, 1.485, "Our sector's under attack!"],
      [21.220, 1.815, "They're on the point. Get back there!"],
    ],
    incoming: [
      [23.045, 1.230, "Dropship inbound!"],
      [24.285, 1.255, "Transport coming in."],
    ],
    low: [
      [25.550, 0.740, "Low ammo."],
      [26.300, 1.120, "Ammo's running low."],
    ],
    danger: [
      [27.430, 1.065, "Break! Break!"],
      [28.505, 0.880, "Evade now!"],
    ],
    lead: [
      [29.395, 1.080, "We've taken the lead."],
    ],
    push: [
      [30.485, 1.610, "One last push, Skylark."],
    ],
    win: [
      [32.105, 2.135, "Well done, Guard. The island's ours."],
    ],
    defeat: [
      [34.250, 2.465, "Island lost. All units, fall back."],
    ],
  },
  alien: {
    deploy: [
      [36.725, 2.509, "Vesper. The Choir hears you."],
      [39.244, 2.529, "Come, Vesper. Claim the island."],
    ],
    move: [
      [41.783, 1.294, "We advance."],
      [43.087, 1.664, "Your mark draws us."],
      [44.761, 1.564, "We move as one."],
    ],
    hold: [
      [46.335, 1.474, "We shall hold it."],
      [47.819, 1.664, "We guard that ground."],
    ],
    regroup: [
      [49.493, 1.889, "We gather at your side."],
      [51.392, 1.529, "We come to you."],
    ],
    secured: [
      [52.931, 1.869, "The sector is ours."],
      [54.810, 1.824, "This ground sings with us."],
      [56.644, 1.559, "We hold the point."],
    ],
    lost: [
      [58.213, 1.924, "A sector falls silent."],
      [60.147, 1.789, "We have lost the point."],
    ],
    defend: [
      [61.946, 2.099, "The Guard breach our lines."],
      [64.055, 2.149, "Our sector is under attack."],
    ],
    incoming: [
      [66.214, 2.244, "A human dropship approaches."],
      [68.468, 1.894, "Guard transport inbound."],
    ],
    low: [
      [70.372, 1.764, "Your reserves run low."],
      [72.146, 1.764, "Ammunition low."],
    ],
    danger: [
      [73.920, 1.194, "Evade!"],
      [75.124, 1.519, "Break away!"],
    ],
    lead: [
      [76.653, 2.069, "The Choir takes the lead."],
    ],
    push: [
      [78.732, 2.344, "One last push. All voices."],
    ],
    win: [
      [81.086, 2.784, "The island sings in our voice."],
    ],
    defeat: [
      [83.880, 2.784, "The island rejects us. Withdraw."],
    ],
  },
} as const
export type DispatchCue = keyof typeof dispatchBank.human
export const dispatchEnd = 86.664
