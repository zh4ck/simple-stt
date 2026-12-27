const outputRate = 16_000;
const framesPerChunk = 1600;

class MicPCM extends AudioWorkletProcessor {
  #pcm = new DataView(new ArrayBuffer(framesPerChunk * 2));
  #frames = 0;
  #weight = 0;
  #sum = 0;
  #stopped = false;

  constructor() {
    super();
    this.port.onmessage = () => {
      this.#stopped = true;
      if (this.#frames) this.#emit();
      this.port.postMessage('stop');
    };
  }

  #emit() {
    const full = this.#frames === framesPerChunk;
    const data = full ? this.#pcm.buffer : this.#pcm.buffer.slice(0, this.#frames * 2);
    this.port.postMessage(data, [data]);
    if (full) this.#pcm = new DataView(new ArrayBuffer(framesPerChunk * 2));
    this.#frames = 0;
  }

  process(inputs) {
    if (this.#stopped) return false;
    const mono = inputs[0]?.[0];
    if (!mono) return true;
    const ratio = sampleRate / outputRate;
    for (const sample of mono) {
      // Area-average adjacent samples; keep the fractional phase across blocks.
      let remaining = 1;
      while (remaining > 0) {
        const needed = ratio - this.#weight;
        const used = Math.min(remaining, needed);
        this.#sum += sample * used;
        remaining -= used;
        if (used < needed) {
          this.#weight += used;
          break;
        }
        const value = Math.max(-1, Math.min(1, this.#sum / ratio));
        this.#pcm.setInt16(this.#frames++ * 2, value < 0 ? value * 32768 : value * 32767, true);
        this.#sum = this.#weight = 0;
        if (this.#frames === framesPerChunk) this.#emit();
      }
    }
    return true;
  }
}

registerProcessor('mic-pcm', MicPCM);
