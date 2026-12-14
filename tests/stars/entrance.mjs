import { Flight } from '../../src/flight.ts'
import { Tides } from '../../src/render/tides.ts'

function* visit({ width, height }, camera) {
  const flight = new Flight()
  const tides = new Tides(false)
  flight.camera = camera
  flight.tour()
  const idle = { thrust: 0, turn: 0, rise: 0, yaw: 0, pitch: 0, boost: false }
  for (let tick = 1; tick <= 80 * 60; tick++) {
    flight.update(1/60, idle, tides.age)
    const { frame, ship } = flight.frame(width / height, height, [0.35, 1.7, 1.3, 1.5, 1])
    if (tick % 30 === 0) tides.observe(60, true, flight.opening)
    const event = tides.event(frame, 'Auto', flight)
    if (event) yield { tick, frame, ship, event, age: tides.age }
  }
}

// The primary image is displaced by the lens even at the outer rim.
// Measure the first light that reaches the display, not a straight-line
// projection of the star. Only the left edge of the disk needs readback.
export function entrance(engine, canvas, ctx, camera) {
  const { height } = canvas
  const events = []
  function edge() {
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, height * 0.4, 100, height * 0.2).data
  }
  for (const { tick, frame, ship, event } of visit(canvas, camera)) {
    if (tick > 180) break
    if (tick % 15) continue
    engine.draw(frame, ship, 0.6, 1)
    const off = edge()
    engine.draw(frame, ship, 0.6, 1, event)
    const on = edge()
    let count = 0, x = 0
    for (let j = 0; j < off.length; j += 4) {
      if (on[j] - off[j] < 80) continue
      count++
      x += j/4 % 100
    }
    events.push([tick / 60, count, Math.round(x / Math.max(1, count))])
  }
  return events
}

// Render a wider gate from the same position. Compare the light in
// those margins with the picture the viewer would otherwise see.
function margins(off, on, w, h, gate) {
  let light = 0, lost = 0, edge = 0
  for (let i = 0; i < on.length; i += 4) {
    const signal = Math.max(
      Math.abs(on[i] - off[i]), Math.abs(on[i + 1] - off[i + 1]), Math.abs(on[i + 2] - off[i + 2]),
    )
    if (signal < 14) continue
    const x = (i/4 % w + 0.5) / w
    const y = (Math.floor(i/(4*w)) + 0.5) / h
    const extent = 2 * gate * Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5))
    if (extent > 1) lost += signal
    if (extent > 0.94) edge += signal
    light += signal
  }
  return { light, lost: lost / Math.max(1, light), edge: edge / Math.max(1, light) }
}

export function framing(engine, canvas, ctx, camera) {
  const { width, height } = canvas
  const data = []
  const gate = 1.45
  const samples = [24, 31, 35, 38, 42, 44, 46, 48.6, 51, 53, 55, 58, 60, 63, 65, 66.1, 67.2, 69]
  for (const { frame, event, age } of visit(canvas, camera)) {
    if (age < samples[data.length]) continue
    frame[32] = 0
    frame[11] *= gate
    event[15] = frame[11]
    function render(visitor) {
      engine.draw(frame, null, 0.6, 1, visitor)
      ctx.drawImage(canvas, 0, 0)
      return ctx.getImageData(0, 0, width, height).data
    }
    const off = render()
    data.push({ age, ...margins(off, render(event), width, height, gate) })
    if (data.length === samples.length) break
  }
  return data
}

// A hot filament in front of a bright patch should add blue
// without punching a dark line through the disk's red channel.
function opaque(off, on, i) {
  return off[i] > 206 && on[i] < off[i] - 15 && on[i+2] > off[i+2] + 16
}

// Use the actual opening and its ordinary exposure. The stream can
// pass tests against an empty sky and still vanish into the disk.
function contrast(off, gas, on) {
  let lines = 0, arc = 0, face = 0, visible = 0, crest = 0, edges = 0, shadow = 0, hot = 0, blue = 0
  for (let i = 4; i < on.length; i += 4) {
    const g = i + 1
    face += Number(on[g] - gas[g] > 40)
    // Absolute brightness alone can match the surrounding glare.
    const fresh = on[i+2] - gas[i+2] > 53
    hot += Number(fresh)
    blue += Number(fresh && on[i+2] > on[i] + 18)
    // At conjunction the primary image rises above the bright ring.
    arc += Number(i < 0.34 * on.length && on[g] - off[g] > 35)
    lines += Number(opaque(off, on, i))
    const excess = gas[g] - off[g]
    // The first wake lies on the bright side of the near disk.
    // It should light the gas before denser material falls back.
    if (excess < -31 && i > 0.51 * on.length) shadow++
    if (excess < 40) continue
    visible++
    if (i >= 0.48 * on.length) continue
    crest++
    edges += Math.abs(excess - (gas[g-4] - off[g-4]))
  }
  return { lines, arc, face, visible, crest, shadow, hot, blue, detail: edges / Math.max(1, crest) }
}

export function disruption(engine, canvas, ctx) {
  const { width, height } = canvas
  const times = [18, 20, 22, 24, 26.5, 35, 37, 39, 47, 56, 58, 65]
  const shots = []
  for (const { tick, frame, ship, event } of visit(canvas, 'Chase')) {
    const time = tick / 60
    if (time !== times[shots.length]) continue
    function pixels(visitor) {
      engine.draw(frame, ship, 0.6, 1, visitor)
      ctx.drawImage(canvas, 0, 0)
      return ctx.getImageData(0, 0, width, height).data
    }
    const gas = event.slice()
    gas[21] = 0
    const result = contrast(pixels(), pixels(gas), pixels(event))
    shots.push({ time, ...result })
    if (shots.length === times.length) break
  }
  return shots
}
