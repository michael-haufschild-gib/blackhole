import { Flight, DEFAULT_DOPPLER } from '../../src/flight.ts'
import { TOUR_LEAD_IN, ENCOUNTER, SKIM_START, INNER_RIM } from '../../src/flight/tour.ts'
import { idle } from './occlusion.mjs'
import { exchange } from './flicker.mjs'

function patch(data, w, left, top, size) {
  let light = 0, fine = 0, coarse = 0
  for (let y = top; y < top + size; y++) {
    for (let x = left; x < left + size; x++) {
      const i = 4 * (y*w + x) + 1
      light += data[i]
      fine += Math.abs(data[i-4]-data[i+4]) + Math.abs(data[i-4*w]-data[i+4*w])
      coarse += Math.abs(data[i-16]-data[i+16]) + Math.abs(data[i-16*w]-data[i+16*w])
    }
  }
  const area = size*size
  return { visible: light > 24*area, resolved: fine > 7*area && coarse > 16*area }
}

// A single sharp arc can hide a blurred foreground in a whole-image
// average. Count gas with structure across both two and eight pixels.
// Exclude unlit patches in the sky and black shadow.
function coverage(data, w, h) {
  const size = Math.round(Math.min(w, h) / 24)
  let visible = 0, resolved = 0
  for (let top = Math.ceil(0.51*h); top + size < 0.95*h; top += size) {
    for (let left = Math.ceil(0.05*w); left + size < 0.95*w; left += size) {
      const tile = patch(data, w, left, top, size)
      if (!tile.visible) continue
      visible++
      resolved += Number(tile.resolved)
    }
  }
  return resolved / Math.max(1, visible)
}

// Hot material lifted clear of the background during the pressure
// pulse. Ignore the drive lights by measuring above the ship.
function blueArea(frame, w, h) {
  let count = 0
  for (let i = 0; i < 4*w*Math.floor(h/2); i += 4) {
    if (frame[i+2] > 105 && frame[i+2] > frame[i]+12) count++
  }
  return count * 2 / (w*h)
}

// The two routes see different gas at the same point in the orbit.
// Keep the live lens, shutter and material clock. Seed only the fluid
// ahead of each slice so the probes don't require two full flights.
function route(renderer, canvas, ctx, extra) {
  const { width: w, height: h } = canvas
  const f = new Flight()
  f.preset('tour', w/h)
  let tick = 0
  const settings = [0.35, 1.7, 1.3, 1.5, DEFAULT_DOPPLER]
  // Sample both flanks of the first rise, the blue pressure wave,
  // the cloud crossing the upper view and the last turn toward dark.
  const pulse = extra ? 21.5 : 33.05
  const shots = [0, 1, 2, 2.5, 3, 3.4, 6.8, SKIM_START-3, SKIM_START, SKIM_START+3, 21.5, 32, 33.05,
    INNER_RIM-7, INNER_RIM, 49.4, 53, 54.7, 60.5]
  return shots.map(at => {
    const t = TOUR_LEAD_IN + extra + at
    const target = Math.round(60*t)
    const pixels = []
    while (tick < target + 4) {
      const age = tick / 60 - 1.3
      const encounter = extra && age >= 0 && age < 78
      f.update(1/60, idle, encounter ? age : Infinity)
      tick++
      if (tick < target - 12) continue
      const { frame, ship } = f.frame(w/h, h, settings)
      renderer.draw(frame, ship)
      if (tick < target) continue
      ctx.drawImage(canvas, 0, 0)
      pixels.push(ctx.getImageData(0, 0, w, h).data)
    }
    if (Math.abs(f.tourPosition - at - 4/60) > 0.001) throw Error('Missed skim at ' + t)
    const motion = pixels.slice(2).map((c, i) => exchange(pixels[i], pixels[i+1], c, w, h))
    const resolved = coverage(pixels[2], w, h)
    const peak = Math.max(...motion.map(x => x.flashes))
    const upper = pixels.slice(2).map((c, i) => exchange(pixels[i], pixels[i+1], c, w, h, 0.035))
    const crest = Math.max(...upper.map(x => x.flashes))
    const blue = at === pulse ? blueArea(pixels[2], w, h) : undefined
    return { t, resolved, peak, crest, blue, motion: motion[1].motion }
  })
}

export function skim(renderer, canvas, compact) {
  const w = (canvas.width = compact ? 390 : 960)
  const h = (canvas.height = compact ? 844 : 600)
  renderer.resize(w, h, 'Auto')
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  return (compact ? [0] : [0, ENCOUNTER]).flatMap(extra => route(renderer, canvas, ctx, extra))
}
