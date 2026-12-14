const db = p => +(10 * Math.log10(Math.max(1e-12, p))).toFixed(2)

function level(samples, from, to) {
  let power = 0
  for (let i = from; i < to; i++) power += samples[i] ** 2
  return db(power / (to - from))
}

function windows(raw, rate) {
  const seconds = []
  for (let i = 0; i < raw.length; i += rate) {
    seconds.push(level(raw, i, Math.min(raw.length, i + rate)))
  }
  return seconds
}

// Measure high-band energy with a 4096-point Hann window and a
// radix-two FFT. No analysis dependency in either bundle.
function spectrum(audio, rate) {
  const n = 4096
  const re = new Float64Array(n), im = new Float64Array(n)
  const window = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n))
  const powers = new Float64Array(n/2)
  for (let start = 0; start + n <= audio.length; start += n / 2) {
    for (let i = 0; i < n; i++) re[i] = audio[start + i] * window[i]
    im.fill(0)
    fft(re, im)
    for (let i = 1; i < powers.length; i++) powers[i] += re[i] ** 2 + im[i] ** 2
  }
  const band = (lo, hi) => powers.slice(Math.ceil(lo*n/rate), Math.ceil(hi*n/rate)).reduce((a,b) => a+b, 0)
  const total = band(0, rate/2), sub = band(0,130), upper = band(1200, rate/2), high = band(4400, rate/2)
  return {
    below130: db(sub / total), over1200: db(upper / total), over4400: db(high / total),
    upperPad: db(band(540, 960) / total), concertA: db(band(418, 463) / total),
  }
}

function fft(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let k = n / 2
    while (j & k) {
      j ^= k
      k >>= 1
    }
    j |= k
    if (j > i) [re[j], re[i]] = [re[i], re[j]]
  }
  for (let m = 2; m <= n; m *= 2) {
    const c = Math.cos(2 * Math.PI / m), s = Math.sin(2 * Math.PI / m)
    for (let i = 0; i < n; i += m) combine(re, im, i, m, c, s)
  }
}

function combine(re, im, i, width, c, s) {
  let x = 1, y = 0
  for (let a = i; a < i + width / 2; a++) {
    const b = a + width / 2
    const r = x * re[b] - y * im[b], z = x * im[b] + y * re[b]
    re[b] = re[a] - r
    im[b] = im[a] - z
    re[a] += r
    im[a] += z
    const next = x * c - y * s
    y = y * c + x * s
    x = next
  }
}

// A run of equal, nonzero samples at a loud peak can mean the
// waveshaper hit its input limit even if its output is below 0 dBFS.
function plateaus(samples) {
  let count = 0
  for (let i = 2; i < samples.length; i++) {
    if (Math.abs(samples[i]) < 0.7) continue
    if (samples[i] === samples[i-1] && samples[i] === samples[i-2]) count++
  }
  return count
}

// The sustained D5 and A5 can dominate the approach well below
// the treble band. Keep the bright interior out of this measurement.
export function color(buffer, horizon) {
  const rate = buffer.sampleRate
  const end = Math.round(rate * horizon)
  const start = end - 80 * rate
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1)
  const mid = new Float32Array(end - start)
  for (let i = start; i < end; i++) mid[i-start] = (left[i] + right[i]) / 2
  return spectrum(mid, rate)
}

// A Hann-weighted projection distinguishes F3 from E3. Measure
// relative to the energy in the same 410 ms, so a moving fader
// cannot stand in for a change of chord.
function projection(buffer, at, key, seconds, ear) {
  const rate = buffer.sampleRate
  const a = buffer.getChannelData(0), b = buffer.getChannelData(1)
  const channel = ear === undefined ? undefined : buffer.getChannelData(ear)
  const size = Math.round(rate * seconds), start = Math.round(rate * at - size / 2)
  const step = 2 * Math.PI * 440 * 2 ** ((key - 69) / 12) / rate
  let x = 0, y = 0, power = 0
  for (let i = 0; i < size; i++) {
    const value = channel ? channel[start+i] : (a[start+i] + b[start+i]) / 2
    const weight = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size)
    power += weight * value * value
    x += weight * value * Math.cos(i * step)
    y += weight * value * Math.sin(i * step)
  }
  return { signal: 4 * (x*x + y*y) / (size * size), power: power / size }
}

function pitch(buffer, at, key) {
  const { signal, power } = projection(buffer, at, key, 0.41)
  return db(signal / power)
}

// Measure the two soft calls on their own fundamentals. A
// strong second harmonic can falsely suggest a clear answer
// when only the harsh upper partial is doing the work.
export function transmission(buffer, beat, calls) {
  function trip(at, key) {
    const start = (at + 0.17) * beat + 0.438 * 2 ** ((58 - key) / 12)
    return [0, 3, 6].map(offset => {
      const t = start + beat * offset
      const read = (when, ear) => db(projection(calls, Math.max(0.15, when), key, 0.29, ear).signal)
      const level = read(t)
      return {
        level, rise: +(level - read(t - 0.48)).toFixed(2),
        octave: +(db(projection(calls, t, key + 12, 0.29).signal) - level).toFixed(2),
        balance: +(level - db(projection(buffer, t, key, 0.29).power)).toFixed(2),
        left: +(read(t, 0) - read(t, 1)).toFixed(2),
      }
    })
  }
  const middle = Array.from({ length: 24 }, (_, i) => pitch(buffer, (i + 2) * 0.5, 54))
  const edge = 16 * beat
  const before = pitch(buffer, edge - 1, 54), after = pitch(buffer, edge + 1.3, 53)
  const retired = pitch(buffer, edge + 1.3, 54)
  return { outward: trip(0, 58), home: trip(8, 63), middle, before, after, retired }
}

// The exposed thirds turn minor in three different registers.
// Between them, check both notes of the pair over the falling
// scale. A lingering major third would spoil the next chord.
export function thirds(buffer, horizon, beat) {
  function measure(at, present, absent) {
    const tone = key => pitch(buffer, horizon + at * beat, key)
    return { at, chord: present.map(tone), rest: absent.map(tone) }
  }
  const e = [52, 55], f = [53, 57]
  return [
    measure(39.25, [62], [61]), measure(45.25, [61], [62]), measure(51.25, [60], [61]),
    measure(74, e, f), measure(80, f, e),
    // The high answer above the arch, then C resolving up to D.
    measure(84.8, [65], [55]), measure(90, [60], [62]), measure(92, [62], [60]),
    measure(117, [52], [51]), measure(121, [51], [52]),
    measure(169, [57], [56]), measure(173, [56], [57]),
    // Both calls clear above the bass again when the galaxy appears.
    measure(188.62, [58], [55]), measure(192.55, [63], [61]),
  ]
}

// Fold twelve bars of mono energy onto a beat. Compare the depth
// of the quarter and eighth swells independently of the overall gain.
function pulse(mid, rate, offset, beat) {
  const bins = 16
  const levels = new Float64Array(bins)
  for (let i = 0; i < 48 * bins; i++) {
    const from = Math.round(rate * (offset + i * beat / bins))
    const to = Math.round(rate * (offset + (i + 1) * beat / bins))
    levels[i % bins] += level(mid, from, to) / 48
  }
  function magnitude(order) {
    let x = 0, y = 0
    for (let j = 0; j < bins; j++) {
      const phase = 2 * Math.PI * j * order / bins
      x += levels[j] * Math.cos(phase)
      y += levels[j] * Math.sin(phase)
    }
    return 2 * Math.hypot(x, y) / bins
  }
  return Math.hypot(magnitude(1), magnitude(2))
}

export function momentum(buffer, beat, end) {
  const rate = buffer.sampleRate
  const span = 48 * beat
  const first = Math.round((end - 2 * span) * rate)
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1)
  const mid = new Float32Array(Math.round(2 * span * rate))
  for (let i = 0; i < mid.length; i++) mid[i] = (left[first+i] + right[first+i]) / 2
  return { before: pulse(mid, rate, 0, beat), final: pulse(mid, rate, span, beat) }
}

// Compare the last swell with each four-bar phrase. Measure both ears
// since the wide synth and centered voice collapse differently to mono.
export function release(buffer, singer) {
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1)
  const span = 8 * buffer.sampleRate
  const start = Math.round(singer * buffer.sampleRate)
  function phrase(from) {
    let power = 0
    for (let i = from; i < from + span; i++) power += left[i] ** 2 + right[i] ** 2
    return db(power / (2 * span))
  }
  const crest = phrase(start - span)
  const drops = []
  for (let from = start; from + span <= left.length; from += span) drops.push(crest - phrase(from))
  return drops
}

export function measure(buffer) {
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1)
  const mid = new Float32Array(left.length)
  let peak = 0, power = 0, side = 0, step = 0
  for (let i = 0; i < left.length; i++) {
    const x = left[i], y = right[i]
    peak = Math.max(peak, Math.abs(x), Math.abs(y))
    power += (x * x + y * y) * 0.5
    side += (x - y) ** 2 * 0.25
    mid[i] = (x + y) * 0.5
    if (i > 0) step = Math.max(step, Math.abs(x - left[i-1]), Math.abs(y - right[i-1]))
  }
  return {
    flat: plateaus(left) + plateaus(right),
    rms: db(power / mid.length), peak: db(peak ** 2), side: db(side / power),
    step: +step.toFixed(5), ...spectrum(mid, buffer.sampleRate), seconds: windows(mid, buffer.sampleRate),
  }
}
