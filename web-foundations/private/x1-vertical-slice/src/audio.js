import { clamp, extractFeatures, silence } from './features.js';

// One owner, one HTMLAudioElement, one graph. Replacing a file changes only src.
export class AudioTransport {
  constructor({ fixtureUrl, onChange = () => {}, onDiscontinuity = () => {} }) {
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.fixtureUrl = fixtureUrl;
    this.onChange = onChange;
    this.onDiscontinuity = onDiscontinuity;
    this.gain = 0.7;
    this.muted = false;
    this.state = 'ready';
    this.name = 'Tono de prueba de estudio';
    this.message = 'Tono de prueba listo. Elige una pista local o pulsa Reproducir.';
    this.pending = false;
    this.generation = 0;
    this.events = new AbortController();
    const listen = (type, fn) => this.audio.addEventListener(type, fn, { signal: this.events.signal });
    listen('loadedmetadata', () => this.notify());
    listen('timeupdate', () => this.notify());
    listen('playing', () => { this.state = 'playing'; this.message = `Sonando: ${this.name}`; this.notify(); });
    listen('waiting', () => { if (!this.audio.paused) { this.state = 'loading'; this.message = 'Cargando audio…'; this.notify(); } });
    listen('pause', () => { if (this.state === 'playing' || this.state === 'loading') { this.state = 'paused'; this.message = 'En pausa'; this.notify(); } });
    listen('ended', () => { this.state = 'ended'; this.message = 'La pista ha terminado. Pulsa Reproducir para empezar de nuevo.'; this.notify(); });
    listen('error', () => {
      this.generation++;
      this.pending = false;
      this.state = 'error';
      this.message = 'No se puede decodificar este archivo. Elige otro archivo de audio o usa el tono de prueba.';
      this.notify();
    });
    listen('seeking', () => this.onDiscontinuity());
    this.audio.src = fixtureUrl;
  }

  notify() { if (!this.disposed) this.onChange(this); }
  get duration() { return Number.isFinite(this.audio.duration) ? this.audio.duration : 0; }
  get playing() { return !this.audio.paused && !this.audio.ended; }

  async prepare() {
    if (!this.context) {
      this.context = new AudioContext();
      this.source = this.context.createMediaElementSource(this.audio);
      this.volume = this.context.createGain();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0; // Rust owns visible smoothing.
      this.waveform = new Float32Array(this.analyser.fftSize);
      this.spectrum = new Float32Array(this.analyser.frequencyBinCount);
      this.source.connect(this.volume).connect(this.analyser).connect(this.context.destination);
      this.volume.gain.value = this.muted ? 0 : this.gain;
    }
    await this.context.resume();
    if (this.context.state !== 'running') throw Error('El audio no pudo arrancar. Pulsa Reproducir para reintentar.');
  }

  async toggle() {
    if (this.disposed) return;
    if (this.playing || this.pending) {
      this.generation++;
      this.pending = false;
      this.audio.pause();
      this.state = 'paused';
      this.message = 'En pausa';
      this.notify();
      return;
    }
    const token = ++this.generation;
    this.pending = true;
    this.state = 'loading';
    this.message = 'Arrancando el audio…';
    this.notify();
    try {
      await this.prepare();
      if (token !== this.generation || this.disposed) return;
      await this.audio.play();
    } catch (error) {
      if (token !== this.generation || this.disposed) return;
      this.state = 'error';
      this.message = `Audio no disponible: ${error.message}. Elige otro archivo o vuelve a pulsar Reproducir.`;
    } finally {
      if (token === this.generation) { this.pending = false; this.notify(); }
    }
  }

  loadFile(file) {
    if (!file) return false;
    const plausible = file.type.startsWith('audio/') || (!file.type && /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)$/i.test(file.name));
    if (!file.size || !plausible) {
      this.message = 'Elige un archivo de audio no vacío (MP3, WAV, Ogg, M4A o FLAC).';
      this.notify();
      return false;
    }
    this.replace(URL.createObjectURL(file), file.name, true);
    return true;
  }

  replace(url, name, owned = false) {
    this.generation++;
    this.pending = false;
    this.audio.pause();
    const oldUrl = this.objectUrl;
    this.objectUrl = owned ? url : null;
    this.name = name;
    this.audio.src = url;
    this.audio.load();
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    this.state = 'ready';
    this.message = `Listo: ${name}`;
    this.onDiscontinuity();
    this.notify();
  }

  useFixture() { this.replace(this.fixtureUrl, 'Tono de prueba de estudio'); }
  useThaisTheme(url) { this.replace(url, 'Thais Theme · Owls'); }
  setLoop(value) { this.audio.loop = Boolean(value); this.notify(); }
  setGain(value) { this.gain = clamp(value); this.applyGain(); }
  setMuted(value) { this.muted = Boolean(value); this.applyGain(); }
  applyGain() {
    if (this.volume) {
      // A short ramp avoids clicks when dragging gain or toggling mute.
      this.volume.gain.setTargetAtTime(this.muted ? 0 : this.gain, this.context.currentTime, 0.02);
    }
    this.notify();
  }
  seek(seconds) {
    if (!this.duration) return;
    this.audio.currentTime = clamp(seconds, 0, this.duration);
    this.onDiscontinuity();
    this.notify();
  }
  reset() {
    this.generation++;
    this.pending = false;
    this.audio.pause();
    this.seek(0);
    this.gain = 0.7;
    this.muted = false;
    this.audio.loop = false;
    this.state = this.audio.error ? 'error' : 'ready';
    this.message = this.audio.error ? 'Elige otro archivo de audio o usa el tono de prueba.' : 'Reiniciado. Pulsa Reproducir cuando quieras.';
    this.applyGain();
    this.onDiscontinuity();
  }
  features() {
    if (!this.analyser || !this.playing || this.audio.seeking || this.muted || this.gain === 0 || this.context.state !== 'running') return silence();
    this.analyser.getFloatTimeDomainData(this.waveform);
    this.analyser.getFloatFrequencyData(this.spectrum);
    return extractFeatures(this.waveform, this.spectrum, this.context.sampleRate, this.analyser.fftSize);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    this.events.abort();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.source?.disconnect();
    this.volume?.disconnect();
    this.analyser?.disconnect();
    this.context?.close().catch(() => {});
  }
}
