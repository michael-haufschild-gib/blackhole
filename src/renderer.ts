import type { Fence } from './render/pacing.ts'
import { makeAtlas } from './geodesics.ts'
import { buildShip } from './ship.ts'

export const VAPOR_SIZE = 128
export const COMPACT_VAPOR_SIZE = 64

export interface Renderer {
  name: string
  canTrace?: boolean
  warmStar?: boolean
  submitted?(): Promise<void>
  fence?: Fence
  resize(width: number, height: number, quality?: string): void
  prepare(effect: 'star' | 'descent', shadow?: Promise<void>): Promise<void>
  descend(frame: Float32Array<ArrayBuffer>): void
  draw(
    frame: Float32Array<ArrayBuffer>,
    ship: Float32Array<ArrayBuffer> | null,
    spin?: number,
    trace?: number,
    tide?: Float32Array<ArrayBuffer>,
  ): void
}

export type Assets = {
  compact: boolean
  sky: ImageBitmap
  plasma: ImageBitmap
  vapor: Uint8Array<ArrayBuffer>
  vaporSize: number
  atlas: Float32Array<ArrayBuffer>
  mesh: ReturnType<typeof buildShip>
}

// WebKit can advertise a coarse pointer with zero reported touch points.
// Use the primary pointer so touch laptops with a mouse keep desktop detail.
export function compactDevice() {
  return matchMedia('(pointer: coarse)').matches
}

async function resource(name: string) {
  const response = await fetch(import.meta.env.BASE_URL + name)
  if (!response.ok) throw new Error(`Cannot load ${name} (HTTP ${response.status})`)
  return response
}

async function image(name: string) {
  const blob = await (await resource(name)).blob()
  return createImageBitmap(blob, { colorSpaceConversion: 'none' })
}

async function volume(name: string, side: number) {
  const bytes = new Uint8Array(await (await resource(name)).arrayBuffer())
  if (bytes.length !== 4 * side ** 3) throw new Error(`Invalid ${name} size`)
  return bytes
}

export async function loadAssets(compact = compactDevice()): Promise<Assets> {
  const prefix = compact ? 'compact/' : ''
  const vaporSize = compact ? COMPACT_VAPOR_SIZE : VAPOR_SIZE
  const maps = Promise.all([
    image(prefix + 'sky.webp'),
    image(compact ? 'compact/strands.webp' : 'plasma.webp'),
    volume(prefix + 'vapor.bin', vaporSize),
  ])
  const atlas = makeAtlas()
  const mesh = buildShip()
  const [sky, plasma, vapor] = await maps
  return { compact, atlas, mesh, sky, plasma, vapor, vaporSize }
}
