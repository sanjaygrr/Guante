import { audioContext } from './engine.mjs';
import { captureLatency } from '../core/capture.mjs';

export class TabCapture {
  constructor(stream, onBlock, onEnded) { this.stream=stream; this.onBlock=onBlock; this.onEnded=onEnded; this.ctx=audioContext(); }
  async start() {
    await this.ctx.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
    this.source=this.ctx.createMediaStreamSource(this.stream);
    this.analyser=this.ctx.createAnalyser(); this.analyser.fftSize=1024; this.bins=new Uint8Array(this.analyser.frequencyBinCount);
    this.worklet=new AudioWorkletNode(this.ctx,'tab-capture'); this.sink=this.ctx.createGain(); this.sink.gain.value=0;
    // Browsers only run nodes that reach the output. The gain is 0, so the tab never echoes.
    this.source.connect(this.analyser); this.source.connect(this.worklet); this.worklet.connect(this.sink).connect(this.ctx.destination);
    this.worklet.port.onmessage=({data})=>this.onBlock?.(data.samples, data.time);
    this.stream.getTracks().forEach(track=>track.addEventListener('ended',()=>this.onEnded?.()));
  }
  levels(){ this.analyser?.getByteFrequencyData(this.bins); return this.bins; }
  async measure(clickTimes) {
    const samples=[]; const old=this.onBlock;
    this.onBlock=(block,time)=>{ samples.push({block,time}); };
    await new Promise(resolve=>setTimeout(resolve, 1200)); this.onBlock=old;
    if(!samples.length)return null;
    const start=samples[0].time, total=samples.reduce((n,x)=>n+x.block.length,0), joined=new Float32Array(total); let at=0;
    for(const x of samples){joined.set(x.block,at);at+=x.block.length;}
    return captureLatency(joined,this.ctx.sampleRate,start,clickTimes);
  }
  stop() { try{this.source?.disconnect();this.worklet?.disconnect();this.sink?.disconnect();}catch{} this.stream?.getTracks().forEach(t=>t.stop()); }
}
