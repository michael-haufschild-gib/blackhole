import { Flight } from '../../src/flight.ts'
import { basis } from '../../src/flight/geometry.ts'

// Calibration frames keep the same rays inside the measured pixel
// rectangles when the interactive opening or Tour composition changes.
// Use the live frame format, material clock, Doppler and surge.
function photograph(w, h, time, position, angles, lens, look) {
  const flight = new Flight()
  flight.camera = 'Pilot'
  flight.time = time
  const { frame } = flight.frame(w / h, h, look)
  const { right, up, front } = basis(...angles)
  frame.set(position)
  frame.set(right, 4)
  frame.set(up, 8)
  frame[11] = lens
  frame.set(front, 12)
  return frame
}

// Recorded viewfinder samples. Observer y/z in Schwarzschild radii
// (x = 0), then yaw, pitch, bank in radians and tan(vertical FOV / 2).
const lenses = {
  tilted: {
    position: [0, 0.84468967, 19.63183594],
    0: [0.0451202, 0.03022396, -0.19392549, 0.213],
    1.85: [0.04504016, 0.03023969, -0.19391853, 0.21336168],
    7.4: [0.04391277, 0.03046129, -0.19382046, 0.21845552],
  },
  level: {
    position: [0, 0, 19.65],
    0: [0.04510324, -0.01273231, -0.19198641, 0.213],
    1.85: [0.0450232, -0.01271673, -0.1919829, 0.21336168],
    7.4: [0.04389582, -0.01249729, -0.19193325, 0.21845552],
  },
  offset: {
    position: [0, 0.30839407, 19.64757919],
    0: [0.21664396, -0.01312798, -0.31237494, 0.12],
    1.85: [0.21725576, -0.00952951, -0.2982977, 0.12049049],
    3: [0.21668116, -0.0065229, -0.28994812, 0.12127256],
    7.4: [0.20756148, 0.00871048, -0.2649138, 0.1269228],
    8: [0.2055413, 0.01104348, -0.26269769, 0.12790762],
  },
  overhead: {
    position: [-2.4944103, 1.2464191, 1.5901121],
    fixed: [-1.48436989, 0.23586397, -1.00695074, 0.49229252],
  },
  secondary: {
    position: [5.3958206, 1.9811637, 9.6319799], fixed: [0.5106394, 0.1775573, 0, 0.36429],
  },
  inclined: { position: [0, 32.15766525, 64.41959381], fixed: [0, 0.475, -0.19, 0.144] },
  tangent: { position: [0, 0.7814166, 7.55972147], fixed: [1.245, 0.052, 0, 0.45098475] },
}

export function fixedPose(name, time, w, h, look = [1, 1, 1, 1]) {
  const view = lenses[name]
  const sample = view.fixed ?? view[time]
  if (!sample) throw Error('No reference for ' + name + ' at t=' + time)
  return photograph(w, h, time, view.position, sample.slice(0, 3), sample[3], look)
}

// A 60 Hz burst at each reference time above the disk. The final
// three columns are angular displacements over four frames. Interpolate
// only inside each exposure bracket, never between different shots.
// Columns: material time, azimuth, yaw, pitch, bank, Δyaw, Δpitch, Δbank.
const low = {
  4: [1.2703632, 0.2045966, -0.0038389, -0.0107997, -0.1272117, 0.0033985, 0.0000497, 0.0003031],
  5: [1.5103762, 0.2538980, 0.0471006, -0.0101286, -0.1229316, 0.0033932, 0.0000389, 0.0002641],
  6: [1.7503772, 0.3031969, 0.0979596, -0.0096281, -0.1192724, 0.0033876, 0.0000269, 0.0002201],
  7: [1.9903773, 0.3524957, 0.1487298, -0.0093123, -0.1163045, 0.0033813, 0.0000142, 0.0001718],
  8: [2.2303772, 0.4017944, 0.1994012, -0.0091902, -0.1140851, 0.0033743, 0.0000011, 0.0001202],
  9: [2.4703772, 0.4510931, 0.2499639, -0.0092651, -0.1126573, 0.0033668, -0.0000120, 0.0000663],
  10: [2.7103772, 0.5003919, 0.3004091, -0.0095349, -0.1120486, 0.0033586, -0.0000248, 0.0000111],
  12: [3.1903772, 0.5989893, 0.4009156, -0.0106238, -0.1133196, 0.0033409, -0.0000479, -0.0000989],
  14: [3.6703773, 0.6975868, 0.5008669, -0.0123349, -0.1178003, 0.0033216, -0.0000657, -0.0002013],
  17: [4.3903775, 0.8454830, 0.6496739, -0.0156360, -0.1297233, 0.0032911, -0.0000782, -0.0003236],
  19: [4.8703775, 0.9440805, 0.7481071, -0.0179675, -0.1402477, 0.0032705, -0.0000757, -0.0003752],
  21: [5.3503771, 1.0426779, 0.8459260, -0.0201000, -0.1519080, 0.0032503, -0.0000648, -0.0003979],
  23: [5.8303771, 1.1412754, 0.9431525, -0.0217951, -0.1638065, 0.0032311, -0.0000466, -0.0003900],
  28: [7.0303774, 1.3877691, 1.1839181, -0.0230507, -0.1887264, 0.0031911, 0.0000159, -0.0002457],
  32: [7.9903774, 1.5849640, 1.3747221, -0.0207005, -0.1977066, 0.0031708, 0.0000602, -0.0000426],
  37: [9.1903772, 1.8314577, 1.6121338, -0.0152155, -0.1908424, 0.0031637, 0.0000776, 0.0002216],
  42: [10.3903770, 2.0779513, 1.8498118, -0.0103774, -0.1673052, 0.0031780, 0.0000433, 0.0003826],
}

export function lowPass(time, w, h, yaw = 0, pitch = 0, tick = 0) {
  if (!low[time] || tick < 0 || tick > 4) throw Error('Outside recorded low pass')
  const [clock, theta, pan, tilt, roll, dx, dy, dz] = low[time]
  const t = tick / 4
  const angle = theta + t * 0.0032866
  const height = 0.23591518
  const radius = Math.sqrt(8.8 ** 2 - height ** 2)
  const position = [radius * Math.sin(angle), height, radius * Math.cos(angle)]
  const rad = Math.PI / 180
  const angles = [pan + rad * yaw + t * dx, tilt + rad * pitch + t * dy, roll + t * dz]
  const frame = photograph(w, h, clock + t * 0.016, position, angles, 0.21806188, [1, 1, 1, 1])
  frame[21] = 1
  return frame
}
