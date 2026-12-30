/**
 * The new order sound: a doorbell made in code, with a gap, looping until someone deals with the
 * order. The browser's audio engine does the repeating because timers slow down in hidden tabs.
 */
export class OrderChime {
  private ctx: AudioContext | null = null;
  private src: AudioBufferSourceNode | null = null;

  /** Browsers only allow sound after a press on the page; call this from one. True if sound can play now. */
  async unlock() {
    try {
      this.ctx ??= new AudioContext();
      // Without a press, resume() can wait forever.
      if (this.ctx.state !== "running") await Promise.race([this.ctx.resume(), new Promise((r) => setTimeout(r, 500))]);
    } catch {
      return false;
    }
    return this.ready;
  }

  get ready() {
    return this.ctx?.state === "running";
  }

  /** Ring once, or keep ringing until stop(). */
  start(loop = true) {
    if (!this.ctx || (this.src && loop && this.src.loop)) return;
    this.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = this.sound(this.ctx);
    src.loop = loop;
    src.connect(this.ctx.destination);
    src.onended = () => {
      if (this.src === src) this.src = null;
    };
    src.start();
    this.src = src;
  }

  stop() {
    this.src?.stop();
    this.src = null;
  }

  close() {
    this.stop();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  private sound(ctx: AudioContext) {
    const rate = ctx.sampleRate;
    const buf = ctx.createBuffer(1, rate * 4, rate);
    const out = buf.getChannelData(0);
    // [starts at (s), pitch (Hz)]: ding-dong, twice, then quiet until 4 seconds.
    for (const [at, hz] of [[0, 988], [0.35, 784], [1.1, 988], [1.45, 784]]) {
      const from = Math.floor(at * rate);
      for (let i = 0; i < rate && from + i < out.length; i++) {
        const t = i / rate;
        const w = 2 * Math.PI * hz * t;
        out[from + i] += 0.38 * Math.min(1, t * 200) * Math.exp(-4.5 * t) * (Math.sin(w) + 0.5 * Math.sin(2 * w) + 0.2 * Math.sin(3 * w));
      }
    }
    return buf;
  }
}
