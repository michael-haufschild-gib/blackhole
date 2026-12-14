// The shock is measured in the expanding frame of the ejecta.
// Its outer blast travels faster along the axis of the two poles.
// Fine clumps lag behind the diffuse front, stretching into fingers.
fn ejectaFrame(p:vec3f) -> vec3f {
  let xy = turn(vec2f(-p.x,p.y),-0.359);
  return vec3f(xy.x,turn(vec2f(xy.y,-p.z),-0.318));
}

fn plume(q:vec3f,r:f32,t:f32,px:f32,depth:f32) -> vec4f {
  let n = q/r;
  let speed = n.y*n.y;
  let grid = f32(textureDimensions(vapor).x);
  let lod = max(0.0,log2(0.69+1.33*px*grid));
  let angular = n*vec3f(0.177,0.213,0.152);
  let wind = noise(angular+vec3f(0.17,0.43,0.24)+0.004*t,max(0.0,lod-2.31));
  let drift = 0.015*t;
  let w = n+0.254*wind.zxw;
  let field = noise(w*0.54+0.12*q+vec3f(0.73,-drift,0.12),max(0.0,lod-1.41));
  let grain = noise(1.51*w+0.103*field.xwy+0.183*q+vec3f(drift,0.09,drift),lod);
  let gas = 0.187*wind.x+0.108*field.y+0.05*grain.z;
  let shell = r-0.694-gas+0.078*(1.0-speed);
  let wave = smoothstep(0.32,0.49,r)*(1.0-smoothstep(0.821,0.93,r));
  let front = exp2(-163.0*shell*shell);
  let tails = exp2(-42.1*(shell+0.078)*(shell+0.078));
  let wall = seam(shell,0.027,0.61*depth);
  let fold = 0.98*wind.y+0.72*field.z+0.43*grain.x;
  let fuel = 0.87*wind.z+field.x+0.333*grain.y;
  let crest = seam(fold+shell*0.84,0.026,6.7*px);
  let fibers = seam(fuel-0.78*shell+0.16,0.013,5.3*px);
  let glint = (1.68*crest+1.56*fibers)*wall;
  let shock = exp2(clamp(8.9*wind.y+6.37*field.x+3.91*grain.y+2.6*grain.w,-6.98,3.75));
  let heat = exp2(clamp(6.24*wind.z+5.61*field.y+5.7*grain.z-1.51,-6.41,2.78));
  let soot = 1.08*wind.w+0.56*field.z+0.36*grain.x;
  let ash = (0.71+1.68*wall)*smoothstep(0.12,0.42,soot);
  let fire = 1.42*front+4.1*glint;
  let column = shock*(fire+0.24*tails);
  let opacity = 1.0-exp2(-depth*(column+ash*tails)*wave);
  let hot = 0.064+0.781*heat+3.27*wall+3.91*glint;
  let color = smoothstep(-0.011,0.127,0.39*wind.z+0.17*field.x+shell+0.136-0.191*speed);
  let edge = mix(vec3f(0.001,0.258,1.0),vec3f(1.0,0.069,0.026),color);
  let halo = mix(vec3f(0.096,0.95,1.0),vec3f(1.0,0.475,0.152),color);
  let emission = edge*(0.037+0.234*hot)+halo*hot*heat*(0.37+glint);
  let plasma = emission*column/(0.41+column+6.3*ash);
  return vec4f(plasma,1.0)*opacity;
}

fn explosion(eye:vec3f,d:vec3f,sky:vec3f,t:f32,px:f32) -> vec3f {
  let size = 0.173*max(t,0.041);
  let origin = ejectaFrame(eye);
  let dir = ejectaFrame(d);
  let scale = vec3f(1.0,0.581,1.0);
  let p = origin*scale/size;
  let v = dir*scale;
  let vv = dot(v,v);
  let mid = -dot(p,v)/vv;
  let edge = p+v*mid;
  let det = 1.0-dot(edge,edge);
  let half = sqrt(max(0.0,det)/vv);
  let near = max(0.013,mid-half);
  let far = mid+half;
  let beam = jets(origin,dir,vec3f(0.146,0.546,1.0),vec3f(0.0,1.0,0.0),t,0.476,px);
  let ignition = exp2(-0.32*(t-0.17)*(t-0.17));
  let flare = ember(dir,vec3f(1.0,0.581,0.234),origin,0.029+0.079*ignition,t,px);
  let source = flare*(0.68+2.07*ignition)+beam*(1.27-1.11*smoothstep(2.8,9.2,t));
  var light = vec3f(0.0);
  var through = 1.0;
  var first = 1.0;
  if (far>near && det>0.0) {
    let shear = 1.0-smoothstep(-0.03,0.73,mid*vv*size/f.banks[4].w);
    // Skip the cleared cavity. Keep each contact on its own sampling
    // grid, stable as the other side disappears behind the viewer.
    let cavity = smoothstep(0.791,1.0,det);
    let hole = cavity*sqrt(0.079/vv);
    for (var face=0; face<2; face++) {
      let back = face>0;
      let start = select(near,max(near,mid+hole),back);
      let stop = select(mid-hole,far,back);
      if (start>=stop) { continue; }
      let step = (stop-start)/7.0;
      for (var i=0; i<7; i++) {
        let at = start+(f32(i)+0.5)*step;
        let q = p+v*at;
        let r = length(q);
        if (r<0.32 || r>0.93) { continue; }
        // The near rim overtakes the camera at the same instant that
        // the far wall races through the lateral field.
        let skim = smoothstep(0.086,0.56,at);
        let shutter = mix(0.016,0.0042,skim)+0.0123*shear;
        let footprint = (shutter+(px+0.0016)*at)/(r+0.023);
        let cell = plume(q,r,t,footprint,step)*smoothstep(0.035,0.18,at);
        light += through*cell.rgb;
        through *= 1.0-cell.a;
      }
      if (!back) { first = through; }
    }
  }
  let result = light+(0.211+0.789*first)*source+through*sky;
  let shine = smoothstep(-0.24,0.61,t);
  return mix(sky,result,shine);
}
