# Redline Boys

A first-person superbike game that runs in the browser. One helmet cam, seven bikes, live traffic, 48 km of road through 13 areas, by day, at dusk or at night.

![Beach road by day](docs/miami-beach-day.jpg)

## Play with friends

1. Open the game and choose **Play with friends**.
2. Create a room and send your friends the link or the 4-character code.
3. Up to 6 riders share the same road. The host picks race or free ride and starts.

No account and no install. Players connect directly to each other, so very strict networks (some offices, schools and mobile carriers) can block a room.

## Controls

| Key | Does |
| --- | --- |
| W or ↑ | Throttle |
| S or ↓ | Brake |
| A D or ← → | Lean |
| Space | Wheelie |
| P | Pause |
| R | Restart |
| M | Sound on or off |

On phones the buttons are on the screen.

## Run it yourself

There is no build step. Serve the folder with any static server and open it:

```bash
python3 -m http.server 8000
```

## Made with

[three.js](https://threejs.org), Web Audio and [PeerJS](https://peerjs.com). The bikes, city, traffic and sounds are generated in code, except one model:

- [“BMW S1000 RR”](https://sketchfab.com/3d-models/bmw-s1000-rr-1873aed292d6465694119bd81860a0c2) by [VTX](https://sketchfab.com/VTX_car), [CC BY-NC-SA 4.0](http://creativecommons.org/licenses/by-nc-sa/4.0/), simplified for this game. Files in `models/` keep that license: credit the maker, no commercial use.

This is a fan project and is not connected to any bike maker.
