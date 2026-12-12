// Injected before boot. Record frames that actually reach the swap chain.
// Shader warm-up, intermediate draws and display callbacks are not frames.
export function watchFrames() {
  let trace = []
  window.startTrace = () => (trace = [])
  let cameraState
  let pending = 0
  function camera(data) {
    if (!(data instanceof Float32Array) || data.length < 40) return
    const canvas = document.getElementById('space')
    if (data[15] !== canvas.height || data[7] !== Math.fround(canvas.width / canvas.height)) return
    cameraState = {
      position: [data[0], data[1], data[2]], height: data[15], spin: data[38], tracing: data[39],
    }
  }
  function frame(completed) {
    const start = performance.now()
    const entry = { start, pending: ++pending, ...cameraState }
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
  const { bindFramebuffer, drawArrays, bufferSubData } = proto
  let target = null
  proto.bufferSubData = function (...args) {
    camera(args[2])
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
}

export async function sample(duration) {
  const canvas = document.querySelector('#space')
  const times = []
  const sizes = []
  const start = await new Promise(requestAnimationFrame)
  const trace = window.startTrace()
  let last = start
  while (last - start < duration) {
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
  const angles = trace.map(({ position: [x, , z] }) => Math.atan2(x, z))
  const turn = angles.slice(1).reduce((sum, a, i) =>
    sum + Math.atan2(Math.sin(a - angles[i]), Math.cos(a - angles[i])), 0)
  return {
    submits: trace.length, fps: rate(trace.length), turn: +turn.toFixed(4),
    gap95: q(gaps, 0.95), gap99: q(gaps, 0.99),
    queue95: q(trace.map(t => t.pending), 0.95),
    tracing: trace.filter(t => t.tracing > 0).length,
    latency95: q(trace.map(t => t.latency), 0.95),
    over20: gaps.filter(t => t > 20).length,
    over50: gaps.filter(t => t > 50.5).length,
    callbacks: times.length, rafHz: rate(times.length),
    median: q(times, 0.5), p95: q(times, 0.95), p99: q(times, 0.99), worst: q(times, 1),
    sizes,
  }
}
