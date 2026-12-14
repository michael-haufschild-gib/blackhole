import { Descent } from '../../src/flight/descent.ts'
import { entrance, refrain } from '../../src/music/voice.ts'

// Seek to both sides of the exact refrain boundary. The previous
// footfall still crosses the floor when the next bar begins.
export function water(canvas, engine, ctx) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  const start = Math.floor(height * 0.68)
  function read(time) {
    d.elapsed = entrance + time
    const { frame } = d.frame(width / height, height, [0.35, 1.7])
    engine.descend(frame)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, start, width, height - start).data
  }
  const before = read(refrain - 0.00001)
  const after = read(refrain)
  let changed = 0, sum = 0
  for (let i = 0; i < before.length; i += 4) {
    const delta = Math.abs(before[i + 1] - after[i + 1])
    if (delta > 7) changed++
    sum += delta
  }
  return { changed, error: sum / (width * height) }
}

// One second before the downbeat the eye is still level. The
// reflected face lands much farther from the feet than a body
// radius. Look only at the lake, with and without the performer.
export function reflection(canvas, engine, ctx) {
  const { width, height } = canvas
  const d = new Descent([0, 0.26, 0.966])
  d.elapsed = entrance - 1
  const { frame } = d.frame(width / height, height, [0.35, 1.7])
  const scale = 0.5 * height / (frame[11] * -frame[22])
  const x = Math.round(width / 2 - 0.57 * scale)
  const y = Math.round(height / 2 + (0.62 - frame[21]) * scale)
  const w = Math.round(1.14 * scale), h = Math.round(1.56 * scale)

  function read() {
    engine.descend(frame)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(x, y, w, h).data
  }

  const lit = read()
  frame[19] = 0
  const dark = read()
  let body = 0, face = 0
  const cut = w * Math.round(h * 0.42)
  for (let i = 0; i < w * h; i++) {
    const delta = lit[i * 4 + 1] - dark[i * 4 + 1]
    if (i < cut) body += delta
    else face += delta
  }
  return { body: body / cut, face: face / (w * h - cut) }
}
