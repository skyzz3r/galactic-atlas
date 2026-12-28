// Two suns drawn as light: a disc, its glare, and what a lens makes of it. Used at both ends of the film.
import * as THREE from 'three'
import { hud, W, H } from './rig.ts'
export const SUN = /* glsl */ `vec3 sun(vec4 s,vec3 body,vec3 air){ if(s.w<.002||s.z<.05) return vec3(0.); vec2 d=p-s.xy; float r=length(d)/s.z, w=max(1.2/s.z,.02);
      float disc=smoothstep(1.+w,1.-w,r), an=atan(d.y,d.x), ray=.5+.5*sin(an*7.+uT*.25)*sin(an*13.-uT*.17);
      vec3 c=mix(body,vec3(1.),smoothstep(1.,.2,r)*.75)*disc*1.25;
      c+=air*(exp(-max(r-1.,0.)*1.9)*.85+.34/(1.+r*r*.32)+.075*ray*exp(-r*.36))*(1.-disc);
      c+=air*vec3(1.,.8,.62)*exp(-abs(d.y)/(s.z*.055))*exp(-abs(d.x)/(s.z*7.5))*.42*(1.-disc*.6);
      return c*s.w; }`
const u = { a: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uT: { value: 0 }, uHaze: { value: 0 } }
const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, toneMapped: false,
  vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform vec4 a[2]; uniform float uT; varying vec2 p;
    ${SUN}
    void main(){ vec3 c=sun(a[0],vec3(1.,.90,.68),vec3(1.,.62,.27))+sun(a[1],vec3(1.,.74,.46),vec3(1.,.40,.16)); c=1.-exp(-c*1.55); gl_FragColor=vec4(pow(c,vec3(1.35)),1.); }` })
const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.02, H * 1.02), m); mesh.renderOrder = -5; hud.add(mesh)
export const suns = { mesh, set(i: number, x: number, y: number, r: number, k: number, t: number) { u.a.value[i].set(x, y, r, k); u.uT.value = t; mesh.visible = u.a.value[0].w + u.a.value[1].w > 0.002 } }
/** The way to them as the world sees it: ahead, to the left, above. */
export const sunAt = (f: THREE.Vector3, right: THREE.Vector3) => f.clone().addScaledVector(right, -0.62).addScaledVector(new THREE.Vector3(0, 1, 0), 0.52).normalize().toArray() as [number, number, number]
