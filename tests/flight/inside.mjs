import { Vault, vaultPrefix } from '../../src/render/vault.ts'
import { entrance } from '../../src/music/voice.ts'
import { Descent } from '../../src/flight/descent.ts'
import { remnant } from './remnant.mjs'

// A ray exactly across the path separates front and rear hemispheres.
// Move one column through that plane by just 1/128 of a pixel.
function across(canvas, engine, ctx, time) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  d.elapsed = time
  const { frame } = d.frame(width / height, height, [0.35, 1.7])
  frame.set([0, 0, 1], 4)
  frame.set([0, 1, 0], 8)
  frame.set([1, 0, 0], 12)
  function read(direction) {
    frame[14] = frame[11] / height * (1 + direction / 128)
    engine.descend(frame)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(width / 2 - 1, 0, 1, height).data
  }
  const a = read(-1)
  const b = read(1)
  let energy = 0
  for (let i = 1; i < a.length; i += 4) energy += Math.abs(a[i] - b[i])
  return energy / height
}

// Straddle the rear view's longitude wrap. Aim just under the
// receding disk so its gas crosses the central two pixel columns.
function farSide(canvas, engine, ctx) {
  const { width, height } = canvas
  const d = new Descent([0.12, -0.98, 0.15])
  d.elapsed = 40
  const { frame } = d.frame(width / height, height, [0.35, 1.7])
  const t = -frame[32]
  const angle = 0.21 + 0.12 * t
  const x = Math.cos(angle), y = -Math.sin(angle)
  const radius = 0.016 + 0.553 * 2**(-0.207 * (t - 1.3))
  const c = Math.cos(-0.91 * radius), s = Math.sin(-0.91 * radius)
  frame.set([x, y, 0], 4)
  frame.set([y*c, -x*c, s], 8)
  frame.set([-y*s, x*s, c], 12)
  frame[11] = radius * 0.145
  engine.descend(frame)
  ctx.drawImage(canvas, 0, 0)
  const data = ctx.getImageData(width / 2 - 1, 0, 2, height).data
  let step = 0, light = 0
  for (let i = 0; i < data.length; i += 8) {
    light = Math.max(light, data[i])
    step = Math.max(step, Math.abs(data[i] - data[i+4]))
  }
  if (light < 80 || step > 8) throw Error('Broken disk in the rear window ' + JSON.stringify({ light, step }))
}

// Looking exactly across the direction of fall should reveal the
// same architecture passing beside the eye, including at a low frame
// cadence. Look at a small central patch on both sides of the path.
function passing(canvas, engine, ctx, direction) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  const size = 2 * Math.floor(height * 0.046)
  function read(t) {
    d.elapsed = t
    const { frame } = d.frame(width / height, height, [0.35, 1.7])
    frame.set([0, 0, direction], 4)
    frame.set([0, 1, 0], 8)
    frame.set([direction, 0, 0], 12)
    engine.descend(frame)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData((width-size)/2, (height-size)/2, size, size).data
  }
  let motion = 0, light = 0
  const times = [75.91, 77.95, 83.31, 88.38]
  for (const t of times) {
    const a = read(t)
    const b = read(t + 0.135)
    for (let i = 0; i < a.length; i += 4) {
      light += Math.max(a[i], a[i+1], a[i+2])
      motion += Math.abs(a[i+1] - b[i+1])
    }
  }
  const count = times.length * size * size
  return { motion: motion/count, light: light/count }
}

// The petals must grow past the observer instead of fading over
// the singer. Measure light away from the line of sight, then behind.
function unfolding(canvas, engine, ctx, offset, rear) {
  const { width, height } = canvas
  const fall = new Descent([0, 0.26, 0.966])
  if (rear) fall.turn()
  fall.update(entrance + offset, { yaw: 0, pitch: 0 })
  const { frame } = fall.frame(width / height, height, [0.35, 1.7])
  engine.descend(frame)
  ctx.drawImage(canvas, 0, 0)
  return outerLight(ctx.getImageData(0, 0, width, height).data, width, height)
}

function outerLight(p, width, height) {
  let light = 0
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      if (Math.abs(x / width - 0.5) < 0.24 && Math.abs(y / height - 0.5) < 0.24) continue
      const i = (y * width + x) * 4
      if (Math.max(p[i], p[i+1], p[i+2]) > 131) light++
    }
  }
  return 4 * light / (width * height)
}

// Count sharp direction reversals within a single exposure. Motion
// alone, even a bright foreground edge sweeping past, cannot trip it.
function exposure(canvas, engine, ctx, time, yaw = 0) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  if (yaw) {
    d.drag(yaw, 0)
    d.update(2, { yaw: 0, pitch: 0 })
  }
  const [a, b, c] = [-1, 0, 1].map(offset => {
    d.elapsed = time + offset / 60
    engine.descend(d.frame(width / height, height, [0.35, 1.7]).frame)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, width, height).data
  })
  let count = 0, motion = 0
  for (let i = 1; i < b.length; i += 4) {
    motion += Math.abs(a[i] - c[i])
    const rise = b[i] - a[i], fall = b[i] - c[i]
    if (rise * fall > 0 && Math.min(Math.abs(rise), Math.abs(fall)) > 36) count++
  }
  const ratio = count / (width * height)
  if (ratio > 0.0011) throw Error('Light flicker at ' + time + 's, yaw ' + yaw + ', pixel fraction ' + ratio)
  return motion / (width * height)
}

// Both streams should wrap around the path before the first wave.
// Follow warm and cool material at the same angle on either side of
// the lamp, including in portrait where the field of view is wider.
function winding(canvas, engine, ctx, time) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  d.elapsed = time
  const { frame } = d.frame(width / height, height, [0.35, 1.7])
  engine.descend(frame)
  ctx.drawImage(canvas, 0, 0)
  const scale = height / frame[11]
  const size = 2 * Math.floor(0.063 * scale)
  return [-1, 1].map(side => {
    const x = Math.round((width - size) / 2 + side * 0.234 * scale)
    const { data } = ctx.getImageData(x, (height - size) / 2, size, size)
    let hue = 0
    for (let i = 0; i < data.length; i += 4) hue += data[i] - data[i + 2]
    return hue / (size * size)
  })
}

function checkWinding(canvas, engine, ctx) {
  const [warm, cold] = winding(canvas, engine, ctx, 19)
  const [left, right] = winding(canvas, engine, ctx, 35)
  if (warm < 26 || cold > -26 || left > -17 || right < 12) {
    throw Error('Lost the two currents ' + JSON.stringify({ warm, cold, left, right }))
  }
  return { warm, cold, left, right }
}

// Track the blue light as the solar gate emerges. Look along the
// passage axis at a fixed angle so the field includes both the lamp
// and the place where a detached second sun would show up.
function beacon(canvas, engine, ctx, time) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  d.elapsed = time
  const { frame } = d.frame(width / height, height, [0.35, 1.7])
  frame[11] = 0.305 * Math.max(1, height / width)
  engine.descend(frame)
  ctx.drawImage(canvas, 0, 0)
  const scale = height / (2 * frame[11])
  const r = Math.ceil(0.09 * scale)
  const { data } = ctx.getImageData(width/2 - r, height/2 - r, 2*r, 2*r)
  let core = 0, other = 0
  for (let i = 0; i < data.length; i += 4) {
    const x = (i/4) % (2*r) + 0.5 - r
    const y = Math.floor(i/(8*r)) + 0.5 - r
    const radius = Math.hypot(x, y) / scale
    if (radius < 0.014) core = Math.max(core, data[i+1])
    if (radius > 0.032 && radius < 0.083) other = Math.max(other, data[i+1])
  }
  if (time >= 96 && other > core - 26) throw Error('Split beacon at ' + time + 's ' + JSON.stringify({ core, other }))
  return core
}

function checkBeacon(canvas, engine, ctx) {
  // Keep the same sightline on the light through both moving
  // corridors. An oscillating sky or camera takes it off the axis.
  for (const at of [18, 29, 46, 56, 64, 79, 90]) {
    const value = beacon(canvas, engine, ctx, at)
    if (value < 130) throw Error('Lost sight of the beacon at ' + at + 's')
  }
  const light = [96, 98, 99, 100].map(t => beacon(canvas, engine, ctx, t))
  if (light[0] < 175 || light.at(-1) < light[0] + 12) throw Error('Lost the sun ' + JSON.stringify(light))
  return light
}

// The foot of the solar gate sits above the water as we climb.
// Track it below the horizon, where reflection alone would leave
// a gap. Sample a horizontal chord to reject glints on the water.
function lowerRim(canvas, engine, ctx, time, y) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  d.elapsed = time
  const { frame } = d.frame(width / height, height, [0.35, 1.7])
  frame.set([1, 0, 0], 4)
  frame.set([0, 1, 0], 8)
  frame.set([0, 0, -1], 12)
  frame[11] = 0.52
  engine.descend(frame)
  ctx.drawImage(canvas, 0, 0)
  const x = width/2 + 0.022 * height
  const rows = Math.ceil(0.036 * height), cols = Math.ceil(0.064 * height)
  const { data } = ctx.getImageData(x-cols/2, y*height-rows/2, cols, rows)
  let peak = 0
  for (let j = 0; j < rows; j++) {
    let row = 0
    for (let i = 0; i < cols; i++) row += data[(j * cols + i) * 4 + 1]
    peak = Math.max(peak, row/cols)
  }
  if (peak < 110) throw Error('Missing lower solar rim at ' + time + 's, green ' + peak)
  return peak
}

function checkRim(canvas, engine, ctx) {
  return [0.61, 0.677, 0.778].map((y, i) => lowerRim(canvas, engine, ctx, 149 + 2*i, y))
}

// Find the crossing from the actual camera instead of relying on a
// fixed timestamp. The last rotation is about Y and preserves height.
function galaxyEntry(fall, width, height) {
  const vault = new Vault()
  function altitude(t) {
    fall.elapsed = t
    const { frame } = fall.frame(width / height, height, [0.35, 1.7])
    const data = vault.uniforms(frame)
    const [x, y, z, , c, s, a, b] = data.subarray(vaultPrefix, vaultPrefix + 8)
    return (x*s + y*c)*a - z*b
  }
  let start = 200, end = 215
  if (!(altitude(start) < -1.21 && altitude(end) > -1.21)) throw Error('Missed the approach to the galaxy')
  while (end - start > 1e-5) {
    const middle = (start + end) / 2
    if (altitude(middle) < -1.21) start = middle
    else end = middle
  }
  return (start + end) / 2
}

// When the lens first reaches the lower boundary of the galaxy,
// every downward ray acquires a short segment of gas at once.
// Over 0.8 ms the sky behind that segment must barely change.
function diskEntry(canvas, engine, ctx) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  function read(time) {
    d.elapsed = time
    engine.descend(d.frame(width / height, height, [0.35, 1.7]).frame)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, 0, width, height).data
  }
  const crossing = galaxyEntry(d, width, height)
  const a = read(crossing - 0.0004)
  const b = read(crossing + 0.0004)
  let sum = 0
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i])
  const change = sum / (width * height)
  if (change > 0.45) throw Error('Galaxy changed the distant sky at entry ' + change)
  return change
}

function checkMotion(canvas, engine, ctx) {
  // Duration and travel are independent. Keep visible movement over
  // 1/30 s in every chapter, even when the score holds a long chord.
  // Average the green-channel changes across several different shots.
  const chapters = [
    [2.9, 18.1, 22.4, 30.9, 38.5],
    [3.3, 47.2, 51.6406, 53.694, 57.24, 57.5833, 60.4],
    [5.3, 68.317, 73.661, 84.027, 84.9167, 87.095, 89.95, 94.7667, 103.232],
    [2.8, 114.11, 121.2667, 131.92, 134.0667, 135.0667, 138.269, 140.6667, 151],
    [1.6, 166.19, 175.21, 186.64, 194.52],
    [2.3, 204.234, 214.6333, 222.367, 234.33],
    [3.7, 242.4, 252.566, 261.27, 266.12],
    [2.4, 271.67, 271.75, 272.2, 274.87, 275.15],
  ]
  return chapters.map(([minimum, ...times]) => {
    const total = times.reduce((sum, t) => sum + exposure(canvas, engine, ctx, t), 0)
    const mean = total / times.length
    if (mean < minimum) throw Error('Slow passage near ' + times[0] + 's, motion ' + mean)
    return mean
  })
}

export function inside(canvas, engine, ctx) {
  // When leaving the far side of the nursery the galaxy fills
  // the field on a glancing trajectory before the twin lights part.
  for (const t of [231.875, 232.25, 232.375, 232.5]) exposure(canvas, engine, ctx, t)
  // Measure each part of the encounter at speed. When the blast
  // crosses the camera it moves fastest in the peripheral views.
  for (const t of [235.83, 245.83, 246.1, 248.6, 250.83, 251.632, 252.9, 253.521, 256.53, 262.455, 265.59]) {
    exposure(canvas, engine, ctx, t)
  }
  exposure(canvas, engine, ctx, 256.53, Math.PI / 2)
  exposure(canvas, engine, ctx, 254.48, Math.PI)
  exposure(canvas, engine, ctx, 257.56, Math.PI)
  const motion = checkMotion(canvas, engine, ctx)
  // Facing a wall or looking back as the last crystal goes by
  // exposes much faster edges than those in the default view.
  for (const side of [-Math.PI / 2, Math.PI / 2]) {
    for (const t of [35.206, 36.128, 80.464, 80.655, 265.827, 266.845, 267.24]) exposure(canvas, engine, ctx, t, side)
  }
  exposure(canvas, engine, ctx, 267.24, Math.PI)
  farSide(canvas, engine, ctx)
  const currents = checkWinding(canvas, engine, ctx)
  const entry = diskEntry(canvas, engine, ctx)
  const collision = remnant(canvas, engine, ctx)
  const lamp = checkBeacon(canvas, engine, ctx)
  const rim = checkRim(canvas, engine, ctx)
  const seams = [
    11.7, 20, 40, 50.72, 70, 77.95, 78.116, 88.38, 91.942, 100.22, 100.948, 101.655,
    105.99, 107.128, 111.736, 123.465, 141.8, 152.55, 167.854, 195.53, 218.16, 232.375, 243.725, 253.33, 259, 262.455, 266, 274,
  ].map(t => across(canvas, engine, ctx, t))
  if (Math.max(...seams) > 0.45) throw Error('Hard seam across the flight path ' + JSON.stringify(seams))
  const sides = [-1, 1].map(direction => passing(canvas, engine, ctx, direction))
  for (const { motion, light } of sides) {
    if (motion < 5 || light < 21) throw Error('Empty side view during passage ' + JSON.stringify(sides))
  }
  const ahead = unfolding(canvas, engine, ctx, -9, false)
  const behind = unfolding(canvas, engine, ctx, -6, true)
  if (ahead < 0.009 || behind < 0.009) throw Error('Missing passage through the crystal ' + JSON.stringify({ ahead, behind }))
  return { currents, lamp, rim, entry, collision, seams, sides, ahead, behind, motion }
}
