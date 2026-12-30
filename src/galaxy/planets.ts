/**
 * Every world, as an actual planet.
 *
 * Each world is one instanced quad whose fragment shader intersects the view ray
 * with a sphere and paints the surface at the point it hits: continents, seas,
 * ice, cloud, craters, lava, city light, gas bands, all from that world's own
 * recipe (scripts/looks.mjs). So the same object is right at every zoom — a lit
 * bead across the galaxy, a planet filling the screen up close — with no texture
 * to load and no level-of-detail swap to see.
 *
 * Two draws share the geometry: the solid sphere (writes real depth, so lanes and
 * rings pass in front and behind correctly) and the glow (air, rings, far sparkle).
 */
import * as THREE from 'three'
import type { Look, Planet } from '../types.ts'
import { MIN_PX, NOISE } from './glsl.ts'

/** Close to the size of the printed symbols (7.25 and 10 plate px in radius). */
const radiusOf = (p: Planet) => (p.big ? 0.44 : 0.33)
/**
 * Where to draw each world. The plate gives a few pairs one shared dot ("Tatooine &
 * Maldo Kreis"): the first keeps the dot, the others sit beside it, smaller, so two
 * planets never occupy one place. Their recorded coordinates stay the printed ones.
 */
export function placeAll(list: Planet[]) {
  const seen = new Map<string, number>(), out = new Map<number, { x: number; z: number; r: number }>()
  for (const p of list) {
    const k = `${p.x},${p.z}`, n = seen.get(k) ?? 0, a = 2.3 + n * 2.1, R = radiusOf(p)
    seen.set(k, n + 1)
    out.set(p.id, n ? { x: p.x + Math.cos(a) * R * 1.9, z: p.z + Math.sin(a) * R * 1.9, r: R * 0.5 } : { x: p.x, z: p.z, r: R })
  }
  // Printed dots overlap; planets must not. Shrink any that would touch a neighbour, never move them.
  const all = [...out.values()].sort((a, b) => a.x - b.x), limit = all.map(() => 1)
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length && all[j].x - all[i].x < 1; j++) {
    const k = Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) / ((all[i].r + all[j].r) * 1.12)
    limit[i] = Math.min(limit[i], k); limit[j] = Math.min(limit[j], k)
  }
  all.forEach((w, i) => { w.r *= Math.max(0.3, limit[i]) })
  return out
}
/** Smallest a world may get on screen, px. */
export const minPxOf = (p: Planet) => 1.7 + p.n * 2.9

export const PLAIN: Look = { t: 0, biome: 'barren', c: ['#8d8378', '#665d55', '#b5aa9c', '#4a4540'], a: '', p: [0, 0.04, 0, 0, 0, 0.6, 0, 0.7], src: 'inferred' }

const VERT = /* glsl */ `
attribute vec4 iPos;   // xyz, radius
attribute vec4 iA, iB, iC, iS, iAtm;  // rgb + type, seed, min px, visible, density
attribute vec4 iP1, iP2;  // sea ice cloud city · lava crater ring rough
uniform vec3 uCore; uniform vec4 uFocus, uFrom; uniform float uTime, uSize, uDots, uFine; uniform mat3 uView3; ${MIN_PX}
varying vec3 vP;
flat varying vec4 vC, vA, vB, vCc, vS, vAtm, vP1, vP2; flat varying vec3 vL; flat varying float vPxw;
flat varying mat3 vTurn; flat varying vec3 vSun; flat varying vec4 vStorm; // view to the turning world, the sun as it sees it, its great storm and sea level
vec3 axisOf(float s){ float a=fract(s*13.7)*6.283, t=mix(.08,.62,fract(s*5.13)); return normalize(vec3(sin(t)*cos(a),cos(t),sin(t)*sin(a))); }
void main(){
  vec4 c=viewMatrix*vec4(iPos.xyz,1.);
  float d=length(c.xyz), pxw=pxAt(d), R=max(iPos.w*uSize*(distance(iPos.xyz,uFocus.xyz)<.01?1.:distance(iPos.xyz,uFrom.xyz)<.01?mix(1.,.36,uFrom.w):mix(1.,.36,uFocus.w)), iC.w*uDots*pxw);
  if(iS.w<.25||c.z>0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  #ifdef GLOW
    float grow=iP2.z>0. ? 2.55 : 1.45; float far=smoothstep(10.,3.,R/pxw); grow=max(grow, 1.+far*2.2);
  #else
    float grow=1.02+2.*pxw/R;
  #endif
  // A sphere seen in perspective is wider than its radius; cover its whole silhouette.
  float s=R*grow*d/sqrt(max(d*d-R*R*min(grow,1.1),1e-6));
  vec3 f=normalize(c.xyz), r=normalize(cross(f,vec3(0.,1.,0.))), u=cross(r,f);
  vP=c.xyz+(r*position.x+u*position.y)*s;
  vC=vec4(c.xyz,R); vA=iA;
  #ifdef GLOW
    vPxw=pxw;
  #else
    vPxw=pxw/uFine;
  #endif
  vB=iB; vCc=iC; vS=iS; vAtm=iAtm; vP1=iP1; vP2=iP2;
  // Lit from the galactic core and a little from above, so the whole map shares one sun.
  vec3 k=uCore-iPos.xyz; k.y=0.; float j=fract(iB.w*7.31)*6.283;
  vL=normalize(normalize(k+vec3(1e-4,0.,0.))*.66+vec3(cos(j)*.16,.70,sin(j)*.16));
  float seed=iB.w; vec3 ax=axisOf(seed), e1=normalize(cross(ax,vec3(.31,.2,.9))), e2=cross(ax,e1);
  float spin=uTime*mix(.010,.026,fract(seed*3.7))+seed*20.; vec3 a1=e1*cos(spin)+e2*sin(spin);
  mat3 turn=transpose(mat3(a1,ax,cross(ax,a1))); vTurn=turn*uView3; vSun=turn*vL;
  // One great storm, somewhere off the equator.
  float sa=seed*50., sea=iP1.x, x=sea-.5; vStorm=vec4(normalize(vec3(cos(sa),mix(-.45,.45,fract(seed*9.1)),sin(sa))),sea>.97?2.:sea<.012?-1.:.5+.40*x+1.7*x*x*x);
  gl_Position=projectionMatrix*vec4(vP,1.);
}`

const COMMON = /* glsl */ `
precision highp float;
uniform float uTime, uDim, uAll; uniform mat3 uView3; uniform mat4 uProj;
varying vec3 vP;
flat varying vec4 vC, vA, vB, vCc, vS, vAtm, vP1, vP2; flat varying vec3 vL; flat varying float vPxw;
${NOISE}
vec3 axisOf(float s){ float a=fract(s*13.7)*6.283, t=mix(.08,.62,fract(s*5.13)); return normalize(vec3(sin(t)*cos(a),cos(t),sin(t)*sin(a))); }
float depthOf(vec3 v){ vec4 c=uProj*vec4(v,1.); return c.z/c.w*.5+.5; }
float ringAt(float r,float s){ float x=(r-1.38)/(2.30-1.38); if(x<0.||x>1.) return 0.;
  float n=.5+.5*noise(vec3(r*9.+s*40.,s*9.,1.))+.35*noise(vec3(r*38.,s*7.,4.)); float gap=smoothstep(.02,.05,abs(x-.62));
  return clamp(n,0.,1.)*gap*smoothstep(0.,.08,x)*smoothstep(1.,.86,x); }
`

const SOLID = /* glsl */ `
flat varying mat3 vTurn; flat varying vec3 vSun; flat varying vec4 vStorm;
float ringBand(float r,float n){ float x=(r-1.38)/(2.30-1.38); return x<0.||x>1.?0.:clamp(n,0.,1.)*smoothstep(.02,.05,abs(x-.62))*smoothstep(0.,.08,x)*smoothstep(1.,.86,x); }
float crater(vec3 p,float k){ vec3 c=cells(p); float r=mix(.18,.42,c.z), d=c.x/r; return c.z>k ? 0. : smoothstep(1.,.75,d)*(smoothstep(.2,.85,d)*1.4-1.)+exp(-pow((d-1.)*5.,2.))*.45; }
const vec4 ONE[9]=vec4[9](vec4(2.3,3.,.20,0.),vec4(11.,0.,.05,0.),vec4(1.4,50.,1.,1.),vec4(23.,9.,1.,2.),vec4(3.1,12.,1.,3.),vec4(70.,0.,1.,4.),vec4(2.4,5.,1.,3.),vec4(7.,0.,.4,3.),vec4(46.,0.,1.,4.));
float terrain(vec3 q,int o,float rough,float cr,bool fine){
  vec3 w=vec3(0.); int n=q.x<1e9?3:0; for(int i=0;i<n;i++) w=vec3(w.yz,noise(q*1.1+(i==0?4.:i==1?19.:31.)));
  vec3 a=q+w*.75, b=q*1.35+w*.4; float f=0., r=0., s=.5, u=1.;
  for(int i=0;i<o;i++){ f+=s*noise(a); float v=1.-abs(noise(b))*1.7; v*=v; r+=s*v*u; u=clamp(v*1.6,0.,1.); a=a*2.03+vec3(17.1,3.7,9.2); b=b*2.07+vec3(5.3,1.1,7.9); s*=.5; }
  float h=.5+.92*f; h=mix(h, h*.55+.62*r-.02, rough*.55);
  if(cr>.01){ h+=cr*.16*crater(q*2.1,.75); if(fine) h+=cr*.09*crater(q*5.3+7.,.8)+cr*.05*crater(q*12.7+3.,.85); }
  return h; }
void main(){
  vec3 rd=normalize(vP), C=vC.xyz; float R=vC.w, b=dot(rd,C), m2=dot(C,C)-b*b, m=sqrt(max(m2,0.));
  float cov=clamp((R-m)/vPxw+.5,0.,1.); if(cov<=0.) discard;
  float t=b-sqrt(max(R*R-m2,0.)); vec3 hit=rd*t, p=normalize(vTurn*(hit-C)), V=-normalize(vTurn*rd), S=vB.w*vec3(61.,17.,37.);
  float seed=vB.w, type=vA.w, rp=R/vPxw; int oct=int(clamp(log2(max(rp,1.))+1.2,2.,8.));
  vec3 low=vA.rgb, mid=vB.rgb, high=vCc.rgb, seaC=vS.rgb, air=vAtm.rgb; float dens=vAtm.w;
  float sea=vP1.x, ice=vP1.y, cloud=vP1.z, city=vP1.w, lava=vP2.x, cr=vP2.y, ring=vP2.z, rough=vP2.w;
  vec3 col, glow=vec3(0.), Np=p; float spec=0.;
  bool hero=rp>26., metro=type>1.5;

  if(type>.5&&type<1.5){ // gas giant
    vec3 f=vec3(p.x,p.y*2.6,p.z);
    float w=0., lat; vec3 at=f*2.2+S; int n=p.x<1e9?2:0; for(int i=0;i<n;i++){ w+=(i==0?.13:.045)*fbm(at,i==0?oct:max(oct-1,2)); at=f*7.+S+uTime*.006; } lat=p.y+w*(1.-p.y*p.y);
    // One great storm, somewhere off the equator.
    vec3 sd=p-vStorm.xyz; sd.y*=1.9; float sr=length(sd), storm=smoothstep(.30,.05,sr);
    lat+=storm*.09*sin(sr*34.-uTime*.05);
    float b1=fbm(vec3(lat*5.2+S.x,S.y,1.),4)*1.5+.5, b2=noise(vec3(lat*17.+S.z,3.,1.))*.5+.5, b3=noise(vec3(lat*46.,S.x,2.));
    col=mix(low,mid,smoothstep(.25,.75,b1)); col=mix(col,high,smoothstep(.45,.95,b2)*.75); col=mix(col,seaC,smoothstep(.62,1.,b1+b3*.25)*.7);
    col=mix(col,mix(seaC,high,.35+.4*sin(sr*60.)),storm*.75);
    col*=.92+.16*b3; col*=mix(.72,1.,smoothstep(1.,.55,abs(p.y)));
  } else {
    vec3 q=p*1.7+S, T1=normalize(cross(p,vec3(.2,.9,.3))), T2=cross(p,T1);
    float lvl=vStorm.w, h, hx, hy, over, land, e=max(1.6/rp,.0016); int n=1;
    // The height here, and for relief at two neighbours: only on land, and only where the sun can show it.
    // One loop, so the longest function in the shader is compiled once and not three times.
    for(int k=0;k<n;k++){
      float v=terrain(q+(k==0?vec3(0.):k==1?T1:T2)*e*1.7,oct,rough,cr,hero);
      if(k==0){ h=v; over=h-lvl; land=smoothstep(-.004,.004+.6/rp,over); if(hero&&land>.01&&dot(p,vSun)>-.3) n=3; }
      else if(k==1) hx=v; else hy=v;
    }
    float up=clamp(over/(1.-min(lvl,.8)),0.,1.);
    if(n==3) Np=normalize(p-(T1*(hx-h)+T2*(hy-h))/e*mix(.05,.13,rough)*land*(type>1.5?.10:1.));
    float lim=1.03-ice*1.08, frost=0., wet=0., grain=0., big=0., small=0.; int from=abs(p.y)+.54>lim?0:2, to=metro?7:land<=0.?2:city>.03&&(lava>.5||dot(p,vSun)<.1)?hero?6:5:4;
    for(int i=from;i<to;i++){ vec4 a=ONE[metro&&i>3?i+2:i]; float v=noise(q*a.x+a.y)*a.z; if(a.w<.5) frost+=v; else if(a.w<1.5) wet=v; else if(a.w<2.5) grain=v; else if(a.w<3.5) big+=v; else small=v; } wet=wet*.5+.5; grain=grain*.5+.5;
    col=mix(low,mid,smoothstep(.05,.42,up+(wet-.5)*.55)); col=mix(col,high,smoothstep(.40,.78,up+(grain-.5)*.12));
    col*=.80+.40*grain*step(12.,rp)+.10*(1.-step(12.,rp)); if(cr>.05) col*=.82+.5*smoothstep(.3,.7,h);
    vec3 water=mix(seaC*.62,seaC*1.35+vec3(0.,.035,.03),smoothstep(-.10,0.,over));
    if(lava>.5){ // molten seas and the cracks that feed them
      float k=ridged(q*5.+uTime*.004,max(oct-1,2)), pool=(1.-land), crack=smoothstep(.72,1.02,k)*smoothstep(.30,.0,over);
      float heat=max(pool*(.35+.9*smoothstep(.3,.95,k)),crack*.9); glow+=mix(seaC*vec3(1.,.55,.4),vec3(1.,.62,.18),heat)*heat*2.1; water=seaC*.12;
    } else spec=(1.-land);
    col=mix(water,col,land);
    float cap=0.; if(abs(p.y)+.54>lim) cap=smoothstep(lim,lim+.05,abs(p.y)+frost+up*.16*step(.05,ice));
    col=mix(col,mix(vec3(.74,.84,.93),vec3(.96,.98,1.),smoothstep(.35,.7,h)),cap*.94); spec*=1.-cap;
    if(type>1.5){ // a world that is all city
      // Great circular hubs joined by avenues, in a haze of towers too small to resolve.
      vec3 c1=cells(q*3.1), c2=cells(q*9.5); float w=.018+.35/rp, a1=smoothstep(w*1.6,0.,c1.y-c1.x), a2=smoothstep(w*2.2,0.,c2.y-c2.x), hub=step(.42,c1.z)*smoothstep(.40,.06,c1.x);
      float rr=c1.x*(64.+36.*c1.z), rings=hub*smoothstep(.72,1.,sin(rr))*smoothstep(1.2,6.,rp*.06), core=step(.42,c1.z)*smoothstep(.075,.0,c1.x);
      float g1=small*.5+.5, g2=hero?noise(q*118.)*.5+.5:.5, dist=.5+.5*smoothstep(-.35,.4,big);
      vec3 day=mix(mid,low,.35+.5*dist); day*=.78+.34*g1+.16*(g2-.5); day=mix(day,high,.30*rings+.5*core)*(1.-.22*a1-.12*a2); col=mix(day,col,.16+.6*cap);
      float towers=smoothstep(.50,.86,g1)*.55+smoothstep(.58,.9,g2)*1.15; glow+=mix(vec3(1.,.58,.22),vec3(1.,.84,.58),g2)*(towers*dist*dist+a1*.42+a2*.20+rings*.75+core*2.2+.05*dist)*(1.-cap*.75);
    } else if(city>.03&&land>0.&&(lava>.5||dot(p,vSun)<.1)){ float pop=smoothstep(.62-city*.42,.95,big*.5+.5+.22*city), spk=hero?smoothstep(.45,.95,small*.5+.5):.55; glow+=vec3(1.,.72,.38)*pop*spk*land*(1.-cap)*city*2.1; }
    if(lava<.5) glow*=smoothstep(.10,-.16,dot(p,vSun))*smoothstep(.02,.38,dot(p,V)); // lights only show after dusk
    if(cloud>.02){ vec3 cq=vec3(p.x,p.y*1.5,p.z)*2.1+S*1.7; cq.xz+=vec2(uTime*.006,0.); vec3 cw=vec3(0.), at=cq*.9; int n=hero?5:4; for(int i=0;i<n;i++){ float v=fbm(at,i<3?3:i==3?oct:max(oct-2,2)); if(i==2) at=cq+vec3(cw.yz,v)*1.6; else if(i==3) at+=vSun*.07; else at+=i==0?8.:7.; cw=vec3(cw.yz,v); }
      float dn=(hero?cw.y:cw.z)*1.05+.5, th=mix(.86,.22,cloud), c=smoothstep(th,th+.24,dn), sh=0.;
      if(hero) sh=smoothstep(th,th+.24,cw.z*1.05+.5)*(1.-c);
      vec3 cc=cloud>.8?mix(vec3(.8),air,.8)*(.55+.55*dn):mix(vec3(.90,.92,.95),air,.16); col=mix(col*(1.-.42*sh),cc*(.80+.26*dn),c*.93); glow*=1.-c*.82; spec*=1.-c; Np=normalize(mix(Np,p,c)); }
  }
  float nl=dot(Np,vSun), g=dot(p,vSun), day=smoothstep(-.06,.30,nl)*max(nl,0.)+.0;
  if(dens>.01) day=mix(day,clamp(nl*.92+.10,0.,1.),.35*dens);
  float shade=1.; if(ring>.01){ float k=-p.y/(abs(vSun.y)<1e-3?1e-3:vSun.y); if(k>0.) shade=1.-.72*ring*ringAt(length(p+vSun*k),seed); }
  vec3 sun=mix(vec3(1.),vec3(1.12,.62,.34),dens*smoothstep(.34,.0,g)*.75); // reddened light at the terminator
  vec3 c=col*(sun*day*shade*1.30+vec3(.010,.014,.026))+glow;
  vec3 H=normalize(vSun+V); c+=sun*spec*shade*day*(pow(max(dot(p,H),0.),140.)*1.7+pow(max(dot(p,H),0.),18.)*.07);
  float fr=1.-max(dot(p,V),0.); c=mix(c,air*smoothstep(-.22,.5,g)*1.05,dens*(pow(fr,2.6)*.80+.05));
  // Set back means gone, not black: a dark disc on a bright galaxy is a hole.
  // The rim's last pixel is part air: it leaves the depth open, so the glow can fill its share.
  gl_FragDepth=cov<1.?1.:depthOf(hit);
  if(vS.w<.75) cov*=1.-uDim;
  cov*=uAll; if(cov<.02) discard;
  gl_FragColor=vec4(c*cov,cov);
}`

const GLOW = /* glsl */ `
void main(){
  vec3 rd=normalize(vP), C=vC.xyz; float R=vC.w, b=dot(rd,C), m=sqrt(max(dot(C,C)-b*b,0.)); vec3 n=normalize(uView3*(rd*b-C));
  float lit=smoothstep(-.45,.65,dot(n,vL)), x=(m-R)/R, rp=R/vPxw, open=clamp(x*rp+.5,0.,1.); vec3 c=vec3(0.); float a=0., dep=depthOf(C);
  if(open>0.){ x=max(x,0.); c+=vAtm.rgb*vAtm.w*lit*(exp(-x*26.)*.85+exp(-x*8.)*.16)*smoothstep(3.,14.,rp);
    // Too small to show a surface: a tight halo in the world's own colour keeps it a jewel, not a dot.
    float far=smoothstep(10.,3.,rp); c+=(vA.rgb+vCc.rgb*.7)*far*exp(-x*2.6)*.20*smoothstep(1.,.6,x/2.2); c*=open; }
  float ring=vP2.z; if(ring>.01&&rp>4.){ vec3 ax=transpose(uView3)*axisOf(vB.w); float dn=dot(rd,ax), t=dot(C,ax)/(abs(dn)<1e-4?1e-4:dn); vec3 q=rd*t-C; float r=length(q)/R, d=ringAt(r,vB.w)*ring*(t>b?open:1.);
    if(d>.003&&t>0.){ vec3 qw=uView3*q/R; float k=dot(qw,vL), s=length(qw-vL*k), shadow=k<0.?smoothstep(.94,1.04,s):1.;
      vec3 rc=mix(vA.rgb,vCc.rgb,.5+.5*sin(r*23.))*(.25+1.25*shadow); c=mix(c,rc,d*.9); a=d*.88; dep=depthOf(rd*t); } }
  float seen=vS.w<.75?mix(1.,.05,uDim)*uAll:uAll; c*=seen; a*=seen;
  if(max(max(c.r,c.g),max(c.b,a))<.002) discard;
  gl_FragColor=vec4(c,a); gl_FragDepth=dep;
}`

type Rec = { pos: [number, number, number]; r: number; seed: number; minPx: number; look: Look }

/** An instanced batch of planets; the map uses one for the worlds and one for the selected world's moons. */
export class PlanetBatch {
  readonly group = new THREE.Group()
  readonly uniforms = { uTime: { value: 0 }, uPx: { value: 0.001 }, uCore: { value: new THREE.Vector3() }, uFocus: { value: new THREE.Vector4() }, uFrom: { value: new THREE.Vector4() }, uDim: { value: 0 },
    /** All worlds at once: how solid, how large, the least size on screen; and device pixels to a unit, for exports with finer detail than the page. */
    uAll: { value: 1 }, uSize: { value: 1 }, uDots: { value: 1 }, uFine: { value: 1 }, uView3: { value: new THREE.Matrix3() }, uProj: { value: new THREE.Matrix4() } }
  private geo = new THREE.InstancedBufferGeometry()
  private mats: THREE.ShaderMaterial[]
  private at: Record<string, THREE.InstancedBufferAttribute> = {}

  constructor(recs: Rec[], core: THREE.Vector3) {
    this.uniforms.uCore.value.copy(core)
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    this.geo.setIndex([0, 1, 2, 0, 2, 3])
    this.geo.instanceCount = recs.length
    for (const k of ['iPos', 'iA', 'iB', 'iC', 'iS', 'iAtm', 'iP1', 'iP2']) this.geo.setAttribute(k, (this.at[k] = new THREE.InstancedBufferAttribute(new Float32Array(recs.length * 4), 4)))
    recs.forEach((r, i) => { this.at.iPos.setXYZW(i, ...r.pos, r.r); this.at.iB.setW(i, r.seed); this.at.iC.setW(i, r.minPx); this.at.iS.setW(i, 1); this.paint(i, r.look) })
    const make = (frag: string, o: THREE.ShaderMaterialParameters) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: COMMON + frag, uniforms: this.uniforms, ...o })
    // Premultiplied blend: air adds light (alpha 0) while a ring also hides what is behind it.
    this.mats = [
      // Edges are blended, not multisampled: smoother, and it works at any sample count.
      make(SOLID, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
      make(GLOW, { defines: { GLOW: 1 }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
    ]
    this.mats.forEach((m, i) => { const o = new THREE.Mesh(this.geo, m); o.frustumCulled = false; o.renderOrder = i ? 20 : 0; this.group.add(o) })
  }

  frame(cam: THREE.PerspectiveCamera, px: number, time: number) {
    const u = this.uniforms
    u.uTime.value = time
    u.uPx.value = px
    u.uView3.value.setFromMatrix4(cam.matrixWorld)
    u.uProj.value.copy(cam.projectionMatrix)
  }

  /** Hidden, lit, or set back (how far back is uDim, so it can fade). */
  show(i: number, on: boolean, back = false) { this.at.iS.setW(i, on ? (back ? 0.5 : 1) : 0); this.at.iS.needsUpdate = true }
  /** How a world is painted. `air` overrides how thick its atmosphere is. */
  paint(i: number, l: Look, air?: number) {
    // Colours go in linear: the shader lights them, the output pass encodes them.
    const c = new THREE.Color(), rgb = (k: string, hex: string) => { c.set(hex || '#000000'); this.at[k].setXYZ(i, c.r, c.g, c.b) }
    rgb('iA', l.c[0]); rgb('iB', l.c[1]); rgb('iC', l.c[2]); rgb('iS', l.c[3]); rgb('iAtm', l.a)
    this.at.iA.setW(i, l.t); this.at.iAtm.setW(i, air ?? (l.a ? (l.t === 1 ? 0.8 : 0.55 + 0.45 * Math.min(1, l.p[2] * 1.4)) : 0))
    this.at.iP1.setXYZW(i, l.p[0], l.p[1], l.p[2], l.p[3]); this.at.iP2.setXYZW(i, l.p[4], l.p[5], l.p[6], l.p[7])
    for (const k in this.at) this.at[k].needsUpdate = true
  }
  radius(i: number, r: number) { this.at.iPos.setW(i, r); this.at.iPos.needsUpdate = true }
  move(i: number, x: number, y: number, z: number) { this.at.iPos.setXYZ(i, x, y, z); this.at.iPos.needsUpdate = true }
  dispose() { this.geo.dispose(); this.mats.forEach((m) => m.dispose()) }
}

export const seedOf = (id: number) => { const s = Math.sin(id * 91.3458) * 47453.5453; return s - Math.floor(s) }

export const planetBatch = (worlds: Planet[], at: ReturnType<typeof placeAll>, core: THREE.Vector3) =>
  new PlanetBatch(worlds.map((p) => ({ pos: [at.get(p.id)!.x, 0, at.get(p.id)!.z], r: at.get(p.id)!.r, seed: seedOf(p.id), minPx: minPxOf(p), look: p.look ?? PLAIN })), core)

const MOONS: Look[] = [
  PLAIN,
  { t: 0, biome: 'ice', c: ['#cfd8de', '#9fb0bd', '#ffffff', '#5f8fb5'], a: '', p: [0, 0.8, 0, 0, 0, 0.5, 0, 0.6], src: 'inferred' },
  { t: 0, biome: 'badlands', c: ['#8a6a54', '#5f4638', '#b8967a', '#4a4540'], a: '', p: [0, 0, 0, 0, 0, 0.9, 0, 0.7], src: 'inferred' },
]
/** The selected world's moons: as many as the record says, up to five. */
export function moonBatch(p: Planet, at: { x: number; z: number; r: number }, core: THREE.Vector3) {
  const R = at.r, n = Math.min(5, p.moons ?? 0), s = seedOf(p.id)
  const orbits = Array.from({ length: n }, (_, i) => ({ a: R * (2.7 + i * 0.95), w: 0.16 / Math.pow(1.5 + i, 1.2), ph: s * 40 + i * 2.4, tilt: 0.16 * Math.sin(s * 90 + i) }))
  const batch = new PlanetBatch(orbits.map((_, i) => ({ pos: [at.x, 0, at.z], r: R * (0.10 + 0.13 * seedOf(p.id * 7 + i)), seed: seedOf(p.id * 13 + i), minPx: 0.5, look: MOONS[(p.id + i) % 3] })), core)
  return { batch, place: (t: number) => orbits.forEach((o, i) => { const a = o.ph + t * o.w; batch.move(i, at.x + Math.cos(a) * o.a, Math.sin(a) * o.a * o.tilt, at.z + Math.sin(a) * o.a) }) }
}
