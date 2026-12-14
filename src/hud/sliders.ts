import { MAX_RATE } from '../flight/descent.ts'

const sliders = [
  ['Time scale', 0.1, MAX_RATE, 0.1],
  ['Exposure', 0.25, 2.5, 0.05],
  ['Bloom', 0, 3, 0.05],
  ['Disk light', 0, 3, 0.05],
  ['Stars', 0, 3, 0.05],
  ['Doppler color', 0, 1, 0.05],
  ['Black hole spin', 0, 0.999, 0.001],
] as const

function sliderValue(label: string, n: number) {
  if (label === 'Time scale') return n.toFixed(1) + '×'
  if (label === 'Black hole spin') return n.toFixed(3)
  return Math.round(n * 100) + '%'
}

function nextRate(current: number) {
  if (current < 1 || current === MAX_RATE) return 1
  return current < 2 ? 2 : MAX_RATE
}

function showRate(button: HTMLButtonElement, rate: number) {
  const text = rate + '×'
  const label = 'Animation speed ' + text + ', switch to ' + nextRate(rate) + '×'
  button.querySelector('span')!.textContent = text
  button.classList.toggle('adjusted', rate !== 1)
  button.setAttribute('aria-label', label)
  button.title = label + ' · Sound stays at 1×'
}

// The shortcuts and the fine control share one value, including on reset.
export function bindSliders(root: HTMLElement, speed: HTMLButtonElement, look: number[], setRate: (n: number) => void) {
  const reset = sliders.map(([label, min, max, step], index) => {
    const row = document.createElement('label')
    const slider = document.createElement('input')
    const value = document.createElement('span')
    const clock = label === 'Time scale'
    const initial = clock ? 1 : look[index - 1]
    Object.assign(slider, { type: 'range', min, max, step, value: initial })
    slider.setAttribute('aria-label', label)
    value.setAttribute('aria-hidden', 'true')
    function change() {
      const n = slider.valueAsNumber
      if (clock) {
        setRate(n)
        showRate(speed, n)
      } else look[index - 1] = n
      slider.style.setProperty('--position', ((n - min) / (max - min)) * 100 + '%')
      value.textContent = sliderValue(label, n)
      slider.setAttribute('aria-valuetext', value.textContent)
    }
    function set(n: number) {
      slider.valueAsNumber = n
      change()
    }
    if (clock) speed.onclick = () => set(nextRate(slider.valueAsNumber))
    slider.oninput = change
    change()
    row.append(label, slider, value)
    root.append(row)
    return () => set(initial)
  })
  return () => reset.forEach(restore => restore())
}
