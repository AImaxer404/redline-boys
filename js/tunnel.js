// tunnel.js: cut-and-cover highway tunnels (path.tunnels): portals, lined tubes, lamps, fans, signs, and their light.
//
// Light: a patch of three's shader chunks, applied when this file is imported, gives EVERY lit material a position-based
// tunnel mask. Inside, sun / sky / street lamps / fog are removed (the headlight stays) and an analytic, periodic
// ceiling-lamp field is added: diffuse pools on road and cars, and mirror streaks of the lamp rows in anything glossy,
// cockpit included. It costs no lights, no shadow maps and no recompiles, and a uniform branch skips it when no tunnel is near.
// It composes with sky.js's own patch of the same chunks (string replaces on whatever is there, each one checked).
import * as THREE from 'three';
import * as path from './path.js';
import { TUNNEL } from './path.js';
import { KIT } from './road.js';

const LAMP = { D: 12, L: 3.8, X: 4.4, Y: 6.42, C0: .6, C1: -20.05 }; // spacing, lens length, row offset from the tube centre, height, tube centres
const N = 32, uM = new Float32Array(16), uK = new Float32Array((N + 1) * 4), uP = new Float32Array(4), uC = new Float32Array(4), uL = new Float32Array(3), uS = new Float32Array(3);
const uD = new Float32Array(4), uE = new Float32Array(4); // deck: sun in the chord frame + sodium lamp level; dusk light colour + flag
const f = v => v.toFixed(4);
/* ---- 'deck' layout, metres past the entry. The shader traces the sun through the same numbers the geometry is built from ---- */
const DK = { G: [[50.2, 61.8], [134.2, 145.8], [400.2, 411.8], [568.2, 579.8]], D: [[252, 329], [479, 545]], CZ: 7, CP: 14, CX: -11.1, CR: .55, JP: 28, JO: 14, JW: .17, Y: 7.55, YG: 6.72, YB: 5.95, XR: 11.25, LP: 28 };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const dkEdge = z => -12.2 - 3.6 * ss(80, 200, z) + 3.4 * ss(318, 327, z) - 3.2 * ss(412, 470, z) + 3.2 * ss(534, 543, z); // left edge of the deck
const dkDark = z => Math.max(Math.min(z - DK.D[0][0], DK.D[0][1] - z), Math.min(z - DK.D[1][0], DK.D[1][1] - z)); // > 0 inside a walled stretch
const DECL = /* glsl */`
#ifndef TUN_DECL
#define TUN_DECL
uniform mat4 uTunM; uniform vec4 uTunK[${N + 1}]; uniform vec4 uTunP, uTunC, uTunD, uTunE; uniform vec3 uTunL, uTunS;
// view-space point -> x across the road, y above it, z metres past the entry portal, w sine of the heading against the chord
vec4 tunPos( vec3 v ) {
  vec3 q = ( uTunM * vec4( v, 1. ) ).xyz; float f = q.x * uTunP.z; int i = int( clamp( floor( f ), 0., ${f(N - 1)} ) );
  vec4 k = mix( uTunK[ i ], uTunK[ i + 1 ], f - float( i ) ); float sn = clamp( k.w, -.95, .95 ), dq = q.z - k.x;
  return vec4( dq * sqrt( 1. - sn * sn ), q.y - k.z, k.y + dq * sn, sn );
}
vec3 tunDir( vec3 d, float sn ) { vec3 q = mat3( uTunM ) * d; float cs = sqrt( 1. - sn * sn ); return vec3( q.z * cs - q.x * sn, q.y, q.x * cs + q.z * sn ); }
// metres to the nearer portal, negative outside the tubes
float tunIn( vec4 p ) { return p.x > -30.7 && p.x < 12. && p.y < 6.78 && p.y > -1.5 ? min( p.z, uTunP.y - p.z ) : -1.; }
float tunX( float x ) { return x > -10.1 ? x - ${f(LAMP.C0)} : x - (${f(LAMP.C1)}); }
// irradiance of two rows of lamps: line-light mean, times the first harmonic of the lamp spacing
float tunIrr( vec3 p, vec3 n ) {
  float xl = tunX( p.x ), h = max( ${f(LAMP.Y)} - p.y, .12 ), ph = p.z * ${f(Math.PI * 2 / LAMP.D)}, c = - cos( ph ), s = sin( ph ), E = 0.;
  for ( int i = 0; i < 2; i ++ ) {
    float dx = ( i == 0 ? ${f(LAMP.X)} : ${f(-LAMP.X)} ) - xl, r2 = dx * dx + h * h + .25, r = sqrt( r2 ), w = r * ${f(Math.PI * 2 / LAMP.D)}, m = min( 2.2, 5. * ( 1. + w ) * exp( - w ) );
    E += max( 0., n.x * dx + n.y * h ) * h / r2 * max( .08, 1. + m * c ) + abs( n.z ) * .55 * h / r2 * max( .1, 1. + m * ( .5 * c + sign( n.z ) * s ) );
  }
  return E * .62 + .17 + .06 * n.y;
}
// what a mirror ray sees: lamp rows on the ceiling, pale walls, the daylight at the portals
vec3 tunRefl( vec3 p, vec3 R, float rough ) {
  float a = rough * rough, xl = tunX( p.x ), side = ( p.x > -10.1 ? 10.55 : 9.8 ); vec3 c = uTunL * ( .060 + .050 * max( 0., 1. - abs( R.y ) * 1.4 ) );
  if ( R.y > .004 ) {
    float t = max( .02, ( ${f(LAMP.Y)} - p.y ) / R.y ), hx = abs( xl + R.x * t ), hz = p.z + R.z * t, w = t * a * 1.25 + .03, ws = min( w / max( R.y, .05 ), 200. );
    float cx = ( clamp( ( hx - ${f(LAMP.X - .23)} ) / w + .5, 0., 1. ) - clamp( ( hx - ${f(LAMP.X + .23)} ) / w + .5, 0., 1. ) );
    float z0 = hz - ${f((LAMP.D - LAMP.L) / 2)}, A = z0 - .5 * ws, B = z0 + .5 * ws, P = ${f(LAMP.D)}, L = ${f(LAMP.L)};
    float cz = ws > 40. ? L / P : clamp( ( ( floor( B / P ) * L + min( mod( B, P ), L ) ) - ( floor( A / P ) * L + min( mod( A, P ), L ) ) ) / ws, 0., 1. );
    c += uTunL * 9. * cx * cz * step( 0., hz ) * step( hz, uTunP.y );
  }
  float dz = R.z > 0. ? uTunP.y - p.z : - p.z, tz = dz / ( abs( R.z ) < 1e-3 ? 1e-3 : R.z ), wz = tz * a * 1.2 + .4;
  float hx2 = abs( xl + R.x * tz ), hy = p.y + R.y * tz;
  c += uTunS * smoothstep( side + wz, side - wz, hx2 ) * smoothstep( 6.6 + wz, 6.6 - wz, hy ) * smoothstep( - .2 - wz, .6, hy ) * min( 1., 7. / ( wz * 2. + 1. ) ) * step( .001, R.z * dz );
  return c;
}
/* ---- under a highway deck (uTunP.x = 2) ---- */
float dkEdge( float z ) { return -12.2 - 3.6 * smoothstep( 80., 200., z ) + 3.4 * smoothstep( 318., 327., z ) - 3.2 * smoothstep( 412., 470., z ) + 3.2 * smoothstep( 534., 543., z ); }
float dkDark( float z ) { return max( min( z - ${f(DK.D[0][0])}, ${f(DK.D[0][1])} - z ), min( z - ${f(DK.D[1][0])}, ${f(DK.D[1][1])} - z ) ); }
float dkGap( float z ) { return ${DK.G.map(g => `min( z - ${f(g[0])}, ${f(g[1])} - z )`).reduce((a, b) => `max( ${a}, ${b} )`)}; }
bool dkBox( vec4 p ) { return p.x > -31. && p.x < 13. && p.y < 9.4 && p.y > -1.5 && p.z > -14. && p.z < uTunP.y + 14.; }
vec3 dkLoc( vec3 q, float sn ) { float cs = sqrt( 1. - sn * sn ); return vec3( q.z * cs - q.x * sn, q.y, q.x * cs + q.z * sn ); }
float dkCov( vec2 q, float w ) { // 1 = concrete overhead
  float z = q.y, j = ${f(DK.JW)} - abs( mod( z, ${f(DK.JP)} ) - ${f(DK.JO)} );
  float open = max( smoothstep( - w, w, dkGap( z ) ), smoothstep( - w, w, j ) * min( 1., ${f(DK.JW)} / w ) * step( dkDark( z ), 0. ) );
  return smoothstep( - w, w, q.x - dkEdge( z ) ) * smoothstep( - w, w, min( z, uTunP.y - z ) ) * ( 1. - open );
}
float dkSun( vec3 p, vec3 L ) {
  if ( L.y < .01 ) return 0.; float t = max( 0., ( 6.72 - p.y ) / L.y ), s = 1. - dkCov( p.xz + L.xz * t, .035 + t * .012 );
  if ( s > .002 && p.x > -10.95 && L.x < -.02 && p.y < 6.7 && p.z > -9. && p.z < uTunP.y + 9. ) {
    float a = max( 0., p.x + 10.1 ) / - L.x, h = p.y + L.y * a, z = p.z + L.z * a, w = .02 + a * .012; s *= smoothstep( .93 - w, .93 + w, h ) * ( h < 7.5 ? 1. - smoothstep( - w, w, dkDark( z ) ) : 1. );
    float b = max( 0., p.x - ${f(DK.CX)} ) / - L.x; h = p.y + L.y * b; z = p.z + L.z * b; w = .03 + b * .012; float c = abs( mod( z - ${f(DK.CZ)} + ${f(DK.CP / 2)}, ${f(DK.CP)} ) - ${f(DK.CP / 2)} ), r = ${f(DK.CR)} * length( L.xz ) / - L.x;
    if ( z > -1. && z < uTunP.y + 1. ) s *= 1. - max( smoothstep( r + w, r - w, c ) * step( h, 6.8 ), smoothstep( .75 + w, .75 - w, c ) * smoothstep( ${f(DK.YB)} - w, ${f(DK.YB)} + w, h ) * step( h, 7.6 ) );
  }
  return s;
}
float dkUnder( vec4 p ) { return smoothstep( -2.5, 1.5, p.x - dkEdge( p.z ) ) * smoothstep( -2., 5., min( p.z, uTunP.y - p.z ) ) * smoothstep( 8.6, 7.6, p.y ); }
float dkOpen( float z ) { return max( exp( - max( 0., dkDark( z ) ) * .07 ), .34 ); } // daylight left in a walled stretch: never pitch black
// share of the sky light that still arrives: from the left side, from gaps overhead, from the ends
float dkAmb( vec4 p ) {
  float o = dkOpen( p.z ), u = max( 0., p.x - dkEdge( p.z ) ), g = exp( - max( 0., - dkGap( p.z ) ) * .22 ), e = exp( - max( 0., min( p.z, uTunP.y - p.z ) ) * .16 );
  return mix( 1., min( 1., o * ( .30 + .40 * exp( - u * .09 ) ) + .22 * g + .30 * e ), dkUnder( p ) );
}
// light off the sunlit side: mostly onto surfaces facing left, plus the glow of lit concrete on whatever faces it; w = sodium lamps
vec3 dkIrr( vec4 p, vec3 n ) {
  float o = dkOpen( p.z ), u = max( 0., p.x + 11. ), k = dkUnder( p );
  vec3 c = uTunS * vec3( 1.12, 1., .84 ) * o * k * ( ( max( 0., - n.x ) * 3.3 + max( 0., n.y ) * 1.5 + .45 ) * exp( - u * .055 ) + max( 0., n.x ) * .55 * exp( - u * .25 ) + max( 0., - n.y ) * 2. * exp( - u * .06 ) );
  if ( uTunD.w > 0. ) { vec3 l = vec3( ${f(DK.XR - .55)}, 5.35, floor( p.z / ${f(DK.LP)} + .5 ) * ${f(DK.LP)} ) - p.xyz; float d2 = dot( l, l ); c += vec3( 1., .52, .17 ) * uTunD.w * k * ( ( max( 0., dot( n, l ) / sqrt( d2 ) ) * .85 + .10 ) * 15. / ( d2 + 5. ) + .010 ); }
  return c;
}
vec3 dkRefl( vec4 p, vec3 R, float rough ) {
  float a = rough * rough, o = dkOpen( p.z ); vec3 c = uTunS * o * ( .055 + .06 * max( 0., - R.x ) ); if ( rough > .86 ) return c * 1.6; // chalky concrete mirrors nothing
  float ry = max( R.y, .012 ), t = max( 0., 6.72 - p.y ) / ry; vec2 q = p.xz + R.xz * t; float w = .06 + t * ( a * .9 + .01 ), s = smoothstep( -.05, .06 + a, R.y );
  float sky = ( 1. - dkCov( q, w ) ) * smoothstep( 11.6 + w, 11.2 - w, q.x );
  if ( R.x < -.01 ) { float b = max( 0., p.x - ${f(DK.CX)} ) / - R.x, h = p.y + R.y * b, z = p.z + R.z * b, wb = .06 + b * a; float k = abs( mod( z - ${f(DK.CZ)} + ${f(DK.CP / 2)}, ${f(DK.CP)} ) - ${f(DK.CP / 2)} );
    float pass = smoothstep( .9 - wb, .9 + wb, h ) * ( 1. - smoothstep( - wb, wb, dkDark( z ) ) ) * ( 1. - smoothstep( ${f(DK.CR)} + wb, ${f(DK.CR)} - wb, k ) * min( 1., .8 / wb ) * step( .05, b ) );
    if ( h < 6.72 ) { sky *= pass; c += uTunS * .55 * pass * ( 1. - s ); } }
  c += uTunS * sky * s;
  // girders and the cross-beams sliding by overhead
  c += uTunS * o * .06 * s * ( 1. - sky ) * mix( smoothstep( .5, .9, abs( mod( q.y, ${f(DK.CP)} ) - ${f(DK.CP / 2)} ) ), 1., min( 1., w ) );
  if ( uTunD.w > 0. ) { vec3 l = vec3( ${f(DK.XR - .55)}, 5.35, ( floor( ( p.z + max( R.z, 0. ) * 14. ) / ${f(DK.LP)} + .5 ) ) * ${f(DK.LP)} ) - p.xyz; float d = max( 0., dot( l, R ) ), e2 = dot( l - R * d, l - R * d ), w2 = .03 + d * d * a * a * 1.6; c += vec3( 1., .52, .17 ) * uTunD.w * 9. * exp( - e2 / w2 ) * min( 1., .05 / w2 + .08 ); }
  return c;
}
float tunFog( float d, vec3 v ) {
  if ( uTunP.x > 1.5 ) { vec4 p = tunPos( v ); if ( uTunC.x < .5 && ! ( dkBox( p ) && p.x > -11. && p.y < 7.6 && p.z > 0. && p.z < uTunP.y ) ) return d; float lo = min( p.z, uTunP.w ), hi = max( p.z, uTunP.w ); return d * ( 1. - .85 * max( 0., min( hi, uTunP.y ) - max( lo, 0. ) ) / max( hi - lo, .01 ) ); }
  if ( uTunP.x < .5 ) return d; vec4 p = tunPos( v ); if ( uTunC.x < .5 && tunIn( p ) < 0. ) return d;
  float lo = min( p.z, uTunP.w ), hi = max( p.z, uTunP.w ); return d * ( 1. - max( 0., min( hi, uTunP.y ) - max( lo, 0. ) ) / max( hi - lo, .01 ) );
}
float tunFog( float d ) { return uTunP.x > .5 && uTunC.x > .5 ? max( 0., d - max( 0., uTunP.y - uTunP.w ) ) : d; }
#endif
`;
{
  const SC = THREE.ShaderChunk, put = (k, a, b) => { if (!SC[k].includes(a)) return console.error('[tunnel] shader chunk patch did not apply:', k, a); SC[k] = SC[k].replace(a, () => b); };
  if (!SC.lights_pars_begin.includes('TUN_DECL')) {
    SC.lights_pars_begin = DECL + SC.lights_pars_begin; SC.fog_pars_fragment = '#ifdef USE_FOG\n' + DECL + '#endif\n' + SC.fog_pars_fragment;
    put('lights_fragment_begin', 'IncidentLight directLight;', /* glsl */`IncidentLight directLight;
      float tunO = 1., tunA = 1., tunD = -1.; vec4 tunP = vec4( 0. );
      if ( uTunP.x > 1.5 ) { tunP = tunPos( geometryPosition ); if ( dkBox( tunP ) ) { tunD = 1.; tunA = dkAmb( tunP ); tunO = 1. - dkUnder( tunP ); } }
      else if ( uTunP.x > .5 ) { tunP = tunPos( geometryPosition ); tunD = tunIn( tunP ); if ( tunD > 0. ) { tunO = 1. - smoothstep( 1., 8., tunD ); tunA = exp( - tunD * .13 ) * .98 + .02 * exp( - tunD * .01 ); } }`);
    put('lights_fragment_begin', 'getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
      if ( uTunP.x > 1.5 ) { if ( tunD > 0. ) {
        vec3 dkL = uTunE.w > .5 ? tunDir( directLight.direction, tunP.w ) : dkLoc( uTunD.xyz, tunP.w ); directLight.color *= dkSun( tunP.xyz, dkL ) * mix( vec3( 1. ), vec3( 1.6, 1.48, 1.3 ), 1. - tunO ); // eyes set for the shade: sun patches burn
        if ( uTunE.w > .5 ) { float dkK = 1. - tunO; if ( dkK > 0. ) { directLight.color = mix( directLight.color, uTunE.rgb * dkSun( tunP.xyz, dkLoc( uTunD.xyz, tunP.w ) ), dkK ); directLight.direction = normalize( mix( directLight.direction, transpose( mat3( uTunM ) ) * uTunD.xyz, dkK ) ); } } // dusk: the low sun reaches in between the columns
        directLight.visible = directLight.color.r > .0005; // in full shade: no shadow-map lookups
      } } else directLight.color *= tunO;`);
    // sky.js flags its street-lamp row with spotLight.distance = -2 and the headlight with -1: only the row goes dark in here
    put('lights_fragment_begin', 'getSpotLightInfo( spotLight, geometryPosition, directLight );', 'getSpotLightInfo( spotLight, geometryPosition, directLight ); if ( spotLight.distance < -1.5 ) directLight.color *= tunO;');
    SC.lights_fragment_end = /* glsl */`
      if ( tunD > 0. && uTunP.x > 1.5 ) {
        #if defined( RE_IndirectDiffuse )
          irradiance = irradiance * tunA + dkIrr( tunP, tunDir( geometryNormal, tunP.w ) ); iblIrradiance *= tunA;
        #endif
        #if defined( RE_IndirectSpecular )
          float dkU = 1. - tunO; if ( dkU > 0. ) { radiance = mix( radiance, dkRefl( tunP, tunDir( reflect( - geometryViewDir, geometryNormal ), tunP.w ), material.roughness ), dkU );
          #ifdef USE_CLEARCOAT
            clearcoatRadiance = mix( clearcoatRadiance, dkRefl( tunP, tunDir( reflect( - geometryViewDir, geometryClearcoatNormal ), tunP.w ), material.clearcoatRoughness ), dkU );
          #endif
          }
        #endif
      } else if ( tunD > 0. ) {
        float tunF = smoothstep( 0., 5., tunD );
        #if defined( RE_IndirectDiffuse )
          irradiance = irradiance * tunA + uTunL * tunIrr( tunP.xyz, tunDir( geometryNormal, tunP.w ) ) * tunF; iblIrradiance *= tunA;
        #endif
        #if defined( RE_IndirectSpecular )
          radiance = radiance * tunA + tunRefl( tunP.xyz, tunDir( reflect( - geometryViewDir, geometryNormal ), tunP.w ), material.roughness ) * tunF;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance = clearcoatRadiance * tunA + tunRefl( tunP.xyz, tunDir( reflect( - geometryViewDir, geometryClearcoatNormal ), tunP.w ), material.clearcoatRoughness ) * tunF;
          #endif
        #endif
      }
    ` + SC.lights_fragment_end;
    put('fog_fragment', '- fogDensity * fogDensity * vFogDepth * vFogDepth', '- fogDensity * fogDensity * tunFd * tunFd');
    put('fog_fragment', '#ifdef USE_FOG', `#ifdef USE_FOG
      #if defined( STANDARD ) || defined( PHONG ) || defined( LAMBERT ) || defined( TOON )
        float tunFd = tunFog( vFogDepth, - vViewPosition );
      #else
        float tunFd = tunFog( vFogDepth );
      #endif`);
    // typed arrays pass through UniformsUtils.clone by reference, so every material shares these values
    for (const k in THREE.ShaderLib) { const u = THREE.ShaderLib[k].uniforms; if (u && (u.fogDensity || u.ambientLightColor)) Object.assign(u, { uTunM: { value: uM }, uTunK: { value: uK }, uTunP: { value: uP }, uTunC: { value: uC }, uTunL: { value: uL }, uTunS: { value: uS }, uTunD: { value: uD }, uTunE: { value: uE } }); }
  }
}

/* ================= sign atlas ================= */
const AT = { name: [0, 0, 1024, 150], clear: [0, 160, 380, 130], lights: [390, 160, 380, 130], arrow: [0, 300, 128, 128], exit: [140, 300, 256, 128], sos: [406, 300, 128, 128], door: [790, 160, 130, 260], cab: [930, 160, 90, 170], dist: [544, 300, 230, 120] };
function atlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
  const F = (w, s) => { g.font = `${w} ${s}px "Helvetica Neue", Arial, sans-serif`; }, R = (k, col, rad = 10, bd, bw = 6) => { const [x, y, w, h] = AT[k]; g.fillStyle = '#0c0d0e'; g.fillRect(x, y, w, h); g.fillStyle = col; g.beginPath(); g.roundRect(x + 2, y + 2, w - 4, h - 4, rad); g.fill(); if (bd) { g.strokeStyle = bd; g.lineWidth = bw; g.beginPath(); g.roundRect(x + 9, y + 9, w - 18, h - 18, rad * .7); g.stroke(); } };
  R('name', '#0d3b2c', 12, '#e9ece6', 5); g.fillStyle = '#f1f3ee'; F(700, 78); g.letterSpacing = '9px'; g.fillText('EASTRIDGE TUNNEL', 516, 80); g.letterSpacing = '0px';
  R('clear', '#e9b414', 10, '#161410', 6); g.fillStyle = '#161410'; F(700, 34); g.fillText('CLEARANCE', 190, 196); F(800, 62); g.fillText("14' - 6\"", 190, 246);
  R('lights', '#eceeea', 10, '#15171a', 6); g.fillStyle = '#15171a'; F(700, 34); g.fillText('TURN ON', 580, 196); F(800, 50); g.fillText('HEADLIGHTS', 580, 244);
  R('arrow', '#050606', 6); g.strokeStyle = '#2bff8a'; g.lineWidth = 13; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(64, 324); g.lineTo(64, 402); g.moveTo(32, 372); g.lineTo(64, 404); g.lineTo(96, 372); g.stroke();
  const man = (x, y, s) => { g.save(); g.translate(x, y); g.scale(s, s); g.lineWidth = 11; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.arc(8, -36, 9, 0, 7); g.fill(); g.beginPath(); g.moveTo(2, -20); g.lineTo(-6, 8); g.lineTo(12, 22); g.lineTo(6, 44); g.moveTo(-6, 8); g.lineTo(-16, 28); g.lineTo(-36, 28); g.moveTo(-24, -4); g.lineTo(-14, -20); g.lineTo(4, -20); g.lineTo(16, -4); g.lineTo(32, -8); g.stroke(); g.restore(); };
  R('exit', '#0a8f4c', 8); g.fillStyle = g.strokeStyle = '#f4fff8'; man(196, 364, 1); F(800, 58); g.fillText('EXIT', 312, 366);
  R('sos', '#e8601a', 8, '#fff', 5); g.fillStyle = '#fff'; F(800, 46); g.fillText('SOS', 470, 366);
  R('dist', '#0a8f4c', 8); g.fillStyle = g.strokeStyle = '#f4fff8'; man(596, 350, .8); F(700, 38); g.fillText('50 m', 700, 342); F(700, 40); g.fillText('← →', 700, 388);
  { const [x, y, w, h] = AT.door; g.fillStyle = '#d7dbd5'; g.fillRect(x, y, w, h); g.fillStyle = '#1c7a4a'; g.fillRect(x + 9, y + 9, w - 18, h - 9); g.fillStyle = '#186a40'; g.fillRect(x + 20, y + 24, w - 40, 86); g.fillStyle = '#cfe9da'; g.fillRect(x + 38, y + 36, w - 76, 52); g.fillStyle = '#c9cdc8'; g.fillRect(x + 18, y + 142, w - 36, 11); g.fillStyle = '#14573a'; g.fillRect(x + 20, y + 190, w - 40, 54); }
  { const [x, y, w, h] = AT.cab; g.fillStyle = '#b3341c'; g.fillRect(x, y, w, h); g.strokeStyle = '#7c2010'; g.lineWidth = 4; g.strokeRect(x + 7, y + 7, w - 14, h - 14); g.fillStyle = '#fff'; F(800, 30); g.fillText('SOS', x + w / 2, y + 40); g.fillStyle = '#d9dcd8'; g.fillRect(x + 16, y + 66, w - 32, 60); g.fillStyle = '#222'; g.fillRect(x + w - 24, y + 134, 8, 22); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/* ================= material ================= */
const FRAG = /* glsl */`
float rRough=.85, rMetal=0.; vec2 rN=vec2(0.); vec3 rEm=vec3(0.);
{
  float u=vE.x, v=vE.y, kind=floor(vE.z+.5), rnd=vE.w; float fu=max(fwidth(u),1e-4), fv=max(fwidth(v),1e-4); vec3 col; float s=u-uSm;
  if(kind<.5){ /* 0 portal concrete, board-formed */
    vec4 a=texture2D(tMacro,vec2(u/9.+rnd,v/6.)), b=texture2D(tMacro,vec2(u*.45,v*.05+rnd)), d=texture2D(tConc,vec2(u,v)/1.4);
    col=mix(vec3(.30,.285,.255),vec3(.40,.38,.345),clamp(a.r*.8+a.g*.3,0.,1.))*(1.+(d.r-.5)*.7); rN=(d.gb-.5)*1.3;
    col*=1.-.38*smoothstep(.45,.85,b.r)*(.4+.6*a.g); col*=1.-.5*cov(mod(v,1.2)-.6,-.02,.02,fv)-.4*cov(mod(u,3.)-1.5,-.012,.012,fu); col*=uTint;
  } else if(kind<1.5){ /* 1 lining: glazed panels, colour band, dark paint above */
    vec4 a=texture2D(tMacro,vec2(u/13.+rnd,v/6.)), b=texture2D(tMacro,vec2(u*.40,v*.05+rnd)), c=texture2D(tMacro,vec2(u*.05,v*1.3+rnd)); vec2 id=vec2(floor(u/1.5),floor((v-.28)/.76)); float h=rh1(id+rnd*50.);
    float jt=clamp(cov(mod(u+.75,1.5)-.75,-.009,.009,fu)+cov(mod(v-.28+.38,.76)-.38,-.009,.009,fv),0.,1.), up=smoothstep(3.32-fv,3.32+fv,v);
    vec3 tile=mix(vec3(.60,.60,.555),vec3(.68,.675,.63),h); float bd=cov(v,1.80,2.56,fv), st=cov(v,2.62,2.72,fv);
    tile=mix(tile,vec3(.020,.155,.185)*(.85+.3*h),bd); tile=mix(tile,vec3(.72,.30,.035),st);
    float grime=smoothstep(1.7,.25,v)*(.30+.75*a.r)+.45*smoothstep(.42,.85,b.r)*(.3+.7*a.g)+.25*smoothstep(.55,.9,c.r); tile*=1.-.62*clamp(grime,0.,1.); tile*=1.-.70*jt;
    vec3 pnt=vec3(.150,.155,.160)*(.70+.6*a.g)*(1.-.4*smoothstep(.45,.85,b.r)); pnt*=1.-.4*cov(mod(u,6.)-3.,-.015,.015,fu);
    col=mix(tile,pnt,up); rRough=mix(.20+.45*clamp(grime,0.,1.)+.3*jt,.72,up); rN=(vec2(h,rh1(id+7.))-.5)*.035*(1.-up)*(1.-smoothstep(.2,1.,fu));
  } else if(kind<2.5){ /* 2 ceiling and haunches: sooty concrete */
    vec4 tp=tunPos(-vViewPosition); float xl=tunX(tp.x); vec4 a=texture2D(tMacro,vec2(u/15.,xl/7.+rnd)), b=texture2D(tMacro,vec2(u*.02,xl*.7+rnd));
    col=mix(vec3(.105,.102,.098),vec3(.20,.195,.185),clamp(a.r*.8+a.g*.3,0.,1.))*(.72+.5*b.g); col*=1.-.55*cov(mod(u,6.)-3.,-.02,.02,fu)-.35*cov(mod(xl+20.,2.4)-1.2,-.014,.014,max(fwidth(xl),1e-4));
    float dl=abs(abs(xl)-${f(LAMP.X)}), w=1.+${f(.9)}*cos((s-${f(LAMP.D / 2)})*${f(Math.PI * 2 / LAMP.D)})*(1.-smoothstep(2.,10.,fu)); rEm=uTunL*col*(1.35*exp(-dl*1.5)+.18*exp(-dl*.4))*w*smoothstep(-1.,3.,tunIn(tp)); rRough=.9;
  } else if(kind<3.5){ /* 3 lamp rail: LED lenses in a steel tray. rnd = centre in v */
    float lo=abs(v-rnd), z=s-${f((LAMP.D - LAMP.L) / 2)}, on=pulse(z,${f(LAMP.D)},${f(LAMP.L)},fu), lx=1.-smoothstep(.22-fv*.5,.24+fv*.5,lo); 
    col=vec3(.09)*(1.-.5*cov(mod(u,3.)-1.5,-.02,.02,fu)); float rib=mix(.80+.2*step(.12,abs(mod(z,.425)-.2125)),.92,smoothstep(.05,.3,fu));
    rEm=uTunL*(20.*on*lx*rib+.02); rRough=.5; rMetal=.4;
  } else if(kind<4.5){ /* 4 galvanised trays, conduits, brackets */
    vec4 a=texture2D(tMacro,vec2(u*.6,v*2.+rnd)); col=vec3(.36,.37,.38)*(.6+.55*a.a); col*=1.-.55*pulse(u,.5,.22,fu)*step(.8,rnd); rMetal=.65; rRough=.46+.2*a.g;
  } else if(kind<5.5){ /* 5 jet fans */
    vec4 a=texture2D(tMacro,vec2(u*.5,v*.7)); col=vec3(.40,.42,.43)*(.72+.4*a.r); col*=1.-.5*cov(mod(u+rnd,1.2)-.6,-.012,.012,fu); rRough=.36; rMetal=.35;
  } else if(kind<6.5){ col=vec3(.012); rRough=.7; /* 6 voids */
  } else if(kind<7.5){ /* 7 turf on the roof */
    vec4 a=texture2D(tMacro,vec2(u,v)/17.), c=texture2D(tMacro,vec2(u,v)/3.1); col=mix(vec3(.235,.185,.090),vec3(.36,.295,.165),clamp(a.r*.6+c.g*.45,0.,1.))*(.7+.6*c.a); col=mix(col,vec3(.12,.12,.055),smoothstep(.45,.75,a.g)*.7)*uTint; rRough=.96;
  } else if(kind>8.5&&kind<9.5){ /* 9 deck concrete: pale tan, form-board lines, drip stains */
    vec4 a=texture2D(tMacro,vec2(u,v)/7.+rnd), b=texture2D(tMacro,vec2(u*.42,v*.06+rnd)), d=texture2D(tConc,vec2(u,v)/1.4);
    col=mix(vec3(.43,.370,.285),vec3(.60,.530,.420),clamp(a.r*.75+a.g*.35,0.,1.))*(1.+(d.r-.5)*.5); rN=(d.gb-.5)*1.1; col*=1.-.34*smoothstep(.48,.85,b.r)*(.35+.65*a.g); col*=1.-.30*cov(mod(v,1.2)-.6,-.012,.012,fv)-.22*cov(mod(u,2.4)-1.2,-.012,.012,fu); col*=mix(vec3(1.),uTint,.6); rRough=.88;
  } else if(kind>9.5&&kind<10.5){ /* 10 retaining wall: courses of long split-face blocks */
    float w0=texture2D(tMacro,vec2(u*.11,v*.19)).r-.5; float vv=v+w0*.045, row=floor(vv/.56), fr=vv-row*.56, rh=rh1(vec2(row,5.)); float len=2.1+1.9*rh, uu=u+rh*17.+w0*.10, bi=floor(uu/len), fb=uu-bi*len, h=rh1(vec2(bi,row)), h2_=rh1(vec2(bi+31.,row));
    vec4 a=texture2D(tMacro,vec2(u/11.,v/5.)), b=texture2D(tMacro,vec2(u*.36,v*.045+.3)), d=texture2D(tConc,vec2(u,v)/1.1), g=texture2D(tMacro,vec2(u*.8,v*1.5)+h*7.);
    col=mix(vec3(.43,.330,.205),vec3(.67,.535,.355),clamp(.12+h*.55+g.r*.45,0.,1.))*(.78+.44*d.r)*(.82+.36*g.a);
    float jh=.020+.030*h2_*step(.35,h), j1=clamp(cov(fr,-jh,jh,fv)+cov(fr-.56,-jh*.7,jh,fv),0.,1.), j2=cov(fb,-.014,.014,fu)*.75+cov(fb-len,-.014,.014,fu)*.75; float bev=smoothstep(.16,.0,fr)*(1.-smoothstep(.03,.12,fv)); // chiselled lower lip in its own shade
    col*=1.-.80*max(j1,min(1.,j2)); col*=1.-.30*bev; float sm=cov(mod(u,7.5)-3.75,-.022,.022,fu); col*=1.-.75*sm;
    col*=1.-.46*smoothstep(.46,.86,b.r)*(.35+.65*smoothstep(0.,7.,v)); col*=1.-.30*smoothstep(1.9,.8,v)*a.r; col*=.86+.28*a.g; col*=mix(vec3(1.),uTint,.6);
    rN=vec2((g.r-.5)*1.1+(h-.5)*.35,(g.g-.5)*1.1-bev*.6)*(1.-smoothstep(.06,.4,fv))+(d.gb-.5)*1.3; rRough=.93;
  } else if(kind>10.5){ /* 11 sodium lens, lit at dusk and night */
    col=vec3(.30,.27,.22); rEm=vec3(1.,.50,.16)*uTunD.w*7.; rRough=.4;
  } else { /* 8 atlas: rnd = own light */
    col=texture2D(tAtlas,vec2(u,v)).rgb; rEm=col*rnd; if(rnd<.5) rEm+=col*col*uDusk*.10; else col*=.2; rRough=.38;
  }
  diffuseColor.rgb=col; rRough=clamp(rRough,.12,1.);
}
`;

/* ================= geometry ================= */
const { LEN, SEG, STEP, MOD, Buf, frames, vert, sweep, box, extend, org } = KIT;
const A3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
// free quad: corners [t, x, y] in order bl, br, tr, tl; n = [right, up, forward]; r = atlas rect or null (then u,v = metres)
function quad(b, c, n, r, kind, rnd) {
  const L = c.map(([t, x, y]) => [x, y, -t]), e1 = A3(L[1], L[0]), e2 = A3(L[2], L[0]);
  const d = (e1[1] * e2[2] - e1[2] * e2[1]) * n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] - (e1[0] * e2[1] - e1[1] * e2[0]) * n[2], v = b.v, SM = KIT.SM;
  c.forEach(([t, x, y], i) => { const U = r ? (r[0] + (i === 1 || i === 2 ? r[2] - 1.5 : 1.5)) / 1024 : SM + t + (n[2] ? x : 0), W = r ? 1 - (r[1] + (i > 1 ? 1.5 : r[3] - 1.5)) / 512 : n[1] ? x : y; vert(b, t, x, y, n[0], n[1], n[2], U, W, kind, rnd, !n[2]); });
  if (d > 0) { b.tri(v, v + 1, v + 2); b.tri(v, v + 2, v + 3); } else { b.tri(v, v + 2, v + 1); b.tri(v, v + 3, v + 2); }
}
const front = (b, t, x0, x1, y0, y1, nf, r, kind, rnd) => quad(b, nf < 0 ? [[t, x0, y0], [t, x1, y0], [t, x1, y1], [t, x0, y1]] : [[t, x1, y0], [t, x0, y0], [t, x0, y1], [t, x1, y1]], [0, 0, nf], r, kind, rnd);
const wallR = (b, t0, t1, x, y0, y1, r, rnd) => quad(b, [[t1, x, y0], [t0, x, y0], [t0, x, y1], [t1, x, y1]], [-1, 0, 0], r, 8, rnd);
function cyl(b, t0, t1, x, y, r0, r1, kind, rnd, inner) { // along the road; inner = facing inwards
  const M = 14, base = b.v, q = inner ? -1 : 1, SM = KIT.SM; for (let i = 0; i <= M; i++) { const a = i / M * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); vert(b, t0, x + c * r0, y + s * r0, c * q, s * q, 0, SM + t0, i / M * 3, kind, rnd, true); vert(b, t1, x + c * r1, y + s * r1, c * q, s * q, 0, SM + t1, i / M * 3, kind, rnd, true); }
  for (let i = 0; i < M; i++) { const a = base + i * 2, B = a + 2, c = a + 1, d = a + 3; if (inner) { b.tri(a, c, B); b.tri(B, c, d); } else { b.tri(a, B, c); b.tri(B, d, c); } }
}
function disc(b, t, x, y, r, nf, kind) { const M = 14, base = b.v; for (let i = 0; i < M; i++) { const a = i / M * Math.PI * 2 * -nf; vert(b, t, x + Math.cos(a) * r, y + Math.sin(a) * r, 0, 0, nf, 0, 0, kind, 0, false); } for (let i = 1; i < M - 1; i++) b.tri(base, base + i, base + i + 1); }
const H = TUNNEL.roof, HW = 5.15, XR = 11.24, XL = -10.0, OR = -10.2, OL = -29.94;

function portal(b, t, nf) { // face plane at local station t; nf = -1 entry (faces us), +1 exit
  const T = d => t + d * -nf, TOP = 9.7, c = (d, x, y, lt, lx, h, rnd) => box(b, T(d), x, y, lt, lx, h, 0, rnd);
  // lintel with a projecting cap, haunch infills (the tube starts in the face plane)
  c(.7, -9.35, H, 1.4, 46.4, TOP - H, .21); c(.55, -9.35, TOP, 1.9, 47.2, .38, .4); quad(b, [[T(-.4), -33, TOP], [T(-.4), 14.2, TOP], [T(0), 14.2, TOP], [T(0), -33, TOP]], [0, -1, 0], null, 0, .3);
  for (const [xa, xb] of [[XR, XR - 1.55], [XL, XL + 1.35], [OR, OR - 1.35], [OL, OL + 1.55]]) quad(b, [[T(.02), xa, HW], [T(.02), xb, H], [T(.02), xa, H], [T(.02), xa, H]], [0, 0, nf], null, 0, .5);
  // piers: median nose, side piers and stepped wing walls running into the plateau
  c(.75, -10.1, 0, 2.3, .86, TOP + .38, .6); for (const x of [12.05, -30.75]) c(.7, x, 0, 1.9, 1.62, TOP + .75, .7);
  for (const sg of [1, -1]) { const x0 = sg > 0 ? 12.8 : -31.5; for (let i = 0; i < 4; i++) c(.6, x0 + sg * (1.6 + i * 3.2), 4.2, .8, 3.2, 5.0 - i * .75, .3 + i * .1); }
  // lettering, lane signals hung from the lintel
  const S = T(-.06); front(b, S, -4.75, 5.95, 7.35, 8.92, nf, AT.name, 8, .1);
  if (nf < 0) { front(b, S, -9.1, -5.4, 7.45, 8.72, nf, AT.clear, 8, .1); front(b, S, 6.6, 10.3, 7.45, 8.72, nf, AT.lights, 8, .1); signals(b, t - .25); }
}
function signals(b, t) { for (const x of path.ROAD.LANES) { box(b, t + .13, x, H - .92, .22, .86, .86, 4, .2); front(b, t - .01, x - .37, x + .37, H - .86, H - .12, -1, AT.arrow, 8, 5); } }

function build(b, i, tn) {
  b.begin(); frames(i); const S0 = i * LEN, ta = tn.a - 2 - S0, tb = tn.b + 2 - S0, k0 = Math.max(0, Math.round(ta / STEP)), k1 = Math.min(SEG, Math.round(tb / STEP)), W = (pts, kind, rnd) => sweep(b, 0, 1, pts, kind, rnd, k0, k1);
  // our tube: right lining, haunch, ceiling, haunch, dividing wall (profiles run anticlockwise so faces point inwards)
  W([[XR, .27], [XR, HW]], 1, .11); W([[XR, HW], [XR - 1.55, H], [XL + 1.35, H], [XL, HW]], 2, .2); W([[XL, HW], [XL, .9]], 1, .37);
  // oncoming tube
  W([[OR, .9], [OR, HW]], 1, .53); W([[OR, HW], [OR - 1.35, H], [OL + 1.55, H], [OL, HW]], 2, .6); W([[OL, HW], [OL, .27]], 1, .71);
  // lamp rails
  for (const c of [LAMP.C0, LAMP.C1]) for (const sx of [1, -1]) { const x = c + sx * LAMP.X, y = LAMP.Y, w = .31; W([[x + w, y], [x + w, H]], 4, .3); W([[x + w, y], [x - w, y]], 3, x + y); W([[x - w, H], [x - w, y]], 4, .3); }
  // cable trays, handrail over the walkway, conduit
  W([[XR, 4.50], [XR - .38, 4.50], [XR - .38, 4.62], [XR, 4.62]], 4, .9); W([[XL, 4.62], [XL + .34, 4.62], [XL + .34, 4.50], [XL, 4.50]], 4, .9);
  W([[XR, 1.18], [XR - .06, 1.20], [XR - .06, 1.26], [XR, 1.28]], 4, .3); W([[XR, 3.86], [XR - .09, 3.89], [XR - .09, 3.98], [XR, 4.0]], 4, .2);
  // roof slab under turf, joined to the plateau on both sides
  W([[-32.6, 5.6], [-31.4, 7.05], [-20, 7.45], [1, 7.45], [12.6, 7.05], [13.8, 5.6]], 7, 0);
  // furniture, on a 100 m rhythm; stations are metres past the entry portal
  const lo = S0 + k0 * STEP, hi = S0 + k1 * STEP, each = (step, off, fn) => { for (let s = tn.a + off + Math.ceil((lo - tn.a - off) / step) * step; s < hi; s += step) if (s - tn.a > 4 && tn.b - s > 4) fn(s - S0); };
  each(100, 60, t => { for (const x of [-.55, 1.75]) { const y = 5.86; cyl(b, t - 1.7, t + 1.7, x, y, .52, .52, 5, 0); cyl(b, t - 2.1, t - 1.7, x, y, .60, .52, 5, .3); cyl(b, t + 1.7, t + 2.1, x, y, .52, .60, 5, .3); cyl(b, t - 2.1, t - 1.4, x, y, .58, .47, 5, .3, true); disc(b, t - 1.45, x, y, .48, -1, 6); disc(b, t + 2.1, x, y, .59, 1, 6); cyl(b, t - 2.0, t - 1.45, x, y, .13, .17, 5, 0); disc(b, t - 2.0, x, y, .13, -1, 4); for (const d of [-1.2, 1.2]) box(b, t + d, x, y + .45, .10, .5, .35, 4, .2); } });
  each(200, 160, t => signals(b, t));
  each(100, 34, t => { // emergency exit: door, lit header, flag sign facing the traffic, light strips either side
    wallR(b, t - .75, t + .75, XR - .02, .28, 2.72, AT.door, .12); wallR(b, t - .85, t + .85, XR - .03, 2.80, 3.48, AT.exit, 2.6);
    box(b, t - 1.3, XR - .50, 2.95, .10, .98, .56, 4, .2); front(b, t - 1.36, XR - .97, XR - .03, 2.98, 3.48, -1, AT.exit, 8, 3.4);
    for (const d of [-1.12, 1.12]) wallR(b, t + d - .11, t + d + .11, XR - .03, .28, 3.4, [160, 312, 4, 4], 2.4);
  });
  each(50, 12, t => { box(b, t, XR - .13, 1.35, .62, .26, 1.05, 4, .2); wallR(b, t - .29, t + .29, XR - .27, 1.38, 2.37, AT.cab, .15); front(b, t - .32, XR - .26, XR, 1.38, 2.37, -1, [950, 215, 40, 8], 8, .1); front(b, t - .33, XR - .60, XR - .02, 2.52, 3.10, -1, AT.sos, 8, 3.0); box(b, t - .27, XR - .31, 2.50, .10, .60, .62, 4, .2); });
  each(50, 37, t => wallR(b, t - .45, t + .45, XR - .015, 1.36, 1.78, AT.dist, 1.5));
  if (k0 > 0) portal(b, k0 * STEP, -1); if (k1 < SEG) portal(b, k1 * STEP, 1);
  b.end(org, 66);
}

/* ---- running under a highway deck ---- */
function buildDeck(b, i, tn) {
  b.begin(); frames(i); const S0 = i * LEN, o = tn.a - S0, L = tn.b - tn.a, lo = Math.max(0, -o), hi = Math.min(L, LEN - o), XR = DK.XR, Y = DK.Y, eps = 1e-6;
  // strip between two edge lines A(z), B(z) = [x, y]; n = facing [right, up]
  const strip = (z0, z1, A, B, n, kind, rnd) => {
    z0 = Math.max(z0, lo); z1 = Math.min(z1, hi); if (z1 - z0 < .01) return; const st = [z0]; for (let t = Math.floor((z0 + o) / STEP + 1 + eps) * STEP; t < z1 + o - .01; t += STEP) st.push(t - o); st.push(z1); const v0 = b.v;
    for (const z of st) for (const p of [A(z), B(z)]) vert(b, z + o, p[0], p[1], n[0], n[1], 0, KIT.SM + z + o, n[1] ? p[0] : p[1], kind, rnd, true);
    const a = A(z0), c = B(z0), flip = (c[1] - a[1]) * n[0] - (c[0] - a[0]) * n[1] > 0; for (let k = 0; k < st.length - 1; k++) { const q = v0 + k * 2; if (flip) { b.tri(q, q + 2, q + 1); b.tri(q + 1, q + 2, q + 3); } else { b.tri(q, q + 1, q + 2); b.tri(q + 1, q + 3, q + 2); } }
  };
  const has = z => z >= lo - eps && z < hi, inGap = z => DK.G.some(g => z > g[0] - .3 && z < g[1] + .3), F2 = (z, nf, x0, x1, y0, y1, rnd, kind = 9) => front(b, z + o, x0, x1, y0, y1, nf, null, kind, rnd);
  const under = (z0, z1, x0, x1, y, rnd, kind = 9) => quad(b, [[z0 + o, x0, y], [z0 + o, x1, y], [z1 + o, x1, y], [z1 + o, x0, y]], [0, -1, 0], null, kind, rnd);
  const side = (z0, z1, x, y0, y1, nx, rnd, kind = 9) => quad(b, [[z0 + o, x, y0], [z1 + o, x, y0], [z1 + o, x, y1], [z0 + o, x, y1]], [nx, 0, 0], null, kind, rnd);
  const beam = (z, w, x0, x1, y0, y1, rnd) => { F2(z - w / 2, -1, x0, x1, y0, y1, rnd); F2(z + w / 2, 1, x0, x1, y0, y1, rnd + .1); under(z - w / 2, z + w / 2, x0, x1, y0, rnd + .2); side(z - w / 2, z + w / 2, x0, y0, y1, -1, rnd); };
  // right: block wall above the barrier; slab, edge girder and parapet, broken at the gaps and joints
  strip(0, L, () => [XR, .88], () => [XR, Y + .1], [-1, 0], 10, .3);
  const cuts = [0]; for (let z = DK.JO; z < L; z += DK.JP) if (dkDark(z) <= 0 && !inGap(z)) cuts.push(z - DK.JW, z + DK.JW); for (const g of DK.G) cuts.push(g[0], g[1]); cuts.push(L); cuts.sort((a, c) => a - c);
  for (let k = 0; k < cuts.length; k += 2) {
    const a = cuts[k], c = cuts[k + 1], E = d => z => [dkEdge(z) + d, 0]; const at = (d, y) => z => [dkEdge(z) + d, y];
    strip(a, c, at(0, Y), () => [XR + .2, Y], [0, -1], 9, .21); strip(a, c, at(-.30, 6.60), at(-.30, 8.95), [-1, 0], 9, .52); strip(a, c, at(-.30, 6.60), at(.42, 6.60), [0, -1], 9, .7); strip(a, c, at(.42, 6.60), at(.42, Y), [1, 0], 9, .33);
    for (const [z, nf] of [[a, -1], [c, 1]]) if (z > .1 && z < L - .1 && has(z)) F2(z, nf, dkEdge(z) - .3, XR + 1.4, Y, 8.5, .4);
  }
  // walled stretches: concrete wall on the median, both faces, and its ends
  for (const [a, c] of DK.D) { strip(a, c, () => [-10.02, .5], () => [-10.02, Y], [1, 0], 9, .11); strip(a, c, () => [-10.40, .5], () => [-10.40, Y], [-1, 0], 9, .81); for (const [z, nf] of [[a, -1], [c, 1]]) if (has(z)) F2(z, nf, -10.40, -10.02, .5, Y, .2); }
  // transverse girders, and the big cross-beams on their columns
  for (let z = 1.4; z < L; z += 2.8) if (has(z) && !inGap(z) && !inGap(z - .5) && !inGap(z + .5)) { const d = Math.abs(((z - DK.CZ) % DK.CP + DK.CP) % DK.CP); if (d > 1.2 && d < DK.CP - 1.2) beam(z, .42, dkEdge(z) + .42, XR, DK.YG, Y, (z * .37) % 1); }
  for (let z = DK.CZ; z < L; z += DK.CP) if (has(z)) {
    const e = Math.min(dkEdge(z) + .42, DK.CX - .9), dk = dkDark(z) > .5, t = z + o; beam(z, 1.5, dk ? -10.02 : e, XR, DK.YB, Y, (z * .13) % 1); if (dk) continue;
    const M = 18, base = b.v, R = DK.CR, rnd = (z * .29) % 1, rings = [[-.1, R * 1.0], [5.15, R], [DK.YB, R * 1.38]];
    for (const [y, r] of rings) for (let k = 0; k <= M; k++) { const a = k / M * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); vert(b, t + s * r, DK.CX + c * r, y, c, 0, s, KIT.SM + t + a * R, y, 9, rnd, false); }
    for (let q = 0; q < 2; q++) for (let k = 0; k < M; k++) { const a = base + q * (M + 1) + k, c = a + M + 1; b.tri(a, a + 1, c); b.tri(a + 1, c + 1, c); }
    // downpipe on the wall opposite
    if (Math.round((z - DK.CZ) / DK.CP) % 2) { box(b, t + 1.1, XR - .07, .9, .13, .13, 5.1, 4, .2); for (const y of [1.6, 3.4, 5.2]) box(b, t + 1.1, XR - .08, y, .2, .18, .06, 4, .1); }
  }
  // sodium wall lights
  for (let z = DK.LP; z < L - 4; z += DK.LP) if (has(z)) { box(b, z + o, XR - .30, 5.42, .55, .5, .16, 4, .2); under(z - .24, z + .24, XR - .52, XR - .10, 5.40, 0, 11); F2(z - .28, -1, XR - .50, XR - .12, 5.30, 5.42, 0, 11); }
  // edge beams with a parapet and rails: it starts and ends like any flyover
  for (const [z, nf] of [[0, -1], [L, 1]]) if (z + o >= 0 && z + o < LEN) {
    const x0 = dkEdge(z) - .3, x1 = 15.5, zc = z + nf * .25; beam(zc, .5, x0, x1, 6.60, 9.0, .45); quad(b, [[zc - .3 + o, x0, 9], [zc - .3 + o, x1, 9], [zc + .3 + o, x1, 9], [zc + .3 + o, x0, 9]], [0, 1, 0], null, 9, .4);
    F2(z + nf * .56, nf, x0 - .05, x1, 7.62, 7.80, .9); for (const y of [9.32, 9.62]) box(b, zc + o, (x0 + x1) / 2, y, .07, x1 - x0, .07, 4, .2); for (let x = x0 + .3; x < x1; x += 2.4) box(b, zc + o, x, 9, .09, .09, .66, 4, .2);
    if (nf < 0) front(b, zc - .28 + o, .1, 3.6, 7.05, 8.35, nf, AT.clear, 8, .06);
  }
  b.end(org, 66);
}

/* ================= module ================= */
export async function create(ctx) {
  const { scene, camera, state } = ctx, RU = ctx.modules.road?.uniforms; if (!RU) return {};
  const uSm = { value: 0 }, mat = extend(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, metalness: 0 }), { ...RU, tAtlas: { value: atlas() }, uSm }, 'aE', FRAG, '-tun');
  const patch = mat.onBeforeCompile; mat.onBeforeCompile = sh => { patch(sh); sh.fragmentShader = 'uniform sampler2D tAtlas; uniform float uSm;\n' + sh.fragmentShader; };
  const root = new THREE.Group(); root.name = 'tunnel'; scene.add(root); const slots = [];
  for (let k = 0; k < 7; k++) { const b = new Buf(8000, 20000, 'aE', mat); b.end0 = k === 0 || k === 6; b.mesh.visible = false; b.ci = -1; root.add(b.mesh); slots.push(b); }
  // compile up front: an empty draw during the first frames
  let warm = 4; slots[0].g.setDrawRange(0, 0); slots[0].mesh.visible = true; slots[0].mesh.frustumCulled = false;

  let tn = null, cell = -1; const Minv = new THREE.Matrix4(), M = new THREE.Matrix4(), A = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3();
  function frame(t) { // chord frame + knots of the centreline
    path.pos(t.a, 0, 0, A); path.pos(t.b, 0, 0, B); const len = Math.hypot(B.x - A.x, B.z - A.z), ex = (B.x - A.x) / len, ez = (B.z - A.z) / len, qx = -ez, qz = ex;
    Minv.set(ex, 0, ez, -(ex * A.x + ez * A.z), 0, 1, 0, -A.y, qx, 0, qz, -(qx * A.x + qz * A.z), 0, 0, 0, 1); uP[1] = t.b - t.a; uP[2] = N / len; uSm.value = ((t.a % MOD) + MOD) % MOD;
    let s = t.a; for (let i = 0; i <= N; i++) {
      const want = i / N * len; for (let n = 0; n < 200; n++) { path.pos(s, 0, 0, P); const c = (P.x - A.x) * ex + (P.z - A.z) * ez; if (c >= want - 1e-3 || s >= t.b) break; s = Math.min(t.b, s + Math.max(.001, want - c)); }
      const h = path.heading(s), fx = Math.sin(h), fz = -Math.cos(h); uK[i * 4] = (P.x - A.x) * qx + (P.z - A.z) * qz; uK[i * 4 + 1] = s - t.a; uK[i * 4 + 2] = P.y - A.y; uK[i * 4 + 3] = fx * qx + fz * qz;
    }
  }
  const lightDir = new THREE.Vector3(); let theme = 'day';
  function sunIn() { // sun direction in the chord frame of the current tunnel
    if (theme === 'dusk') lightDir.set(-.62, .30, -.72).normalize(); else lightDir.copy(ctx.modules.sky?.theme?.keyDir || lightDir.set(-.8, .6, .3));
    lightDir.transformDirection(Minv); uD[0] = lightDir.x; uD[1] = lightDir.y; uD[2] = lightDir.z; uD[3] = theme === 'night' ? 1 : theme === 'dusk' ? .45 : 0;
    if (theme === 'dusk') { uE[0] = 1.3; uE[1] = .60; uE[2] = .22; uE[3] = 1; } else uE[3] = 0;
  }
  function stream(s, max) {
    const c = Math.floor(s / 20); if (c !== cell) { cell = c; const n = path.tunnels(Math.max(0, s - 90), s + 1000)[0] || null; if ((n && n.a) !== (tn && tn.a)) { tn = n; for (const b of slots) { b.ci = -1; b.mesh.visible = false; b.mesh.castShadow = b.end0 && tn?.kind !== 'deck'; } if (tn) { frame(tn); sunIn(); } uP[0] = tn ? tn.kind === 'deck' ? 2 : 1 : 0; } }
    if (!tn) return; const i0 = Math.floor(tn.a / LEN); let n = 0;
    for (let k = 0; k < slots.length && n < max; k++) if (slots[k].ci !== i0 + k) { if ((i0 + k) * LEN > tn.b + 2) continue; (tn.kind === 'deck' ? buildDeck : build)(slots[k], i0 + k, tn); slots[k].ci = i0 + k; slots[k].mesh.frustumCulled = true; n++; }
  }
  return {
    root, slots,
    update(dt, st) {
      if (warm && !--warm && slots[0].ci < 0) slots[0].mesh.visible = false;
      stream(st.s, 1); st.deck = 0; st.dark = 0; if (!tn) return; if (tn.kind === 'deck') { const z = st.s - tn.a; st.deck = path.inTunnel(st.s, 6); st.dark = ss(-2, 14, dkDark(z + 6)); }
      M.multiplyMatrices(Minv, camera.matrixWorld); uM.set(M.elements); uP[3] = st.s - tn.a; uC[0] = st.s > tn.a && st.s < tn.b ? 1 : 0;
    },
    reset(st) { cell = -1; stream(st.s, 9); },
    setTheme(t) { theme = t; // warm-white lamps; brighter by day so the change from sunlight is not a black hole
      const l = t === 'day' ? 2.1 : t === 'dusk' ? 1.6 : 1.2; uL[0] = l; uL[1] = l * .86; uL[2] = l * .67;
      const g = scene.fog?.color, k = t === 'day' ? 1.05 : 1.1; if (g) { uS[0] = g.r * k; uS[1] = g.g * k; uS[2] = g.b * k; } if (tn) sunIn();
    },
  };
}
