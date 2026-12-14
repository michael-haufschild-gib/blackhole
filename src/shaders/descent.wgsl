// All positions here are in a local, freely falling frame. The distant
// sky is the only surviving emitter from the exterior scene.
struct Orbit {
  plane: vec4f,
  beacon: vec4f,
}
struct Crown {
  plane: vec4f, // depth, padding, rotation, sector angle
  bounds: vec4f, // signed slope limits in xy, base index in w
}
struct Blade {
  along: vec4f,  // w is the blade width
  across: vec4f, // w is the color phase
  below: vec4f,  // w is the lower signed slope limit
  origin: vec4f, // w is the upper signed slope limit
}
struct Observer {
  entry: vec4f,
  right: vec4f,
  up: vec4f,
  front: vec4f,
  look: vec4f,
  stage: vec4f,
  vocals: vec4f,
  feet: vec4f,   // left foot and time since the right foot landed
  ground: vec4f, // negative visual time and right foot
  passage: vec4f, // chamber, galaxy translation crystal steering or stage light
  drift: vec4f,  // chamber, galaxy rotation crystal eye or landing wave, direct motes
  // After the gallery, rows 0–2 hold the galaxy camera. Row 3 holds
  // crystal phase, crease width, shutter and backlight. During the
  // merger rows 4–8 hold the camera basis and binary positions.
  banks: array<vec4f,31>,
  rings: array<Orbit,5>,
  crowns: array<Crown,4>,
  blades: array<Blade,58>,
}
@group(0) @binding(0) var<uniform> f: Observer;
@group(0) @binding(2) var sky: texture_2d<f32>;
@group(0) @binding(4) var linearRepeat: sampler;
@group(0) @binding(6) var vapor: texture_3d<f32>;
const TAU = 6.28318530718;

fn turn(p:vec2f,a:f32) -> vec2f {
  let c=cos(a);
  let s=sin(a);
  return vec2f(c*p.x-s*p.y,s*p.x+c*p.y);
}

fn noise(p:vec3f,lod:f32) -> vec4f {
  return textureSampleLevel(vapor,linearRepeat,p,lod)-vec4f(0.5);
}

fn windowRadius(t:f32) -> f32 {
  return 0.016+0.553*exp2(-0.207*(t-1.3));
}

fn outside(d:vec3f,t:f32,r:f32) -> vec3f {
  if (r>1.75) { return vec3f(0.0); }
  let axis = turn(d.xy/max(1e-7,length(d.xy)),0.21+0.12*t);
  let warped = 1.92*r+1.17*r*r*r*r;
  let a = sin(warped)*axis;
  let lon = atan2(a.x,cos(warped))+atan2(f.entry.x,f.entry.z);
  let lat = asin(clamp(a.y,-1.0,1.0));
  let coord = vec2f(lon/TAU+0.641,0.5-2.0*lat/TAU);
  let galaxy = textureSampleLevel(sky,linearRepeat,coord,clamp(0.26*t,0.0,6.0)).rgb;
  let n = noise(vec3f(a*0.41,t*0.04),1.0);
  // Keep the gas continuous as longitude wraps through the rear image.
  let g = noise(vec3f(2.0*(lon/TAU),a.y*3.3,t*0.04)+n.xyz*0.055,0.0);
  let h = abs(0.76*a.y+cos(warped)*f.entry.y*0.51+0.025*g.w);
  let ring = abs(r-0.965);
  let disk = exp2(4.6*g.z+2.8*n.x-21.0*h);
  let tint = mix(vec3f(1.0,0.32,0.08),vec3f(0.59,0.78,1.0),smoothstep(-0.38,0.79,a.x));
  let edge = 1.0-smoothstep(0.96,1.0,r);
  let body = 3.4*galaxy*galaxy+tint*disk*3.0;
  let rim = 5.0*exp2(-240.0*ring)+0.34*exp2(-23.0*ring);
  return body*edge+tint*rim;
}

// #include "current.wgsl"
// #include "vault.wgsl"
// #include "meridian.wgsl"
// #include "spiral.wgsl"
// #include "merger/orbit.wgsl"
// #include "merger/shock.wgsl"
// #include "merger/focus.wgsl"
// #include "crystal.wgsl"
// #include "singularity.wgsl"

// #include "motes.wgsl"

fn beacon(p:vec2f,t:f32) -> vec3f {
  let r = length(p);
  let first = exp2(-3.54*(t-9.7)*(t-9.7));
  let second = exp2(-4.36*(t-15.2)*(t-15.2));
  let tide = first+second;
  let radius = 0.0038+0.011*tide;
  let core = exp2(-r*r/(radius*radius));
  let fall = 1.0/(0.001+r*r);
  let flare = exp2(-158.0*abs(p.y)-3.8*abs(p.x));
  let tint = mix(vec3f(1.0,0.55,0.23),vec3f(0.348,0.68,1.0),smoothstep(6.0,12.7,t));
  let beam = 0.34*flare+0.0023*fall;
  let white = vec3f(1.0,0.93,0.85);
  let source = (0.28+3.4*tide)*(tint*beam+9.0*core*white);
  if (tide<0.0001) { return source; }

  // Crepuscular rays break around columns of colder material. Resolve
  // the penumbra into a broad bloom at the source.
  let ray = p/max(r,0.001);
  let volume = noise(vec3f(ray*0.16,t*0.058),0.0);
  let grain = noise(vec3f(ray*0.49,t*0.037)+0.04*volume.xyz,0.3);
  let shaft = exp2(clamp(5.7*volume.x+2.4*grain.z,-4.1,2.36));
  let dust = 0.0057*fall/(1.0+0.011*fall);
  let glint = 0.4+0.6*smoothstep(0.014,0.098,r)*shaft;
  let fire = mix(white,vec3f(0.098,0.34,0.91),0.57*second);
  return source+tide*fire*dust*glint;
}

fn inward(d:vec3f,t:f32) -> vec4f {
  var rgb = vec3f(0.0);
  var coast = 1.0;
  if (t<29.2) {
    // Falling through the wave front, its distant side opens first.
    let seam = 1.97*(1.0-smoothstep(0.12,1.0,d.z))+0.3*d.x-0.29*d.y;
    let fold = smoothstep(8.93,9.77,t-seam);
    let current = smoothstep(2.4,5.9,t)*(1.0-fold);
    let chamber = smoothstep(13.77,17.32,t);
    let glass = fold*(1.0-chamber);
    if (current>0.0) { rgb+=current*currents(d,t); }
    if (glass>0.0) { rgb+=glass*ribbons(d,t); }
    coast = smoothstep(25.6,29.2,t+2.65*pow(max(0.0,d.z),8.0));
    let hall = chamber*(1.0-coast);
    if (hall>0.0) { rgb+=hall*vault(d,t); }
  }
  // The central pair emerges from a cavity in the last dust lane.
  // Its receding boundary reaches the shoulder later, and the rear
  // sky last. Only the advancing edge needs both fields.
  let angle = dot(d,vec3f(0.351,0.683,-0.72));
  let delay = 7.31*smoothstep(-0.984,0.739,angle);
  let escape = smoothstep(226.28,229.69,f.entry.w-delay);
  var cloud = 1.0-escape;
  if (coast>0.0 && t<43.01) {
    let water = meridian(d,t);
    rgb+=coast*water.rgb*(1.0-water.a);
    cloud = water.a;
  }
  if (t>34.5 && cloud>0.0) { rgb+=cloud*spiral(d,t); }
  if (escape>0.0) {
    let v = noise(vec3f(turn(d.xy,0.062*t),d.z)*0.45,0.0);
    let w = noise(d*1.34+v.xzy*0.129-t*0.023,0.0);
    let dust = exp2(clamp(7.1*v.y+4.1*w.x-6.5,-12.0,1.6));
    let color = mix(vec3f(0.54,0.14,0.036),vec3f(0.026,0.24,0.76),smoothstep(-0.1,0.12,w.w+v.z));
    rgb+=escape*dust*color;
  }
  if (f.entry.w>224.0 && f.entry.w<271.0) {
    let first = smoothstep(225.0,229.29,f.entry.w-delay);
    let weight = first*(1.0-smoothstep(266.0,271.0,f.entry.w));
    if (weight>0.0) { rgb = mix(rgb,merger(d,rgb),weight); }
  }
  let clouds = smoothstep(21.5,29.5,t)-0.86*smoothstep(39.7,43.1,t)-0.14*smoothstep(49.3,55.0,t);
  var glints = (smoothstep(3.4,7.4,t)-clouds)*(1.0-smoothstep(-9.8,-4.3,f.look.z));
  // Resolve dimmed points before storing to an eight-bit target.
  // In HDR the small first-light cone also favors direct evaluation.
  if (glints>0.0 && (f.drift.w>0.0 || t<=5.5 || abs(d.z)<0.001 || dot(d.xy,d.xy)<1e-12)) {
    rgb += rayMotes(d)*glints;
    glints = 0.0;
  }
  if (t<25.3 && d.z>0.0) {
    let lamp = smoothstep(2.18,4.5,t)*(1.0-smoothstep(23.0,25.3,t));
    rgb += lamp*smoothstep(0.0,0.51,d.z)*beacon(d.xy,t);
  }
  return vec4f(rgb,glints);
}

// One point in the distance, fixed in space even when the eye turns.
// Its angular diameter grows as we approach. Warm gas swirls about
// the point before the surrounding currents fill the entire sky.
fn firstLight(d:vec3f,t:f32) -> vec3f {
  let age = t-1.0;
  let r = length(d.xy);
  let width = 0.0021*exp2(age*(0.92+0.089*age));
  let pixel = 2.0*f.up.w/f.front.w;
  let size = max(0.84*pixel,min(0.008,width));
  let x = r/width;
  let core = exp2(-1.42*r*r/(size*size));
  let air = exp2(-1.72*x);
  let phase = smoothstep(0.57,3.4,age);
  let angle = 0.97*age-1.53*log2(1.0+x);
  let p = turn(d.xy/width,angle);
  let flame = vec3f(1.0,0.58,0.217);
  let ice = vec3f(0.224,0.51,1.0);
  let color = mix(flame,ice,smoothstep(-0.51,0.49,p.x));
  let lod = clamp(log2(0.32+pixel*19.0/width),0.0,5.0);
  let v = noise(vec3f(p*0.19,age*0.091),lod);
  let w = noise(vec3f(p*0.57,age*0.064)+0.127*v.zyx,lod+0.67);
  let fuel = exp2(clamp(6.2*v.w+5.3*w.x,-5.7,3.12));
  let ridge = p.y+0.32*v.y+0.13*w.w;
  let tails = exp2(-4.2*abs(ridge));
  let plume = air*(0.044+0.67*fuel*tails);
  let spark = vec3f(1.0,0.89,0.77)*core*(0.22+2.6*smoothstep(0.4,1.81,age));
  let glow = color*(0.074*air+phase*plume);
  return (spark+glow)*smoothstep(0.0,1.4,age)*smoothstep(0.0,0.32,d.z);
}

fn birth(d:vec3f,t:f32) -> vec4f {
  let distance = atan2(length(d.xy),d.z);
  let radius = 0.0029*exp2(1.42*(t-1.0));
  let reveal = 1.0-smoothstep(0.29*radius,1.98*radius,distance);
  var spark = vec3f(0.0);
  if (t<6.9 && d.z>0.0) { spark = firstLight(d,t)*(1.0-smoothstep(4.53,6.9,t)); }
  return vec4f(spark,reveal*smoothstep(3.1,5.98,t));
}

@fragment fn interior(@location(0) uv:vec2f) -> @location(0) vec4f {
  let t = -f.ground.x;
  if (t<=1.0) { return vec4f(0.0); }
  let screen = vec2f(2.0*uv.x-1.0,1.0-2.0*uv.y)*vec2f(f.right.w,1.0);
  let ray = normalize(f.front.xyz+f.up.w*(screen.x*f.right.xyz+screen.y*f.up.xyz));
  let fade = smoothstep(31.0,40.0,t);
  // Alpha carries the surviving light of the motes already in this target.
  var col = vec4f(0.0);
  let arrival = smoothstep(-9.12,-1.91,f.look.z);
  // The exterior cone, including its widest fringe, fits entirely
  // in the rear hemisphere. The forward view never needs this angle.
  var mask = 1.0;
  if (fade<1.0 && ray.z>0.0) {
    let cone = windowRadius(t);
    let angle = atan2(length(ray.xy),ray.z);
    mask = mix(smoothstep(cone*0.95,cone*1.38,angle),1.0,fade);
    col = vec4f(outside(ray,t,angle/cone)*(1.0-fade)*smoothstep(1.0,4.4,t),0.0);
  }
  if (arrival<1.0 && mask>0.0) {
    let dir = vec3f(ray.xy,-ray.z);
    // The aperture only changes coverage. Keep a single evaluation
    // site for the worlds behind it even when the shader is inlined.
    if (t<10.0) {
      let light = birth(dir,t);
      col += mask*vec4f(light.rgb,0.0);
      mask *= light.a;
    }
    if (mask>0.0) { col += mask*inward(dir,t); }
  }
  if (arrival>0.0) { col = mix(col,vec4f(singularity(ray),0.0),arrival); }
  // The destination is already visible between the opening facets.
  // Both the chamber and its living occupant stay behind the petals.
  if (f.entry.w>263.0 && f.entry.w<278.2) {
    let glass = crystal(vec3f(ray.xy,-ray.z),t);
    col = col*(1.0-glass.a)+vec4f(glass.rgb,0.0);
  }
  return vec4f(min(col.rgb,vec3f(28.0)),col.a);
}
