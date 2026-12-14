import { clamp, smooth } from '../flight/geometry.ts'

// One performance clock for voice, jaw and dance. Each bar lasts two
// seconds. Times are relative to the first syllable in the approach.
export const entrance = 280
export type Syllable = readonly [at: number, key: number, word: string, duration: number]

export const bars: readonly (readonly Syllable[])[] = [
  // The call, close to Mr Knuffi's original scat. D, Bm, G, A.
  [
    [0, 74, 'ba', 0.224], [0.264, 78, 'du', 0.192], [0.5, 81, 'bi', 0.21],
    [0.75, 78, 'da', 0.119], [0.893, 76, 'ba', 0.094], [1, 74, 'du', 0.418], [1.52, 69, 'wo', 0.364],
  ],
  [
    [0, 71, 'ba', 0.213], [0.26, 74, 'da', 0.201], [0.5, 78, 'mi', 0.359],
    [0.883, 81, 'di', 0.097], [1, 78, 'da', 0.208], [1.26, 74, 'ba', 0.138], [1.5, 71, 'bu', 0.321],
  ],
  [
    [0, 79, 'wa', 0.35], [0.39, 78, 'di', 0.097], [0.5, 76, 'ba', 0.187], [0.76, 74, 'de', 0.206],
    [1, 76, 'ba', 0.211], [1.25, 74, 'ba', 0.185], [1.5, 71, 'wo', 0.343],
  ],
  [
    [0, 73, 'di', 0.116], [0.143, 74, 'bi', 0.091], [0.25, 76, 'di', 0.17],
    [0.5, 81, 'ya', 0.385], [1, 76, 'do', 0.231], [1.25, 73, 'bo', 0.2], [1.5, 69, 'we', 0.383],
  ],

  // An answer in a lower register.
  [
    [0, 69, 'mu', 0.31], [0.371, 64, 'pu', 0.118], [0.5, 73, 'wa', 0.645],
    [1.25, 74, 'di', 0.182], [1.5, 69, 'do', 0.203], [1.75, 66, 'pu', 0.174],
  ],
  [
    [0.13, 69, 'ba', 0.213], [0.375, 71, 'ba', 0.114], [0.5, 73, 'du', 0.247],
    [0.875, 76, 'ya', 0.52], [1.5, 73, 'pu', 0.231], [1.75, 69, 'bu', 0.156],
  ],
  [
    [0, 67, 'mo', 0.395], [0.5, 71, 'da', 0.132], [0.672, 74, 'da', 0.117],
    [0.835, 76, 'de', 0.147], [1, 78, 'wi', 0.395], [1.5, 74, 'ba', 0.204],
  ],
  [
    [0, 76, 'wo', 0.45], [0.5, 73, 'bi', 0.115], [0.649, 74, 'di', 0.094],
    [0.757, 73, 'bi', 0.222], [1, 69, 'mu', 0.582],
  ],

  // Middle eight. Leave whole beats for the voice to breathe.
  [
    [0, 71, 'ma', 0.615], [0.75, 73, 'mi', 0.201], [1, 74, 'ya', 0.746],
  ],
  [
    [0, 78, 'wu', 0.72], [1, 74, 'bo', 0.184], [1.24, 71, 'do', 0.177], [1.5, 67, 'bu', 0.269],
  ],
  [
    [0.25, 69, 'ba', 0.132], [0.5, 74, 'di', 0.267], [0.89, 76, 'da', 0.094],
    [1, 78, 'wa', 0.574], [1.652, 76, 'di', 0.157],
  ],
  [
    [0, 76, 'da', 0.15], [0.187, 78, 'ba', 0.126], [0.38, 76, 'da', 0.106],
    [0.5, 73, 'ya', 0.598], [1.25, 69, 'mu', 0.194],
  ],

  // Last refrain. Bring the call back on the upbeat, breathe before repeating.
  [
    [0, 74, 'da', 0.207], [0.25, 78, 'ba', 0.211], [0.5, 81, 'wa', 0.393],
    [1.01, 78, 'bi', 0.168], [1.245, 76, 'bu', 0.128], [1.384, 74, 'da', 0.097], [1.5, 73, 'mu', 0.345],
  ],
  [
    [0.125, 71, 'ba', 0.117], [0.25, 74, 'da', 0.219], [0.5, 78, 'mi', 0.339],
    [0.883, 76, 'de', 0.103], [1, 74, 'ba', 0.26], [1.5, 71, 'bu', 0.357],
  ],
  [
    [0, 67, 'da', 0.214], [0.25, 71, 'di', 0.183], [0.5, 74, 'wo', 0.403],
    [1, 76, 'ba', 0.176], [1.244, 78, 'ba', 0.135], [1.5, 76, 'da', 0.12], [1.638, 73, 'du', 0.257],
  ],
  [
    [0, 74, 'ya', 0.754], [1, 66, 'bu', 0.153], [1.25, 69, 'mu', 0.249], [1.742, 73, 'de', 0.188],
  ],
]

export const refrain = 2 * bars.length
const roundness: Record<string, number> = { a: 0.78, i: 1, u: 0.14, o: 0.29, e: 0.93 }
const height: Record<string, number> = { a: 1, i: 0.59, u: 0.67, o: 0.94, e: 0.78 }

export function accent(at: number) {
  const beat = 2 * at
  return 0.7 + 0.18 * Math.cos(Math.PI * beat) ** 4 + 0.12 * Math.cos(0.5 * Math.PI * beat) ** 4
}

const closure: Record<string, number> = { b: 0.029, p: 0.027, d: 0.015, m: 0.053, w: 0.033, y: 0.031 }

export function mouthTiming(word: string, length: number) {
  const delay = Math.min(closure[word[0]], 0.27 * length)
  const opening = Math.min('bdp'.includes(word[0]) ? 0.018 : 0.069, length * 0.28)
  return { delay, opening }
}

export function expression(seconds: number) {
  if (seconds < 0) {
    const beat = smooth(clamp(1 + seconds * 4, 0, 1)) * Math.cos(2 * Math.PI * seconds) ** 6
    return { open: 0, width: 0.5, emphasis: 0, beat }
  }
  const time = seconds % refrain
  const beat = Math.cos(2 * Math.PI * time) ** 6
  const bar = bars[Math.floor(time * 0.5)]
  const t = time % 2
  for (const [at, , word, duration] of bar) {
    const u = t - at
    if (u < 0 || u > duration) continue
    const { delay, opening } = mouthTiming(word, duration)
    const onset = smooth(clamp((u - 0.5 * delay) / (0.5 * delay + opening), 0, 1))
    const end = smooth(clamp((duration - u) / Math.min(0.091, 0.32 * duration), 0, 1))
    const vowel = word[1]
    const open = onset * end * height[vowel]
    const width = 0.5 + (roundness[vowel] - 0.5) * onset * end
    const emphasis = onset * end * accent(at) * (1 - 0.37 * u / duration)
    return { open, width, emphasis, beat }
  }
  return { open: 0, width: 0.5, emphasis: 0, beat }
}
