# Periapsis

Quick test of GPT 6.3 Astra. This isn't a serious physics simulation.

Run `npm ci` and `npm run dev`. Open the URL printed by Vite. Choose **Start** or press **Enter** to begin. Drag to look around. Scroll or pinch to change zoom or thrust. Press **?** for controls, **M** for sound, **Space** to pause and **R** to reset. The opening guide adapts to the starting view and input device.

## Flight

The flight opens in **Tour**. The camera starts wide, moves above the disk to watch the star break up, then follows its wake. You skim the gas beneath rising arcs of plasma, bank past the hot inner rim and spiral into the horizon. Steer to take over in **Free Flight**.

- **1** eases back to **Start**, a centered view from 48 Schwarzschild radii just above the disk. Zoom during the pullback to take over at the current distance. Drag to orbit and scroll or pinch to zoom.
- **2** selects **Free Flight**. **W/S** fly forward and backward. **A/D** turn left and right. **Q/E** change altitude. **Shift** boosts. Drag or use arrow keys to look around independently. Select **Free Flight** again to face forward. On touch, push the stick up or down to fly and left or right to turn. Scroll or pinch to change thrust.
- **3** restarts **Tour**. **C** cycles **Chase**, **Pilot** and **Wide** without leaving the current mode. **R** resets to **Start** with **Chase**.

Use the speedometer beside **Pause** to cycle through **1×**, **2×** and **4×**. **Settings → Time scale** also lets you slow down or pick an intermediate speed. The Tour, spacecraft and plasma move together. Sound plays at normal speed. After you change speed, the score stays on its own clock even if you return to 1×. It lines up with the picture again two seconds before the song, or when you restart the Tour.

On the low pass, the ship follows the inner rim. It then climbs above the disk and banks until the photon ring sweeps overhead. Take over at any point in the bank and the camera levels out while you fly.

The renderer traces each incoming ray through the gas in depth order. Hot crests can hide the ship and the arches beyond it. Inside the last few orbits the texture of the gas accelerates inward with the flow.

Use `?view=start`, `?view=free` or `?view=tour` to choose the initial mode.

## Stellar encounter

Use the star button in the bottom bar to restart the encounter. In **Tour** it replays the opening shot and music with your selected camera. In **Start** and **Free Flight** it keeps your current position. Append `?view=star` to the URL for a fixed, level view of the entire disk. The star begins offscreen and enters from the left. In this view at 1× speed, the first plasma streams pull clear around 22 seconds. The envelope strikes the disk around 49 seconds and the core breaks up around 66 seconds. Debris settles by 81 seconds. Zooming out farther before launch extends the approach so the star still enters from offscreen.

Automatic encounters start in wide views. Zooming in keeps the same orbit, even if you fly through the star. The star starts about one sixteenth as wide as the shadow. Its photosphere breaks up as the inner layers overtake the outer layers. Two streams carry the remnants down to the disk. The filaments share moving pockets of hot and cool gas, and the disk carries the deposited heat and momentum downstream. The star and disk share an angular velocity law. The timing of the breakup is choreographed.

Devices with a coarse primary pointer and Performance mode skip new stars. Before launch, the desktop renderer rehearses the breakup invisibly at full detail. It needs to sustain at least 56 fps over a half-second after warmup. A failed check keeps the star out of the Tour. Once the star appears, it finishes its orbit and breakup even if frame rate drops or you switch quality. Without the star the flight continues directly into the tour.

## Sound

**Start** unlocks Web Audio and begins the flight. Sound is on by default. To start in silence, switch **Sound on** to **Sound off** first. **M** or the speaker button toggles it in flight. Pausing or hiding the tab suspends audio. If the browser blocks playback after an interruption, use the speaker button to retry.

The score opens in D♯ minor. Listen for the bass falling beneath two held notes as A♯m7 turns into Amaj7. One G♯ stays in the air through the last five chords, including the B under G♯m7. The full progression is **D♯m → C♯ → Bmaj7 → A♯m7 → Amaj7 → G♯m7 → C♯ → C♯**.

In **Start** and **Free Flight**, the music unfolds over 12 minutes. The opening chords return near the end, with longer spaces between the echoes. Turn away from the shadow to hear the upper voices. Climb clear of the gas to bring out their overtones. An inward dive draws the harmony toward D and A. Turn back and the music continues from its place in the score.

The **Tour** opens with a soft A♯ from the left. Two echoes cross the ship before D♯ answers from the right. The bass takes over the pulse over the disk. One suspended chord rings through the darkness.

Inside, a high D falls through D flat to C over a held F. The middle voices trade eighth notes, then the bass drops out. As the square arches open, listen for the original rising fourth as C and F, high over B♭. The C hangs on for another 6¾ beats before rising to D.

Over the water, the call reflects back downwards and from the opposite side. The original pitches return in the spiral galaxy at twice their opening pace. G♯ and C♯ pulse independently and gradually meet. The two stars trade half a bar each. Their echoes draw closer until the bass is playing eight strokes to a bar, grouped in threes, threes and twos.

On an uninterrupted 1× Tour the stars touch on D minor. Seven beats later the blast reaches the camera and the bass begins to climb. The pulse falls away. The first sung note arrives as the chord turns to D major. Changing the animation speed leaves tempo and pitch intact.

At 1× the ship crosses the horizon at 3:20, or 2:20 on the route without the star. Both flights reach the singer 4 minutes 40 seconds after the crossing. **Free Flight** joins the same score when you enter the hole.

See [A signal from home](docs/score.md) for voicing, sound design and listening notes. Export the full Tour with `npm run listen -- tour --out=.test-results/music`. Use `compact` for the shorter flight or `arrangement` for the 12-minute score. Each WAV uses the same Web Audio synthesis as the app. Both Tour recordings include a complete refrain at the end.

<details>
<summary>One-way flight</summary>

Select **Free Flight**, aim into the shadow and hold **W** or push the stick forward. Boost is optional. Release or reverse to abort before you cross. Append `?view=dive` for an automatic approach. After crossing, use **B** to look back or drag to turn. The camera turns forward two seconds before the first note. **R** starts a new flight.

On Tour, the camera turns into the shadow until the ring leaves the frame. In Free Flight that turn starts only after you commit to the dive. At 1× the ship recedes and its lights redden over three seconds. In **Pilot**, the last reflection of the disk fades from the windscreen over the same interval. Then the screen stays black for three seconds. A point of light grows into two currents of gas. The controls return as the light fills the screen. Tap, press **Escape** or use **Tab** to bring them back sooner. The sky behind you shrinks as you race through ribbons of light and successive banks of rotating walls. Skim under the arches above a mirrored sea and cross a spiral galaxy.

Watch the blue and amber stars trace five tightening orbits. Each lap is faster than the last. When they collide, the blast expands into a shell and sweeps past you. Look back to see it recede, or follow the light around the remnant and through a single opening of crystal petals. At the center waits Mr Knuffi, the singularity. His first note lands as the harmony turns to D major. His halo contracts when he holds a paw to his chest and widens as he reaches for the high notes. Watch the lake when he lands. His movement and synthesized singing share one clock. The approach eases to 1× for his song. Drag or use arrow keys to look around him. No video or recorded audio is loaded.

</details>

Exposure, bloom and tone mapping share a final pass on both renderers. A four-sample tent filter spreads light across the bloom pyramid. A fitted ACES curve preserves faint stars and rolls bright plasma into white. Exposure follows distance from the hole, so a flash on one side of the frame cannot darken the opposite side. Run `npm run test:bloom` for the moving disk and add `-- --gl` for the lens, HDR ramp and glow profile.

Rising plasma emits light and absorbs the disk behind it. Gas between you and a rising arc dims the arc and keeps its own glow. The renderer integrates light up to the hull. Beyond it, four depth samples estimate how much light comes from gas in front of each arc. Run `npm run test:passage` to check these effects, the shape of each hot core, detail and flicker during flight. `npm run test:distant` tracks infalling gas in the direct and lensed views and checks that the disk stays visible from both sides of the equator. Both accept `-- --phone`.

Run `npm run bench -- --approach` to compare moving shots near the disk on both Tour routes in Chrome. The benchmark replays the same 12 frames after 16 warmup frames per shot, using the default controls and a 60 Hz clock. Times include GPU completion and exclude the flight up to each shot. Add `--profile` to measure the effect of skipping each WebGPU stage or `--gl` to test WebGL2. Use `--phone` for the compact route. Set `VIEWS=entry,surge,sweep` to isolate the first drop, the pressure wave and the arc over the inner rim.

Use `VIEWS=impact npm run bench -- --approach --profile` to measure the star hitting the disk on desktop. The `Stellar` group includes debris and heating of the gas. The `Ship` group includes both drawing the hull and blending it into the scene. Skipping a stage can change the cost of later stages, so the differences do not add up to the frame time.

Run `npm run bench -- --descent` to time the same interior shots on either route. `insideSec` starts at the horizon. For individual shots use `VIEWS=spiral,nursery,binary,merger,front,fall,focus,opening,reveal,song`. Add `--profile` for the WebGPU pass breakdown, `--phone` for portrait or `--gl` for WebGL 2.

Run `npm run build` and then `npm run sustain -- --tour` to time a complete Tour in Chrome at 1× with sound. It reports frame rate and gaps between submissions for the approach, crossing, interior and first refrain. Add `--speed=2` or `--speed=4` to exercise the speed control. Use `--retina`, `--gl`, `--webkit` or `--phone` to change the browser or display profile. Phone mode emulates a touch viewport on the host GPU.

Use `node tests/audio/transport.mjs` to compare the rendered music at 1×, 2× and 4×. It also checks pause, resume and the switch to the live performance. Add `--webkit` or `--firefox` to select another browser.

Run `npm test` for trajectory and control tests. With Chrome installed, `npm run test:encounters` checks both renderers, the plasma streams, the close pass, touch controls and an unsteered Tour through the live performance. `npm run test:wake` measures how deposited heat moves in the disk. `npm run test:audio` checks the score in an offline browser audio context. Add `-- --tour` to measure the crescendo and transitions on both routes. Render a stereo WAV with `npm run listen -- orbit star entry song --out=.test-results/music`.
