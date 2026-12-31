// A planetary shield closes over a world, for the `script` tool. Nothing in the studio does this: the shield is a shader of
// its own, the camera a formula, the reading a drawing on top. Everything follows from the time, so film and still agree.
const w = lib.world('Scarif'), FROM = 1.5, TAKES = 4.5
const lit = lib.eyeOf(lib.pose({ world: 'Scarif' })), side = Math.atan2(lit[0] - w.x, lit[2] - w.z) // where its day is seen from
const closed = (t) => lib.ease(Math.min(1, Math.max(0, (t - FROM) / TAKES)), 'soft')
const shield = new THREE.Mesh(new THREE.SphereGeometry(w.r * 1.1, 192, 128), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { time: { value: 0 }, up: { value: 0 } },
  vertexShader: 'varying vec3 p, n, v; void main() { p = normalize(position); n = normalize(normalMatrix * normal); vec4 m = modelViewMatrix * vec4(position, 1.); v = normalize(-m.xyz); gl_Position = projectionMatrix * m; }',
  fragmentShader: `
    varying vec3 p, n, v; uniform float time, up;
    // Distance to the edge of a honeycomb cell.
    float cell(vec2 q) { vec2 s = vec2(1., 1.7320508), a = mod(q, s) - s * .5, b = mod(q - s * .5, s) - s * .5, g = abs(dot(a, a) < dot(b, b) ? a : b); return .5 - max(g.x, dot(g, s * .5)); }
    void main() {
      float lat = asin(p.y) / 3.14159 + .5, front = up * 1.06 - lat;                    // rises from the south
      if (front < 0.) discard;
      float line = smoothstep(.09, .0, cell(vec2(atan(p.z, p.x) * 11.459, asin(p.y) * 14.)));
      float rim = pow(1. - abs(dot(n, v)), 5.), edge = exp(-front * 34.), wave = pow(.5 + .5 * sin(lat * 26. - time * 2.4), 12.);
      vec3 c = vec3(.16, .55, 1.) * (rim * .55 + line * (.16 + .5 * wave) * smoothstep(1., .82, abs(p.y))) + vec3(.7, .95, 1.6) * edge * (up < 1. ? 2.2 : 0.);
      gl_FragColor = vec4(c, 1.);
    }`,
}))
shield.position.set(...w.at)
return {
  camera: ({ t }) => {
    const a = side + 0.75 - t * 0.07, d = lib.mix(2.35, 1.95, lib.ease(Math.min(1, t / 8), 'soft'))
    return { eye: [w.x + Math.sin(a) * d, 0.42 - t * 0.03, w.z + Math.cos(a) * d], at: w.at, roll: -3 + t * 0.5 }
  },
  frame: ({ root, t }) => { if (!shield.parent) root.add(shield); shield.material.uniforms.time.value = t; shield.material.uniforms.up.value = closed(t); shield.rotation.y = t * 0.03 },
  draw: (ctx, sight) => {
    const t = sight.t, c = closed(t), at = sight.see(...w.at)
    if (!at || t < 0.6) return
    ctx.globalAlpha = Math.min(1, (t - 0.6) * 2)
    // From the top of the shield down its right side, just outside it.
    const R = (sight.radius(w.id) || 300) * 1.1 + 34, a = -Math.PI * 0.32, b = Math.PI * 0.64
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(143, 203, 255, .35)'; ctx.beginPath(); ctx.arc(at.x, at.y, R, a, a + b); ctx.stroke()
    ctx.lineWidth = 6; ctx.strokeStyle = '#8fcbff'; ctx.beginPath(); ctx.arc(at.x, at.y, R, a + b * (1 - c), a + b); ctx.stroke()
    ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff0c9'; ctx.font = '600 32px "Libre Franklin"'
    ctx.fillText(c < 1 ? `Shield ${Math.round(c * 100)}%` : 'Shield closed', at.x + R + 26, at.y)
  },
}
