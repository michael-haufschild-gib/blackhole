// Integrate the incoming half of each curved ray in a single depth order.
// No infinite sheet at zero inclination. Gas along a grazing ray absorbs
// light from deeper layers as well as all higher-order lensed images.
// d²p/dλ² = -3 b² p / (2 r⁵), and |dp/dλ|² = 1 + b²/r³.
fn atmosphere(radial:vec3f,tangent:vec3f,dr:f32,b:f32,invR:f32,pixel:f32) -> VolumeSample {
  let clear = vec4f(0.0,0.0,0.0,1.0);
  let empty = VolumeSample(clear,clear,vec4f(1.0));
  let eye = f.eye.xyz;
  let outer = 14.55;
  let lowAngle = b*max(0.0,1.0/outer-invR);
  // y/r is a sinusoid in orbital angle. If both endpoints clear
  // the atmosphere on the same side so does the entire near arc.
  let firstY = cos(lowAngle)*radial.y+sin(lowAngle)*tangent.y;
  if (dr>=0.0 && invR<1.0/outer) {return empty;}
  let observer = 1.0/invR;
  // Above the outer disk even the nearest gas spans several shear
  // lengths along each ray. Preserve its long orbital lanes here.
  let outerView = smoothstep(8.7,10.24,observer);
  let proximity = 1.0-smoothstep(13.6,17.2,observer);
  let ceiling = 0.12;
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
  let clearance = min(HULL_DEPTH,0.44*altitude/descent);
  let above = smoothstep(0.004,0.024,altitude);
  let localDepth = mix(HULL_DEPTH,clearance,above)*observer;
  let depths = STRAND_DEPTHS*observer;
  let strands = observer<16.0 && altitude<0.132;
  var strandGas = vec4f(1.0);
  let display = 2.0*f.up.w/f.front.w;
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
    let limit = 0.11;
    if (min(side*h,abs(tangent.y))>limit) {break;}
    let skin = abs(h);
    let core = 1.0-smoothstep(5.4,8.44,r);
    let extent = 0.068+0.036*core;
    let range = dist/r;
    let fine = 1.0-smoothstep(0.17,0.4,range);
    let cutoff = mix(extent,0.056+0.011*core,fine);
    // Altitude changes the material response only. Sweeping the ray
    // grid through the gas here would flash every crest during descent.
    let reach = mix(cutoff,0.101,proximity);
    let gap = max(max((skin-reach)*r,r-outer),2.37-r);
    let slope = v.y-h*away/r;
    let thin = 1.0-smoothstep(0.015,0.063,skin);
    var ds = 0.0;
    if (proximity<1.0) {
      let angle = r*(0.032+0.012*(1.0-thin)-0.008*fine)*inverseSqrt(1.0+35.0*slope*slope);
      ds = min(0.19*r,max(min(angle,0.037+dist*0.045),0.83*gap));
    }
    if (proximity>0.0) {
      let angle = r*(0.037+0.016*(1.0-thin))*inverseSqrt(1.0+28.0*slope*slope);
      let stride = min(angle,0.0072*r+dist*0.088);
      let step = min(0.19*r,max(stride,0.72*gap));
      ds = mix(ds,step,proximity);
    }
    if (i==0) { ds *= 0.5; }
    if (gap<0.0 && (dist>0.004*r || above<1.0)) {
      let uv = polar(p.xz,r);
      let base = column(uv);
      let air = transport(vec3f(uv,0.5+h/0.24));
      let cellWidth = 0.5*(prev+ds);
      let orbit = orbitAt(uv,r);
      let limit = smoothstep(0.0,0.36,depth/r);
      // More distant gas still spans long lanes as we cross the top
      // of the disk. Ease the material transition along the ray so
      // only a narrow interval needs both kinds of flow at once.
      let relief = 0.036*smoothstep(0.0,0.31,range);
      let overview = smoothstep(0.043,0.055,altitude-relief)*outerView;
      let resolve = proximity*(1.0-overview);
      var source = vec4f(0.0);
      if (resolve>0.0) {
        let open = mix(1.0,smoothstep(0.004,0.016,range),above);
        let area = limit*resolve*open*(1.0-smoothstep(0.075,0.101,skin))/r;
        let cone = 1.0+3.26*smoothstep(0.26,0.89,range);
        let arc = max(dist*pixel,ds*0.009)*cone/r;
        source = bank(uv,orbit,h,base,air,arc,slope,cellWidth/r,range)*area;
      }
      if (resolve<1.0 && skin<cutoff) {
        let distant = smoothstep(0.3,0.84,range)*(1.0-smoothstep(0.08,0.42,abs(slope)));
        let footprint = mix(display,pixel,max(fine,distant));
        let arc = max(dist*footprint,ds*0.009)/r;
        let level = log2(max(1.0,1780.0*arc*(1.0+fine*(13.2*orbit.speed+1.11*abs(slope)))))
                  + 2.64*distant-0.88*proximity;
        let cover = limit*(1.0-smoothstep(0.66*cutoff,cutoff,skin));
        let incidence = 1.0-smoothstep(0.009,0.28,abs(v.y));
        let cell = plasma(uv,orbit,h,base,air,level,1.0,fine,incidence,0.0,0.19*proximity,ReturnFlow());
        source += vec4f(cell.rgb*(1.0+0.23*distant-0.18*proximity),1.0)*(cell.a*cover*(1.0-resolve));
      }
      let tau = cellWidth*bounds(r)*source.a;
      let opacity = 1.0-exp2(-tau);
      let weight = transmit/max(1e-7,source.a);
      let color = source.rgb*weight;
      let start = dist-0.5*prev;
      if (start<localDepth) {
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
      // Snapshot the current transmission until the ray passes each
      // strand depth. Interpolate across the last cell to avoid steps
      // when a bright crest moves through a sampling distance.
      if (strands && start<depths.w) {
        let fraction = clamp((depths-start)/cellWidth,vec4f(0.0),vec4f(1.0));
        strandGas = mix(strandGas,vec4f(transmit),fraction);
      }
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
  return VolumeSample(vec4f(spectral(light,radius,L)*gain,transmit),nearGas,strandGas);
}
