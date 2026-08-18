// Nimmt Audioblöcke entgegen und reicht sie gebündelt an die Erkennung weiter.
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(4096);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    for (let i = 0; i < channel.length; i++) {
      this.buffer[this.offset++] = channel[i];
      if (this.offset === this.buffer.length) {
        this.port.postMessage({ samples: this.buffer.slice(0) });
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('telepromp-capture', CaptureProcessor);
