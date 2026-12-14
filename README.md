# Periapsis

Quick test of GPT 6.3 Astra. This isn't a serious physics simulation.

Run `npm ci` and `npm run dev`. Open the URL printed by Vite. Choose **Start** or press **Enter** to begin. Drag to look around. Scroll or pinch to change zoom or thrust. Press **?** for controls, **M** for sound, **Space** to pause and **R** to reset. The opening guide adapts to the starting view and input device.

## Flight

The flight opens in **Tour**. The camera starts wide, moves above the disk to watch the star break up, then follows its wake. You skim the gas and spiral into the horizon in one continuous descent. Steer to take over in **Free Flight**.

- **1** eases back to **Start**, a centered view from 48 Schwarzschild radii just above the disk. Zoom during the pullback to take over at the current distance. Drag to orbit and scroll or pinch to zoom.
- **2** selects **Free Flight**. **W/S** fly forward and backward. **A/D** turn left and right. **Q/E** change altitude. **Shift** boosts. Drag or use arrow keys to look around independently. Select **Free Flight** again to face forward. On touch, push the stick up or down to fly and left or right to turn. Scroll or pinch to change thrust.
- **3** restarts **Tour**. **C** cycles **Chase**, **Pilot** and **Wide** without leaving the current mode. **R** resets to **Start** with **Chase**.

Use `?view=start`, `?view=free` or `?view=tour` to choose the initial mode.

## Stellar encounter

Use the star button in the bottom bar to restart the encounter. In **Tour** it replays the opening shot and music with your selected camera. In **Start** and **Free Flight** it keeps your current position. Append `?view=star` to the URL for a fixed, level view of the entire disk. The star begins offscreen and enters from the left. In this view at 1× speed, the first plasma streams pull clear around 22 seconds. The envelope strikes the disk around 49 seconds and the core breaks up around 66 seconds. Debris settles by 81 seconds. Zooming out farther before launch extends the approach so the star still enters from offscreen.

Automatic encounters start in wide views. Zooming in keeps the same orbit, even if you fly through the star. The star starts about one sixteenth as wide as the shadow. Its photosphere breaks up as the inner layers overtake the outer layers. Two streams carry the remnants down to the disk. The filaments share moving pockets of hot and cool gas, and the disk carries the deposited heat and momentum downstream. The star and disk share an angular velocity law. The timing of the breakup is choreographed.

Devices with a coarse primary pointer and Performance mode skip new stars. Before launch, the desktop renderer rehearses the breakup invisibly at full detail. It needs to sustain at least 56 fps over a half-second after warmup. A failed check keeps the star out of the Tour. Once the star appears, it finishes its orbit and breakup even if frame rate drops or you switch quality. Without the star the flight continues directly into the tour.

## Sound

**Start** unlocks Web Audio and begins the flight. Sound is on by default. To start in silence, switch **Sound on** to **Sound off** first. **M** or the speaker button toggles it in flight. Pausing or hiding the tab suspends audio. If the browser blocks playback after an interruption, use the speaker button to retry.

The 12-minute score for **Start** and **Free Flight** unfolds over 216 bars. Two synth tones and their stereo echoes hang above slow chord changes. Lower voices and a faster pulse gradually join them. Speed, altitude, surges in the disk and the star shape each swell. The harmony keeps its place as you fly.

**Tour** has its own eight-minute score. Two soft synth tones float above a low D as the star comes apart. A descending bass line returns at shorter and shorter intervals, from twelve beats per change to two. A faster pulse joins the climb. The upper voices stay soft outside and open up gradually with the first light inside. The same suspended chord sounds on both sides of the horizon, with the echoes still moving between the speakers. The music follows the camera clock, including changes to the time scale. Turning back brings the distant sky into the mix.

At 1× the ship crosses the horizon at 3:20. Without the star, the camera and music skip the opening minute together. In either case the arrival comes 4 minutes 40 seconds after the crossing. **Free Flight** joins the same score when you enter the hole.

Export the full Tour with `npm run listen -- tour --out=.test-results/music`. Use `compact` for the shorter flight or `arrangement` for the 12-minute score. Each WAV uses the same Web Audio synthesis as the app. Both Tour recordings include a complete refrain at the end.

<details>
<summary>One-way flight</summary>

Select **Free Flight**, aim into the shadow and hold **W** or push the stick forward. Boost is optional. Release or reverse to abort before you cross. Append `?view=dive` for an automatic approach. After crossing, use **B** to look back or drag to turn. The camera turns forward two seconds before the first note. **R** starts a new flight.

On Tour, the camera turns into the shadow until the ring leaves the frame. In Free Flight that turn starts only after you commit to the dive. At 1× the ship recedes and its lights redden over three seconds. In **Pilot**, the last reflection of the disk fades from the windscreen over the same interval. Then the screen stays black for three seconds. A point of light grows into two currents of gas. The controls return as the light fills the screen. Tap, press **Escape** or use **Tab** to bring them back sooner. The sky behind you shrinks as you race through ribbons of light and successive banks of rotating walls. Skim under the arches above a mirrored sea, cross a spiral galaxy and fly through the unfolding crystals to meet Mr Knuffi, the singularity. His first note lands as the harmony turns to D major. His 3D performance, the light around him and his synthesized singing share one clock. The approach eases to 1× for his song. Drag or use arrow keys to look around him. No video or recorded audio is loaded.

</details>

Run `npm run build` and then `npm run sustain -- --tour` to time a complete Tour in Chrome at 1× with sound. It reports frame rate and gaps between submissions for the approach, crossing, interior and first refrain. Add `--retina`, `--gl`, `--webkit` or `--phone` to change the browser or display profile. Phone mode emulates a touch viewport on the host GPU.

Run `npm test` for trajectory and control tests. With Chrome installed, `npm run test:encounters` checks both renderers, the plasma streams, the close pass, touch controls and an unsteered Tour through the live performance. `npm run test:wake` measures how deposited heat moves in the disk. `npm run test:audio` checks the score in an offline browser audio context. Add `-- --tour` to measure the crescendo and transitions on both routes. Render a stereo WAV with `npm run listen -- orbit star entry song --out=.test-results/music`.
