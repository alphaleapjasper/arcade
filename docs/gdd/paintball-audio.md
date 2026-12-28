# Foundry Yard audio

Sound effects by [ElevenLabs](https://elevenlabs.io/sound-effects). The mix uses 47 sound effects from the public library. No generation service, API key or streaming connection is required during a match.

## Delivery

The game downloads five MP3 files from `public/paintball/sfx/`. All are 44.1 kHz. They are included in the Arcade offline cache.

| File | Channels | Contents |
| --- | --- | --- |
| field.mp3 | Mono | 75 individual effects with gaps between them. [Clip map](../../src/paintball/clips.json) values give the start and duration in seconds. |
| hall.mp3 | Stereo | Filtered moving air and a low mechanical rumble |
| yard.mp3 | Stereo | Open air and changing gusts |
| dock.mp3 | Stereo | Machinery, engine vibration and wind under the skylights |
| rotor.mp3 | Mono | A mechanical loop positioned at the turbine in the hall |

Source clips were cut, equalized, pitch-shifted, layered and faded. The marker sound combines short attacks, a bolt, a valve hiss and a synthesized pressure pulse. Wet impacts combine water, mud and shell transients. Footsteps layer a heel strike with sole and surface sounds. Heartbeats use filtered thuds. Each loop uses a crossfade across the seam.

[The mixer](../../src/paintball/sound.js) plays local sounds immediately, schedules distant sounds according to distance, and filters them behind cover. [Room acoustics](../../src/paintball/acoustics.js) use two synthetic stereo impulse responses. The mix changes as the listener moves between buildings and through the containers. A compressor manages peaks. Audio variation is independent of the match random number generator.

## Library credits

The collection links lead to the ElevenLabs download pages. The source identifiers link to the takes used for the edits.

| Collection | Source identifiers |
| --- | --- |
| [Birds](https://elevenlabs.io/sound-effects/birds) | [bvypbme63ui](https://eleven-public-cdn.elevenlabs.io/payloadcms/bvypbme63ui.mp3), [xnldrm4o1yh](https://eleven-public-cdn.elevenlabs.io/payloadcms/xnldrm4o1yh.mp3) |
| [Breathing](https://elevenlabs.io/sound-effects/breathing) | [3bd05d9e28k-breathing-sfx-3](https://eleven-public-cdn.elevenlabs.io/payloadcms/3bd05d9e28k-breathing-sfx-3.mp3) |
| [City ambience](https://elevenlabs.io/sound-effects/city-ambience) | [vwakpghjzma](https://eleven-public-cdn.elevenlabs.io/payloadcms/vwakpghjzma.mp3) |
| [Click](https://elevenlabs.io/sound-effects/click) | [8z1lvrgp3st-click-sfx-0](https://eleven-public-cdn.elevenlabs.io/payloadcms/8z1lvrgp3st-click-sfx-0.mp3) |
| [Creaking](https://elevenlabs.io/sound-effects/creaking) | [u5vf41vr6on](https://eleven-public-cdn.elevenlabs.io/payloadcms/u5vf41vr6on.mp3) |
| [Drop](https://elevenlabs.io/sound-effects/drop) | [5f5rbuzur48-drop-sfx-0](https://eleven-public-cdn.elevenlabs.io/payloadcms/5f5rbuzur48-drop-sfx-0.mp3), [c6vplxrvx58-drop-sfx-3](https://eleven-public-cdn.elevenlabs.io/payloadcms/c6vplxrvx58-drop-sfx-3.mp3) |
| [Engine](https://elevenlabs.io/sound-effects/engine) | [wul5hhrleoc](https://eleven-public-cdn.elevenlabs.io/payloadcms/wul5hhrleoc.mp3), [5vu8zrz8jq](https://eleven-public-cdn.elevenlabs.io/payloadcms/5vu8zrz8jq.mp3) |
| [Explosion](https://elevenlabs.io/sound-effects/explosion) | [11L-cinematic_explosion-85308154](https://storage.googleapis.com/eleven-public-cdn/audio/sound-effects-library/explosion/11L-cinematic_explosion-85308154.mp3) |
| [Feet](https://elevenlabs.io/sound-effects/feet) | [o70o21l3px](https://eleven-public-cdn.elevenlabs.io/payloadcms/o70o21l3px.mp3) |
| [Footstep](https://elevenlabs.io/sound-effects/footstep) | [Z2tivESkzHSsKORMifCl](https://api.elevenlabs.io/v1/shared-sound-generations/Z2tivESkzHSsKORMifCl/audio), [9H41vydU7eGgVYB58iyu](https://api.elevenlabs.io/v1/shared-sound-generations/9H41vydU7eGgVYB58iyu/audio) |
| [Gunshot](https://elevenlabs.io/sound-effects/gunshot) | [11L-gun_load_clip-83350790](https://storage.googleapis.com/eleven-public-cdn/audio/sound-effects-library/gun/11L-gun_load_clip-83350790.mp3), [11L-gun_distant-76925583](https://storage.googleapis.com/eleven-public-cdn/audio/sound-effects-library/gun/11L-gun_distant-76925583.mp3) |
| [Heavy breathing](https://elevenlabs.io/sound-effects/heavy-breathing) | [9mk8icp11sg-heavy-breathing-sfx-0](https://eleven-public-cdn.elevenlabs.io/payloadcms/9mk8icp11sg-heavy-breathing-sfx-0.mp3) |
| [Hit](https://elevenlabs.io/sound-effects/hit) | [6dax5mgm0so-hit-sfx-3](https://eleven-public-cdn.elevenlabs.io/payloadcms/6dax5mgm0so-hit-sfx-3.mp3), [apiusedbdk8-hit-sfx-1](https://eleven-public-cdn.elevenlabs.io/payloadcms/apiusedbdk8-hit-sfx-1.mp3), [xev3o6mn1ac-hit-sfx-4](https://eleven-public-cdn.elevenlabs.io/payloadcms/xev3o6mn1ac-hit-sfx-4.mp3), [5ekem5tjkdx-hit-sfx-5](https://eleven-public-cdn.elevenlabs.io/payloadcms/5ekem5tjkdx-hit-sfx-5.mp3), [wpnkg8mybe-hit-sfx-9](https://eleven-public-cdn.elevenlabs.io/payloadcms/wpnkg8mybe-hit-sfx-9.mp3) |
| [Rattle](https://elevenlabs.io/sound-effects/rattle) | [zskf11514vj-rattle-sfx-7](https://eleven-public-cdn.elevenlabs.io/payloadcms/zskf11514vj-rattle-sfx-7.mp3) |
| [Ricochet](https://elevenlabs.io/sound-effects/ricochet) | [e466d6esrx](https://eleven-public-cdn.elevenlabs.io/payloadcms/e466d6esrx.mp3), [uufer7z73jb](https://eleven-public-cdn.elevenlabs.io/payloadcms/uufer7z73jb.mp3) |
| [Running footsteps](https://elevenlabs.io/sound-effects/running-footsteps) | [knx7icslol](https://eleven-public-cdn.elevenlabs.io/payloadcms/knx7icslol.mp3), [ofkjt82emt](https://eleven-public-cdn.elevenlabs.io/payloadcms/ofkjt82emt.mp3) |
| [Seagull](https://elevenlabs.io/sound-effects/seagull) | [kki7flcdj1p-seagull-sfx-0](https://eleven-public-cdn.elevenlabs.io/payloadcms/kki7flcdj1p-seagull-sfx-0.mp3) |
| [Slide](https://elevenlabs.io/sound-effects/slide) | [4ra4v2wo443-slide-sfx-4](https://eleven-public-cdn.elevenlabs.io/payloadcms/4ra4v2wo443-slide-sfx-4.mp3) |
| [Stairs](https://elevenlabs.io/sound-effects/stairs) | [7d2y1nmdl3g](https://eleven-public-cdn.elevenlabs.io/payloadcms/7d2y1nmdl3g.mp3), [8avrclbv84a](https://eleven-public-cdn.elevenlabs.io/payloadcms/8avrclbv84a.mp3), [eyf7rgie51j](https://eleven-public-cdn.elevenlabs.io/payloadcms/eyf7rgie51j.mp3) |
| [Walking](https://elevenlabs.io/sound-effects/walking) | [lkgn8ificef-walking-sfx-0](https://eleven-public-cdn.elevenlabs.io/payloadcms/lkgn8ificef-walking-sfx-0.mp3), [zm2fqxrmqho-walking-sfx-5](https://eleven-public-cdn.elevenlabs.io/payloadcms/zm2fqxrmqho-walking-sfx-5.mp3), [ph6e019nqsm-walking-sfx-3](https://eleven-public-cdn.elevenlabs.io/payloadcms/ph6e019nqsm-walking-sfx-3.mp3) |
| [Warehouse](https://elevenlabs.io/sound-effects/warehouse) | [yo39exl2i78](https://eleven-public-cdn.elevenlabs.io/payloadcms/yo39exl2i78.mp3), [8a9arb75vcl](https://eleven-public-cdn.elevenlabs.io/payloadcms/8a9arb75vcl.mp3), [5g2qi3clbbb](https://eleven-public-cdn.elevenlabs.io/payloadcms/5g2qi3clbbb.mp3) |
| [Water drip](https://elevenlabs.io/sound-effects/water-drip) | [rovnqriddcd](https://eleven-public-cdn.elevenlabs.io/payloadcms/rovnqriddcd.mp3) |
| [Water splash](https://elevenlabs.io/sound-effects/water-splash) | [1f5skl52t48-water-splash-sfx-5](https://eleven-public-cdn.elevenlabs.io/payloadcms/1f5skl52t48-water-splash-sfx-5.mp3), [m45cx0m8f3-water-splash-sfx-0](https://eleven-public-cdn.elevenlabs.io/payloadcms/m45cx0m8f3-water-splash-sfx-0.mp3), [eod5lygievj-water-splash-sfx-1](https://eleven-public-cdn.elevenlabs.io/payloadcms/eod5lygievj-water-splash-sfx-1.mp3) |
| [Wind](https://elevenlabs.io/sound-effects/wind) | [11L-wind_cinematic_whoosh-15293090](https://storage.googleapis.com/eleven-public-cdn/audio/sound-effects-library/wind/11L-wind_cinematic_whoosh-15293090.mp3), [11L-wind_cinematic_whoosh-99144307](https://storage.googleapis.com/eleven-public-cdn/audio/sound-effects-library/wind/11L-wind_cinematic_whoosh-99144307.mp3), [11L-wind_ambience-68680896](https://storage.googleapis.com/eleven-public-cdn/audio/sound-effects-library/wind/11L-wind_ambience-68680896.mp3), [11L-gentle_wind-26852600](https://storage.googleapis.com/eleven-public-cdn/audio/sound-effects-library/wind/11L-gentle_wind-26852600.mp3), [11L-wind-69291059](https://storage.googleapis.com/eleven-public-cdn/audio/sound-effects-library/wind/11L-wind-69291059.mp3) |
