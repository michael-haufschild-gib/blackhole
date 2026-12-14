// The lens crosses the first few depth cells faster than a pixel moves
// across them. Resolve the chord through the co-orbiting eddies, using
// the same azimuth, log radius and height coordinates as turbulence().
fn chordScale(step:vec3f) -> f32 {
  let path = vec3f((22.0/TAU)*step.x-(0.51/1.89)*step.y,
                   (4.7/1.89)*step.y+1.1*step.z,5.35*step.z);
  // vaporLevel compensates for the lower resolution compact texture.
  return 128.0*length(path);
}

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
  // Estimate the local environment within one plume scale. Limit the
  // column to this face of the disk until we actually submerge. This
  // shields the coronal arcs and supplies the haze at the camera.
  let altitude = abs(radial.y);
  let descent = max(0.001,-sign(radial.y)*v.y);
  let clearance = min(0.068,0.44*altitude/descent);
  let above = smoothstep(0.004,0.024,altitude);
  let localDepth = mix(0.068,clearance,above)*observer;
  // Compare apparent angular travel at the eye and the leading gas.
  // Compact volumes lose one mip to their lower base resolution.
  let compact = textureDimensions(vapor).x==64u;
  let relative = abs(4.0*f.optics.y*sqrt(1.0-invR)-2.81*sqrt(invR))*invR;
  let speed = cameraTravel()*mix(select(0.19,0.48,compact),1.0,smoothstep(0.125,0.24,relative));
  let resolvedMip = select(0.47,1.47,compact);
  let scale = chordScale(vec3f(L*invR,dr,v.y-radial.y*dr));
  let display = 2.0*f.up.w/f.front.w;
  // Once dist exceeds 0.35 outer radii, every remaining point in
  // the disk is beyond the plume. Only the thinner atmosphere remains.
  let plumeEnd = select(0.35*outer,0.0,local<=0.0001);
  let side = sign(tangent.y);
  for (var i=0; i<108; i++) {
    let away = dot(p,v);
    let depth = dot(p,radial);
    // A ray inside the clearing may still turn and return through gas.
    // Only inward rays below the critical impact are lost to the horizon.
    if ((r<2.35 && away<0.0 && b<BC) || depth<0.0 || (away>=0.0 && r>outer) || transmit<0.005) { break; }
    let h = p.y/r;
    // The remaining directions are positive combinations of p and
    // tangent. Stop if both now clear the same face of the disk.
    let limit = select(0.16,0.11,dist>=plumeEnd);
    if (min(side*h,abs(tangent.y))>limit) {break;}
    let skin = abs(h);
    let core = 1.0-smoothstep(5.4,8.44,r);
    let extent = 0.068+0.036*core;
    // Skip empty local space above the pressure envelope while
    // retaining the full integration domain in the distant gas.
    let range = dist/r;
    let fine = 1.0-smoothstep(0.17,0.4,range);
    let cutoff = mix(extent,0.056+0.011*core,fine);
    let near = 1.0-smoothstep(0.19,0.35,range);
    let region = local*near;
    let outside = max(max((skin-cutoff)*r,r-outer),2.37-r);
    let inPlume = dist>0.008*r && region>0.0001 && skin>0.004 && skin<0.152 && r>2.37 && r<outer;
    // Use a continuous step size. Avoid noisy world-space shell boundaries
    // from rounding to a fixed distance or randomly shifting ray origins.
    // Integrate the thin core more closely than the dilute outflow.
    // Follow normalized height, which also changes as the radius falls.
    let slope = v.y-h*away/r;
    let thin = 1.0-smoothstep(0.015,0.063,skin);
    let angularStep = r*(0.032+0.012*(1.0-thin)-0.008*fine)*inverseSqrt(1.0+35.0*slope*slope);
    // Keep the ray grid fixed as emission fades with altitude. Blending
    // the skip distance by local sweeps samples through the entire disk.
    // Skip empty space above the plume ceiling plus one hull column.
    let gap = min(0.19,0.68*(skin-0.22))*r;
    let plumeStep = max(gap,min(angularStep,0.0051*r+dist*0.069));
    // At full plume weight we are inside 0.19 r. The grazing
    // extension starts farther out, so the stride is exactly plumeStep.
    let weight = proximity*near;
    var ds = plumeStep;
    if (weight<1.0) {
      let baseline = min(angularStep,0.037+dist*0.045);
      let step = min(0.19*r,max(baseline,0.83*outside));
      let spacing = 1.0+1.07*proximity*smoothstep(0.195,0.315,range)
                       *(1.0-0.52*smoothstep(0.083,0.24,abs(slope)));
      ds = mix(step,plumeStep,weight)*spacing;
    }
    if (i==0) { ds *= 0.5; }
    if ((outside<0.0 || inPlume) && (dist>0.004*r || above<1.0)) {
      let uv = polar(p.xz,r);
      let base = column(uv);
      let air = transport(vec3f(uv,0.5+h/0.24));
      // A grazing ray cuts across many shearing orbits. Estimate its
      // footprint at the integration resolution and widen it only beyond
      // the foreground plumes. This also resolves the bright near ridge
      // in a distant view where an orbital lane foreshortens to a line.
      let angle = abs(slope);
      // The first widening starts at 0.186 r. Where fine is one
      // both corrections vanish and the full pixel footprint applies.
      var footprint = pixel;
      var shallow = 0.0;
      var distant = 0.0;
      if (fine<1.0) {
        shallow = proximity*smoothstep(0.186,0.441,range)*(1.0-smoothstep(0.07,0.26,angle));
        distant = (1.0-proximity)*smoothstep(0.3,0.84,range)*(1.0-smoothstep(0.08,0.42,angle));
        footprint = mix(display,pixel,max(fine,distant));
      }
      let arc = max(dist*footprint,ds*0.009)/r;
      let orbit = orbitAt(uv,r);
      let level = log2(max(1.0,1780.0*arc*(1.0+fine*(13.2*orbit.speed+1.11*angle))))
                + 3.32*shallow + 2.64*distant;
      // L/r is the beam's azimuthal component. Long sightlines
      // aligned with the flow can see eddies well beyond the hull.
      let recede = smoothstep(0.075,0.16,range);
      let aligned = proximity*smoothstep(0.36,0.81,abs(L)/r);
      let cellWidth = 0.5*(prev+ds);
      // The hull's contact and gaps between plumes end by 0.14 r.
      // Once recede reaches one at 0.16 r, shutter widens nothing.
      var cover = (1.0-smoothstep(0.66*cutoff,cutoff,skin))*smoothstep(0.0,0.36,depth/r);
      var close = 0.0;
      var shutter = 0.0;
      var sampleLevel = max(0.0,level);
      var power = 1.0+0.23*(shallow+distant);
      if (recede<1.0) {
        let clumps = smoothstep(0.008,0.023,skin)*(1.0-smoothstep(0.048,0.14,range));
        let open = smoothstep(0.004,0.016,range);
        cover *= mix(1.0,open*(1.0-0.86*clumps),above);
        close = (1.0-smoothstep(0.047,0.11,range))*smoothstep(0.156,0.41,angle);
        // Widen the sample where parallax sweeps across a depth cell.
        let chord = scale*(cellWidth/r);
        shutter = speed*(1.0-recede)*log2(max(1.0,chord));
        sampleLevel = max(level,shutter*smoothstep(0.004,0.016,skin)*(0.8+0.2*core));
        // Replacing sharp heat peaks with a mean would lose light
        // under the exponential transfer. Restore the missing power.
        let variance = max(0.0,sampleLevel-max(level,resolvedMip));
        power += 2.24*variance;
      }
      var source = vec4f(0.0);
      if (skin<cutoff && cover>0.0) {
        let incidence = 1.0-smoothstep(0.009,0.28,abs(v.y));
        let cell = plasma(uv,orbit,h,base,air,sampleLevel,1.0,fine,incidence,0.0,aligned,recede,close);
        source = vec4f(cell.rgb*power,1.0)*(cell.a*cover);
      }
      if (inPlume) {
        let angle = ds/(r*r);
        let rayStep = vec3f(L*angle,away*angle,ds*slope*sign(h)/r);
        let strength = region*smoothstep(0.008,0.036,range);
        let steep = (1.0-recede)*smoothstep(0.14,0.31,abs(slope));
        source += eruption(uv,orbit,h,base,air,max(0.8*shutter,level-1.0),strength,rayStep,recede*aligned,steep);
      }
      let tau = cellWidth*bounds(r)*source.a;
      let opacity = 1.0-exp2(-tau);
      let color = transmit*source.rgb/max(1e-7,source.a);
      if (dist-0.5*prev<localDepth) {
        var through = 1.0-opacity;
        if (dist+0.5*ds>localDepth) {
          through = exp2(-tau*((localDepth-dist+0.5*prev)/cellWidth));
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
