// The player's garage: every rideable bike, its looks and its numbers. Names and paint are invented for this game, except the S1000 RR:
// a downloaded model by VTX under CC BY-NC-SA 4.0 (non-commercial, credit required, same license for the converted files in models/).
// col: base paint, second colour, accent (stripes, lettering), rim, anod (anodised parts), glow (light colour or 0 for none). Hex numbers.
// finish: gloss | matte | chrome | pearl (colour shift between base and shift). pattern: which livery is painted (see bike.js, garage.js).
// body: shape in the garage (race | naked | cafe | stealth), cockpit: what the rider sees (race | naked | retro | stealth). Default race.
// stat: multipliers on the stock bike. top = top speed, acc = drive, turn = steering, brake. sound: pitch and growl multipliers.
export const BIKES = [
  { id: 'vanta', name: 'VANTA RR', tag: 'The original. Red, fast, honest.', num: '27', pattern: 'stock', finish: 'gloss', screen: 0x1c1d1e, dash: 0x2f7dff,
    col: { base: 0xc20d14, second: 0xf2f3f4, accent: 0xffb52e, rim: 0xb00d14, anod: 0xd00a16, glow: 0 }, stat: { top: 1, acc: 1, turn: 1, brake: 1 }, sound: { pitch: 1, growl: 1 } },
  { id: 's1000rr', name: 'S1000 RR', tag: 'The real one. Red over carbon, made for the track.', num: '10', pattern: 'stock', finish: 'gloss', screen: 0x2a1212, dash: 0x2f7dff,
    model: 'models/s1000rr.glb', ride: 'models/s1000rr-ride.glb', screenAt: [0, .985, -.588, -.42, .89], credit: [['“BMW S1000 RR”', 'https://sketchfab.com/3d-models/bmw-s1000-rr-1873aed292d6465694119bd81860a0c2'], [' by '], ['VTX', 'https://sketchfab.com/VTX_car'], [', '], ['CC BY-NC-SA 4.0', 'http://creativecommons.org/licenses/by-nc-sa/4.0/'], ['. Simplified for this game.']],
    col: { base: 0xc80a0a, second: 0x0d0d0f, accent: 0xf2f3f4, rim: 0x131313, anod: 0xb9bdc2, glow: 0 }, stat: { top: 1.04, acc: 1.04, turn: 1.03, brake: 1.05 }, sound: { pitch: 1.03, growl: 1.1 } },
  { id: 'toxin', name: 'TOXIN V4', tag: 'Acid green scales over deep violet. Glows from below.', num: '66', pattern: 'scales', finish: 'pearl', shift: 0x6a18ff, screen: 0x173a12, dash: 0x7dff2a,
    col: { base: 0x5dff1f, second: 0x2a0b52, accent: 0xb6ff3d, rim: 0x7dff2a, anod: 0x7a22ff, glow: 0x58ff2a }, stat: { top: .99, acc: 1.07, turn: 1.04, brake: 1 }, sound: { pitch: .94, growl: 1.25 } },
  { id: 'ember', name: 'EMBER KURO', tag: 'Matte black shell, molten cracks that pulse with the revs.', num: '13', pattern: 'lava', finish: 'matte', screen: 0x2a0d05, dash: 0xff5a14,
    col: { base: 0x0d0d0f, second: 0x1b1a1c, accent: 0xff4a0a, rim: 0xff4a0a, anod: 0xff6a1a, glow: 0xff4208 }, stat: { top: 1.03, acc: 1.02, turn: .97, brake: 1.02 }, sound: { pitch: .9, growl: 1.4 } },
  { id: 'kitsune', name: 'KITSUNE 77', tag: 'Hot pink to cyan, street-art fox, neon edges.', num: '77', pattern: 'fox', finish: 'pearl', shift: 0x18d8ff, screen: 0x3a1040, dash: 0xff3fb4,
    col: { base: 0xff2f9a, second: 0x12c8f0, accent: 0xfff04a, rim: 0x18d8ff, anod: 0xff3fb4, glow: 0xff2fd0 }, stat: { top: .97, acc: 1.03, turn: 1.12, brake: 1.06 }, sound: { pitch: 1.08, growl: .95 } },
  { id: 'aurum', name: 'AURUM S', tag: 'Liquid gold over black carbon. Built for top speed.', num: '01', pattern: 'royal', finish: 'chrome', screen: 0x2a2008, dash: 0xffc23a,
    col: { base: 0xffb327, second: 0x0b0b0d, accent: 0xffe7a8, rim: 0xffc548, anod: 0xffb327, glow: 0 }, stat: { top: 1.07, acc: 1, turn: .95, brake: .98 }, sound: { pitch: .97, growl: 1.15 } },
  { id: 'glacier', name: 'GLACIER 11', tag: 'Ice-white pearl, chrome-blue hex armour. Turns on a coin.', num: '11', pattern: 'hex', finish: 'pearl', shift: 0x7fd4ff, screen: 0x12344a, dash: 0x4fd8ff,
    col: { base: 0xeef6fb, second: 0x1a78d8, accent: 0x4fd8ff, rim: 0x2f9dff, anod: 0x2f9dff, glow: 0x37c8ff }, stat: { top: 1, acc: .98, turn: 1.08, brake: 1.12 }, sound: { pitch: 1.12, growl: .9 } },
  { id: 'ronin', name: 'RONIN SF', tag: 'Naked streetfighter. Nothing to hide.', num: '47', pattern: 'slash', finish: 'gloss', screen: 0x1c1d1e, dash: 0xff6a00, body: 'naked', cockpit: 'naked',
    col: { base: 0x6d747b, second: 0x0d0e10, accent: 0xff6a00, rim: 0xff6a00, anod: 0xff7a1a, glow: 0 }, stat: { top: .96, acc: 1.10, turn: 1.10, brake: 1.04 }, sound: { pitch: .96, growl: 1.35 } },
  { id: 'monarch', name: 'MONARCH 74', tag: 'Racing green, tan leather, round clocks.', num: '74', pattern: 'retro', finish: 'gloss', screen: 0x2b2a24, dash: 0xffd28a, body: 'cafe', cockpit: 'retro',
    col: { base: 0x0b3b26, second: 0xeee3c8, accent: 0xd8a24a, rim: 0xc99a4b, anod: 0xcfd3d6, glow: 0 }, stat: { top: .98, acc: 1.02, turn: 1.06, brake: 1.02 }, sound: { pitch: .88, growl: 1.2 } },
  { id: 'spectre', name: 'SPECTRE X', tag: 'Stealth black, cut by violet light.', num: '00', pattern: 'stealth', finish: 'matte', screen: 0x120a20, dash: 0xa06bff, body: 'stealth', cockpit: 'stealth',
    col: { base: 0x15161a, second: 0x26282f, accent: 0xa06bff, rim: 0x1b1c20, anod: 0x8a5cff, glow: 0x8a4dff }, stat: { top: 1.08, acc: 1.05, turn: .98, brake: 1.04 }, sound: { pitch: 1.04, growl: 1.3 } },
];
// the built bikes wear our own panels, paint and parts on that same model, so they carry its credit too
for (const b of BIKES) if (!b.model) b.credit = [['Built on '], ...BIKES[1].credit.slice(0, -1), ['. Reworked for this game.']];
export const byId = id => BIKES.find(b => b.id === id) || BIKES[0];
const KEY = 'redline-boys:bike';
export const load = () => { try { return byId(localStorage.getItem(KEY)); } catch { return BIKES[0]; } };
export const save = id => { try { localStorage.setItem(KEY, id); } catch { /* private mode */ } };
