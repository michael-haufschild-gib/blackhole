// The last two far-side crossings magnify rapid motion around the
// photon ring. Compare each frame with the very same disk exposure,
// excluding changes in the fluid and in the sky from the measurement.
export function caustic(canvas, ctx, exterior, start) {
  const { width, height } = canvas
  const span = Math.round(0.27 * width)
  function read(time, show) {
    exterior('star', time, show)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData((width - span) / 2, height / 2 - span / 2, span, span / 2).data
  }
  const last = new Int16Array(Math.floor(span / 2) * span)
  let pulses = 0, peak = 0
  for (let i = 0; i <= 18; i++) {
    const time = start + i / 60
    const base = read(time, false)
    const pixels = read(time, true)
    for (let j = 0; j < last.length; j++) {
      const g = 4 * j + 1
      const difference = pixels[g] - base[g]
      const change = i ? Math.abs(difference - last[j]) : 0
      if (change > 40) pulses++
      peak = Math.max(peak, change)
      last[j] = difference
    }
  }
  return { peak, pulses }
}
