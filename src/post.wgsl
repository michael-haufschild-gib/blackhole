struct Frame {
  eye: vec4f,
  right: vec4f,
  up: vec4f,
  front: vec4f,
  look: vec4f,
  flight: vec4f,
  drivesA: vec4f, // drive positions, or Pilot windscreen light in x
  drivesB: vec4f,
  optics: vec4f,  // ship visible, speed, fraction of screen height, surge

}
@group(0) @binding(0) var<uniform> f: Frame;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var second: texture_2d<f32>;
@group(0) @binding(3) var nearGas: texture_2d<f32>;
@group(0) @binding(4) var bilinear: sampler;

// #include "shaders/haze.wgsl"

fn tap(p: vec2f) -> vec3f {
  return textureSampleLevel(source,bilinear,p,0.0).rgb;
}

@fragment fn copyMip(@location(0) uv: vec2f) -> @location(0) vec4f {
  return textureSampleLevel(source,bilinear,uv,0.0);
}

fn filter4(p: vec2f, d: vec2f) -> vec3f {
  let k = vec2f(d.x,-d.y);
  return (tap(p+d)+tap(p-d)+tap(p+k)+tap(p-k))*0.25;
}

fn tent(uv: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(source));
  // At any fractional texel offset p the 1-2-1 kernel spans four
  // texels, with weights (1-p, 2-p, 1+p, p)/4. Sample each pair
  // bilinearly. Retain that phase for odd and one-pixel levels.
  let texel = uv*size-0.5;
  let phase = fract(texel);
  let b = 1.0 + 2.0*phase;
  let a = 4.0-b;
  let start = floor(texel) + 0.5;
  let lo = (start - (1.0-phase)/a)/size;
  let hi = (start + 1.0 + phase/b)/size;
  let top = a.x*tap(lo) + b.x*tap(vec2f(hi.x,lo.y));
  let bottom = a.x*tap(vec2f(lo.x,hi.y)) + b.x*tap(hi);
  return (a.y*top + b.y*bottom)*0.0625;
}

fn scatterEnergy(energy: vec3f) -> vec4f {
  // Softly limit bright knots as they spread into each wider level.
  // Keep the original mean in alpha for the local contrast filter.
  let peak = mix(energy.rrr,energy,0.54);
  return vec4f(energy/(vec3f(1.0)+0.105*peak),energy.r);
}

@fragment fn down(@location(0) uv: vec2f) -> @location(0) vec4f {
  return scatterEnergy(tent(uv));
}

// On eight-bit WebGL targets, rounding at each level can turn
// small interpolation errors into bands. Keep all nine taps there.
@fragment fn down8(@location(0) uv: vec2f) -> @location(0) vec4f {
  let d = 1.0/vec2f(textureDimensions(source));
  let x = vec2f(d.x,0.0);
  let y = vec2f(0.0,d.y);
  let energy = (tap(uv)*4.0 + filter4(uv,d)*4.0
         + (tap(uv+x)+tap(uv-x)+tap(uv+y)+tap(uv-y))*2.0)*0.0625;
  return scatterEnergy(energy);
}

@fragment fn up(@location(0) uv: vec2f) -> @location(0) vec4f {
  // Reconstruct with the same tent on expansion. Spaced diagonal
  // taps would make four bright copies of each small highlight.
  let energy = tent(uv);
  // Fixed-function blending adds the result to the existing level.
  return vec4f(energy,0.0);
}

fn film(x: vec3f) -> vec3f {
  // A fitted ACES curve (Narkowicz), with a soft exposure trim.
  // Preserve faint stars and extend the shoulder for hot plasma.
  let v = x*(vec3f(0.484)+vec3f(0.057)/(x+vec3f(0.071)));
  let tone = 0.988*(v*(2.51*v+0.03))/(v*(2.43*v+0.59)+0.14);
  return sqrt(clamp(tone,vec3f(0.0),vec3f(1.0)));
}

// Opposite pairs span the two diameters of the nozzle ring. Their
// signed projected area falls to zero edge-on and reverses at the nose.
// Scale the fade by the face-on area so zoom and roll leave it alone.
fn driveFacing() -> f32 {
  let a = f.drivesA.xy-f.drivesB.xy;
  let b = f.drivesA.zw-f.drivesB.zw;
  let area = (a.x*b.y-a.y*b.x)*f.right.w;
  let diameter = 0.818*f.optics.z;
  return smoothstep(0.0,0.4*diameter*diameter,area);
}

fn glint(uv: vec2f, point: vec2f, scale: vec2f, pixel: f32) -> vec3f {
  let p = (uv-point)*scale;
  let d2 = dot(p,p);
  if (d2>0.26) {return vec3f(0.0);}
  // Integrate the narrow streak over a pixel. Convolve each drive
  // core with a pixel-width footprint of the same variance.
  let bounds = 335.0*(vec2f(p.y)+vec2f(-0.5,0.5)*pixel);
  let cdf = sign(bounds)*(vec2f(1.0)-exp(-abs(bounds)));
  let streak = 1.2*exp(-9.0*abs(p.x))*(cdf.y-cdf.x)/(335.0*pixel);
  let blur = pixel*pixel/6.0;
  let sharp = 1.0/(1.0+2150.0*blur);
  let soft = 1.0/(1.0+508.0*blur);
  let veil = 0.123*exp(-d2*42.0) + 1.14*soft*exp(-d2*508.0*soft);
  let core = 1.12*sharp*exp(-d2*2150.0*sharp);
  let light = vec3f(0.081,0.228,1.0)*(veil+streak) + vec3f(0.18,0.83,1.0)*core;
  return light;
}

@fragment fn finish(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = 2.0*uv-1.0;
  let dims = vec2f(textureDimensions(source));
  let scatter = textureSampleLevel(second,bilinear,uv,0.0);
  let bloom = scatter.rgb;
  let glow = bloom/(vec3f(1.0)+0.48*bloom);
  let halo = glow*vec3f(1.01,0.942,1.06);
  let lens = max(0.32,1.0-0.206*dot(p,p)-0.078*dot(p*p,p*p));
  let focal = textureSampleLevel(source,bilinear,uv,0.0);
  let craft = focal.a;
  var color = focal.rgb;
  // The descent has no vehicle, gas or exterior light floor. Keep
  // true black while crossing the horizon.
  if (f.optics.x < 0.0) {
    // Keep the catchlights sharp and the eyes dark, even in the
    // reflected light of the halo. The singer writes coverage to A.
    let response = mix(0.42,0.016+0.042*smoothstep(0.2,1.1,color.g),focal.a);
    let radiance = color+glow*(response*f.look.y);
    let linear = max(vec3f(0.0),radiance*(1.47*f.look.x*lens));
    return vec4f(film(linear),1.0);
  }

  // Suppress spill around exposed struts. A foreground eruption
  // covers the hull and the background with the same luminous gas.
  let hub = 0.25*(f.drivesA.xy+f.drivesA.zw+f.drivesB.xy+f.drivesB.zw);
  let offset = abs(uv-hub)*vec2f(f.right.w,1.0);
  let nearby = f.optics.x>0.5 && max(offset.x,offset.y)<1.25*f.optics.z+0.023;
  var visible = 1.0;
  if (nearby || craft>0.0) {
    visible = chaseHaze(hub,1.0/max(1e-7,f.optics.z*f.up.w)).a;
  }
  let silhouette = craft*visible;
  let occlusion = smoothstep(0.0,0.85,silhouette);
  color /= vec3f(1.0)+3.0*silhouette*(1.0-smoothstep(0.0,0.85,craft))*color;

  // Reuse the half-resolution mean from the first bloom level to bring out
  // small structures without a second set of neighborhood texture reads.
  let detail = (focal.r - scatter.a)/(0.15 + scatter.a + focal.r);
  let relief = (focal.r - bloom.r)/(0.38 + bloom.r + focal.r);
  color *= exp2((1.0-silhouette)*(1.02*detail+1.38*relief));
  // A narrow warm halo close to the brightest filaments, over a broad,
  // neutral veil. Neither is keyed to the orbital clock or a metered image.
  let scattering = (0.334-0.062*f.flight.y)*(1.0-0.946*occlusion);
  let warm = vec3f(0.85,0.31,0.152)*scatter.a/(1.0+scatter.a);
  color += (halo+warm)*scattering*f.look.y;
  let proximity = 1.0-smoothstep(3.2,9.2,length(f.eye.xyz));
  color *= f.look.x*lens*(1.045+0.16*f.flight.y)*exp2(-1.22*proximity);
  let heat = smoothstep(0.09,0.68,color.r)*(1.0-0.34*f.flight.y);
  color *= mix(vec3f(0.934,0.975,1.14),vec3f(1.486,1.028,0.724),heat);
  // Drive diffraction and Pilot glass are lens sources. Keep their
  // response at the launch setting and expose both with the scene.
  let lensGain = f.look.x/0.35;
  if (nearby) {
    // The four cores share one optical scale. Once the individual
    // nozzles resolve, let their own bloom take over from the flare.
    let close = smoothstep(0.103,0.293,f.optics.z);
    let spread = f.optics.z*(1.0-0.154*close) + min(0.028,14.0/f.front.w);
    let scale = vec2f(f.right.w,1.0)/spread;
    let pixel = 1.0/(spread*f.front.w);
    let light = glint(uv,f.drivesA.xy,scale,pixel)+glint(uv,f.drivesA.zw,scale,pixel)
              + glint(uv,f.drivesB.xy,scale,pixel)+glint(uv,f.drivesB.zw,scale,pixel);
    let resolved = smoothstep(0.0,9.0,f.optics.z*f.front.w);
    let gain = driveFacing()*(1.0-0.476*close)*(1.0+0.086*unresolved(f.optics.z*f.front.w,length(f.eye.xyz)));
    color += receding(light,f.eye.w)*gain*visible*(0.31+0.69*resolved)*(0.66+0.38*f.flight.x+0.88*f.flight.y)*f.look.y*lensGain;
  }
  if (f.optics.z==0.0 && f.drivesA.x>0.0) {
    // A grazing reflection on the curved lower edge of the Pilot
    // windscreen. Leave the central sightline and the sky untouched.
    let edge = p.y+0.38*p.x*p.x+0.16*p.x;
    let veil = smoothstep(0.24,1.47,edge);
    let lip = smoothstep(0.84,1.06,p.y+0.13*p.x*p.x);
    color += vec3f(0.067,0.012,0.002)*f.drivesA.x*(0.71*veil+0.29*lip)*lensGain;
  }
  let coord = uv*dims;
  let grain = fract(52.982*fract(dot(coord,vec2f(0.06711056,0.00583715))));
  let raw = film(color);
  let stock = raw*vec3f(1.0,0.998,0.987) + vec3f(0.0,0.08,0.11)*(1.0-raw.r)*smoothstep(0.0,0.35,raw.b);
  let shadows = 1.0-smoothstep(0.0,0.35,raw.g);
  let contrast = 0.66+0.34*smoothstep(0.025,0.49,raw.g);
  // Let an unlit ray in the shadow become absolute black as we
  // leave the inner edge of the disk. Exposed gas retains its grain.
  let rim = smoothstep(2.08,3.04,length(f.eye.xyz));
  let floor = max(rim,smoothstep(0.0,0.12,raw.r));
  // Avoid amplifying subpixel drive reflections into fluctuating
  // 1–2 count halos across the unlit sky at the very end.
  let toe = max(rim,smoothstep(0.0,0.042,max(raw.r,max(raw.g,raw.b))));
  // Dither the last fraction of a display level with the same
  // stationary grain. A fully unlit pixel still quantizes to zero.
  let dither = min(floor,max(0.0039,floor*(0.005+0.005*raw.r)));
  let paper = vec3f(0.01,0.018,0.027)*shadows*floor + vec3f(grain-0.5)*dither;
  let mapped = stock*contrast*toe + paper;
  return vec4f(mapped,1.0);
}
