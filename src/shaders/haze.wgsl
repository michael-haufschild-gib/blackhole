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
