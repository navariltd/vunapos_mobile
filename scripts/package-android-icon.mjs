// Export the existing white brand artwork as an Android adaptive icon layer.
// The orange tile, including its rounded corners, belongs to the legacy icon.
import { readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";

const asset = name => new URL("../assets/images/" + name, import.meta.url);
const original = PNG.sync.read(readFileSync(asset("vuna-logo.png")));
const size = 1024;
const layer = new PNG({ width: size, height: size });
// Center the artwork inside Android's 66/108 safe zone, including circle masks.
const scale = size * 0.52 / original.height;
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const sx = Math.floor((x + 0.5 - size / 2) / scale + original.width / 2);
    const sy = Math.floor((y + 0.5 - size / 2) / scale + original.height / 2);
    if (sx < 0 || sx >= original.width || sy < 0 || sy >= original.height) continue;
    // White ink contains blue; the orange background and dark frame do not.
    const blue = original.data[4 * (sy * original.width + sx) + 2];
    const i = 4 * (y * size + x);
    layer.data.fill(255, i, i + 3);
    layer.data[i + 3] = Math.round(255 * Math.max(0, (blue - 32) / 223));
  }
}
writeFileSync(asset("android-icon-foreground.png"), PNG.sync.write(layer));
