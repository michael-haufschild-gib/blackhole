// Separate the surface, debris and underlying disk at identical clock
// values. Count high contrast *columns*, so a tiny isolated glint or
// two bright knots without a stream cannot stand in for a long tail.
export function streams(canvas, ctx, exterior) {
  const { width: w, height: h } = canvas
  const start = Math.floor(h / 2 - w * 0.08)
  const rows = Math.floor(h / 2 - w * 0.01) - start
  function read(age, show) {
    exterior('star', age, show)
    ctx.drawImage(canvas, 0, 0)
    return ctx.getImageData(0, start, w, rows).data
  }
  function luma(data, i) {
    return 0.28 * data[i] + 0.62 * data[i+1] + 0.1 * data[i+2]
  }
  const epochs = [[24, 44], [29, 24], [32, 40], [43, 54], [46, 104], [48.6, 152]]
  return epochs.map(([age, width]) => {
    const disk = read(age, false)
    const stripped = read(age, 'gas')
    const full = read(age, true)
    const visible = new Set()
    let gas = 0, body = 0
    for (let i = 0; i < disk.length; i += 4) {
      const light = luma(stripped, i)
      if (light - luma(disk, i) > 42) {
        visible.add((i / 4) % w)
        gas++
      }
      if (luma(full, i) - light > 42) body++
    }
    return { age, gas, body, span: visible.size, width }
  })
}
