// The whole vehicle fits inside a tiny fraction of a simulation cell.
// Use one local gas estimate for all pods. Only the unresolved haze
// on the short chase path attenuates them. Never project a disk-sized
// structure between one side of the ring and the other.
fn chaseHaze(hub:vec2f, distance:f32) -> vec4f {
  let gas = textureSampleLevel(nearGas,bilinear,hub,0.0);
  // Artistic extinction scale in local hull radii. The gas column is
  // the reference at 7.68 km. Scale emission by the absorbed fraction.
  let depth = min(1.4,distance/240.0);
  let transmittance = pow(max(0.000001,gas.a),depth);
  let gain = (1.0-transmittance)/max(0.00001,1.0-gas.a);
  return vec4f(gas.rgb*gain,transmittance);
}

// A nozzle subtends 1/40th of the projected hull. As it becomes
// unresolved against the shadow, give its light to the diffraction
// profile instead of letting a single sample drive the entire bloom.
fn unresolved(pixels:f32, radius:f32) -> f32 {
  return (1.0-smoothstep(19.0,60.0,pixels))*(1.0-smoothstep(2.4,3.4,radius));
}

// Only the ship is receding from the camera. Let its last blue-white
// light redden and dim before bloom, leaving the sky at full exposure.
fn receding(rgb:vec3f, time:f32) -> vec3f {
  if (time>=0.0) {return rgb;}
  let shift = smoothstep(0.0,3.0/3.25,-time);
  let through = 1.0-shift;
  let white = dot(rgb,vec3f(0.27,0.48,0.59));
  let core = mix(rgb,vec3f(white),smoothstep(0.0,0.38,shift));
  let red = mix(vec3f(1.0),vec3f(1.26,0.29,0.042),smoothstep(0.30,0.76,shift));
  return core*red*(through*through);
}
