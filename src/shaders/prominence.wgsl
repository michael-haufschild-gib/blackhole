// Nearby bundles of hot gas follow curved flux tubes. The vertical
// solver supplies their excitation. The geometry below is a local model
// for unresolved strands, not field lines traced through a vector grid.
struct Camera {
  eye: vec4f,
  right: vec4f,
  up: vec4f,
  front: vec4f,
  look: vec4f,
  flight: vec4f,
  drivesA: vec4f,
  drivesB: vec4f,
  optics: vec4f,
}
@group(0) @binding(0) var<uniform> f: Camera;
@group(0) @binding(3) var nearGas: texture_2d<f32>;
@group(0) @binding(4) var linearRepeat: sampler;
@group(0) @binding(6) var vapor: texture_3d<f32>;
@group(0) @binding(7) var fluid: texture_2d<f32>;
@group(0) @binding(8) var diskGas: texture_2d<f32>;
@group(0) @binding(10) var strandGas: texture_2d<f32>;
fn transport(uv:vec3f) -> vec4f { return vec4f(0.0); }
const TAU = 6.28318530718;

// #include "pressure.wgsl"
// #include "strandDepth.wgsl"

// Strip and instance layout shared with render/flow.ts.
const SEGMENTS = 48u;
const KNOTS = 4u;

struct Strand {
  @builtin(position) clip: vec4f,
  @location(0) params: vec4f,
  @location(1) light: vec3f,
  @location(2) sweep: f32,
  @location(3) distance: f32,
  @location(4) radius: f32,
}

fn random(seed: vec3f) -> vec3f {
  var p = fract(seed*vec3f(0.1031,0.1030,0.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}

fn project(dir:vec3f) -> vec3f {
  return vec3f(dot(dir,f.right.xyz),dot(dir,f.up.xyz),dot(dir,f.front.xyz));
}

@vertex fn vs(@builtin(vertex_index) slot: u32, @builtin(instance_index) instance: u32) -> Strand {
  let kill = Strand(vec4f(-2.0,0.0,0.0,1.0),vec4f(0.0),vec3f(0.0),0.0,0.0,1.0);
  let time = f.flight.w;
  let rEye = length(f.eye.xyz);
  let azimuth = atan2(f.eye.x,f.eye.z);
  // The CPU removes only a prefix (eye beyond 5 Rs) or suffix
  // (eye within 5 Rs). In between, all sixteen bands are visible.
  let vertex = slot%128u;
  let skipped = slot/128u;
  let first = select(0u,skipped,dot(f.eye.xz,f.eye.xz)>25.0);
  let rows = 16u-skipped;
  let indexInGroup = instance/(18u*rows);
  // One strip per strand. The next draw starts at the following
  // vertex and uses four corners for each entrained knot of plasma.
  let knot = vertex>=2u*(SEGMENTS+1u);
  let strand = select(indexInGroup,indexInGroup/KNOTS,knot);
  let band = f32(first+instance/18u-indexInGroup*rows);
  // Follow 18 of 64 sectors spanning the observer. The -9/+9 handoff
  // is outside the visible radius. Hash wrapped indices, never eye space.
  let r0 = 3.4*exp(0.085*band);
  let spin = time*ORBIT_RATE/(r0*sqrt(r0));
  let index = floor(64.0*(azimuth-spin)/TAU)+f32(instance%18u)-8.0;
  let sector = index-64.0*floor(index/64.0);
  let key = vec3f(sector,band,17.0);
  let seed = random(key);
  let lifetime = 2.1+2.4*seed.y;
  let phase = time/lifetime+seed.z;
  let age = fract(phase);
  let parcel = random(key+vec3f(0.0,0.0,floor(phase)));
  let r = r0*(1.0+0.043*(parcel.y-0.5));
  let omega = ORBIT_RATE/(r*sqrt(r));
  let driftRate = omega-ORBIT_RATE/(r0*sqrt(r0));
  let angle = spin+TAU*(index+parcel.x)/64.0+age*lifetime*driftRate;
  let radial = vec2f(sin(angle),cos(angle));
  let tangent = vec2f(radial.y,-radial.x);
  let center = radial*r;
  let range = distance(center,f.eye.xz)/r;
  if (range>0.65 || range<0.046 || age<0.02 || age>0.97) {return kill;}

  let side = select(-1.0,1.0,f.eye.y>=0.0);
  let uv = vec2f(angle/TAU,log(r/2.44)/1.89);
  let state = textureSampleLevel(fluid,linearRepeat,uv,0.0)*2.0-vec4f(1.0);
  let air = transport(vec3f(uv,0.5+0.065*side));
  let energy = state.w+0.41*state.z+0.68*air.y+abs(air.w)+2.3*side*air.z;
  let excitation = smoothstep(-0.04,0.53,energy+0.38*parcel.z);
  let envelope = smoothstep(0.02,0.30,age)*(1.0-smoothstep(0.44,0.97,age));
  let fade = smoothstep(0.046,0.135,range)*(1.0-smoothstep(0.42,0.65,range))
           * (1.0-smoothstep(0.062,0.132,abs(f.eye.y)/rEye));
  let power = excitation*envelope*fade*smoothstep(0.001,0.010,abs(f.eye.y)/rEye)
            * (1.0-smoothstep(13.2,16.0,rEye));
  if (power<0.003) {return kill;}

  // The foot of each hot loop crosses the same two moving
  // pressure ridges as the fluid directly underneath. The lift
  // follows the shock with a short delay, then subsides.
  let pattern = vec2f(pressureArm(angle,r,time),pressureWave(angle,r,time));
  let slip = vec2f(ARM_RATE,WAVE_RATE)-vec2f(omega);
  let orbitHeat = 1.0-smoothstep(3.74,6.2,r);
  let zone = exp2(-0.084*(r-5.35)*(r-5.35));
  let pulse = vec2f(1.08+0.78*orbitHeat,0.088+0.882*f.optics.w)*zone;
  let lightNow = dot(pulse,exp2(vec2f(33.0,21.0)*(cos(pattern)-vec2f(1.0))));
  let past = pattern+slip*(0.37+0.48*parcel.z);
  let liftNow = dot(pulse,exp2(vec2f(19.0,15.0)*(cos(past)-vec2f(1.0))));
  let charge = vec2f(lightNow,liftNow);
  let response = charge/(vec2f(0.85)+0.28*charge);
  let ray = random(vec3f(sector+19.0,band+4.0,f32(strand)+0.71));
  let fleck = vec3f(0.37,0.88,0.77)*f32(indexInGroup%KNOTS);
  let spark = random(ray*vec3f(659.0,433.0,391.0)+fleck);
  let cycle = fract(spark.x+age*(1.28+0.87*spark.y));
  let u = select(f32(vertex/2u)/f32(SEGMENTS),cycle,knot);
  let x = 2.0*u-1.0;
  let top = 1.0-x*x;
  let spread = ray-vec3f(0.5);
  // Keep some lower currents at the foot of each arch. The knots
  // travel along their parent strand, independent of camera mode.
  let raised = smoothstep(0.17,0.55,seed.x);
  let arch = raised*select(0.27,1.0,strand%3u!=2u);
  let size = 0.56+0.44*parcel.z;
  let blast = smoothstep(0.12,0.72,response.y)*arch;
  let span = mix((0.037+0.035*parcel.x)*size*(1.0+0.52*spread.x),
                 (0.037+0.066*seed.z)*(1.0+0.62*spread.x),arch)*(1.0+0.98*blast);
  let spout = blast*select(0.26,1.0,strand%4u==0u);
  let uplift = (0.83*(parcel.y-0.5)+1.0)*(1.0+0.29*arch*response.y+(1.47+0.53*orbitHeat)*blast);
  let lift = uplift*mix((0.010+0.041*age)*size*(1.0+0.83*spread.z),
                 (0.016+0.054*parcel.z+0.044*age)*(0.94+0.53*spread.z),arch);
  let lean = (0.043+0.086*arch)*(parcel.y-0.5);
  // A hot crest outruns its base. Advection tilts it downstream,
  // while differential rotation stretches its two feet apart.
  let drift = arch*(0.19*spread.z+0.282*age*(0.39+0.72*parcel.z))
            + mix((0.032+0.042*ray.z)*age+0.019*spread.y,
                  0.009+0.092*age+0.041*seed.y+0.039*spread.y,arch);
  let torque = 0.024*spread.x+arch*(1.0+0.63*blast)*(0.19*(seed.z-0.5)+0.23*(age-0.43));
  let turn = 3.6+1.13*arch;
  let amplitude = 0.0022+0.00936*arch;
  let twist = turn*x+TAU*(seed.x-0.78*age)+(1.25+1.6*arch)*spread.z;
  let freq = 6.1+1.37*seed.y;
  let ripples = freq*x - 8.4*age + 5.65*seed.z + 1.74*spread.x;
  let ripple = arch*0.0036*sin(ripples);
  let curl = ripple+amplitude*sin(twist);
  let radialOffset = lean*x+0.019*spread.z+top*(torque+curl);
  let shear = -1.5*omega*age*lifetime;
  let fold = arch*(0.113+0.087*blast)*(seed.y+0.27);
  let along = x*span+shear*radialOffset+top*(drift+fold*x);
  let peak = 0.19*arch;
  let rise = 3.17*x+3.7*seed.x-2.44*age;
  let skew = 1.07*(parcel.z-0.45)+0.77*spread.z;
  let ramp = 1.0+skew*x+peak*sin(rise);
  let altitude = 0.012+top*(lift*ramp+curl);
  let plume = select(vec3f(0.0),vec3f(0.007,0.004,0.013)*(spark-vec3f(0.5,0.44,0.5)),knot);

  let horizontal = center+r*((along+plume.z)*tangent+radial*(radialOffset+plume.x));
  let point = vec3f(horizontal.x,side*(altitude+plume.y)*r,horizontal.y);
  let axis = f.eye.xyz/rEye;
  let delta = point-f.eye.xyz;
  let normal = dot(delta,axis)*axis;
  let transverse = delta-normal;
  let bend = 0.75*dot(transverse,transverse)/(rEye*rEye);
  let k = sqrt(1.0-1.0/rEye);
  let q = project(normal+transverse*k+bend*axis);
  // Differentiate the whole bend to preserve ribbon width even
  // on foreshortened loops and at the crest of the wave.
  let rippleSlope = arch*0.0036*freq*cos(ripples);
  let dh = -2.0*x*curl+top*(rippleSlope+amplitude*turn*cos(twist));
  let dr = lean-2.0*x*torque+dh;
  let slope = tangent*(span-2.0*x*drift+shear*dr+fold*(1.0-3.0*x*x))+radial*dr;
  let dhdx = dh+lift*(top*(skew+3.17*peak*cos(rise))-2.0*x*ramp);
  let vel = vec3f(slope.x,side*dhdx,slope.y);
  let dirRadial = dot(vel,axis)*(1.0-k)+1.5*dot(transverse,vel)/(rEye*rEye);
  let direction = project(k*vel+dirRadial*axis);
  let screen = q.xy/f.up.w;
  let d = direction.xy*q.z-q.xy*direction.z;
  let across = vec2f(-d.y,d.x)*inverseSqrt(max(1e-12,dot(d,d)));
  let edge = f32(vertex&1u)*2.0-1.0;
  let widthScale = mix(0.0018+0.0045*ray.y*ray.y,0.0036+0.0079*ray.y*ray.y,arch);
  // Outside a pressure front the cooler arcs spread into diffuse wakes.
  let diffuseWind = smoothstep(5.68,8.3,r)*(1.0-0.94*blast);
  let spreadWidth = 1.0+(6.13+2.14*orbitHeat)*spout*(0.42+0.58*top)+1.74*diffuseWind;
  let targetWidth = max(widthScale*spreadWidth*size*r*(1.54+0.12*response.y)*(0.71+0.64*top+0.23*sin(twist)),9.0*f.up.w*q.z/f.front.w);
  let rate = length(d)/max(0.001,q.z);
  // At a projected cusp even a correctly oriented normal can make
  // neighboring strip edges cross. Bound width by local turn radius
  // (proportional to projected speed squared) and fade near the lens.
  let limit = (0.83-0.31*spout-0.18*diffuseWind)*r*rate*rate;
  let close = smoothstep(0.072,0.097,q.z/r);
  let width = close*targetWidth*limit*inverseSqrt(max(1e-12,limit*limit+targetWidth*targetWidth));
  var xy = screen+edge*across*width/f.up.w;
  let coords = vec2f(edge,2.0*f32((vertex&3u)/2u)-1.0);
  if (knot) {
    let orbit = project(vec3f(tangent.x,0.061*spread.z,tangent.y));
    // Combine travel along the tube with its orbital motion.
    let motion = orbit*omega + direction*((2.56+1.74*spark.y)/lifetime);
    let dir = motion.xy*q.z-q.xy*motion.z;
    let vx = dir*inverseSqrt(max(1e-12,dot(dir,dir)));
    let vy = vec2f(-vx.y,vx.x);
    let pixel = 2.0*q.z/f.front.w;
    let radius = max(pixel*1.38,0.000082*(1.0+0.37*spark.x)*r/f.up.w);
    let sweep = 0.0035*r*length(dir)/(max(q.z,0.001)*f.up.w);
    let lengthwise = radius+clamp(sweep,radius,8.4*radius);
    xy = screen+vx*coords.x*lengthwise+vy*coords.y*radius;
  }
  let clip = vec4f(xy.x/f.right.w,xy.y,q.z*0.5,q.z);
  let facing = smoothstep(0.015,0.077,rate);
  let visibility = facing*smoothstep(0.013,0.029,altitude)*smoothstep(0.099,0.19,q.z/r);
  let taper = exp2(-mix(82.0,9.0-5.5*blast,arch)*max(altitude-0.023,0.0));
  // The projected chord approximates the ray parameter used by the
  // gas pass. Estimate extinction only beyond its last saved sample.
  let path = length(q)/rEye;
  let mid = point+f.eye.xyz;
  let h = abs(mid.y)/max(length(mid.xz),0.1);
  let depth = max(0.0,path-STRAND_DEPTHS.w)*rEye*exp2(-1.32*h*h/(0.018*0.018));
  let crestLight = response.x*(0.32+0.68*top)*(0.57+0.43*excitation);
  let transmission = power*exp2(-2.8*depth)*f.look.z*(1.0+1.48*crestLight+0.38*blast);
  let wave = 0.53+0.459*sin(14.8*x+6.1*ray.z-15.2*age+1.41*cos(twist));
  let shine = mix(1.0,1.41*wave*smoothstep(0.18,0.31,q.z/r),arch);
  let carried = x+0.68-1.8*age+0.51*(seed.y-0.5);
  let breakup = 0.47+1.05*exp2(-5.7*carried*carried);
  let ash = smoothstep(-0.67,0.86,x+0.23+0.91*(seed.z-0.5)+0.36*spread.x);
  let survival = 1.14*(1.0-0.915*smoothstep(0.0,0.63,ash));
  let spray = smoothstep(-0.01,0.48,air.x+air.y+0.93*spread.z+0.4*seed.z);
  if (knot) {
    let glow = survival*smoothstep(0.010,0.025,altitude+plume.y)*top*smoothstep(0.064,0.112,q.z/r);
    let hot = spark.z*spark.z*spark.z;
    let value = transmission*(1.0-0.37*crestLight)*glow*(0.07+16.97*hot)*(0.21+0.88*wave);
    let sparkColor = mix(vec3f(1.0,0.323,0.15),vec3f(0.99,0.89,0.86),spark.z);
    return Strand(clip,vec4f(coords,-1.0,0.0),sparkColor*value,0.0,path,1.0);
  }
  // Perpendicular orbital travel as a fraction of the local half
  // width in a 1/60 s exposure. The same bend used for the projected
  // tangent keeps the estimate valid even at a foreshortened cusp.
  let drive = omega*((1.0+radialOffset)*tangent-along*radial);
  let velocity = vec3f(drive.x,0.0,drive.y);
  let adjust = dot(velocity,axis)*(1.0-k)+1.5*dot(transverse,velocity)/(rEye*rEye);
  let motion = project(velocity*k+adjust*axis);
  let sweep = dot(across,motion.xy*q.z-q.xy*motion.z);
  let travel = abs(sweep)*r/(60.0*max(0.00001,width*q.z));
  let exposure = mix(smoothstep(0.018,0.16,travel),1.0,diffuseWind);
  let intensity = (0.61+1.04*spray)*survival*shine*transmission*visibility
                * taper*(0.17+ray.x*ray.x+0.41*spout)*breakup*1.46/(1.0+6.62*diffuseWind);
  let tint = mix(vec3f(1.0,0.21,0.043),vec3f(1.0,0.53,0.29),excitation*ray.z);
  let hue = mix(tint,vec3f(1.0,0.49,0.32),arch*0.78);
  // Ionized gas on the crest emits bluer light than the falling
  // sheath. Let each pressure pulse heat its leading edge first.
  let heated = smoothstep(0.13,0.72,crestLight)*smoothstep(0.0,0.083,f.optics.w);
  let ember = mix(vec3f(0.56,1.03,1.58),vec3f(1.41,0.46,0.16),orbitHeat*orbitHeat);
  let ion = mix(ember,vec3f(0.37,1.02,1.94),heated*smoothstep(0.12,0.74,orbitHeat));
  let hot = mix(hue,ion,smoothstep(0.09,0.86,crestLight));
  return Strand(clip,vec4f(width*edge,u,age,ray.x+seed.y),hot*intensity,exposure,path,width);
}

// Interpolate consecutive samples at the strand's own depth. Each
// weight is nonnegative, including when the depth lies outside the
// sampled interval. Quantizing the column must never brighten the hull.
fn transmission(coord:vec2f,depth:f32,hull:f32) -> f32 {
  let profile = min(vec4f(hull),textureSampleLevel(strandGas,linearRepeat,coord,0.0));
  let start = vec4f(HULL_DEPTH,STRAND_DEPTHS.xyz);
  let t = smoothstep(start,STRAND_DEPTHS,vec4f(depth));
  return dot(vec4f(hull,profile.xyz),vec4f(1.0,t.xyz)-t)+profile.w*t.w;
}

// Interpolate the physical offset and radius before normalizing.
// Otherwise a taper pulls the core along each triangle diagonal.
fn crossSection(s:Strand) -> f32 {
  return s.params.x/max(0.000001,s.radius);
}

@fragment fn fs(s:Strand) -> @location(0) vec4f {
  let w = crossSection(s);
  let width = min(1.0,fwidth(w));
  let gradient = fwidth(s.params.y);
  // A projected strip can cover the lens after its core has turned
  // away. Cull unlit fragments and tails below the normal range
  // of the half-float target before sampling either gas volume.
  if (max(s.light.r,s.light.b)<1.0/16384.0) {return vec4f(0.0);}
  // The nearest bright arc is beyond the hull. Its light must pass
  // through the same gas, even when no spacecraft is in view.
  let pixel = s.clip.xy/vec2f(f.right.w*f.front.w,f.front.w);
  let edgeUV = 0.5/vec2f(textureDimensions(nearGas));
  let coord = clamp(pixel,edgeUV,vec2f(1.0)-edgeUV);
  let foreground = textureSampleLevel(nearGas,linearRepeat,coord,0.0);
  let through = transmission(coord,s.distance,foreground.a);
  let light = s.light*through;
  if (s.params.z<0.0) {
    let intensity = exp2(-7.4*s.params.x*s.params.x-15.1*s.params.y*s.params.y);
    return vec4f(light*intensity,0.0);
  }
  let t = s.params.y;
  let phase = s.params.w;
  let age = s.params.z;
  let uv = vec3f(phase+1.12*t-0.49*age,0.155*w,phase+0.098*age+0.242*t);
  // Match the turbulence bandwidth to the projected width. Preserve
  // subpixel energy without letting the narrow cores break into dots.
  let lod = log2(max(1.0+1.22*s.sweep,max(0.15*width,1.04*gradient)*f32(textureDimensions(vapor).x)));
  let flow = textureSampleLevel(vapor,linearRepeat,uv,lod)-vec4f(0.5);
  // A resolved front breaks into narrower curls. Use the existing
  // second octave to pick up their hot edges and cooler voids.
  let resolved = (1.0-smoothstep(0.009,0.042,width))*(1.0-0.78*s.sweep);
  let warp = vec3f(4.57,5.95,4.1)*uv+0.106*flow.yzx;
  let sub = textureSampleLevel(vapor,linearRepeat,warp,lod+0.61+0.43*s.sweep-0.19*resolved)-vec4f(0.5);
  let edge = w+1.12*flow.y+0.28*sub.z;
  let filament = flow.x+0.59*sub.w+0.63*edge;
  let current = exp2(-48.2*filament*filament);
  let d = edge*edge;
  let hotSide = 0.88*sub.x+0.57*sub.y+0.41*flow.w+0.34*edge;
  let heat = (12.3*flow.x+6.17*sub.y+5.2*sub.w+4.4*flow.w)*1.12+3.54*(current-0.41)
           + resolved*(1.43*exp2(-87.0*hotSide*hotSide)+2.11*sub.z-0.71);
  let strength = 0.98*exp2(clamp(heat-1.35+0.8*s.sweep,-10.0,5.3))*(1.0-smoothstep(0.57,1.0,abs(w)));
  let aa = inverseSqrt(1.0+65.0*width*width);
  let falloff = 0.46*aa*exp2(-77.0*aa*aa*d)+0.4*exp2(-6.4*d);
  let diffuse = 0.122*exp2(-6.2*w*w+6.6*flow.z+resolved*(3.8*sub.x-0.52));
  let knots = smoothstep(0.12,0.51,sub.w+0.41*flow.w);
  let hot = smoothstep(0.042,0.7,strength*falloff*light.r);
  let core = mix(vec3f(1.0),vec3f(1.0,1.44,1.88),hot);
  // The lit thread rides inside a cooler sheath. Let dense gas absorb
  // the far disk even where the inner filaments glow almost white.
  let gas = smoothstep(-0.084,0.36,0.48*flow.z+sub.y-0.39*flow.y+0.08);
  let body = exp2(-5.56*d)*(1.0-smoothstep(0.51,1.0,abs(w)));
  let column = 1.32*light.r/(0.53+light.r);
  let depth = body*(0.21+1.6*gas)*column*(1.0-0.74*s.sweep);
  let opacity = 1.0-exp2(-1.52*depth);
  let glow = light*(diffuse+falloff*strength*(1.0+2.7*knots)*core);
  // Source-over removes a fraction of the entire disk integral.
  // Restore the light emitted on our side. Past the hull we know
  // transmission at four depths, so estimate the intervening emission
  // with the mean source color of the remaining column.
  var ahead = foreground.rgb;
  if (foreground.a>through && opacity>0.0) {
    let disk = textureSampleLevel(diskGas,linearRepeat,coord,0.0);
    let fraction = min(1.0,(foreground.a-through)/max(1.0/255.0,foreground.a-disk.a));
    ahead += max(disk.rgb-ahead,vec3f(0.0))*fraction;
  }
  return vec4f(glow*(1.0-0.5*opacity)+opacity*ahead,opacity);
}
