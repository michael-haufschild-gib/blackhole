// Injected before boot. Record frames that actually reach the swap chain.
// Shader warm-up, intermediate draws and display callbacks are not frames.
export function watchFrames() {
  let trace = []
  window.startTrace = () => (trace = [])
  let cameraState
  let pending = 0
  // Signed exterior phase becomes -0 on the first inward frame.
  function exterior(data) {
    return data[3] < 0 || Object.is(data[3], -0) ? 0 : -1
  }
  function camera(data) {
    if (!(data instanceof Float32Array) || data.length < 40) return
    const canvas = document.getElementById('space')
    if (data[15] !== canvas.height || data[7] !== Math.fround(canvas.width / canvas.height)) return
    const inside = data[32] < 0
    cameraState = {
      elapsed: inside ? data[3] : exterior(data),
      orbit: Math.atan2(data[0], data[2]),
      yaw: Math.atan2(-data[12], -data[14]),
      // The same slots carry chamber motion after the handoff.
      height: data[15], spin: inside ? 0 : data[38], tracing: inside ? 0 : data[39],
    }
  }
  function frame(completed) {
    const start = performance.now()
    const entry = { start, pending: ++pending, ...cameraState }
    cameraState = undefined
    trace.push(entry)
    entry.fence = completed.then(() => {
      entry.latency = performance.now() - start
      pending--
    })
  }

  if (window.GPUQueue) {
    const proto = GPUQueue.prototype
    const { submit, writeBuffer } = proto
    proto.writeBuffer = function (...args) {
      camera(args[2])
      return writeBuffer.apply(this, args)
    }
    proto.submit = function (commands) {
      submit.call(this, commands)
      if (cameraState) frame(this.onSubmittedWorkDone())
    }
  }
  if (!window.WebGL2RenderingContext) return
  // WebGL has no submission callback. Poll a nonblocking fence after
  // the final draw only. This latency includes the polling interval.
  function complete(gl) {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    return new Promise((resolve, reject) => {
      function poll() {
        const state = gl.clientWaitSync(sync, 0, 0)
        if (state === gl.TIMEOUT_EXPIRED) return setTimeout(poll, 2)
        gl.deleteSync(sync)
        if (state === gl.WAIT_FAILED) reject(Error('WebGL frame fence failed'))
        else resolve()
      }
      setTimeout(poll, 2)
    })
  }
  const proto = WebGL2RenderingContext.prototype
  const { bindFramebuffer, drawArrays, clearBufferfv, bufferSubData } = proto
  let target = null
  proto.bufferSubData = function (...args) {
    // The singer palette also starts with camera data, but reuses
    // the chapter slot for its target format on COPY_WRITE_BUFFER.
    if (args[0] === this.UNIFORM_BUFFER) camera(args[2])
    bufferSubData.apply(this, args)
  }
  proto.bindFramebuffer = function (kind, framebuffer) {
    if (kind !== this.READ_FRAMEBUFFER) target = framebuffer
    bindFramebuffer.call(this, kind, framebuffer)
  }
  proto.drawArrays = function (...args) {
    drawArrays.apply(this, args)
    if (!target && cameraState) frame(complete(this))
  }
  // In full shadow the clear itself is the frame.
  proto.clearBufferfv = function (...args) {
    clearBufferfv.apply(this, args)
    if (!target && cameraState && args[0] === this.COLOR) frame(complete(this))
  }
}

export async function sample({ limit, journey }) {
  const canvas = document.querySelector('#space')
  const times = []
  const sizes = []
  const start = await new Promise(requestAnimationFrame)
  const trace = window.startTrace()
  let last = start
  while (last - start < limit) {
    if (journey && trace.at(-1)?.elapsed >= journey.end) break
    const now = await new Promise(requestAnimationFrame)
    times.push(now - last)
    const size = canvas.width + '×' + canvas.height
    if (sizes.at(-1)?.size !== size) sizes.push({ size, at: Math.round(now - start) })
    last = now
  }
  window.startTrace()
  await Promise.all(trace.map(t => t.fence))
  const rate = (n) => +(n * 1000 / (last - start)).toFixed(2)
  const q = (values, p) => {
    if (!values.length) return null
    const sorted = values.toSorted((a, b) => a - b)
    return +sorted[Math.ceil(values.length * p) - 1].toFixed(2)
  }
  const gaps = trace.slice(1).map((t, i) => t.start - trace[i].start)
  // Attribute the interval spanning a transition to the new shot.
  function chapters({ firstLight, arrival }) {
    const split = time => trace.findIndex(t => t.elapsed >= time)
    const bounds = [0, split(0), split(firstLight), split(arrival), trace.length]
    return ['outside', 'crossing', 'inside', 'song'].map((name, i) => {
      const begin = bounds[i], end = bounds[i+1]
      if (begin < 0 || end <= begin + 1) throw Error('Missing Tour frames in ' + name)
      const section = gaps.slice(Math.max(0, begin - 1), end - 1)
      const span = section.reduce((total, gap) => total + gap, 0)
      return {
        name, at: +((trace[begin].start - trace[0].start) / 1000).toFixed(2),
        fps: +(section.length * 1000 / span).toFixed(2), gap99: q(section, 0.99), worst: q(section, 1),
        over25: section.filter(gap => gap > 25).length,
      }
    })
  }
  // A held turn can cross ±π several times in one leg.
  function sweep(axis) {
    let angle = 0
    for (let i = 1; i < trace.length; i++) {
      const step = trace[i][axis] - trace[i - 1][axis]
      angle += Math.atan2(Math.sin(step), Math.cos(step))
    }
    return +angle.toFixed(4)
  }
  return {
    submits: trace.length, fps: rate(trace.length), orbit: sweep('orbit'), yaw: sweep('yaw'),
    gap95: q(gaps, 0.95), gap99: q(gaps, 0.99),
    queue95: q(trace.map(t => t.pending), 0.95),
    tracing: trace.filter(t => t.tracing > 0).length,
    latency95: q(trace.map(t => t.latency), 0.95),
    over20: gaps.filter(t => t > 20).length,
    over50: gaps.filter(t => t > 50.5).length,
    callbacks: times.length, rafHz: rate(times.length),
    median: q(times, 0.5), p95: q(times, 0.95), p99: q(times, 0.99), worst: q(times, 1),
    sizes,
    chapters: journey && chapters(journey),
    elapsed: trace.at(-1)?.elapsed,
  }
}
