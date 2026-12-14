import assert from 'node:assert/strict'

async function selected(page, mode, camera = 'Chase') {
  await page.locator(`.modes [data-mode="${mode}"][aria-pressed=true]`).waitFor()
  assert.equal(await page.locator('.modes [aria-pressed=true]').count(), 1)
  assert.equal(await page.locator('#camera').getAttribute('aria-label'), camera)
  assert.deepEqual(await page.locator('#cameras [aria-pressed=true]').allTextContents(), [camera])
}

// Use actual touch input. Desktop mouse emulation alone misses pointer capture
// conflicts and the controls enabled only on (any-pointer: coarse).
async function exerciseTouch(page, session) {
  const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  const center = async (id, selector) => {
    const { x, y, width, height } = await page.locator(selector).boundingBox()
    return { id, x: x + width / 2, y: y + height / 2 }
  }
  await page.locator('button[data-mode=start]').tap()
  await selected(page, 'start')
  assert.ok(await page.locator('#stick').isHidden())
  await touch('touchStart', { id: 1, x: 140, y: 350 }, { id: 2, x: 250, y: 350 })
  await touch('touchMove', { id: 1, x: 90, y: 350 }, { id: 2, x: 300, y: 350 })
  await touch('touchEnd')
  await page.waitForFunction(() => Number(document.querySelector('#radius').textContent) < 40)
  assert.equal(await page.evaluate(() => visualViewport.scale), 1)

  await page.locator('button[data-mode=tour]').tap()
  await selected(page, 'tour')
  assert.ok(await page.locator('#stick').isHidden())
  await page.locator('#hide').tap()
  await touch('touchStart', { id: 3, x: 160, y: 310 })
  await touch('touchMove', { id: 3, x: 162, y: 311 })
  await touch('touchEnd')
  assert.equal(await page.locator('#hud').evaluate(node => node.inert), false)
  await selected(page, 'tour')
  await touch('touchStart', { id: 3, x: 160, y: 310 })
  await touch('touchMove', { id: 3, x: 230, y: 350 })
  await touch('touchEnd')
  await selected(page, 'free')
  await page.locator('#stick').waitFor()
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
  assert.equal(await page.locator('#hud').evaluate((node) => node.inert), true)
  assert.ok(await page.locator('#stick').isHidden())
  await page.touchscreen.tap(190, 340)
  assert.equal(await page.locator('#hud').evaluate((node) => node.inert), false)
  assert.ok(await page.locator('#stick').isVisible())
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

async function checkLaunch(page) {
  assert.equal(await page.locator('#guide .key-tip:visible').count(), 0, 'no keyboard shortcuts on touch')
  assert.doesNotMatch(await page.locator('#guide').innerText(), /guided tour|WASD|steer/i)
  for (const [width, height] of [[280, 653], [320, 240], [320, 568], [568, 320], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height })
    assert.match(await page.locator('#touch-tip:visible').innerText(), /drag to take over/i)
    assert.ok(await page.locator('#desktop-tip').isHidden())
    const fits = await page.locator('#launch, .briefing, #guide, #start, #start-sound').evaluateAll(items => {
      return items.every(element => element.scrollWidth <= element.clientWidth
        && element.scrollHeight <= element.clientHeight && element.clientHeight >= (element.matches('button') ? 44 : 1))
    })
    assert.ok(fits, `Start screen at ${width} × ${height}`)
  }
}

async function modeChanges(page) {
  await page.locator('#pause').tap()
  assert.ok(await page.locator('#stick').isHidden())
  await page.locator('button[data-mode=tour]').tap()
  await selected(page, 'tour')
  await page.locator('#help').tap()
  assert.match(await page.locator('#touch-controls').innerText(), /drag or pinch/i)
  await page.keyboard.press('Escape')
  await page.locator('#camera').tap()
  await page.locator('button[data-camera=Wide]').tap()
  await selected(page, 'tour', 'Wide')
  await page.locator('#pause').tap()
  assert.ok(await page.locator('#stick').isHidden())
  await page.locator('button[data-mode=free]').tap()
  await selected(page, 'free', 'Wide')
  assert.ok(await page.locator('#stick').isVisible())
  await page.locator('#pause').tap()
}

async function hiddenLaunch(page) {
  await page.setViewportSize({ width: 280, height: 653 })
  await page.goto('/?view=free&hud=0')
  await page.locator('#start').waitFor()
  const guide = await page.locator('#guide').innerText()
  assert.match(guide, /tap to show controls/i)
  assert.doesNotMatch(guide, /stick|WASD/i, 'the hidden stick is unavailable')
  assert.ok(await page.locator('#guide').evaluate(el => el.scrollWidth <= el.clientWidth), 'clipped touch guidance')
  await page.locator('#start-sound').tap()
  await page.locator('#start').tap()
  assert.ok(await page.locator('#stick').isHidden())
  await page.touchscreen.tap(180, 300)
  await page.locator('#stick').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
}

export async function testHandheld(browser, baseURL) {
  const page = await browser.newPage({
    baseURL, isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 },
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await hiddenLaunch(page)
    await page.goto('/?view=free')
    await page.locator('#start').waitFor()
    const touchGuide = await page.locator('#guide').innerText()
    assert.match(touchGuide, /stick/i, 'touch pilots need the flight stick')
    assert.doesNotMatch(touchGuide, /WASD|zoom/i)
    await page.goto('/')
    await page.locator('html[data-renderer]').waitFor()
    await page.locator('#boot').waitFor({ state: 'detached' })
    await page.evaluate(() => document.fonts.ready)
    await checkLaunch(page)
    await page.locator('#start').tap()
    await page.getByRole('button', { name: 'Mute sound' }).waitFor()
    await selected(page, 'tour')
    const speed = page.locator('#playback-speed')
    for (const rate of [2, 4, 1]) {
      await speed.tap()
      assert.equal(await speed.innerText(), rate + '×')
      await selected(page, 'tour')
    }
    await exerciseTouch(page, await page.context().newCDPSession(page))
    for (const [width, height, inset] of [
      [320, 568], [360, 640], [390, 844], [412, 834], [568, 320, 44], [667, 375], [844, 390, 59],
    ]) await checkInsets(page, width, height, inset)

    await modeChanges(page)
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
