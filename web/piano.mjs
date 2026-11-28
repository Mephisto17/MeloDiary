/**
 * Original offline struck-string piano synthesis. No recordings or external assets.
 * The same PCM generator is used by Web Audio playback, offline rendering and WAV export.
 */
export const PIANO_TONES = Object.freeze({
  studio: {name: '原声钢琴', brightness: .66, decay: 1, hammer: 1},
  soft: {name: '柔和钢琴', brightness: .36, decay: 1.12, hammer: .62},
  bright: {name: '明亮钢琴', brightness: .93, decay: .9, hammer: 1.2},
});

const MAX_VOICES = 64;
const CACHE_LIMIT = 24 * 1024 * 1024;
const strikeCache = new Map();
let cacheBytes = 0;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const number = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const toneFor = name => PIANO_TONES[name] || PIANO_TONES.studio;
export const midiFrequency = midi => 440 * 2 ** ((midi - 69) / 12);
export const pianoReleaseDuration = midi => clamp(.25 - (midi - 36) * .0018, .09, .28);
export const pianoNaturalDuration = (midi, tone = 'studio') =>
  clamp((4.7 + (72 - midi) * .16) * toneFor(tone).decay, 2.5, 12.5);

function normalizedNote(note = {}) {
  if (!Number.isFinite(note.midi)) throw new TypeError('钢琴音高必须是有效的 MIDI 音符。');
  const midi = clamp(Math.round(note.midi), 0, 127);
  const start = Math.max(0, number(note.start, 0));
  const duration = Math.max(.01, number(note.duration, .5));
  const releaseTime = Math.max(start + duration, number(note.releaseTime, start + duration));
  return {...note, midi, velocity: clamp(number(note.velocity, 80), 0, 127), start, duration, releaseTime};
}

function remember(key, samples) {
  while (cacheBytes + samples.byteLength > CACHE_LIMIT && strikeCache.size) {
    const first = strikeCache.keys().next().value;
    cacheBytes -= strikeCache.get(first).byteLength;
    strikeCache.delete(first);
  }
  if (samples.byteLength <= CACHE_LIMIT) {
    strikeCache.set(key, samples);
    cacheBytes += samples.byteLength;
  }
  return samples;
}

/** Generate the free decay of one strike. Velocity changes both spectrum and loudness. */
function struckString(midi, velocity, tone, sampleRate) {
  const timbreBand = Math.round(velocity / 127 * 6);
  const key = `${midi}/${timbreBand}/${tone}/${sampleRate}`;
  if (strikeCache.has(key)) {
    const cached = strikeCache.get(key);
    strikeCache.delete(key);
    strikeCache.set(key, cached);
    return cached;
  }
  const preset = toneFor(tone);
  const brightness = preset.brightness * (.42 + .58 * timbreBand / 6);
  const frequency = midiFrequency(midi);
  const naturalDuration = pianoNaturalDuration(midi, tone);
  const frames = Math.ceil(naturalDuration * sampleRate);
  const samples = new Float32Array(frames);
  // Stiffer short strings have slightly stretched overtones; low strings have fewer unisons.
  const stiffness = .000025 + .00013 * Math.sqrt(frequency / 261.626);
  const partialCount = Math.min(16, Math.floor(sampleRate * .46 / frequency));
  for (let partial = 1; partial <= partialCount; partial++) {
    const hz = frequency * partial * Math.sqrt(1 + stiffness * partial * partial);
    if (hz >= sampleRate * .46) break;
    const amplitude = partial ** -1.28 * Math.exp(-partial * (.045 + (1 - brightness) * .26))
      * (partial === 2 ? .92 : partial === 3 ? .76 : 1);
    const decay = naturalDuration / (5.9 + (partial - 1) * (1.1 + .9 * (1 - brightness)));
    const unisons = midi < 43 || partial > 5 ? 1 : midi < 67 ? 2 : 3;
    for (let string = 0; string < unisons; string++) {
      const cents = string === 0 ? 0 : string === 1 ? -1.7 - partial * .08 : 1.9 + partial * .06;
      const angular = 2 * Math.PI * hz * 2 ** (cents / 1200) / sampleRate;
      const sinDelta = Math.sin(angular);
      const cosDelta = Math.cos(angular);
      const attenuation = Math.exp(-1 / (decay * sampleRate));
      let sine = 0;
      let cosine = 1;
      let gain = amplitude / unisons;
      // A resonator recurrence avoids a trigonometric call for every sample on mobile.
      for (let frame = 0; frame < frames; frame++) {
        samples[frame] += sine * gain;
        const nextSine = sine * cosDelta + cosine * sinDelta;
        cosine = cosine * cosDelta - sine * sinDelta;
        sine = nextSine;
        gain *= attenuation;
      }
    }
  }
  // A seeded, band-limited hammer transient adds the initial felt/string contact.
  let randomState = ((midi + 1) * 2654435761 + timbreBand * 97) >>> 0;
  let lowNoise = 0;
  const hammerFrames = Math.min(frames, Math.ceil(sampleRate * .065));
  for (let frame = 0; frame < hammerFrames; frame++) {
    randomState ^= randomState << 13;
    randomState ^= randomState >>> 17;
    randomState ^= randomState << 5;
    const noise = ((randomState >>> 0) / 2147483648 - 1);
    lowNoise += (.12 + .24 * brightness) * (noise - lowNoise);
    const t = frame / sampleRate;
    samples[frame] += (noise - lowNoise) * Math.exp(-t / .006)
      * (.018 + brightness * .065) * preset.hammer;
    samples[frame] += Math.sin(2 * Math.PI * frequency * .5 * t)
      * Math.exp(-t / .014) * .035 * preset.hammer;
  }
  const attackFrames = Math.ceil(sampleRate * .0025);
  const fadeFrames = Math.ceil(sampleRate * .08);
  for (let frame = 0; frame < frames; frame++) {
    // The very short attack and final taper make every rendered sample start/end at zero.
    const attack = Math.min(1, frame / attackFrames);
    const endFade = Math.min(1, (frames - 1 - frame) / fadeFrames);
    samples[frame] *= attack * endFade;
  }
  return remember(key, samples);
}

/** Pure PCM helper. heldDuration includes pedal time; output is mono Float32Array. */
export function synthesizePianoNote({midi, velocity = 80, tone = 'studio', sampleRate = 44100,
  heldDuration = .5} = {}) {
  const note = normalizedNote({midi, velocity});
  sampleRate = clamp(Math.round(number(sampleRate, 44100)), 8000, 96000);
  heldDuration = Math.max(.01, number(heldDuration, .5));
  const raw = struckString(note.midi, note.velocity, tone, sampleRate);
  const release = pianoReleaseDuration(note.midi);
  const frames = Math.min(raw.length, Math.ceil((heldDuration + release) * sampleRate));
  const samples = new Float32Array(frames);
  const gain = .34 * (note.velocity / 127) ** 1.6;
  const releaseStart = heldDuration * sampleRate;
  const releaseFrames = release * sampleRate;
  for (let frame = 0; frame < frames; frame++) {
    const position = Math.max(0, (frame - releaseStart) / releaseFrames);
    const damp = position === 0 ? 1 : Math.exp(-position * 8) * Math.max(0, 1 - position);
    samples[frame] = raw[frame] * gain * damp;
  }
  return samples;
}

const panForMidi = midi => clamp((midi - 64) / 150, -.28, .28);
const softLimit = value => .98 * Math.tanh(1.35 * clamp(value, -1, 1));

export function playbackDuration(timeline = {}) {
  const lastRelease = (timeline.notes || []).reduce((end, entry) => {
    const note = normalizedNote(entry);
    return Math.max(end, note.releaseTime + pianoReleaseDuration(note.midi));
  }, 0);
  return Math.max(0, number(timeline.duration, 0), lastRelease);
}

/** Pure offline mix; channels mirrors AudioBuffer.getChannelData(). */
export function renderTimelinePCM(timeline, {sampleRate = 44100, tone = 'studio', volume = .8,
  channels = 2} = {}) {
  sampleRate = clamp(Math.round(number(sampleRate, 44100)), 8000, 96000);
  volume = clamp(number(volume, .8), 0, 1);
  channels = channels === 1 ? 1 : 2;
  const duration = playbackDuration(timeline);
  const length = Math.max(1, Math.ceil(duration * sampleRate));
  if (length * channels * 4 > 256 * 1024 * 1024) {
    throw new RangeError('离线导出的音频过长，请分段渲染。实时播放不受此限制。');
  }
  const output = Array.from({length: channels}, () => new Float32Array(length));
  for (const entry of timeline.notes || []) {
    const note = normalizedNote(entry);
    const data = synthesizePianoNote({...note, sampleRate, tone, heldDuration: note.releaseTime - note.start});
    const firstFrame = Math.round(note.start * sampleRate);
    const pan = panForMidi(note.midi);
    const gains = channels === 1 ? [1] : [Math.cos((pan + 1) * Math.PI / 4), Math.sin((pan + 1) * Math.PI / 4)];
    for (let channel = 0; channel < channels; channel++) {
      const target = output[channel];
      for (let frame = 0; frame < data.length && firstFrame + frame < length; frame++) {
        target[firstFrame + frame] += data[frame] * gains[channel];
      }
    }
  }
  for (const channel of output) {
    for (let frame = 0; frame < length; frame++) channel[frame] = softLimit(channel[frame] * volume);
  }
  return {channels: output, sampleRate, duration, length};
}

/** Web Audio output shared by realtime and OfflineAudioContext rendering. */
export function createPianoOutput(context, {volume = .8, destination = context.destination} = {}) {
  const input = context.createGain();
  input.gain.value = clamp(number(volume, .8), 0, 1);
  const limiter = context.createWaveShaper();
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) curve[i] = softLimit(i / (curve.length - 1) * 2 - 1);
  limiter.curve = curve;
  limiter.oversample = '2x';
  input.connect(limiter);
  limiter.connect(destination);
  return {input, limiter, disconnect() {input.disconnect(); limiter.disconnect();}};
}

/** Schedule one generated strike. Works with AudioContext and OfflineAudioContext. */
export function createPianoVoice(context, {midi, velocity = 80, tone = 'studio',
  startTime = context.currentTime, heldDuration = .5, destination = context.destination} = {}) {
  const samples = synthesizePianoNote({midi, velocity, tone, sampleRate: context.sampleRate, heldDuration});
  const buffer = context.createBuffer(1, samples.length, context.sampleRate);
  buffer.copyToChannel(samples, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  const gain = context.createGain();
  const panner = context.createStereoPanner ? context.createStereoPanner() : context.createGain();
  if (panner.pan) panner.pan.value = panForMidi(midi);
  source.connect(gain);
  gain.connect(panner);
  panner.connect(destination);
  let ended = false;
  const voice = {source, gain, endTime: startTime + samples.length / context.sampleRate, onended: null,
    stop(at = context.currentTime) {
      if (ended) return;
      gain.gain.cancelScheduledValues(at);
      gain.gain.setValueAtTime(1, at);
      gain.gain.linearRampToValueAtTime(0, at + .018);
      try {source.stop(at + .02);} catch { /* An already-ended source needs no further stop. */ }
    },
  };
  source.onended = () => {
    ended = true;
    source.disconnect(); gain.disconnect(); panner.disconnect();
    if (voice.onended) voice.onended();
  };
  const offset = Math.max(0, context.currentTime - startTime);
  if (offset >= samples.length / context.sampleRate) {
    source.disconnect(); gain.disconnect(); panner.disconnect(); ended = true;
  } else source.start(Math.max(startTime, context.currentTime), offset);
  return voice;
}

/** Schedule an entire timeline into a caller-owned offline context, then render it. */
export async function renderTimelineOffline(context, timeline, {tone = 'studio', volume = .8} = {}) {
  const output = createPianoOutput(context, {volume});
  for (const entry of timeline.notes || []) {
    const note = normalizedNote(entry);
    createPianoVoice(context, {...note, tone, startTime: note.start,
      heldDuration: note.releaseTime - note.start, destination: output.input});
  }
  return context.startRendering();
}

function call(callback, payload) {
  if (typeof callback === 'function') {
    try {callback(payload);} catch (error) {console.error('Piano callback:', error);}
  }
}

export class PianoPlayer {
  constructor({onProgress, onState} = {}) {
    this.onProgress = onProgress;
    this.onState = onState;
    this._volume = .8;
    this._playing = false;
    this._generation = 0;
    this._voices = new Set();
    this._context = null;
    this._timer = null;
    this._hidden = () => {if (typeof document !== 'undefined' && document.hidden) this.stop();};
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this._hidden);
    if (typeof window !== 'undefined') window.addEventListener('pagehide', () => this.stop());
  }

  get isPlaying() {return this._playing;}

  async _ready() {
    if (!this._context || this._context.state === 'closed') {
      const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContextClass) throw new Error('当前系统不支持音频播放，请更新 Android System WebView。');
      this._context = new AudioContextClass({latencyHint: 'interactive'});
      this._output = createPianoOutput(this._context, {volume: this._volume});
      this._context.onstatechange = () => {
        if (this._context.state !== 'running' && (this._playing || this._voices.size)) this.stop();
      };
    }
    await this._context.resume();
    if (this._context.state !== 'running') throw new Error('音频未能启动，请再次点击播放。');
    return this._context;
  }

  setVolume(value) {
    this._volume = clamp(number(value, .8), 0, 1);
    if (this._context && this._output) {
      this._output.input.gain.setTargetAtTime(this._volume, this._context.currentTime, .012);
    }
  }

  _addVoice(note, startTime, tone) {
    if (this._voices.size >= MAX_VOICES) {
      const oldest = this._voices.values().next().value;
      oldest.stop();
      this._voices.delete(oldest);
    }
    const voice = createPianoVoice(this._context, {...note, tone, startTime,
      heldDuration: note.releaseTime - note.start, destination: this._output.input});
    this._voices.add(voice);
    voice.onended = () => this._voices.delete(voice);
    return voice;
  }

  async play(timeline, {tone = 'studio', volume = .8} = {}) {
    this.stop();
    const generation = ++this._generation;
    this.setVolume(volume);
    const notes = (timeline.notes || []).map(normalizedNote).sort((a, b) => a.start - b.start);
    const duration = playbackDuration({...timeline, notes});
    if (!notes.length || duration === 0) {
      call(this.onProgress, {time: 0, duration, activeIds: []});
      call(this.onState, 'ended');
      return;
    }
    const context = await this._ready();
    if (generation !== this._generation) return;
    // Warm the complete first chord before starting the clock, including dense piano chords.
    // Yield periodically so a slow phone can still process a user's Stop/Back action.
    const firstWindow = notes.filter(note => note.start <= notes[0].start + .22);
    for (let index = 0; index < firstWindow.length; index++) {
      const note = firstWindow[index];
      struckString(note.midi, note.velocity, tone, context.sampleRate);
      if (index % 4 === 3) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (generation !== this._generation) return;
      }
    }
    if (generation !== this._generation) return;
    let cursor = 0;
    const origin = context.currentTime + .12;
    this._playing = true;
    call(this.onState, 'playing');
    const tick = () => {
      if (!this._playing || generation !== this._generation) return;
      const time = Math.max(0, context.currentTime - origin);
      while (cursor < notes.length && notes[cursor].start <= time + .22) {
        const note = notes[cursor++];
        this._addVoice(note, origin + note.start, tone);
      }
      const activeIds = [];
      for (const note of notes) {
        if (note.start <= time && time < note.start + note.duration) {
          for (const id of note.eventIds || [note.id]) if (id != null && !activeIds.includes(id)) activeIds.push(id);
        }
      }
      call(this.onProgress, {time: Math.min(time, duration), duration, activeIds});
      if (time >= duration) {
        clearInterval(this._timer);
        this._timer = null;
        this._playing = false;
        call(this.onProgress, {time: duration, duration, activeIds: []});
        call(this.onState, 'ended');
      }
    };
    tick();
    this._timer = setInterval(tick, 40);
  }

  stop() {
    ++this._generation;
    const wasActive = this._playing || this._voices.size > 0;
    this._playing = false;
    clearInterval(this._timer);
    this._timer = null;
    for (const voice of this._voices) voice.stop();
    this._voices.clear();
    if (wasActive) call(this.onState, 'stopped');
  }

  async audition({midi, velocity = 80, tone = 'studio'} = {}) {
    const generation = this._generation;
    const context = await this._ready();
    if (generation !== this._generation || this._playing) return;
    const note = normalizedNote({midi, velocity, duration: .28});
    struckString(note.midi, note.velocity, tone, context.sampleRate);
    this._addVoice(note, context.currentTime + .02, tone);
  }
}
