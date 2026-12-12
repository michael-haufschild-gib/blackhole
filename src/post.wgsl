struct Frame {
  eye: vec4f,
  right: vec4f,
  up: vec4f,
  front: vec4f,
  look: vec4f,
  flight: vec4f,
  drivesA: vec4f,
  drivesB: vec4f,
  optics: vec4f,  // ship visible, tracking shot, fraction of screen height, surge

}
@group(0) @binding(0) var<uniform> f: Frame;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var second: texture_2d<f32>;
@group(0) @binding(3) var nearGas: texture_2d<f32>;
@group(0) @binding(4) var bilinear: sampler;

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

@fragment fn down(@location(0) uv: vec2f) -> @location(0) vec4f {
  let d = 1.0/vec2f(textureDimensions(source));
  let x = vec2f(d.x,0.0);
  let y = vec2f(0.0,d.y);
  let energy = (tap(uv)*4.0 + filter4(uv,d)*4.0
         + (tap(uv+x)+tap(uv-x)+tap(uv+y)+tap(uv-y))*2.0)*0.0625;
  return vec4f(energy,1.0);
}

@fragment fn up(@location(0) uv: vec2f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(source));
  let d = vec2f(1.87,1.34)/size;
  let energy = 0.32*tap(uv)+0.68*filter4(uv,0.88*d);
  let local = textureSampleLevel(second,bilinear,uv,0.0).rgb;
  // A phone's smallest levels span a large fraction of the frame.
  // Taper the far tail of the scattering kernel in angular space.
  let radius = smoothstep(4.0,26.0,min(size.x,size.y));
  let scatter = vec3f(0.46,0.51,0.53)+radius*vec3f(0.315,0.278,0.265);
  return vec4f(mix(local,energy,scatter),local.r);
}

fn film(x: vec3f) -> vec3f {
  // Long shoulder for the folds within the hot gas. Only the hottest
  // current sheets reach white, even when viewed along the disk.
  let tone = (x*(1.048*x+0.034))/(x*(x+0.712)+0.064);
  return sqrt(clamp(tone,vec3f(0.0),vec3f(1.0)));
}

fn glint(uv: vec2f, point: vec2f) -> vec3f {
  // The optics impose a minimum apparent spot size on distant engines.
  let p = (uv-point)*vec2f(f.right.w,1.0)/max(f.optics.z,0.084-0.030*f.flight.y);
  let d2 = dot(p,p);
  if (d2>0.26) {return vec3f(0.0);}
  let veil = 0.21*exp(-d2*42.0) + 1.85*exp(-d2*615.0);
  let streak = 1.2*exp(-13.0*abs(p.x)-278.0*abs(p.y));
  let core = 2.15*exp(-d2*2150.0);
  let light = vec3f(0.081,0.228,1.0)*(veil+streak) + vec3f(0.18,0.83,1.0)*core;
  // The gas between the engine and lens attenuates its entire flare.
  return light*textureSampleLevel(nearGas,bilinear,point,0.0).a;
}

@fragment fn finish(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = 2.0*uv-1.0;
  let dims = vec2f(textureDimensions(source));
  let scatter = textureSampleLevel(second,bilinear,uv,0.0);
  let bloom = scatter.rgb;
  let glow = bloom/(vec3f(1.0)+0.42*bloom);
  let halo = glow*vec3f(0.934,0.898,1.027);
  let lens = max(0.32,1.0-0.206*dot(p,p)-0.078*dot(p*p,p*p));
  let glass = f.optics.y;
  let focal = textureSampleLevel(source,bilinear,uv,0.0);
  let craft = focal.a;
  var color = focal.rgb;

  // Suppress spill around exposed struts. A foreground eruption
  // covers the hull and the background with the same luminous gas.
  var silhouette = craft;
  if (craft>0.0) {
    silhouette *= textureSampleLevel(nearGas,bilinear,uv,0.0).a;
  }
  let occlusion = smoothstep(0.0,0.85,silhouette);
  color /= vec3f(1.0)+3.0*silhouette*(1.0-smoothstep(0.0,0.85,craft))*color;

  // Reuse the half-resolution mean from the first bloom level to bring out
  // small structures without a second set of neighborhood texture reads.
  let detail = (focal.r - scatter.a)/(0.15 + scatter.a + focal.r);
  let relief = (focal.r - bloom.r)/(0.38 + bloom.r + focal.r);
  color *= exp2((1.0-silhouette)*(1.33*detail+1.24*relief));
  // A narrow warm halo close to the brightest filaments, over a broad,
  // neutral veil. Neither is keyed to the orbital clock or a metered image.
  let scattering = (0.163+0.159*glass+0.034*f.flight.y)*(1.0-0.946*occlusion);
  let warm = vec3f(0.87,0.21,0.112)*scatter.a/(1.0+scatter.a);
  color += (halo+warm)*scattering*f.look.y;
  let proximity = 1.0-smoothstep(3.2,9.2,length(f.eye.xyz));
  color *= f.look.x*lens*(1.045+1.14*glass+0.16*f.flight.y)*exp2(-1.22*proximity);
  let heat = smoothstep(0.09,0.68,color.r)*(1.0-0.44*glass-0.34*f.flight.y);
  color *= mix(vec3f(1.0,0.987,1.055),vec3f(1.59,1.012,0.83),heat);
  if (f.optics.x>0.5) {
    let light = glint(uv,f.drivesA.xy)+glint(uv,f.drivesA.zw)
              + glint(uv,f.drivesB.xy)+glint(uv,f.drivesB.zw);
    color += light*(0.47+0.35*glass+0.38*f.flight.x+0.78*f.flight.y)*f.look.y;
  }
  let coord = uv*dims;
  let grain = fract(52.982*fract(dot(coord,vec2f(0.06711056,0.00583715))));
  let raw = film(color);
  let stock = raw*vec3f(1.0,0.998,0.988) + vec3f(0.0,0.08,0.11)*(1.0-raw.r)*smoothstep(0.0,0.35,raw.b);
  let shadows = 1.0-smoothstep(0.0,0.35,raw.g);
  let contrast = 0.70+0.30*smoothstep(0.025,0.49,raw.g);
  let mapped = stock*contrast + (vec3f(0.01,0.018,0.027)+vec3f(0.027,0.036,0.045)*glass)*shadows
             + vec3f(grain-0.5)*(0.009+0.009*raw.r);
  return vec4f(mapped,1.0);
}
