// Mixes the tab to mono and sends it in blocks of 2048 samples.
class TabCapture extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(2048); this.at = 0; }
  process([input]) {
    if (!input?.length) return true;
    if (!this.at) this.time = currentTime;
    for (let i = 0; i < input[0].length; i++) { let sum = 0; for (const channel of input) sum += channel[i]; this.block[this.at + i] = sum / input.length; }
    this.at += input[0].length;
    if (this.at >= 2048) { this.port.postMessage({ samples: this.block, time: this.time }, [this.block.buffer]); this.block = new Float32Array(2048); this.at = 0; }
    return true;
  }
}
registerProcessor('tab-capture', TabCapture);
