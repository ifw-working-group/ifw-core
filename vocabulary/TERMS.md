<!-- Generated from features.json by `pnpm vocabulary:md`. Do not edit by hand. -->

# `features` terms

84 terms in 11 groups. An entry lists the terms that are true of it under `features`; anything else goes in `tags`. Groups are for browsing only. Versions are in [CHANGELOG.md](CHANGELOG.md). The rules for terms, where they came from, and how to migrate existing tags are in [README.md](README.md).

**Groups:** [Synthesis](#synthesis) · [Voices](#voices) · [Sampling](#sampling) · [Sequencing](#sequencing) · [Effects](#effects) · [Modulation](#modulation) · [Control voltage](#control-voltage) · [MIDI](#midi) · [Connectivity](#connectivity) · [Data](#data) · [System](#system)

## Synthesis

| Term | Definition |
|---|---|
| `subtractive` | Shapes harmonically rich oscillators with filters to make its sound. |
| `virtual-analog` | Models analog synthesizer oscillators and filters in software. |
| `fm` | Makes sound by frequency or phase modulation between oscillators. |
| `phase-distortion` | Makes sound by bending the phase of an oscillator's waveform, as in Casio's PD synthesis. |
| `wavetable` | Plays and moves through tables of single-cycle waveforms. |
| `additive` | Builds sounds by summing individually controlled sine partials. |
| `granular` | Builds sound from many short grains of audio or samples. |
| `physical-modeling` | Simulates the physics of a vibrating string, tube, membrane or body to make sound. |
| `wavefolding` | Folds a waveform back on itself to add harmonics. |
| `speech-synthesis` | Generates speech or singing from text, phonemes or formant data. |
| `drum-synthesis` | Synthesizes drum and percussion sounds rather than playing samples of them. |

## Voices

| Term | Definition |
|---|---|
| `polyphonic` | Plays more than one independently articulated note at once. |
| `monophonic` | Plays one note at a time. |
| `paraphonic` | Plays several pitches at once through a shared filter or envelope. |
| `mpe` | Responds to MIDI Polyphonic Expression, with per-note pitch bend, pressure and timbre. |
| `microtonal` | Plays tunings other than twelve-tone equal temperament, chosen or loaded by the user. |

## Sampling

| Term | Definition |
|---|---|
| `sampler` | Records audio from an input into samples it can then play back. |
| `sample-playback` | Plays back stored audio samples, triggered by notes, steps or gates. |
| `multisample` | Maps several samples across key or velocity ranges to play one instrument. |
| `slicing` | Divides a sample into slices that can be played or sequenced separately. |
| `time-stretch` | Changes a sample's length without changing its pitch. |
| `audio-recording` | Records its audio input or output to storage as a file. |
| `looper` | Records and repeats loops of incoming audio, with overdubbing. |

## Sequencing

| Term | Definition |
|---|---|
| `sequencer` | Plays back stored patterns of notes, triggers or control values in time. |
| `tracker` | Sequences music in vertical, row-by-row pattern tables in the style of tracker software. |
| `arpeggiator` | Plays the notes of a held chord one after another in a pattern. |
| `euclidean` | Generates rhythms by spreading a number of hits evenly across a number of steps. |
| `generative` | Composes notes or rhythms by rules or chance rather than playing back a fixed sequence. |
| `polyrhythm` | Runs tracks or patterns of different lengths or divisions against each other. |
| `parameter-locks` | Stores different parameter values on individual sequencer steps. |
| `song-mode` | Chains patterns into an arranged song. |
| `chord-mode` | Plays a whole chord from a single note or key. |
| `scales` | Restricts played or generated notes to a chosen musical scale. |
| `swing` | Delays alternate steps by an adjustable amount to give a shuffled feel. |

## Effects

| Term | Definition |
|---|---|
| `reverb` | Applies a reverberation effect. |
| `delay` | Applies an echo or delay effect. |
| `chorus` | Applies a chorus effect. |
| `phaser` | Applies a phaser effect. |
| `tremolo` | Applies a tremolo effect, modulating amplitude. |
| `distortion` | Applies distortion, overdrive or saturation. |
| `bitcrusher` | Reduces bit depth or sample rate as an effect. |
| `compressor` | Applies dynamic range compression or limiting. |
| `eq` | Applies an equalizer to boost or cut frequency bands. |
| `filter` | Filters audio with a controllable cutoff, as a synth voice's filter or as an effect. |
| `pitch-shifter` | Shifts the pitch of incoming audio. |
| `ring-modulation` | Multiplies two signals to produce sum and difference frequencies. |
| `vocoder` | Imposes the spectrum of one signal on another with a bank of filters. |
| `beat-repeat` | Captures and repeats short slices of audio in time with the tempo. |
| `amp-modeling` | Models the sound of a guitar or bass amplifier. |
| `ir-loader` | Loads impulse response files, such as speaker cabinets, for convolution. |
| `neural-amp-modeler` | Loads Neural Amp Modeler (NAM) model files. |
| `tuner` | Shows the pitch of an incoming signal for tuning. |
| `mixer` | Mixes several audio channels with per-channel level controls. |

## Modulation

| Term | Definition |
|---|---|
| `lfo` | Provides low-frequency oscillators as modulation sources. |
| `envelope` | Provides envelope generators as modulation sources. |
| `envelope-follower` | Turns the loudness of an incoming signal into a control signal. |

## Control voltage

| Term | Definition |
|---|---|
| `cv-gate` | Reads or produces control voltages and gate or trigger signals. |
| `midi-to-cv` | Converts MIDI messages to control voltages and gates. |
| `quantizer` | Quantizes an incoming control voltage or note stream to a scale or set of pitches. |

## MIDI

| Term | Definition |
|---|---|
| `midi` | Sends or receives MIDI messages. |
| `usb-midi` | Sends or receives class-compliant MIDI over USB, as a device, a host or both. *List with `usb-device` or `usb-host`.* |
| `ble-midi` | Sends or receives MIDI over Bluetooth Low Energy. |
| `midi-clock` | Sends or follows MIDI clock to stay in tempo with other gear. |
| `midi-router` | Routes, merges, splits or filters MIDI between ports. |
| `sysex` | Reads or changes the device's data with MIDI System Exclusive messages. |
| `ableton-link` | Syncs tempo and phase with other software and devices over Ableton Link. |

## Connectivity

| Term | Definition |
|---|---|
| `usb-audio` | Sends or receives class-compliant audio over USB, as a device, a host or both. *List with `usb-device` or `usb-host`.* |
| `usb-device` | Connects to a computer or other USB host as a device, in any class: MIDI, audio, serial, storage or vendor-specific. |
| `usb-host` | Acts as a USB host for storage, controllers or other devices plugged into it. |
| `web-midi` | Talks to the device from a web page through the Web MIDI API. |
| `web-serial` | Talks to the device from a web page through the Web Serial API. |
| `web-usb` | Talks to the device from a web page through the WebUSB API. |
| `wifi` | Uses a Wi-Fi network connection. |
| `bluetooth` | Uses a Bluetooth connection for audio, control or data other than BLE MIDI. |

## Data

| Term | Definition |
|---|---|
| `backup` | Backs up and restores the device's patches, samples, projects or settings. |
| `sample-transfer` | Transfers samples between a computer and the device. |
| `preset-management` | Saves, loads, names or organizes presets, patches or kits. |
| `file-browser` | Browses and manages files on the device's storage. |

## System

| Term | Definition |
|---|---|
| `scripting` | Runs user-written scripts on the device without rebuilding the firmware. |
| `multiboot` | Holds several programs or firmwares and chooses one to run at startup. |
| `self-update` | Installs new versions of itself without a separate tool. |
| `display-mirror` | Shows the device's screen on another device or computer. |
| `oscilloscope` | Displays a signal as a waveform. |
| `calibrator` | Measures the hardware's inputs or outputs and stores calibration data for them. |
