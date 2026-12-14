// The camera needs these cues even when sound is off. Keep this
// module independent of the score. Beats count from the horizon.
export const timing = {
  beat: 60 / 72,
  contact: 301,
  front: 308,
} as const
