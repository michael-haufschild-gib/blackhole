import { clamp, ORBIT_R, smooth } from './geometry.ts'

// Direct the same tracking mount used by the pilot. The clock here is
// flight time, so the camera can keep moving as the disk clock slows.
export function tourPath(t: number, inclination: number) {
  const move = (start: number, end: number) => smooth(clamp((t - start) / (end - start), 0, 1))
  const climb = move(2, 14)
  const dive = move(11, 25)
  const enter = move(24, 36)
  const skim = move(34, 49)
  const depart = move(48, 62)
  const radius =
    ORBIT_R + (30 - ORBIT_R) * climb - 18.2 * dive - 4.5 * enter + 3.5 * skim + (ORBIT_R - 10.8) * depart
  const height = 0.4 - 0.19 * move(25, 32) + 0.52 * move(34, 42) - 0.33 * move(42, 48)
  const rise = move(3, 13) - move(12, 25) - 0.6 * (move(49, 55) - move(54, 63))
  const look = move(30, 38) - move(39, 48)
  return {
    surf: t >= 25 && t < 49,
    radius,
    elevation: inclination + 0.42 * rise,
    height,
    offset: -1.15 * look,
    aim: 0.081 * look,
    finished: t >= 63,
  }
}
