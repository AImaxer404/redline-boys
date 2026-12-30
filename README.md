# Redline Boys

A first-person superbike game that runs in the browser. One helmet cam, ten bikes, live traffic, 48 km of road through 13 areas, by day, at dusk or at night.

![Beach road by day](docs/miami-beach-day.jpg)

## Play with friends

1. Open the game and choose **Play with friends**.
2. Create a room and send your friends the link or the 4-character code.
3. Up to 6 riders share the same road. The host picks race or free ride and starts.

No account and no install. Players connect directly to each other. When a network blocks that (some mobile carriers, offices and schools), the game goes through two public MQTT brokers (EMQX and HiveMQ) instead: nicknames and positions are encrypted with a key made from the room code. That keeps the curious out, but a 4-character code is not a strong secret.

Whoever creates the room is the host. If the host reloads or loses the connection, opening the room link again in the same browser gives the room back.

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

### Graphics

The **Graphics** button in the menu and on the pause screen switches between Auto, Low, Medium, High and Ultra. Auto measures your device and adjusts itself. Low is the fastest, Ultra is the sharpest and needs a strong device. The choice is saved.

### On a phone

Turn the phone sideways: the whole game is in landscape, even when rotation lock is on. Only the two screens where you type a name or a code stay upright, like the phone's keyboard.

- Left thumb on the pad steers. Brake and wheelie are on the right, and the gas is automatic.
- The menu and the pause screen have two switches: steer with your thumb or by tilting the phone, and gas automatic or on a button.
- For full screen on an iPhone, use Share, then Add to Home Screen. Android goes full screen by itself.

Phones get their own picture settings. Laptops are not affected.

## Run it yourself

There is no build step. Serve the folder with any static server and open it:

```bash
python3 -m http.server 8000
```

## Made with

[three.js](https://threejs.org), Web Audio and [PeerJS](https://peerjs.com). The bikes, city, traffic and sounds are generated in code, except one model:

- [“BMW S1000 RR”](https://sketchfab.com/3d-models/bmw-s1000-rr-1873aed292d6465694119bd81860a0c2) by [VTX](https://sketchfab.com/VTX_car), [CC BY-NC-SA 4.0](http://creativecommons.org/licenses/by-nc-sa/4.0/), simplified for this game. In the garage the other nine bikes are built from the same model, with their own panels, paint and parts. Files in `models/` keep that license: credit the maker, no commercial use.

This is a fan project and is not connected to any bike maker.
