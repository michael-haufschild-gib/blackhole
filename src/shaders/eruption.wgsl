// Advect folded magnetic reversals with the gas. Adjacent current
// sheets compress opposite sides. Destructive interference weakens
// the field as radial shear breaks up a patch and another emerges.
fn eruption(uv:vec2f,orbit:Orbit,h:f32,base:vec4f,air:vec4f,level:f32,
            weight:f32,step:vec3f,aligned:f32,steep:f32) -> vec4f {
  let z = abs(h);
  let t = f.flight.w;
  let lift = sign(h)*air.z;
  let s = orbit.stream;
  let drift = 8.4*2.81/orbit.scale;
  let spin = TAU*uv.x - drift*s.phase;
  let coords = vec3f(4.0*uv.x-0.31*uv.y,1.76*uv.y+0.36*z,1.52*z)+0.024*air.xyw;
  let speed = vec3f(4.0*drift/TAU,-0.034,0.06);
  let key = vec3f(0.26779,0.69157,0.3481);
  let mip = vaporLevel(1.8);
  let a = textureSampleLevel(vapor,linearRepeat,coords-s.phase.x*speed+s.seed.x*key,mip);
  let b = textureSampleLevel(vapor,linearRepeat,coords-s.phase.y*speed+s.seed.y*key,mip);
  let field = (mix(b,a,s.mixWeight)-vec4f(0.5))*s.gain;
  let pressure = 0.57*base.w+0.43*air.y+2.5*lift+0.45*abs(air.w);
  let launch = smoothstep(-0.21,0.40,pressure+1.53*field.x+0.78*field.w);
  let top = 0.024+0.044*launch+0.095*field.z;
  let life = smoothstep(0.004,0.018,z)*(1.0-smoothstep(max(0.01,top*0.40),max(0.03,top+0.017),z));
  // Both remaining fade factors are at most one. Reject faint
  // layers at the radial or vertical edge before resolving the waves.
  let visible = life*weight;
  if (visible<0.001) {return vec4f(0.0);}
  let fold = z*(1.72-9.43*z+2.48*field.z)+0.081*field.y+0.012*air.w+0.011*base.z;
  let reversal = sin(26.0*(spin-vec2f(0.46*uv.y+fold)) + 2.13*s.seed);
  // The ages differ by half a cycle. Two opposing waves would
  // otherwise deposit a haze of hot gas at every phase of an orbit.
  let overlap = 2.0*s.mixWeight*(1.0-s.mixWeight);
  let energy = 1.0-overlap*(1.0-cos(13.0*drift+1.065));
  let delta = mix(reversal.y,reversal.x,s.mixWeight)*inverseSqrt(max(0.24,energy));
  let coherence = smoothstep(0.01,0.67,energy);
  // Estimate the change in the orbital phase over this ray segment.
  // The vertical tilt and differential rotation both widen the footprint.
  let turn = 1.5*mix(s.phase.y,s.phase.x,s.mixWeight)-1.175/1.89;
  let tilt = 1.72-18.86*z+2.48*field.z;
  let span = 26.0*dot(step,vec3f(1.0,drift*turn-0.46/1.89,-tilt));
  // Broaden a crossing by its travel through the exposure. The same
  // factor in optical depth conserves the integrated mass of a front.
  let travel = cameraTravel();
  let exposure = max(aligned,0.98*travel)*orbit.shutter;
  let focus = inverseSqrt(1.0+5.1*span*span+0.73*exposure);
  let fade = visible*coherence*(1.0-smoothstep(0.33,0.67,abs(delta)*focus));
  if (fade<0.001) {return vec4f(0.0);}

  // Work in the frame of the moving fold. Squash the gas across the
  // field and stretch it along the field as it climbs and rolls over.
  let rise = 7.64*z-0.068*t;
  // A second, co-rotating mode breaks up the long projected ribs.
  // Both phases advance at the gas velocity, including the overlap.
  let wave = sin(53.0*spin+4.72*s.seed+6.91*uv.y+3.6*field.x+3.17*field.w);
  let roll = mix(wave.y,wave.x,s.mixWeight)*s.gain*(1.0-(0.8+0.19*travel)*exposure);
  let p = vec3f(0.064*delta*focus+0.37*field.x+0.29*field.z+0.69*z,
                 6.99*uv.y-0.82*z,rise)
         +vec3f(0.091,0.021,-0.051)*roll+0.11*field.xzw+0.024*air.xwy;
  let folds = textureSampleLevel(vapor,linearRepeat,p,vaporLevel(level+0.22))-vec4f(0.5);
  let q = vec3f(7.4,6.8,4.4)*p+vec3f(0.068,-0.171,0.09)*roll+0.163*folds.zxy;
  let sub = textureSampleLevel(vapor,linearRepeat,q,vaporLevel(level+0.88+0.88*exposure))-vec4f(0.5);
  let strands = vec3f(29.0,31.0,19.0)*p+vec3f(0.4,0.7,-0.3)*roll+0.51*folds.xyz+0.126*sub.xyz;
  let detail = textureSampleLevel(vapor,linearRepeat,strands,vaporLevel(level+1.49+1.08*exposure))-vec4f(0.5);
  let eddy = folds+0.83*sub+0.46*detail;
  let depth = delta+0.42*folds.z+0.232*folds.x+0.145*sub.z;
  let inlet = depth+0.24;
  let face = depth-0.11+0.132*sub.x;
  let mass = 1.77*eddy.x+1.95*eddy.z+0.82*base.z+1.03*air.x+1.27*field.x;
  let rho = exp2(clamp(mass-27.4*focus*focus*depth*depth,-17.0,2.1));
  let shock = exp2(-53.0*focus*focus*face*face);
  let shadow = exp2(-30.0*focus*focus*inlet*inlet);
  let trace = 2.67*sub.z+2.92*detail.x+3.31*detail.w;
  let sheet = 0.23*roll+0.19*folds.x;
  let path = vec2f(1.19*rise+0.27*field.z+0.033*delta*focus+0.033*roll+0.082*sheet,
                   0.022*delta*focus+1.19*uv.y+0.083*field.y-0.88*z-0.008*roll);
  let ribbon = fibers(path+vec2f(0.091,0.019)*folds.xy+0.006*sub.zw,level+2.38+0.76*exposure);
  // A ribbon viewed along its normal projects to a long, flat band.
  // Follow the volume's small eddies as we look through its thickness.
  let lane = mix(ribbon,0.14*detail.x,steep);
  let flux = 4.4*eddy.y+3.76*eddy.w+2.03*pressure+4.86*shock-4.28*shadow+trace+10.13*lane-4.64+1.41*sheet;
  let color = mix(thermal(flux-0.81),vec3f(0.63,0.81,1.0),0.025+0.14*launch*shock);
  let source = exp2(clamp(flux,-8.0,4.84))*color;
  let tau = (79.0/orbit.radius)*fade*rho*focus;
  return vec4f(source*tau,tau);
}
