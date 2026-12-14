// Shared motion of the disk, its wind and the light they emit.
// Omega is in radians per second. Inflow is measured in log-radius
// cells per tick on the 256-row reference grid, positive inward.
const ORBIT_RATE = 2.81;
const LOG_RADIUS = 1.89;
const CELL_RATE = 60.0/256.0;

fn inflow(r:f32) -> f32 {
  return 0.03+0.65*(1.0-smoothstep(2.52,3.63,r));
}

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
