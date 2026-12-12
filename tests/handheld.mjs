import assert from 'node:assert/strict'

// Use actual touch input. Desktop mouse emulation alone misses pointer capture
// conflicts and the controls enabled only on (any-pointer: coarse).
async function exerciseTouch(page, session) {
  const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  const center = async (id, selector) => {
    const { x, y, width, height } = await page.locator(selector).boundingBox()
    return { id, x: x + width / 2, y: y + height / 2 }
  }
  await touch('touchStart', { id: 1, x: 140, y: 350 }, { id: 2, x: 250, y: 350 })
  await touch('touchMove', { id: 1, x: 90, y: 350 }, { id: 2, x: 300, y: 350 })
  await touch('touchEnd')
  await page.waitForFunction(() => Number(document.querySelector('#radius').textContent) < 17)
  assert.equal(await page.evaluate(() => visualViewport.scale), 1)

  await page.locator('button[data-mode=surf]').tap()
  const stick = await center(1, '#stick')
  const boost = await center(2, '#boost')
  const ascend = await center(3, '#ascend')
  await touch('touchStart', stick, boost, ascend)
  await touch('touchMove', { ...stick, y: stick.y - 25 }, boost, ascend)
  const deflection = () => page.locator('#stick i').evaluate((node) => node.style.transform)
  assert.ok(await deflection())
  assert.equal(await page.locator('#flight-pad button.active').count(), 2)
  await touch('touchCancel')
  assert.equal(await deflection(), '')
  assert.equal(await page.locator('#flight-pad button.active').count(), 0)
  await page.locator('#hide').tap()
  await page.touchscreen.tap(190, 340)
  assert.equal(await page.locator('#hud').evaluate((node) => node.inert), false)
}

async function checkInsets(page, width, height, side = 0) {
  await page.setViewportSize({ width, height })
  const problems = await page.evaluate((side) => {
    const root = document.documentElement
    if (side) root.style.setProperty('--side', side + 'px')
    else root.style.removeProperty('--side')
    const failures = []
    const elements = document.querySelectorAll('.top h1, .telemetry, #stick, #hud button')
    const boxes = Array.from(elements, (el) => ({
      ...el.getBoundingClientRect().toJSON(),
      name: el.id || el.className || el.textContent,
      pad: Boolean(el.closest('#flight-pad')),
    })).filter((box) => box.width)
    function overlaps(a, b) {
      return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    }
    boxes.forEach((box, index) => {
      if (box.left < 0 || box.right > innerWidth || box.bottom > innerHeight || box.top < 0) {
        failures.push(box.name + ' clipped')
      }
      if (box.pad && (box.left < side || box.right > innerWidth - side)) {
        failures.push(box.name + ' in unsafe area')
      }
      const other = boxes.slice(index + 1).find((other) => overlaps(box, other))
      if (other) failures.push(box.name + ' overlaps ' + other.name)
    })
    return failures
  }, side)
  assert.deepEqual(problems, [], `HUD at ${width} × ${height}`)
}

export async function testHandheld(browser, baseURL) {
  const page = await browser.newPage({
    baseURL, isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 },
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.goto('/')
    await page.locator('html[data-renderer]').waitFor()
    await page.locator('#boot').waitFor({ state: 'detached' })
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.locator('#camera').getAttribute('aria-label'), 'Grand tour')
    await exerciseTouch(page, await page.context().newCDPSession(page))
    assert.equal(await page.locator('#camera').getAttribute('aria-label'), 'Chase cam')
    for (const [width, height, inset] of [
      [320, 568], [360, 640], [390, 844], [568, 320, 44], [667, 375], [844, 390, 59],
    ]) await checkInsets(page, width, height, inset)

    await page.locator('#pause').tap()
    await page.locator('#camera').tap()
    await page.locator('#tour').tap()
    assert.equal(await page.locator('#camera').getAttribute('aria-label'), 'Grand tour')
    assert.equal(await page.locator('#cameras [aria-pressed=true]').count(), 1)
    await page.locator('#camera').tap()
    await page.locator('button[data-camera=Wide]').tap()
    assert.equal(await page.locator('#camera').getAttribute('aria-label'), 'Wide cam')
    await page.locator('#settings-button').tap()
    const wraps = await page.locator('#sliders label').evaluateAll(labels => labels.filter(label => {
      const range = new Range()
      range.selectNodeContents(label.firstChild)
      return range.getClientRects().length > 1
    }).map(label => label.firstChild.textContent))
    assert.deepEqual(wraps, [], 'Wrapped setting labels')
    await page.locator('#reset-settings').scrollIntoViewIfNeeded()
    await page.locator('#settings header button').tap()
    await page.locator('#help').tap()
    assert.ok(await page.locator('.touch-tip').isVisible())
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#controls').isVisible(), false)
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
