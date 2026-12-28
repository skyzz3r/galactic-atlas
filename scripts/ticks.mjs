/**
 * The small pictures written into src/index.css where css gradients would do: a browser new to gradients stops for a third
 * of a second to learn them, and here that was the moment the interface lands. Prints each as a data: address.
 */
import sharp from 'sharp'
const png = async (name, w, h, at) => console.log(name, 'data:image/png;base64,' + (await sharp(Buffer.from(Array.from({ length: w * h }, (_, i) => at(i % w, (i / w) | 0)).flat()), { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer()).toString('base64'))
const ice = (a) => [207, 233, 240, Math.round(255 * a)], none = [0, 0, 0, 0]
// Twenty dots to a pixel, and every tick a twentieth early: at 125 % and 150 % the middle of a pixel falls right on a tick's edge, and has to fall as it would in a gradient.
const S = 20, tick = (name, every, on, c) => png(name, every * S, 1, (x) => ((x + 1) % (every * S) < on * S ? c : none))
await tick('.run', 10, 1, ice(0.42))
await tick('.sliders input', 10, 1, ice(0.18))
await tick('.search::after', 9, 1, [255, 59, 48, 255])
await png('.line-of-stops button::before', 1, 5 * S, (_, y) => ((y + 1) % (5 * S) < 2 * S ? ice(0.42) : none))
// A line of 1.5 pixels: the browser makes room for two, and a quarter of the picture is clear.
await png('.sliders label::before', 1, 4, (_, y) => (y < 3 ? ice(0.42) : ice(0)))
await png('.console::before', 1, 200, (_, y) => [0, 0, 0, Math.round(((y + 0.5) / 200) * 204)])
