"""Render the SPA's four original kitchen presets as small offline PCM assets."""
import math
import struct
import wave
from pathlib import Path

assets = Path(__file__).resolve().parents[1] / "assets" / "sounds"
assets.mkdir(exist_ok=True)
rate = 22050
for name, notes in {
    "chime": [(0, 880, .6), (.68, 1174.66, .8)],
    "bell": [(0, 1046.5, 1.5)],
    "double-beep": [(0, 880, .4), (.65, 880, .4)],
    "soft-ding": [(0, 659.25, 1.6)],
}.items():
    samples = bytearray()
    for i in range(math.ceil(max(start + duration for start, _, duration in notes) * rate)):
        sample = 0
        for start, frequency, duration in notes:
            t = i / rate - start
            if 0 <= t < duration:
                value = math.sin(2 * math.pi * frequency * t)
                if name == "bell":
                    value = 2 * math.asin(value) / math.pi
                sample += .48 * value * min(t / .02, 1) * math.exp(-6 * max(0, t / duration - .65) / .35)
        samples.extend(struct.pack("<h", round(sample * 32767)))
    with wave.open(str(assets / f"{name}.wav"), "wb") as out:
        out.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        out.writeframes(samples)
