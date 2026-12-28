# public/audio

`mrt-cabin-ambient.mp3` — Taipei MRT cabin recording by PeterLin07 via
Pixabay (Pixabay Content License, commercial use OK, no standalone
redistribution of the file itself):
https://pixabay.com/zh/sound-effects/city-taiwan-taipei-inthemassrapidtransit-inside-broadcast-mrt-h1e-st-401938/

Processed 2026-12-26: source 6:01 stereo 256kbps; segment 195–255s
(quieter cabin ambience) crossfade-looped to 60s, mono 64kbps, 480KB.
SoundEngine loads it lazily, ducks under jingle/door cues, and stays
silent if the file is absent. Original source kept outside the repo.

`announce/bl01.mp3` … `announce/bl23.mp3` — Taipei MRT Bannan line
station announcements recorded by Shippo Hsu (台北捷運廣播選播),
used with the author's permission granted 2026-12-27 (attribution:
廣播錄音：@ShippoHsuVlog（Shippo Hsu 台北捷運廣播選播）):
https://hippoinwindow20.github.io/trtc/index.html?tab=home
Source files: https://hippoinwindow20.github.io/trtc/audio/standard/bl01.mp3
… bl23.mp3 (BL01 頂埔 … BL23 台北南港展覽館).

Processed 2026-12-28: silence-trimmed ends + two-pass loudnorm
(-16 LUFS, TP -1.5) only, mono 32kHz 48kbps, 38–80KB each,
1.27MB total. Original recordings are not redistributed.
SoundEngine prefetches the next station's file during the run,
plays it after the arrival jingle, ducks the cabin ambience
underneath, and falls back to jingle-only if loading fails.
