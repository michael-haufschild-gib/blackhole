struct ShipFrame {
  clip: mat4x4f,
  sun: vec4f,
  eye: vec4f,
  motion: vec4f,    // apparent disk radius, throttle, boost, surf
  disk: vec4f,      // disk normal, side of MSAA crop in pixels (0 if full frame)
  viewport: vec4f,  // drive center UV, inverse full viewport size
  time: f32,        // matches the clock in the lens pass
  pixels: f32,      // projected diameter
}

@group(0) @binding(0) var<uniform> ship: ShipFrame;
@group(0) @binding(3) var nearGas: texture_2d<f32>;
@group(0) @binding(4) var bilinear: sampler;

@group(0) @binding(8) var diskLight: texture_2d<f32>;

// #include "shaders/haze.wgsl"

struct Surface {
  @builtin(position) clip: vec4f,
  @location(0) point: vec3f,
  @location(1) normal: vec3f,
  @location(2) paint: vec3f,
  @location(3) emission: vec3f,
}

@vertex fn vs(
  @location(0) point: vec3f,
  @location(1) normal: vec3f,
  @location(2) paint: vec3f,
  @location(3) emission: vec3f,
) -> Surface {
  return Surface(ship.clip * vec4f(point, 1.0), point, normal, paint, emission);
}

// Approximate a reflection of the nearby eruptions in the pressure
// shells. Remove the off-axis projection of the hull before sampling.
fn reflectionRay(reflection:vec3f) -> vec3f {
  let axis = ship.clip * vec4f(reflection,0.0);
  let xy = axis.xy - ship.clip[3].xy * (axis.w/ship.clip[3].w);
  let factor = select(vec2f(1.0),ship.disk.w*ship.viewport.zw,ship.disk.w>0.0);
  return vec3f(xy*factor*vec2f(1.0,-1.0),axis.w);
}

fn plasmaLight(uv:vec2f, dir:vec2f) -> vec3f {
  let metric = dir*vec2f(ship.viewport.w/ship.viewport.z,1.0);
  let offset = 0.18*dir*inverseSqrt(max(1e-7,dot(metric,metric)));
  let a = textureSampleLevel(nearGas,bilinear,uv+offset,0.0).rgb;
  let b = textureSampleLevel(nearGas,bilinear,uv+0.52*offset,0.0).rgb;
  let c = textureSampleLevel(nearGas,bilinear,uv+1.58*offset,0.0).rgb;
  let flux = 0.4*a + 0.3*(b+c);
  return flux/(1.0+flux.r*0.32);
}

// Reflect the same HDR integral that lights the scene. Fade at the
// aperture, leaving only the wider off-screen illumination below.
fn reflectionLight(ray:vec3f) -> vec3f {
  let offset = 0.5*ray.xy/max(0.04,ray.z);
  let clip = max(abs(offset.x),abs(offset.y));
  let weight = smoothstep(0.04,0.53,ray.z)*(1.0-smoothstep(0.35,0.54,clip));
  if (weight<0.001) {return vec3f(0.0);}
  let uv = vec2f(0.5)+offset;
  let a = textureSampleLevel(diskLight,bilinear,uv+vec2f(0.0,0.015),0.0).rgb;
  let b = textureSampleLevel(diskLight,bilinear,uv+vec2f(0.013,-0.0075),0.0).rgb;
  let c = textureSampleLevel(diskLight,bilinear,uv+vec2f(-0.013,-0.0075),0.0).rgb;
  let total = a+b+c;
  return total*weight/(3.0+0.62*total.r);
}

// The opposite bank of modules can eclipse the bright annulus. Trace
// through their mean radius in hull space. The source spans a large
// angle, so the penumbra grows with the distance to the other side.
fn shellShade(p: vec3f, light: vec3f) -> f32 {
  let slope = max(0.001,dot(light.xy,light.xy));
  let away = dot(light.xy,p.xy);
  let chord = away*away-slope*(dot(p.xy,p.xy)-0.65);
  let run = (sqrt(max(0.0,chord))-away)/slope;
  let height = abs(p.z + max(0.0,run)*light.z);
  let penumbra = 0.051+0.19*max(0.0,run);
  let overlap = 1.0-smoothstep(0.173-penumbra,0.173+penumbra,height);
  return 1.0-0.93*overlap*smoothstep(0.0,0.047,chord)*smoothstep(0.04,0.34,run);
}

// Inside the hot annulus the nearest gas lies *outside* our orbit.
// Reconstruct that side of the light source beyond the screen.
// All distances are ratios of the observer's orbital radius.
fn ringLight(p: vec3f, n: vec3f, reflected: vec3f, paint: vec3f, metal: f32, fresnel: f32) -> vec3f {
  let inward = ship.sun.xyz;
  let pole = ship.disk.xyz;
  let height = -dot(inward,pole);
  let range = ship.motion.x;
  let strength = smoothstep(1.64,2.18,range)*(1.0-smoothstep(2.31,2.97,range))
               * smoothstep(0.046,0.27,abs(height));
  if (strength<=0.0) {return vec3f(0.0);}
  let tangent = cross(inward,pole);
  let radial = inward + height*pole;
  let closest = inward - radial * (0.62*range*inverseSqrt(0.015+dot(radial,radial)));
  let center = normalize(closest);
  let exposure = shellShade(p,center);
  let incidence = clamp(0.26+0.74*dot(n,center),0.0,1.0);
  let side = clamp(0.21+0.79*dot(n,normalize(closest+0.61*tangent)),0.0,1.0);
  let bounce = incidence*incidence + 0.49*side*side;
  // Trace the reflected direction to the disk plane, keeping the
  // upper and lower faces reciprocal. The bright edge breaks on
  // the bevels as the pressure shells turn through the light.
  let down = -sign(height)*dot(reflected,pole);
  let hit = reflected*(abs(height)/max(0.03,down))-inward;
  let radius = length(hit)/range;
  let annulus = smoothstep(0.34,0.57,radius)*(1.0-smoothstep(0.63,1.84,radius));
  let band = smoothstep(0.0,0.21,down)*annulus*(0.85+0.53*dot(reflected,tangent));
  let glint = metal*(0.37+2.65*fresnel)*band;
  let ember = vec3f(1.0,0.538,0.286);
  return strength*ship.sun.w*ember*(paint*1.88*bounce*exposure + glint*(0.3+0.7*exposure));
}

@fragment fn fs(s: Surface) -> @location(0) vec4f {
  // Corrugations in the pressure jackets catch the rotating strips
  // of disk light. Filter out ribs as they approach a pixel in width.
  let p3 = s.point;
  let ridges = vec3f(154.0,171.0,254.0)*p3+vec3f(p3.y,p3.z,p3.x)*9.4;
  let aa = vec3f(1.0)-smoothstep(vec3f(1.1),vec3f(3.3),fwidth(ridges));
  let pleat = aa*sin(ridges+1.5*sin(p3.zxy*77.0));
  let panels = aa*cos(ridges.yzx*0.65+0.23*pleat);
  let normal = normalize(s.normal);
  let ceramic = smoothstep(0.12,0.66,s.paint.g);
  let n = normalize(normal+0.053*ceramic*(pleat+0.54*panels));
  // Filter narrow joints on the shuttle over a pixel footprint.
  // Leave the pressure shells to their wider corrugations.
  let radius = length(p3.xy);
  let plates = vec3f(14.0,13.0,9.0)*p3+vec3f(0.18,0.21,0.48);
  let width = max(fwidth(plates),vec3f(0.012));
  let dist = abs(fract(plates+0.5)-0.5);
  let grooves = clamp((0.042-dist)/width+0.5,vec3f(0.0),min(vec3f(1.0),0.084/width));
  let mask = dot(grooves,1.0-normal*normal)*(1.0-smoothstep(0.27,0.54,radius));
  let finish = (1.0-0.76*ceramic*min(0.95,mask))*exp2(0.24*ceramic*dot(panels,vec3f(0.76,1.32,0.9)));
  let v = normalize(ship.eye.xyz - s.point);
  let l = ship.sun.xyz;
  let r = reflect(-v, n);
  let edge = pow(clamp(1.0 - dot(n,v), 0.0, 1.0), 3.0);
  let backlight = smoothstep(0.46, 0.96, -dot(normalize(ship.eye.xyz),l));
  let key = mix(vec3f(1.0,0.794,0.68),vec3f(1.0,0.737,0.553),backlight) * ship.sun.w;
  let surf = ship.motion.w;

  // The disk is a broad light source. Even the shaded side catches its
  // reflection along chamfers and the lower edges of the pressure shells.
  let top = max(dot(n,ship.disk.xyz), 0.0);
  let bottom = max(-dot(n,ship.disk.xyz), 0.0);
  let sunlit = max(dot(n,l), 0.0);
  let ray = reflectionRay(r);
  let sky = vec3f(0.0034,0.0058,0.011) * (0.14 + backlight) * (0.89 + 0.56*top);
  // Approximate the two extended sides of the disk. Magnification of
  // the approaching side breaks the symmetry of a single axial light.
  let axis = cross(l,ship.disk.xyz);
  let halfWidth = min(1.44,2.0*ship.motion.x);
  let delta = axis*halfWidth;
  let left = normalize(l-delta+ship.disk.xyz*0.24);
  let right = normalize(l+delta-ship.disk.xyz*0.03);
  let sunset = max(0.0,dot(n,left));
  let sunrise = max(0.0,dot(n,right));
  let glints = 2.43*sunrise*sunrise + 0.19*sunset*sunset;
  let ambient = (0.009+0.034*bottom+0.004*top)*0.22*backlight + 0.095*bottom*surf;
  let diffuse = 1.14*sunlit*sunlit + 11.0*glints+ambient;
  let reflection = pow(max(dot(r,l), 0.0), 64.0);
  let horizon = dot(r,ship.disk.xyz);
  let ribbon = exp2(-64.0*horizon*horizon)*smoothstep(0.39,0.86,dot(r,l));
  let ridge = edge*(0.035+3.46*sunlit+4.82*glints);
  let ablation = max(0.0,dot(r,right));
  let glint = 4.3 * exp2(29.0*(ablation-1.0));
  let specular = glint+6.3*reflection+1.28*ribbon+ridge;

  // The hub masks light on the roots of the spokes, the wheel shades its
  // inward-facing decks and the gaps underneath the docking hardware.
  let hub = smoothstep(0.085, 0.42, radius + 0.7*s.point.z);
  let wheel = smoothstep(0.5, 0.685, radius);
  let deck = smoothstep(0.79, 1.08, radius + 0.88*abs(s.point.z));
  let occlusion = mix(0.07 + (0.27 + 0.54*backlight)*hub, 0.15 + 0.85*deck, wheel);
  let metal = 0.33 + 1.2 * s.paint.g;
  var color = (s.paint * (sky + key*diffuse*finish) + key*specular*metal*finish) * occlusion;

  let polished = mix(0.14,1.0,smoothstep(0.05,0.3,s.paint.g));
  color += reflectionLight(ray)*occlusion*(0.27+0.83*polished+1.21*edge)*2.2;

  color += ringLight(s.point,n,r,s.paint,metal,edge)*occlusion*finish;

  // Fold into one quadrant to light all four drive clusters in object space.
  // Keep the central shuttle's engines at idle until a boost is requested.
  let thrust = ship.motion.y + 2.1 * ship.motion.z;
  let drive = 1.05 + thrust * 0.62;
  let shuttle = 0.0015 + backlight * 0.003 + ship.motion.z * 0.97;
  let p = abs(s.point.xy);
  let cluster = vec3f(min(p.x,p.y), max(p.x,p.y) - 0.818, s.point.z - 0.27);
  let jet = vec3f(p.x - 0.161, p.y, s.point.z - 0.382);
  let spill = exp(-183.0*dot(cluster,cluster))*drive + exp(-115.0*dot(jet,jet))*shuttle;
  color += vec3f(0.009, 0.144, 0.58)*spill;
  let windows = (0.09 + backlight)*(1.0+12.5*smoothstep(83.0,170.0,ship.pixels));
  let lightPower = select(windows, mix(shuttle,drive,wheel), s.emission.b>2.0);
  // Preserve the cool drive cores above the disk, even when the hull is
  // in silhouette. Avoid attenuating the self-luminous engine nozzles.
  color *= (1.0-0.94*ship.eye.w)*(1.0-0.84*surf);
  // A recessed core inside each of the three ion nozzles.
  let topJet = cluster.xy-vec2f(0.052,0.03);
  let lowJet = cluster.xy+vec2f(0.0,0.06);
  let nozzle = min(dot(topJet,topJet),dot(lowJet,lowJet));
  let ignition = 0.014 + 4.8*exp2(-9200.0*nozzle);
  let point = 1.0-smoothstep(24.0,59.0,ship.clip[3].w);
  let aperture = mix(1.0,ignition,point*wheel*step(2.0,s.emission.b));
  let blend = unresolved(ship.pixels,7.6/ship.motion.x);
  // The last mirror glints also shrink far below a pixel.
  color /= 1.0+blend*max(color.r,max(color.b,color.g))*1.4;
  color += s.emission*lightPower*aperture*(1.0-blend);
  color = receding(color,ship.time);
  let uv = ship.viewport.xy;
  let front = chaseHaze(uv,ship.clip[3].w);
  if (front.a<1.0 || surf>0.001) {
    let light = plasmaLight(uv,ray.xy);
    color += light*occlusion*(0.44*s.paint + (0.23+1.76*edge)*metal);
    // Composite before multisample resolve and lens glare. The gas
    // behind each covered hull sample must contribute no light.
    color = front.rgb + front.a*color;
  }
  return vec4f(color, 1.0);
}
