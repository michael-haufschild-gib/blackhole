// Two compression patterns feed the fluid and its hot lifting fronts.
// The gas itself runs at a different speed on each orbit.
const ARM_RATE = 0.247;
const WAVE_RATE = 0.369;
fn pressureArm(angle:f32, r:f32, time:f32) -> f32 {
  return angle - ARM_RATE*time - 1.86*log(0.23*r) - 0.83;
}
fn pressureWave(angle:f32, r:f32, time:f32) -> f32 {
  return angle - WAVE_RATE*time - 2.8272*log(0.23*r) + 0.45;
}
