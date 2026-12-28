// The evening the film ends in: two suns going down over sand. The dunes are a real landscape, walked ray by ray.
import * as THREE from 'three'
import { hud, W, H } from './rig.ts'
import { SUN } from './suns.ts'
export const evening = { a: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uT: { value: 0 }, k: { value: 0 }, night: { value: 0 }, hz: { value: -250 }, eye: { value: new THREE.Vector3(0, 19, 0) } }
const m = new THREE.ShaderMaterial({ uniforms: evening, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform vec4 a[2]; uniform float uT,k,night,hz; uniform vec3 eye; varying vec2 p; ${SUN}
    float h1(vec2 q){ vec3 r=fract(vec3(q.xyx)*.1031); r+=dot(r,r.yzx+33.33); return fract((r.x+r.y)*r.z); }
    float n(vec2 q){ vec2 i=floor(q), f=fract(q); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
    float fb(vec2 q){ return n(q)*.5+n(q*2.03+7.)*.26+n(q*4.1+3.)*.14+n(q*8.3+1.)*.07; }
    // A long windward slope, a crest, and a short steep fall: the crest wanders because the wind did.
    float bar(float x){ x=fract(x); float u=x<.72?x/.72:(1.-x)/.28; u=u*u*(3.-2.*u); return mix(u,pow(u,.72),.5); }
    float land(vec2 q){ vec2 w=q+vec2(46.*n(q*.0062)+15.*n(q*.021+4.),30.*n(q*.009+9.)); float big=n(q*.0034+2.);
      float d=bar(w.x*.0052+w.y*.0036)*(3.+10.*big); d+=bar(w.x*.0135-w.y*.0068+.3)*(.8+3.*n(q*.0075+20.)); return d*mix(1.,3.1,smoothstep(120.,1100.,q.y-eye.z)); }
    float fine(vec2 q,float t){ float f=exp(-t*.0075); return f<.02?0.:f*.055*sin(q.x*3.1+q.y*1.5+5.*n(q*.13))+f*.03*(n(q*2.7)-.5); }
    void main(){ float y=(p.y-hz)/900.; vec3 rd=normalize(vec3(p.x,p.y-hz,2015.));
      vec3 c=mix(vec3(1.,.72,.36),vec3(.97,.47,.21),smoothstep(0.,.10,y)); c=mix(c,vec3(.72,.26,.24),smoothstep(.06,.24,y)); c=mix(c,vec3(.36,.15,.31),smoothstep(.18,.42,y)); c=mix(c,vec3(.12,.085,.25),smoothstep(.36,.68,y)); c=mix(c,vec3(.03,.035,.11),smoothstep(.6,1.,y));
      vec3 nt=mix(vec3(.62,.27,.14),vec3(.24,.10,.15),smoothstep(0.,.13,y)); nt=mix(nt,vec3(.06,.04,.11),smoothstep(.08,.34,y)); nt=mix(nt,vec3(.012,.016,.045),smoothstep(.28,.72,y)); c=mix(c,nt,night);
      float q1=fb(vec2(p.x*.0010+uT*.010+3.,(p.y-hz)*.0105)), cl=smoothstep(.47,.80,q1+.16*fb(vec2(p.x*.004,(p.y-hz)*.03)))*smoothstep(.015,.08,y)*smoothstep(.62,.2,y); c=mix(c,mix(vec3(1.,.55,.30),vec3(.36,.15,.17),night),cl*.5);
      // the stars, and the galaxy itself across them
      float dark=smoothstep(.22,.75,y+night*.42)*(.12+.88*night); vec2 g=floor(p/2.); float s0=h1(g+11.); float st=step(.9972,s0)*pow(h1(g+3.),3.)*1.5; float along=dot(p-vec2(250.,250.),vec2(.86,.51)), off=dot(p-vec2(250.,250.),vec2(-.51,.86))+60.*(n(p*.002)-.5);
      float band=exp(-off*off/21000.)*(.35+.9*fb(p*.006))*smoothstep(1300.,100.,abs(along)), lane=smoothstep(.45,.75,fb(vec2(along*.004,off*.012)+5.))*exp(-off*off/5200.); c+=dark*(vec3(.80,.88,1.)*st*(.75+.25*sin(uT*4.+s0*4000.))*(1.+band)+vec3(.20,.17,.27)*band*(1.-.65*lane)*.75);
      vec3 S=sun(a[0],vec3(1.,.90,.68),vec3(1.,.62,.27))+sun(a[1],vec3(1.,.74,.46),vec3(1.,.40,.16)); S=pow(1.-exp(-S*1.35),vec3(1.35)); c=1.-(1.-c)*(1.-S*.92);
      for(int i=0;i<2;i++){ vec4 s=a[i]; if(s.w>.002){ float d=length(p-s.xy)/s.z; vec3 b=i==0?mix(vec3(1.,.86,.52),vec3(1.,.985,.90),smoothstep(1.,.1,d)):mix(vec3(1.,.63,.30),vec3(1.,.90,.68),smoothstep(1.,.1,d)); c=mix(c,b,smoothstep(1.+1.3/s.z,1.-1.3/s.z,d)*s.w); } }
      if(p.y<hz+70.){
        float t=40., last=0.; bool hit=false; vec3 q=eye;
        for(int i=0;i<420;i++){ q=eye+rd*t; float d=q.y-land(q.xz); if(d<.004*t*.12){ hit=true; break; } last=t; t+=max(.42*d,.0088*t); if(t>3200.||(rd.y>0.&&q.y>52.)) break; }
        if(!hit&&rd.y<0.){ hit=true; t=min(t,3200.); last=t*.999; }
        if(hit){ for(int i=0;i<8;i++){ float md=(last+t)*.5; q=eye+rd*md; if(q.y<land(q.xz)) t=md; else last=md; } q=eye+rd*t;
          float e=max(.05,t*.0013), h0=land(q.xz); vec3 N=normalize(vec3(h0-land(q.xz+vec2(e,0.)),e,h0-land(q.xz+vec2(0.,e))));
          vec3 F=normalize(N+vec3(fine(q.xz,t)-fine(q.xz+vec2(.08,0.),t),0.,fine(q.xz,t)-fine(q.xz+vec2(0.,.08),t))*7.);
          vec3 L=normalize(vec3(a[0].x/1500.-.42,.21,.55)); float sh=1.; for(int i=1;i<11;i++){ float u=float(i)*float(i)*.95; vec3 r=q+vec3(0.,.15,0.)+L*u; sh=min(sh,smoothstep(-.6,.5,r.y-land(r.xz)+.06*u*.3)); }
          float lit=max(dot(F,L),0.)*sh, day=1.-night;
          vec3 warm=vec3(1.10,.71,.37), sky=mix(vec3(.27,.155,.20),vec3(.052,.040,.085),night), col=sky*(.55+.45*F.y)*vec3(1.02,.84,.74);
          col+=warm*lit*1.22*day+vec3(.62,.24,.11)*pow(max(1.-dot(F,-rd),0.),3.)*(.42*day+.13);
          col+=vec3(1.,.55,.24)*.17*max(dot(F,normalize(vec3(.0,.25,1.))),0.)*(day+.22);
          col*=.93+.14*n(q.xz*(1.5+30./t))+.05*(h1(floor(q.xz*14.))-.5)*exp(-t*.012);
          vec3 air=mix(vec3(.88,.43,.23),vec3(.30,.12,.11),night); float toSun=exp(-pow((p.x-a[0].x)/620.,2.)); air+=vec3(.16,.12,.05)*toSun*day; float f=1.-exp(-pow(t/1150.,1.25)); col=mix(col,air,f*.92);
          c=col+vec3(1.,.5,.2)*.13*day*exp(-length(p-a[0].xy)/300.); } }
      gl_FragColor=vec4(c*k,k); }`, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })
export const dusk = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.02, H * 1.02), m); dusk.renderOrder = -20; dusk.visible = false; hud.add(dusk)
