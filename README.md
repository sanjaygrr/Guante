# Yema

**A rhythm game you play with your bare hands.** Touch your thumb to a finger and that finger plays a note. Use one finger, one hand or both: the game adapts to the movement you have. A webcam is enough; a keyboard or a touch screen works too.

**[Play it in the browser](https://guante-production.up.railway.app)** · nothing to install, no account

![A night concert in the desert, made of cubes: four woven lanes of notes, mountains that move with the sound, animals that dance and a hand with painted fingertips that copies the player's](docs/preview.jpg)

## Play

The game opens in Spanish, with an English switch, and asks one thing at a time: who plays, which hand and fingers, how fast, what music. Then it turns the camera on, shows you your hand and measures how far each finger comes toward the thumb. The next time, **JUGAR** starts the same exercise.

The stage is a night in the Atacama desert, made of cubes. The song starts at sunset and ends at sunrise, the front range of mountains moves with the sound, and the hand on screen copies yours. Every finger has its own color and its own shape: circle, square, diamond and cross.

Each person has a history: notes hit per finger, stars, level, and a spreadsheet to download. It is saved in that browser only. Nothing is uploaded, so it does not follow you to another device.

## Advanced settings

Everything else lives in **Ajustes avanzados** (Advanced settings). The default there is one hand, four lanes:

| | Lane 1 | Lane 2 | Lane 3 | Lane 4 |
|---|---|---|---|---|
| **Hand** (thumb to…) | index | middle | ring | pinky |
| **Keyboard** | D | F | J | K |
| **Touch** | pad 1 | pad 2 | pad 3 | pad 4 |

Under **Your hands** you turn fingers on or off, from one finger up to both hands (eight lanes). The lanes, keys and pads follow that choice. One lane uses F, because Space is tap tempo. **Any finger** plays the closest note, whatever its lane. **Long notes** can be turned off. **Pinch reach** sets how close a pinch has to be. **Calm** is the slowest level: one note every four beats, no holds.

Hit each note as it reaches the line and hold the long ones. Ten hits in a row raise the multiplier, up to ×4. `Esc` pauses. At the end you get accuracy and average timing for each lane you turned on.

**Pick the music**

- **Nerve / 01**, an original track written in code.
- **YouTube.** Paste a link and press **Start session**. The browser asks to share this tab with its audio. The game listens, finds the beat and starts dropping notes after about 12 seconds. When the song ends it keeps the hits it heard, and from then on the notes follow those hits. Where sharing is not available, **Tap a grid** (8 taps to start, 16 or more to lock the tempo) and **Record** still work. A pattern can be shared as a link.
- **Your own audio file.** It is analysed in the browser and never uploaded.

## How it works

- **Hand.** [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) finds 21 points on each hand in frame. The gap between thumb and fingertip is divided by the size of the palm, so distance to the camera does not matter. Separate thresholds for closing and opening stop one pinch from counting twice. Calibration measures how far each finger opens and closes and sets its threshold inside that range, so a finger does not have to reach the thumb. During a song, a finger that tries and stops short gets a slightly wider threshold for the next notes, up to 35% more. Fingers you turned off never trigger. With both hands on, each hand keeps its own pinch. Video never leaves the device.
- **Tempo.** YouTube gives pages no audio, so the browser captures the sound of its own tab, with your permission. Three clicks before the song measure the capture delay. The beat comes from how the onsets repeat, and a straight line through them sets tempo and phase. The sound is analyzed in memory, never stored or uploaded. With **Tap a grid**, the line goes through your taps instead.
- **Audio files.** Note onsets are peaks in spectral flux; with four lanes, the strongest of four frequency bands picks the lane, and with any other number the notes take turns.
- **The ridges** in the advanced view, and the front mountains of the stage, are the spectrum of whatever is playing. While listening to YouTube, they react to the captured tab audio.
- **Timing.** Notes follow the clock of the song, not the clock of the screen, so a dropped frame does not shift them.

Plain JavaScript modules and [three.js](https://threejs.org), no build step.

```bash
python3 -m http.server -d docs 8000    # then open http://localhost:8000
node --test tests/*.test.mjs
```

## Limits

- The camera adds delay. Run **Calibrate** before playing with your hand.
- You can record your own pattern with up to four lanes.
- Listening needs Chrome, Edge or Brave on a computer. Safari, Firefox and phones use **Tap a grid** or **Record** instead.
- During the first listen the notes follow a steady beat, so soft songs without drums may get few notes or none until the replay.
- Ads cannot always be detected; there is a button to hold the notes while one plays.
- It is a game. Its timing numbers are not a medical measurement.

## Where it comes from

It started in 2024 as a pygame prototype, still in [`src/`](src). It ships without music: put your own `.ogg` files in `assets/` to run it.
