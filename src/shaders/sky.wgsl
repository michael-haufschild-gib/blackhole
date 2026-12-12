// Project angular separations through the complete inverse Jacobian of the
// lens. The lens moves and duplicates stars. The camera's point spread is
// round, even where the angular magnification is highly anisotropic.
fn stars(uv:vec2f,dx:vec2f,dy:vec2f,latitude:f32) -> vec3f {
  let bands = vec2f(410.0,205.0);
  let p = uv*bands;
  let cell = floor(p);
  var h = fract(cell.xyx*vec3f(0.1031,0.1030,0.0973));
  h += dot(h,h.yzx+33.33);
  let seed = fract((h.xxy+h.yzz)*h.zyx);
  let delta = fract(p)-0.19-0.62*seed.xy;
  let u = dx*bands;
  let v = dy*bands;
  let area = u.x*v.y-u.y*v.x;
  let jac = vec2f(delta.x*v.y-delta.y*v.x,delta.y*u.x-delta.x*u.y);
  let radius2 = dot(jac,jac)/max(1e-19,area*area);
  let footprint = max(length(u),length(v));
  let unresolved = 1.0-smoothstep(0.07,0.21,footprint);
  let magnitude = pow(seed.z,7.6)*latitude;
  let giant = magnitude*magnitude;
  let tint = mix(vec3f(0.497,0.749,1.0),vec3f(1.0,0.794,0.49),seed.y);
  let spot = exp2(-2.1*radius2) + 0.038*giant*exp2(-0.13*radius2);
  return tint*(spot*unresolved*magnitude*(0.56+2.9*giant));
}

fn universe(dir:vec3f,dx:vec3f,dy:vec3f) -> vec3f {
  let uv = vec2f(0.5+atan2(dir.x,-dir.z)/TAU, 0.5-asin(clamp(dir.y,-1.0,1.0))/PI);
  let latitude = max(0.0001,length(dir.xz));
  let horizontal = vec3f(-dir.z,0.0,dir.x)/latitude;
  let vertical = cross(horizontal,dir);
  let lon = horizontal/(TAU*latitude);
  let lat = -vertical/PI;
  let u = vec2f(dot(dx,lon),dot(dx,lat));
  let v = vec2f(dot(dy,lon),dot(dy,lat));
  let span = max(length(u),length(v))*f32(textureDimensions(sky).x);
  let lod = log2(max(1.0,span));
  let nebula = textureSampleLevel(sky,linearRepeat,uv,lod).rgb;
  let lights = stars(uv,u,v,latitude);
  return (pow(nebula,vec3f(1.84))*0.72+lights)*f.look.w;
}
