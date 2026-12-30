# `features` vocabulary

The governed terms an entry may list under `features` in `info.yaml` (spec §2.3), in [features.json](features.json), checked by [schemas/vocabulary/v1.json](../schemas/vocabulary/v1.json). Each term has a one-sentence definition and its `aliases`: its former names. Anything that is not a term goes in `tags`; `ifw fix` moves it there, rewrites a former name to its term, and moves a tag that is a term into `features`. It is published at `https://schema.ifw-wg.org/vocabulary/features.json` ([schemas/README.md](../schemas/README.md#where-theyre-published)). `ifw vocabulary` lists the terms, and so does [TERMS.md](TERMS.md), generated from `features.json` by `pnpm vocabulary:md` (a test fails when it is out of date).

Governance is in [GOVERNANCE.md](../GOVERNANCE.md#features-vocabulary): proposals and decisions are public issues, a new term is a minor release and a rename or removal a major one, recorded in [CHANGELOG.md](CHANGELOG.md).

## Releases

The vocabulary is released apart from `ifw`, so a new term doesn't need a new version of the CLI. This folder is a private package, `ifw-vocabulary`. Its version is in [package.json](package.json), and bumpy bumps it from [bump files](../CONTRIBUTING.md#bump-files); `features.json` here has no `version`. When the "Versioned release" pull request is merged, a version of the vocabulary becomes a GitHub release of this repo, tagged `ifw-vocabulary@<version>`, with two assets that `pnpm vocabulary:pack` writes: `features.json`, with the version written in (the schema site serves the same file), and `manifest.json`, the version and `ifw` range alone.

`ifw vocabulary update` installs the newest release. `ifw` also carries the vocabulary as it was when it was released, and uses whichever copy is newer ([how](../packages/ifw/README.md#vocabulary)).

An older `ifw` reads a newer vocabulary: a field it doesn't know is ignored. If a change would make an older `ifw` misread the terms, give the range of versions that can read them as `ifw` in [package.json](package.json) (`"ifw": ">=0.5.0"`). An `ifw` outside it takes the newest release it can read.

This vocabulary is the reference for the sites and tools that read it. Where a catalog's own tags or categories differ, the catalog maps them to these terms, not the other way round. The catalogs counted for the seed (below) were evidence of how projects are described, not authorities: their counts are a snapshot from 2026-12-15 and carry no weight in later decisions.

## What makes a term

A term passes the core test (spec §1.1): **it is true or false of an entry, and anyone reading the repo would agree which**. On top of that:

- **It is a capability, not a description of the whole entry.** `arpeggiator`, `reverb`, `midi-clock`. Bundles that name what a whole product is (`groovebox`, `drum-machine`, `synth`) stay tags; for hardware, the shared [hardware lists](../registry/) give devices `categories` for that.
- **It isn't already a field.** What kind of entry it is (`kind`, `firmware_type`, `tool_role`: `emulator`, `editor`, `flasher`, `sdk`…), where it runs (`runtime`: `browser`, `cli`, `daw-plugin`…), what it is written in (`built_with.languages`), what it runs on (`hosts`, resolved against the hardware lists), how it installs (`install.mechanism`), and its licence and openness (`license`, `source_status`, `based_on`) are all fields of their own. A test fails if a term or alias repeats a value of a spec-defined list.
- **It isn't a judgment, a genre or a style.** `experimental`, `official`, `ambient`, `chiptune`, `lo-fi` and `glitch` are tags at most.
- **It is used.** A new term is proposed in a public issue, with evidence that projects use it: `tags` in `info.yaml` files across projects (the planned crawler gathers these), not one catalog's tagging. For the seed, the bar was at least three entries across the sources below, with two exceptions: `self-update`, which the spec names (§2, `install`) as the term for firmware that rewrites itself at runtime, and `usb-device`, the counterpart of `usb-host`. Sources tag the USB class instead (`usb-midi`, `usb-audio`, `usb-serial`), which say what goes over USB but not which end the entry is.
- **One spelling per term.** `features` takes only the terms, like an enum.

Terms use the same spelling as the hardware lists' device `categories` where they mean the same thing (`sequencer`, `sampler`, `looper`, `mixer`). A term may not repeat a spec-defined value even in another field, so calibrating hardware is `calibrator`, not `calibration`, which is an `install.writes` region.

`group` is only for browsing and for this page; it says nothing about an entry.

## Former names

`aliases` are former names only. When a term is renamed or merged into another, its old name moves into the new term's `aliases` and stays there, like a renamed slug in the hardware lists. Files in authors' repos change only when their authors change them, so this keeps them resolving: in `features`, `ifw check` reports a former name as an error that names the term, and in `tags` as a warning to move it into `features`; `ifw fix` rewrites it to the term in both. The seed renames nothing, so every `aliases` list is empty.

The field has the same name as in the hardware lists, but holds less: there, `aliases` are earlier slugs and common respellings; here, only former names. A respelling is never added to `aliases`.

There are no synonyms. `features` takes the terms spelled exactly (after lowercasing and turning spaces and underscores into hyphens). For anything else, `ifw check` suggests the nearest term by spelling when one is close (`wavetables`, `quantiser`, `physical-modelling`), but nothing rewrites to it: `ifw fix` moves it to `tags`, and the author decides. Synonyms such as `arp` for `arpeggiator` get no suggestion; the migration table below covers the ones in use.

## Required terms

A term may list in `requires_one_of` terms of which an entry with it lists at least one. `usb-midi` and `usb-audio` say what goes over USB; `usb-device` and `usb-host` say which end of the cable the entry is, and an entry may be either or both. Listing the role as well lets a consumer filter on it without knowing the rule. `ifw check` warns when none is listed. Only the author knows which applies, so `ifw fix` leaves it.

| Term | Requires one of |
|---|---|
| `usb-midi` | `usb-device`, `usb-host` |
| `usb-audio` | `usb-device`, `usb-host` |

## Where the seed came from

The 0.1.0 seed was built on 2026-12-15 by counting the tags that authors and catalogs already use, and keeping the ones that pass the rules above. Only the tag words were used, as evidence; every definition was written for this repo.

| Source | What was used | Licence |
|---|---|---|
| [altstrument](https://altstrument.org) catalog ([philmillman/altstrument](https://github.com/philmillman/altstrument) at `0618d56`) | `tags` of 4,053 firmware and tool entries on 471 devices: 843 distinct tags | data [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Music Thing Workshop Computer program cards ([TomWhitwell/Workshop_Computer](https://github.com/TomWhitwell/Workshop_Computer) at `ef8b569`), which altstrument loads at build time | `tags` of 153 cards' `info.yaml` | no licence stated; tag words counted only |
| [Lapin/awesome-music-gear-firmware](https://github.com/Lapin/awesome-music-gear-firmware), one of altstrument's prior-art lists | read to check that the terms cover how projects describe themselves | CC0-1.0 |

The other sources altstrument watches were checked against their `robots.txt` for AI crawlers (`ClaudeBot`, `anthropic-ai`, `Content-Signal: ai-input`) on 2026-12-15. Lines (llllllll.co), MOD WIGGLER and Reddit refuse them, as altstrument also records, and were not read. The news feeds that allow them (CDM, Synthtopia, Gearnews, Synth Anatomy, Elektronauts, Matrixsynth) are announcements rather than tagged data, so they add no terms. The other prior-art lists (`aroum/fm1-custom-fw`, `Maxhodges/noise-engineering-firmware-index`, `pichenettes/mutable-instruments-documentation`) are per-device indexes with no feature tags.

altstrument's counts lean towards the M-VAVE FM-1 (1,415 of 4,053 entries), so the table also counts distinct devices.

### Common tags left out, and where they belong

| altstrument tag (entries) | Where it goes instead |
|---|---|
| `emulator` (821), `editor` (659), `librarian` (189), `flasher` (184), `converter` (141), `patcher` (60), `sdk` (216), `utility` (315) | `tool_role` |
| `web` (577), `cli` (71), `desktop` (50), `vst` (20), `ios`, `android`, `macos`, `windows`, `linux` | `runtime` (the operating systems: `tags`) |
| `python` (196), `rust` (42), `pure-data` (33), `arduino` (46) | `built_with.languages` / `built_with.dependencies` |
| `nts-1` (59), `eurorack` (54), `esp32-s3` (33), `minilogue-xd` (44), `drumlogue`, `daisy` | `hosts` |
| `fork` (517), `open-source` (427), `official` (212), `commercial` (40) | `based_on`, `source_status`, `license`, `authors`, `artifacts[].method` |
| `os` (58), `platform` (224), `modfx`, `delfx`, `revfx` | `firmware_type` (logue SDK unit types are `user-plugin`) |
| `synth-engine` (1,481), `fx` (1,087), `drums` (592), `synth`, `groovebox`, `drum-machine`, `oscillator`, `voice` | too broad: use the specific terms (`fm`, `reverb`, `drum-synthesis`…) or `tags` |
| `performance` (622), `ui` (303), `research` (260), `machines` (94), `patch` (85), `experimental` (50), `ambient`, `chiptune`, `drone` | judgments, genres or catalog-specific: `tags` |

## Evidence for each term

Entries whose tags include the term or a tag the migration table maps to it, as of the seed. A snapshot of how the sources tagged things then, not a measure of a term's standing.

| Group | Term | altstrument entries (devices) | Workshop Computer cards |
|---|---|---|---|
| synthesis | `subtractive` | 3 (3) | 0 |
|  | `virtual-analog` | 25 (10) | 1 |
|  | `fm` | 255 (57) | 5 |
|  | `phase-distortion` | 4 (4) | 3 |
|  | `wavetable` | 129 (39) | 5 |
|  | `additive` | 7 (6) | 0 |
|  | `granular` | 143 (45) | 5 |
|  | `physical-modeling` | 102 (20) | 1 |
|  | `wavefolding` | 7 (6) | 2 |
|  | `speech-synthesis` | 18 (6) | 2 |
|  | `drum-synthesis` | 14 (10) | 0 |
| voices | `polyphonic` | 46 (21) | 7 |
|  | `monophonic` | 3 (3) | 0 |
|  | `paraphonic` | 3 (3) | 0 |
|  | `mpe` | 15 (9) | 0 |
|  | `microtonal` | 10 (6) | 1 |
| sampling | `sampler` | 542 (119) | 12 |
|  | `sample-playback` | 1 (1) | 4 |
|  | `multisample` | 5 (1) | 0 |
|  | `slicing` | 10 (7) | 0 |
|  | `time-stretch` | 10 (7) | 2 |
|  | `audio-recording` | 24 (12) | 2 |
|  | `looper` | 225 (63) | 15 |
| sequencing | `sequencer` | 1258 (163) | 28 |
|  | `tracker` | 119 (30) | 1 |
|  | `arpeggiator` | 274 (48) | 2 |
|  | `euclidean` | 41 (22) | 0 |
|  | `generative` | 459 (68) | 26 |
|  | `polyrhythm` | 4 (3) | 1 |
|  | `parameter-locks` | 10 (8) | 0 |
|  | `song-mode` | 4 (4) | 0 |
|  | `chord-mode` | 235 (47) | 4 |
|  | `scales` | 122 (31) | 3 |
|  | `swing` | 3 (3) | 0 |
| effects | `reverb` | 291 (56) | 16 |
|  | `delay` | 230 (55) | 17 |
|  | `chorus` | 26 (13) | 1 |
|  | `phaser` | 6 (6) | 1 |
|  | `tremolo` | 4 (3) | 1 |
|  | `distortion` | 41 (23) | 5 |
|  | `bitcrusher` | 8 (7) | 4 |
|  | `compressor` | 17 (13) | 0 |
|  | `eq` | 7 (7) | 1 |
|  | `filter` | 153 (38) | 12 |
|  | `pitch-shifter` | 11 (11) | 4 |
|  | `ring-modulation` | 5 (5) | 2 |
|  | `vocoder` | 10 (8) | 2 |
|  | `beat-repeat` | 4 (4) | 1 |
|  | `amp-modeling` | 37 (21) | 0 |
|  | `ir-loader` | 36 (18) | 0 |
|  | `neural-amp-modeler` | 41 (20) | 0 |
|  | `tuner` | 23 (14) | 0 |
|  | `mixer` | 29 (10) | 2 |
| modulation | `lfo` | 138 (53) | 9 |
|  | `envelope` | 24 (17) | 4 |
|  | `envelope-follower` | 1 (1) | 3 |
| control-voltage | `cv-gate` | 33 (19) | 37 |
|  | `midi-to-cv` | 0 (0) | 3 |
|  | `quantizer` | 16 (11) | 11 |
| midi | `midi` | 1381 (281) | 21 |
|  | `usb-midi` | 591 (136) | 0 |
|  | `ble-midi` | 93 (14) | 0 |
|  | `midi-clock` | 7 (5) | 0 |
|  | `midi-router` | 4 (3) | 0 |
|  | `sysex` | 380 (160) | 0 |
|  | `ableton-link` | 3 (3) | 0 |
| connectivity | `usb-audio` | 262 (44) | 1 |
|  | `usb-device` | 0 (0) | 0 |
|  | `usb-host` | 10 (3) | 12 |
|  | `web-midi` | 270 (145) | 9 |
|  | `web-serial` | 1 (1) | 5 |
|  | `web-usb` | 8 (7) | 1 |
|  | `wifi` | 15 (4) | 0 |
|  | `bluetooth` | 45 (21) | 0 |
| data | `backup` | 92 (22) | 0 |
|  | `sample-transfer` | 42 (23) | 0 |
|  | `preset-management` | 8 (5) | 0 |
|  | `file-browser` | 5 (1) | 0 |
| system | `scripting` | 46 (28) | 1 |
|  | `multiboot` | 4 (2) | 1 |
|  | `self-update` | 1 (1) | 0 |
|  | `display-mirror` | 4 (1) | 0 |
|  | `oscilloscope` | 6 (5) | 1 |
|  | `calibrator` | 0 (0) | 0 |

## Migrating existing tags

The tags in the seed sources that mean a term but are spelled differently, for catalogs and authors converting their metadata (altstrument when it writes `info.yaml`, the Workshop Computer cards). It is a one-off aid, not part of the vocabulary: `ifw` doesn't read it. Only true synonyms and respellings are listed, never a narrower or broader tag (`karplus-strong` is not `physical-modeling`), and `presets` is left out because it also labels preset packs.

| Tag | Term | altstrument entries | WC cards |
|---|---|---|---|
| `amp-modeler` | `amp-modeling` | 3 | 0 |
| `amp-sim` | `amp-modeling` | 25 | 0 |
| `arp` | `arpeggiator` | 1 | 0 |
| `recorder` | `audio-recording` | 24 | 2 |
| `stutter` | `beat-repeat` | 4 | 1 |
| `bluetooth-midi` | `ble-midi` | 9 | 0 |
| `chords` | `chord-mode` | 235 | 4 |
| `cv` | `cv-gate` | 26 | 35 |
| `echo` | `delay` | 4 | 0 |
| `drive` | `distortion` | 3 | 1 |
| `overdrive` | `distortion` | 1 | 0 |
| `saturation` | `distortion` | 4 | 2 |
| `drum-synth` | `drum-synthesis` | 14 | 0 |
| `envelopes` | `envelope` | 16 | 0 |
| `equaliser` | `eq` | 0 | 1 |
| `file-manager` | `file-browser` | 5 | 0 |
| `fm-synthesis` | `fm` | 4 | 0 |
| `phase-modulation` | `fm` | 5 | 0 |
| `cab-sim` | `ir-loader` | 1 | 0 |
| `ir` | `ir-loader` | 33 | 0 |
| `microtuning` | `microtonal` | 2 | 0 |
| `midi-sync` | `midi-clock` | 2 | 0 |
| `multi-boot` | `multiboot` | 0 | 1 |
| `nam` | `neural-amp-modeler` | 41 | 0 |
| `p-locks` | `parameter-locks` | 2 | 0 |
| `physical-modelling` | `physical-modeling` | 14 | 1 |
| `pitch-shift` | `pitch-shifter` | 9 | 0 |
| `polyphony` | `polyphonic` | 6 | 0 |
| `polymeter` | `polyrhythm` | 1 | 0 |
| `patch-library` | `preset-management` | 8 | 0 |
| `quantiser` | `quantizer` | 0 | 11 |
| `ring-mod` | `ring-modulation` | 1 | 0 |
| `ring-modulator` | `ring-modulation` | 0 | 2 |
| `sample-player` | `sample-playback` | 1 | 2 |
| `sample-management` | `sample-transfer` | 2 | 0 |
| `sample-manager` | `sample-transfer` | 4 | 0 |
| `sampling` | `sampler` | 6 | 0 |
| `scale` | `scales` | 2 | 3 |
| `ota` | `self-update` | 1 | 0 |
| `slicer` | `slicing` | 6 | 0 |
| `arranger` | `song-mode` | 1 | 0 |
| `speech` | `speech-synthesis` | 18 | 2 |
| `timestretch` | `time-stretch` | 0 | 2 |
| `midi-host` | `usb-midi` and `usb-host` | 0 | 14 |
| `wavefolder` | `wavefolding` | 7 | 2 |
| `webusb` | `web-usb` | 7 | 0 |
