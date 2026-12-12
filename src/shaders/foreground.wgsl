// Integrate the incoming half of each curved ray in a single depth order.
// No infinite sheet at zero inclination. Gas along a grazing ray absorbs
// light from deeper layers as well as all higher-order lensed images.
// d²p/dλ² = -3 b² p / (2 r⁵), and |dp/dλ|² = 1 + b²/r³.
fn atmosphere(radial:vec3f,tangent:vec3f,dr:f32,b:f32,invR:f32,pixel:f32) -> VolumeSample {
  let clear = vec4f(0.0,0.0,0.0,1.0);
  let empty = VolumeSample(clear,clear);
  let eye = f.eye.xyz;
  let outer = 14.55;
  let lowAngle = b*max(0.0,1.0/outer-invR);
  // y/r is a sinusoid in orbital angle. If both endpoints clear
  // the atmosphere on the same side so does the entire near arc.
  let firstY = cos(lowAngle)*radial.y+sin(lowAngle)*tangent.y;
  if (dr>=0.0 && invR<1.0/outer) {return empty;}
  // Proximity determines the resolved gas, independent of flight controls.
  let observer = 1.0/invR;
  let proximity = smoothstep(2.1,3.14,observer)*(1.0-smoothstep(13.6,17.2,observer));
  let local = proximity*(1.0-smoothstep(0.125,0.205,abs(radial.y)));
  let ceiling = 0.12+0.04*local;
  if (min(firstY,tangent.y)>ceiling || max(firstY,tangent.y)<-ceiling) {return empty;}

  let grav = -1.5*b*b;
  let L = (radial.z*tangent.x-radial.x*tangent.z)*b;
  var p = eye;
  var v = dr*radial+(b*invR)*tangent;
  var r = 1.0/invR;
  var g = grav/(r*r*r*r*r);
  var dist = 0.0;
  var prev = 0.0;
  var moment = 0.0;
  var light = vec3f(0.0);
  var transmit = 1.0;
  var foreground = clear;
  // Chase coordinates use a miniature hull. Set its optical distance
  // within the gas, and stop integrating the nearer column at that depth.
  let shipDepth = 0.068/invR;
  let display = 2.0*f.up.w/f.front.w;
  for (var i=0; i<108; i++) {
    let away = dot(p,v);
    let depth = dot(p,radial);
    // A ray inside the clearing may still turn and return through gas.
    // Only inward rays below the critical impact are lost to the horizon.
    if ((r<2.35 && away<0.0 && b<BC) || depth<0.0 || (away>=0.0 && r>outer) || transmit<0.002) { break; }
    let h = p.y/r;
    let skin = abs(h);
    let core = 1.0-smoothstep(5.4,8.44,r);
    let extent = 0.068+0.036*core;
    // Skip empty local space above the pressure envelope while
    // retaining the full integration domain in the distant gas.
    let fine = 1.0-smoothstep(0.17,0.4,dist/r);
    let cutoff = mix(extent,0.056+0.011*core,fine);
    let region = local*(1.0-smoothstep(0.19,0.35,dist/r));
    let outside = max(max((skin-cutoff)*r,r-outer),2.37-r);
    let inPlume = region>0.0001 && skin>0.004 && skin<0.152 && r>2.37 && r<outer;
    // Use a continuous step size. Avoid noisy world-space shell boundaries
    // from rounding to a fixed distance or randomly shifting ray origins.
    // Integrate the thin core more closely than the dilute outflow.
    // Follow normalized height, which also changes as the radius falls.
    let slope = v.y-h*away/r;
    let thin = 1.0-smoothstep(0.015,0.063,skin);
    let angularStep = r*(0.032+0.012*(1.0-thin)-0.008*fine)*inverseSqrt(1.0+35.0*slope*slope);
    // Spend the most samples on gas between the lens and hull.
    let baseline = min(angularStep,0.037+dist*0.045);
    let step = min(0.19*r,max(baseline,0.83*outside));
    let plumeStep = min(angularStep,0.0051*r+dist*0.069);
    var ds = mix(step,plumeStep,region);
    if (i==0) { ds *= 0.5; }
    if ((outside<0.0 || inPlume) && dist>0.004*r) {
      let uv = polar(p.xz,r);
      let base = column(uv);
      let air = transport(vec3f(uv,0.5+h/0.24));
      // Inner orbital shear increases the projected radial frequency.
      // Match the native photosphere on distant rays. For local gas
      // the coarser integral alone resolves the foreground.
      let arc = max(dist*mix(display,pixel,fine),ds*0.009)/r;
      let shear = 2.81/(r*sqrt(r));
      let level = log2(max(1.0,1780.0*arc*(1.0+fine*(13.2*shear+1.11*abs(slope)))));
      let edge = (1.0-smoothstep(0.66*cutoff,cutoff,skin))*smoothstep(0.0,0.36,depth/r);
      // Resolve the space between eruptions at the altitude of the hull.
      // At the midplane a continuous dense layer reaches the camera.
      let clumps = smoothstep(0.008,0.023,skin)*(1.0-smoothstep(0.048,0.14,dist/r));
      let cover = edge*smoothstep(0.004,0.016,dist/r)*(1.0-0.86*clumps);
      var source = vec4f(0.0);
      if (skin<cutoff && cover>0.0) {
        let incidence = 1.0-smoothstep(0.009,0.28,abs(v.y));
        // L/r is the beam's azimuthal component. Long sightlines
        // aligned with the flow can see eddies well beyond the hull.
        let aligned = proximity*smoothstep(0.36,0.81,abs(L)/r);
        let cell = plasma(uv,r,h,base,air,level,1.0,fine,incidence,0.0,aligned);
        source = vec4f(cell.rgb,1.0)*(cell.a*cover);
      }
      if (inPlume) {
        let angle = ds/(r*r);
        let rayStep = vec3f(L*angle,away*angle,ds*slope*sign(h)/r);
        let weight = region*smoothstep(0.008,0.036,dist/r);
        source += eruption(uv,r,h,base,air,max(0.0,level-1.0),weight,rayStep);
      }
      let cellWidth = 0.5*(prev+ds);
      let tau = cellWidth*bounds(r)*source.a;
      let opacity = 1.0-exp2(-tau);
      let color = transmit*source.rgb/max(1e-7,source.a);
      if (dist-0.5*prev<shipDepth) {
        var through = 1.0-opacity;
        if (dist+0.5*ds>shipDepth) {
          through = exp2(-tau*((shipDepth-dist+0.5*prev)/cellWidth));
        }
        foreground = vec4f(light+(1.0-through)*color,transmit*through);
      }
      let emission = opacity*color;
      light += emission;
      moment += emission.r*r;
      transmit *= 1.0-opacity;
    }
    prev = ds;
    dist += ds;
    v += 0.5*ds*g*p;
    p += ds*v;
    r = max(0.1,length(p));
    g = grav/(r*r*r*r*r);
    v += 0.5*ds*g*p;
  }
  let radius = clamp(moment/max(1e-6,light.r),2.35,outer);
  let gain = f.look.z*clamp(1.0-0.105*L,0.53,1.58);
  let nearGas = vec4f(spectral(foreground.rgb,observer,L)*gain,foreground.a);
  return VolumeSample(vec4f(spectral(light,radius,L)*gain,transmit),nearGas);
}
