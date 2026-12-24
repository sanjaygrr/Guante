import { generateChart, chartFromOnsets, DIFFICULTIES } from './core/chart.mjs';
import { Score } from './core/scoring.mjs';
import { estimateTempo, latencyOffset } from './core/tempo.mjs';
import { estimateBeat } from './core/beat.mjs';
import { SongMap, thinOnsets } from './core/capture.mjs';
import { videoId, encodeChart, decodeChart, validateChart, packNotes, unpackNotes } from './core/codec.mjs';
import { activeChannels, channelInfo, fingerMask, FINGER_COLOR, KEY_LABEL, LANE_KEYS, PRESETS, requiredHands, validateSetup } from './core/setup.mjs';
import { adopt } from './core/keep.mjs';
import { audioContext, AudioTransport, localAudio, click, tone } from './audio/engine.mjs';
import { SONG, synthesize } from './audio/synth.mjs';
import { t, setLanguage, getLanguage } from './i18n.mjs';
import { renderResults } from './view/results.mjs';
import { Guide } from './ui/guide.mjs';

const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const state={phase:'idle',source:'builtin',input:'keyboard',difficulty:'pulse',transport:null,chart:[],scorer:null,auto:false,busy:false,offset:0,offsets:{keyboard:0,touch:0,hand:0},taps:[],grid:null,saved:null,recorded:[],chartMode:'listen',summary:null,hand:null,calibration:null,local:null,view:null,setup:null,listen:null,sound:true};
let guide=null;
const guided=()=>Boolean(guide?.open);
adopt(localStorage);
state.setup=validateSetup(read('yema:setup'));
const pressed=new Map();
let lastStatus=['ready',{},false],feedbackUntil=0,renderAt=0,lastTime=0,sharedChart=null;
let handGeneration=0;

function status(key,params={},error=false){lastStatus=[key,params,error];$('#status').textContent=t(key,params);$('.status-line').classList.toggle('error',error);}
function report(error){console.error(error);status(error.message&&t(error.message)!==error.message?error.message:'genericError',{},true);}
function store(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}}
function read(key){try{return JSON.parse(localStorage.getItem(key));}catch{return null;}}
function selected(selector,key,value){$$(selector).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[key]===value)));}
function timeLabel(value){const n=Math.max(0,Math.floor(value||0));return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;}
function idleUI(){
  document.body.classList.remove('playing');$('#intro').hidden=false;$('#hud').hidden=true;$('#pause').disabled=true;$('#pause-sheet').hidden=true;
  $('#scene-status').textContent=t('awaiting');refreshControls();
}
function activeUI(){
  document.body.classList.add('playing');$('#intro').hidden=true;$('#hud').hidden=false;$('#pause').disabled=false;$('#pause').textContent=t('pause');$('#results').hidden=true;
  $('#scene-status').textContent=t(state.auto?'demoLabel':state.phase==='recording'?'recording':'running');refreshControls();
}
function refreshControls(){
  const active=['playing','paused','recording','record-paused'].includes(state.phase);
  const locked=active||state.busy||Boolean(state.calibration);
  $$('[data-source],[data-difficulty],[data-chart-mode],#youtube-form button,#audio-file').forEach(b=>b.disabled=locked);
  $$('[data-input]').forEach(b=>b.disabled=state.busy||Boolean(state.calibration)||state.phase==='recording'||state.phase==='record-paused');
  $('#calibrate').disabled=state.busy||active||Boolean(state.calibration);
  $('#offset').disabled=active||Boolean(state.calibration);
  $('#demo').disabled=locked;$('#start').disabled=state.busy||Boolean(state.calibration)||state.phase==='recording'||state.phase==='record-paused';
  $('#start span:first-child').textContent=t(state.phase==='paused'?'resumeStart':state.phase==='playing'?'pause':state.saved?'replayStart':'start');
  const yt=state.transport?.kind==='youtube';
  $('#tap-tempo').disabled=!yt||state.busy||Boolean(state.calibration)||state.phase==='recording'||state.phase==='record-paused';
  $('#record-start').disabled=!yt||state.busy||Boolean(state.calibration)||state.phase==='playing'||state.phase==='paused';
  $('#record-start').textContent=t(state.phase==='recording'||state.phase==='record-paused'?'recordStop':'recordStart');
  $('#share-chart').disabled=!state.saved;
  const keys=LANE_KEYS[laneTotal()].map(code=>KEY_LABEL[code]).join(' ');
  let hint=t(state.input==='hand'?'handHint':state.input==='touch'?'touchHint':'keyHint',{keys});
  if(state.setup.longNotes)hint+=` ${t('holdHint')}`;
  if(state.setup.anyFinger)hint+=` ${t('anyFingerHint')}`;
  $('#input-hint').textContent=hint;
  $('#mode-label').textContent=t(state.input==='hand'?'handMode':state.input==='touch'?'touchMode':'keyboard');
  $('#privacy').hidden=state.input!=='hand';
  $('#offset-label').textContent=t('offset',{n:`${state.offset>=0?'+':''}${state.offset}`});$('#offset').value=state.offset;
  $('#youtube-instructions').textContent=t(state.chartMode==='listen'?'listenHint':state.chartMode==='grid'?'ytGridHint':'recordHint');
  $('#listen-start').hidden=state.chartMode!=='listen';$('#listen-start').disabled=!yt||state.busy||Boolean(state.listen)||active||Boolean(state.calibration);
  $('#record-start').hidden=state.chartMode!=='record';$('#tap-tempo').hidden=state.chartMode!=='grid';
  $('#bpm-label').textContent=state.source==='local'?'SPECTRAL / 4 CH':`${Math.round(state.grid?.bpm||state.saved?.bpm||SONG.bpm)} BPM / 4:4`;
  const tooMany=laneTotal()>4&&state.chartMode==='record';
  const recording=['recording','record-paused'].includes(state.phase);
  $('#record-start').disabled=!yt||state.busy||Boolean(state.calibration)||state.phase==='playing'||state.phase==='paused'||(tooMany&&!recording);
  $('#youtube-instructions').textContent=t(tooMany?'recordLanes':state.chartMode==='listen'?'listenHint':state.chartMode==='grid'?'ytGridHint':'recordHint');
  $('#scene').setAttribute('aria-label',t('sceneLabel'));
  $('#raster').setAttribute('aria-label',t('rasterLabel'));
  $('#input-channels').textContent=String(laneTotal()).padStart(2,'0');
  syncHandConfig();
  renderPads();
  $$('#hands-section button, #reach').forEach(el=>{el.disabled=locked;});
}

function laneTotal(){return activeChannels(state.setup.channels).length;}
function shapeNotes(notes,{remap=false}={}){
  const lanes=laneTotal();
  return notes.map(note=>({time:note.time,lane:remap?((note.lane%lanes)+lanes)%lanes:note.lane,duration:state.setup.longNotes?note.duration:0}));
}
function syncScene(){
  if(!state.view)return;
  const channels=state.setup.channels;
  const both=requiredHands(channels)===2;
  const sides=both?['left','right']:[channels.slice(0,4).some(Boolean)?'left':'right'];
  state.view.setLanes(sides.length===2||channels.some(Boolean)?activeChannels(channels).length:1);
  state.view.setHandPlan({count:sides.length,sides,masks:{left:fingerMask(channels,'left'),right:fingerMask(channels,'right')}});
}
function setSetup(partial={}){
  const merged={...state.setup,...partial};
  if(partial.channels)merged.channels=partial.channels.slice();
  const next=validateSetup(merged);
  const reachChanged=next.reach!==state.setup.reach;
  releaseAll(false);
  state.setup=next;
  if(state.phase==='results'){state.phase='idle';state.summary=null;$('#results').hidden=true;idleUI();}
  store('yema:setup',next);
  syncScene();
  refreshControls();
  state.hand?.configure(next,{reachChanged})?.catch?.(error=>console.error(error));
}
let padSignature='';
function renderPads(){
  const signature=`${state.setup.channels.join('')}:${getLanguage()}`;
  const root=$('#pads');
  if(signature!==padSignature){
    padSignature=signature;
    const active=activeChannels(state.setup.channels);
    const keys=LANE_KEYS[active.length];
    const both=requiredHands(state.setup.channels)===2;
    root.replaceChildren();
    root.dataset.lanes=String(active.length);
    root.style.setProperty('--lanes',String(active.length));
    active.forEach((id,lane)=>{
      const info=channelInfo(id);
      const finger=t(info.finger);
      const hand=both?`${t(info.hand==='left'?'leftShort':'rightShort')} `:'';
      const key=KEY_LABEL[keys[lane]];
      const button=document.createElement('button');
      button.type='button';button.className='pad';button.dataset.lane=String(lane);button.style.setProperty('--finger',FINGER_COLOR[info.finger]);
      button.setAttribute('aria-label',`${both?`${t(info.hand==='left'?'leftHand':'rightHand')}, `:''}${finger}, ${t('laneWord')} ${lane+1}, ${key}`);
      const number=document.createElement('span');number.className='pad-number';number.textContent=String(lane+1).padStart(2,'0');
      const glyph=document.createElement('strong');glyph.textContent=key;
      const name=document.createElement('span');name.className='finger-name';name.textContent=`${hand}${finger}`;
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 60 12');svg.setAttribute('aria-hidden','true');
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d','M0 6h22l4-5 5 10 4-5h25');svg.append(path);
      button.append(number,glyph,name,svg);root.append(button);
    });
  }
  $$('#pads .pad').forEach(pad=>pad.classList.toggle('down',pressed.has(Number(pad.dataset.lane))));
}
function renderHandConfig(){
  const root=$('#hand-config');root.replaceChildren();
  for(const side of ['left','right']){
    const group=document.createElement('div');group.className='hand-group';group.setAttribute('role','group');
    const name=document.createElement('span');name.className='hand-name';name.dataset.i18n=side==='left'?'leftHand':'rightHand';name.textContent=t(name.dataset.i18n);
    const row=document.createElement('div');row.className='hand-fingers';
    for(const id of (side==='left'?[0,1,2,3]:[4,5,6,7])){
      const button=document.createElement('button');button.type='button';button.className='finger-toggle';button.dataset.channel=String(id);button.dataset.finger=channelInfo(id).finger;
      button.addEventListener('click',()=>{
        const channels=state.setup.channels.slice();
        if(channels[id]&&channels.filter(Boolean).length===1)return;
        channels[id]=!channels[id];setSetup({channels});
      });
      row.append(button);
    }
    group.append(name,row);root.append(group);
  }
  const presets=$('#preset-row');presets.replaceChildren();
  for(const key of ['oneFinger','twoFingers','oneHand','twoHands']){
    const button=document.createElement('button');button.type='button';button.dataset.preset=key;
    button.addEventListener('click',()=>setSetup({channels:PRESETS[key].slice()}));
    presets.append(button);
  }
}
function syncHandConfig(){
  $$('.finger-toggle').forEach(button=>{
    const id=Number(button.dataset.channel);
    const info=channelInfo(id);
    button.setAttribute('aria-pressed',String(state.setup.channels[id]));
    button.textContent=t(info.finger);
    button.setAttribute('aria-label',`${t(info.hand==='left'?'leftHand':'rightHand')}, ${t(info.finger)}`);
  });
  $$('[data-preset]').forEach(button=>{
    const preset=PRESETS[button.dataset.preset];
    button.setAttribute('aria-pressed',String(preset.every((on,index)=>on===state.setup.channels[index])));
    button.textContent=t(button.dataset.preset);
  });
  const any=$('#any-finger'),notes=$('#long-notes');
  if(any)any.setAttribute('aria-pressed',String(state.setup.anyFinger));
  if(notes)notes.setAttribute('aria-pressed',String(state.setup.longNotes));
  if($('#reach'))$('#reach').value=String(state.setup.reach);
  if($('#lane-count'))$('#lane-count').textContent=String(laneTotal()).padStart(2,'0');
  if($('#reach-control'))$('#reach-control').hidden=state.input!=='hand';
  if($('#reach-help'))$('#reach-help').hidden=state.input!=='hand';
}

async function loadScene(){
  try{
    const {SignalScene}=await import('./view/scene.mjs');
    state.view=new SignalScene($('#scene'),$('#raster'));state.view.reset();syncScene();
  }catch(error){status('WEBGL',{},true);throw error;}
}
let viewReady=null;
function ensureScene(){viewReady||=loadScene().catch(error=>{viewReady=null;throw error;});return viewReady;}

function releaseAll(judge=true){
  for(const lane of pressed.keys()){
    if(judge&&state.phase==='playing')feedback(state.scorer?.release(lane,(state.transport?.time||0)-state.offset/1000));
    if(state.phase==='recording')recordRelease(lane);
    padEl(lane)?.classList.remove('down');state.view?.press(lane,false);
  }pressed.clear();
}
function padEl(lane){return document.querySelector(`#pads .pad[data-lane="${lane}"]`);}
function feedback(event){
  if(!event)return;
  if(guided()&&event.kind!=='miss'&&state.sound&&!state.listen)tone(event.lane);
  state.view?.pulse(event.lane,event.kind,event.time);
  if(!event.holding)state.view?.record(event);
  const pad=padEl(event.lane);
  if(pad&&event.kind!=='miss'){
    pad.classList.add('flash');setTimeout(()=>pad.classList.remove('flash'),90);
  }
  $('#judgment').textContent=t(event.holding?'hold':event.kind);$('#judgment').classList.add('on');feedbackUntil=performance.now()+300;
  updateScore();
  if(guided())guide.onNote(event,state.scorer);
}
function updateScore(){const s=state.scorer;$('#score-value').textContent=String(s?.points||0).padStart(6,'0');$('#combo-value').textContent=s?.combo||0;$('#multiplier').textContent=`×${s?.multiplier||1}`;}
function input(lane,down,stamp=performance.now(),source='manual'){
  if(down){
    const sources=pressed.get(lane)||new Set();if(sources.has(source))return;
    const wasDown=sources.size>0;sources.add(source);pressed.set(lane,sources);padEl(lane)?.classList.add('down');
    if(wasDown)return;
    state.view?.press(lane,true);
    if(state.calibration){state.calibration.taps.push(stamp/1000);return;}
    if(state.phase==='recording'&&state.transport.playing){recordDown(lane);return;}
    if(state.phase==='playing'&&!state.auto&&state.transport?.playing){
      const at=state.transport.time+(stamp-performance.now())/1000-state.offset/1000;
      feedback(state.setup.anyFinger?state.scorer.hitAny(at,lane):state.scorer.hit(lane,at));
    }
  }else{
    const sources=pressed.get(lane);if(!sources)return;sources.delete(source);if(sources.size)return;
    pressed.delete(lane);padEl(lane)?.classList.remove('down');state.view?.press(lane,false);
    if(state.phase==='recording')recordRelease(lane);
    if(state.phase==='playing'&&!state.auto&&state.transport?.playing)feedback(state.scorer.release(lane,state.transport.time-state.offset/1000));
  }
}

function stopListening(message){
  const listen=state.listen;if(!listen)return;
  listen.worker?.terminate();listen.capture?.stop();state.listen=null;
  if(message)status(message,{},true);
}
function stopTransport(){stopListening();state.transport?.destroy();state.transport=null;$('#youtube-dock').hidden=true;$('#youtube-dock .player-frame').replaceChildren(Object.assign(document.createElement('div'),{id:'youtube-player'}));document.body.classList.remove('youtube');}
function switchSource(source){
  if(state.busy||['playing','paused','recording','record-paused'].includes(state.phase))return;
  releaseAll(false);stopTransport();state.source=source;state.phase='idle';state.saved=null;state.grid=null;state.taps=[];state.summary=null;state.scorer=null;state.chart=[];state.auto=false;
  selected('[data-source]','source',source);$$('.source-config').forEach(el=>el.hidden=el.id!==`${source}-config`);
  $('#results').hidden=true;$('#tap-count').textContent='0 / 8';$('#elapsed').textContent='00:00';$('#song-progress').style.width='0%';
  state.view?.reset();idleUI();status('ready');
}

function chartForSource(start=0){
  const difficulty=state.difficulty;
  const lanes=laneTotal();
  if(state.source==='builtin')return shapeNotes(generateChart({bpm:SONG.bpm,duration:SONG.duration,difficulty,start:4,lanes}));
  if(state.source==='local')return shapeNotes(chartFromOnsets(state.local.onsets,difficulty,state.local.buffer.duration,lanes));
  if(state.saved?.mode==='record'){
    if(state.saved.auto)return shapeNotes(chartFromOnsets(unpackNotes(state.saved.notes).map((n,i)=>({...n,strength:state.saved.power?.[i]??0})),difficulty,state.saved.duration,lanes,{strongest:true}));
    return shapeNotes(unpackNotes(state.saved.notes),{remap:true});
  }
  const grid=state.grid||state.saved;
  return shapeNotes(generateChart({bpm:grid.bpm,phase:grid.phase,duration:state.transport.duration||state.saved.duration,difficulty,start,lanes}));
}

async function start(auto=false){
  if(state.busy)return;
  if(state.phase==='paused'){await resume();return;}
  if(state.phase==='playing'){pause();return;}
  if(['recording','record-paused'].includes(state.phase))return;
  if(state.source==='youtube'&&state.transport&&state.chartMode==='listen'&&!state.saved&&!state.grid){await startListening();return;}
  state.busy=true;refreshControls();
  try{
    // Resume in the initiating gesture, before network or synthesis awaits.
    await audioContext().resume();await ensureScene();
    if(state.source==='builtin'){
      status('loadingSong');const buffer=await synthesize();state.transport?.destroy();state.transport=new AudioTransport(buffer);
    }else if(state.source==='local'){
      if(!state.local)throw new Error('needFile');state.transport?.destroy();state.transport=new AudioTransport(state.local.buffer);
    }else{
      if(!state.transport)throw new Error('needVideo');
      if(!state.saved&&!state.grid)throw new Error('needGrid');
      if(!await knownDuration(state.transport))throw new Error('liveUnsupported');
      if(state.transport.duration>720)throw new Error('SONG_LENGTH');
      // A newly tapped grid continues from here; saved/recorded replays start at 0.
      if(state.phase==='results'||state.replay){state.transport.seek(0);state.replay=false;}
    }
    const from=state.transport.time;
    state.chart=chartForSource(state.source==='youtube'&&state.saved?.mode==='grid'?0:from+2);
    if(!state.chart.length)throw new Error('noNotes');
    state.scorer=new Score(state.chart,state.difficulty,from,laneTotal());kindWindows();state.view.reset(state.transport.duration);
    state.auto=auto;state.phase='playing';lastTime=from;state.summary=null;releaseAll(false);activeUI();updateScore();$('#pause-sheet').hidden=true;
    await state.transport.play();status(auto?'demoStatus':'ready');
    $('#duration').textContent=timeLabel(state.transport.duration);
    if(innerWidth<801&&!guided())$('#stage').scrollIntoView({behavior:'instant',block:'start'});
    if(!guided()&&state.source==='youtube'&&innerWidth<801)$('#youtube-dock').scrollIntoView({behavior:'instant',block:'start'});
  }catch(error){report(error);state.phase='idle';idleUI();}
  finally{state.busy=false;refreshControls();}
}

function pause(reason='takeBreath'){
  if(!['playing','recording'].includes(state.phase))return;
  releaseAll();state.transport?.pause();state.phase=state.phase==='recording'?'record-paused':'paused';
  if(guided())guide.onPause(reason,t(reason));
  $('#pause-reason').textContent=t(reason);$('#pause-sheet').hidden=false;$('#pause').textContent=t('resume');refreshControls();
}
async function resume(){
  if(!['paused','record-paused'].includes(state.phase))return;
  if(state.input==='hand'&&(!state.hand?.active||state.hand?.lost)){status('HAND_LOST',{},true);return;}
  releaseAll(false);state.phase=state.phase==='record-paused'?'recording':'playing';$('#pause-sheet').hidden=true;$('#pause').textContent=t('pause');
  await state.transport?.play();activeUI();
}
function finish(){
  if(state.listen){finishAutoListen();return;}
  if(state.phase==='recording'||state.phase==='record-paused'){finishRecording();return;}
  if(!state.scorer)return;
  const seconds=state.transport?.time||0;
  releaseAll();state.transport?.pause();state.phase='results';state.summary=state.scorer.summary();
  renderResults(state.summary,state.auto,state.setup.channels);$('#results').hidden=false;$('#pause-sheet').hidden=true;$('#hud').hidden=true;$('#pause').disabled=true;$('#intro').hidden=true;document.body.classList.remove('playing');refreshControls();status('finished');
  if(guided())guide.onFinish(state.summary,seconds,state.setup.channels);
}

function refineListen(){
  const listen=state.listen,transport=state.transport,now=transport.time;
  if(listen.map.heard<10||now-listen.refined<5&&now>=listen.refined)return;
  listen.refined=now;
  // The last 40 seconds only, so the grid follows a song that drifts.
  const onsets=listen.map.onsets(listen.onsets);
  if(!onsets.length&&listen.map.heard>15){status('listenQuiet',{},true);return;}
  const beat=estimateBeat(onsets.filter(o=>o.time>now-40));
  if(!beat||beat.confidence<.2)return;
  const first=!listen.beat;listen.beat=beat;state.grid=beat;
  // Notes already in sight stay where they are; only later ones move.
  const cutoff=now+3,keep=state.scorer.notes.filter(n=>n.time<cutoff);
  const from=Math.max(cutoff,...keep.map(n=>n.time+n.duration+.12));
  const next=shapeNotes(generateChart({...beat,duration:transport.duration,difficulty:state.difficulty,start:cutoff,lanes:laneTotal()}));
  state.scorer.notes=[...keep,...next.filter(n=>n.time>=from).map((n,i)=>({...n,id:keep.length+i,status:'pending'}))];state.chart=state.scorer.notes;
  $('#bpm-label').textContent=`${Math.round(beat.bpm)} BPM / 4:4`;
  if(first)status('listenReady',{bpm:Math.round(beat.bpm)});
}
async function startListening(){
  const transport=state.transport;
  if(state.busy||state.listen)return;
  if(!navigator.mediaDevices?.getDisplayMedia){status('listenUnavailable',{},true);return;}
  if(transport?.kind!=='youtube'){status('needVideo',{},true);return;}
  state.busy=true;refreshControls();
  let stream;
  try{
    // First thing after the click: browsers refuse it later.
    stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,suppressLocalAudioPlayback:false},preferCurrentTab:true,selfBrowserSurface:'include',surfaceSwitching:'exclude',systemAudio:'exclude'});
    if(!stream.getAudioTracks().length)throw new Error('listenNoAudio');
    const ctx=audioContext();await ctx.resume();await ensureScene();
    const {TabCapture}=await import('./audio/capture.mjs');
    const listen={worker:new Worker(new URL('./audio/analysis-worker.mjs',import.meta.url),{type:'module'}),map:new SongMap(),onsets:[],latency:.06,beat:null,refined:0};
    listen.worker.onmessage=({data})=>{if(data.error)status('ANALYSIS_FAILED',{},true);if(data.done)listen.done?.();for(const o of data.onsets||[])listen.onsets.push({...o,segment:data.segment});};
    listen.capture=new TabCapture(stream,(samples,blockTime)=>{
      if(listen.closing)return;
      if(!transport.playing||transport.rate!==1){listen.map.close();return;}
      const songTime=transport.time-(ctx.currentTime-blockTime)-listen.latency;
      if(listen.map.add(songTime,samples.length/ctx.sampleRate))listen.worker.postMessage({type:'start',segment:listen.map.segments.length-1,sampleRate:ctx.sampleRate});
      // A quiet video must give the same notes as a loud one.
      const gain=1/Math.max(.05,transport.level);if(gain>1.01)for(let i=0;i<samples.length;i++)samples[i]*=gain;
      listen.worker.postMessage({type:'chunk',samples},[samples.buffer]);
    },()=>{if(state.listen===listen)finishAutoListen(true);});
    await listen.capture.start();
    transport.pause();transport.unmute();
    if(!await knownDuration(transport))throw new Error('liveUnsupported');
    if(transport.duration>720)throw new Error('SONG_LENGTH');
    transport.pause();transport.seek(0);await new Promise(resolve=>setTimeout(resolve,400));
    // A capture that has just opened can miss the first clicks: try again.
    for(let attempt=0,found=null;attempt<3&&found===null;attempt++){
      const cues=[.2,.5,.8].map(d=>ctx.currentTime+d);cues.forEach(at=>click(at));
      found=await listen.capture.measure(cues);listen.latency=found??.06;listen.tries=attempt+1;listen.measured=found!==null;
    }
    if(state.transport!==transport)throw new Error('needVideo');
    state.listen=listen;state.replay=false;state.chart=[];state.scorer=new Score([],state.difficulty,0,laneTotal());kindWindows();state.auto=false;state.summary=null;state.phase='playing';lastTime=0;
    releaseAll(false);state.view.reset(transport.duration);activeUI();updateScore();$('#duration').textContent=timeLabel(transport.duration);
    await transport.play();status('listenWait');
    if(innerWidth<801&&!guided())$('#stage').scrollIntoView({behavior:'instant',block:'start'});
  }catch(error){
    stream?.getTracks().forEach(track=>track.stop());stopListening();
    if(error.name==='NotAllowedError')status('listenDenied',{},true);else report(error);
  }finally{state.busy=false;refreshControls();}
}
async function finishAutoListen(stopped=false){
  const listen=state.listen,transport=state.transport;if(!listen||listen.closing)return;
  listen.closing=true;state.transport.pause();
  // Wait for the last block still in the worker.
  await new Promise(resolve=>{listen.done=resolve;listen.worker.postMessage({type:'finish'});setTimeout(resolve,1000);});
  if(state.listen!==listen)return;
  const duration=transport.duration,onsets=thinOnsets(listen.map.onsets(listen.onsets)).filter(o=>o.time<duration);
  const enough=listen.map.heard>=20&&onsets.length>0,heard=Math.min(duration,listen.map.heard);
  stopListening();
  if(enough){
    const top=Math.max(...onsets.map(o=>o.strength));
    state.saved={v:1,id:transport.id,mode:'record',duration,heard,auto:true,notes:packNotes(onsets.map(o=>({time:o.time,lane:o.lane,duration:0}))),power:onsets.map(o=>Math.round(o.strength/top*99)),...(listen.beat?{bpm:Math.round(listen.beat.bpm)}:{})};
    state.grid=null;saveChart();
  }
  state.replay=true;
  if(state.scorer?.events.length)finish();else{releaseAll(false);state.phase='idle';idleUI();if(guided())guide.onStopped(t('listenShort'));}
  if(!enough)status('listenShort',{},true);else status(stopped?'listenStopped':heard<duration-10?'listenPartial':'listenSaved',{n:onsets.length});
}

async function chooseInput(mode,live=null){
  if(state.busy||state.calibration)return;
  if(mode===state.input&&(mode!=='hand'||state.hand?.active))return;
  if(state.phase==='playing')pause();
  const generation=++handGeneration;releaseAll();state.hand?.stop();state.hand=null;state.input=mode;
  state.offset=state.offsets[mode]||0;selected('[data-input]','input',mode);state.view?.showHands([],mode==='hand');refreshControls();
  if(mode!=='hand'){status('ready');return;}
  state.busy=true;refreshControls();status('loadingHand');
  try{
    const {HandInput}=await import('./input/hand.mjs');
    const hand=new HandInput({setup:state.setup,onInput:(lane,down,stamp)=>input(lane,down,stamp,'hand'),onAnalysis:live?.onAnalysis,onProgress:live?.onProgress,onFrame:hands=>state.view?.showHands(hands,true),onStatus:key=>{
      status(key,{},key==='HAND_LOST'||key==='HAND_LOAD');
      if(key==='HAND_LOST'&&['playing','recording'].includes(state.phase)&&!state.auto)pause('HAND_LOST');
    }});
    await hand.start(live||{});if(generation!==handGeneration){hand.stop();return;}state.hand=hand;
    hand.stream.getVideoTracks()[0].onended=()=>{hand.stop();status('frameLost',{},true);pause('frameLost');if(guided())guide.onCameraEnded();};
    state.busy=false;if(!live)await calibrate();
  }catch(error){report(error);state.input='keyboard';state.offset=state.offsets.keyboard;selected('[data-input]','input','keyboard');state.view?.showHands([],false);if(live)throw error;}
  finally{state.busy=false;refreshControls();}
}

async function calibrate(){
  if(state.calibration||state.busy||['playing','recording'].includes(state.phase))return;
  const ctx=audioContext();await ctx.resume();
  const begin=performance.now()/1000+.1;
  state.calibration={begin,end:begin+10,cues:Array.from({length:8},(_,i)=>begin+2+i),taps:[],nodes:[]};
  for(let i=0;i<8;i++)state.calibration.nodes.push(click(ctx.currentTime+.1+2+i,i===0));
  state.hand?.calibrate();releaseAll(false);$('#calibration-sheet').hidden=false;$('#results').hidden=true;$('#intro').hidden=true;refreshControls();
}
function cancelCalibration(){
  state.calibration?.nodes.forEach(node=>{try{node?.stop();}catch{}});state.hand?.cancelCalibration();state.calibration=null;
  $('#calibration-sheet').hidden=true;$('#intro').hidden=state.phase!=='idle';releaseAll(false);refreshControls();
}
function calibrationFrame(now){
  const c=state.calibration;if(!c)return;
  const elapsed=now/1000-c.begin;
  $('#cal-count').textContent=Math.max(0,Math.ceil(10-elapsed));
  $('#cal-instruction').textContent=t(elapsed<2?(state.input==='hand'?'calOpen':'calReady'):(state.input==='hand'?'calPinch':'calTap'));
  $('#calibration-sheet').classList.toggle('pulse',elapsed>=2&&elapsed%1<.1);
  if(now/1000<c.end)return;
  const camera=state.hand?.finishCalibration();
  const offset=latencyOffset((camera?.taps||c.taps).filter(t=>t>=c.begin+1.6),c.cues);cancelCalibration();
  if(camera){$('#pipeline').hidden=false;$('#pipeline').textContent=t('pipeline',{n:camera.pipeline,kind:t(camera.measured?'measured':'estimated')});}
  if(offset===null){status('calFailed',{},true);return;}
  setOffset(offset);status('calDone',{offset:`${offset>=0?'+':''}${offset}`});
}
function setOffset(value){state.offset=Math.max(-250,Math.min(350,Math.round(value)));state.offsets[state.input]=state.offset;store('yema:offsets',state.offsets);refreshControls();}

async function loadYouTube(event){
  event?.preventDefault();if(state.busy)return;
  const id=videoId($('#youtube-url').value.trim());if(!id){status('badLink',{},true);return;}
  state.busy=true;refreshControls();status('loadingVideo');stopTransport();
  state.saved=null;state.grid=null;state.taps=[];state.scorer=null;state.phase='idle';$('#results').hidden=true;$('#tap-count').textContent='0 / 8';
  try{
    const {YouTubeTransport}=await import('./audio/youtube.mjs');
    $('#youtube-dock').hidden=false;document.body.classList.add('youtube');
    const transport=new YouTubeTransport(id,onYouTubeEvent);state.transport=transport;
    await transport.mount('youtube-player');
    const candidate=sharedChart?.id===id?sharedChart:read(`yema:chart:${id}`);
    if(candidate){
      try{state.saved=validateChart(candidate);state.grid=candidate.mode==='grid'?candidate:null;state.replay=true;state.chartMode=candidate.auto?'listen':candidate.mode;selected('[data-chart-mode]','chartMode',state.chartMode);status('savedLoaded');}
      catch{status('loadedVideo');}
    }else status('loadedVideo');
  }catch(error){report(error);state.transport?.destroy();state.transport=null;}
  finally{state.busy=false;idleUI();refreshControls();}
}
function onYouTubeEvent(type,data){
  if(type==='error'){status(data,{},true);if(['playing','recording'].includes(state.phase))pause(data);return;}
  if(type==='blocked'){status(data,{},true);return;}
  if(type==='state'){
    if(data===0){if(['playing','recording'].includes(state.phase))finish();}
    if([2,3,-1].includes(data)&&state.phase==='recording')closeRecordedHolds();
  }
  if(type==='gate'&&data==='waiting'&&['playing','recording'].includes(state.phase))status('buffering');
  if(type==='seek'){
    state.taps=[];$('#tap-count').textContent='0 / 8';
    if(state.phase==='recording'){closeRecordedHolds();state.recorded=state.recorded.filter(n=>n.time<data);}
    if(state.phase==='playing'&&state.scorer){releaseAll(false);state.scorer=new Score(state.chart,state.difficulty,data+.15,laneTotal());state.view.reset(state.transport.duration);updateScore();status('seekReset');}
    lastTime=data;
  }
}
function saveChart(){
  if(!state.saved)return;
  try{validateChart(state.saved);if(!store(`yema:chart:${state.saved.id}`,state.saved))status('storageUnavailable');}
  catch(error){report(error);}
  refreshControls();
}
function tapTempo(){
  const transport=state.transport;
  if(transport?.kind!=='youtube'||!transport.playing||transport.manualGate){status('playVideoFirst');return;}
  if(!transport.duration||transport.duration>720){status('liveUnsupported',{},true);return;}
  const now=transport.time-state.offset/1000;
  const last=state.taps.at(-1);if(last!==undefined&&now-last<.22)return;
  if(last!==undefined&&now-last>2)state.taps=[];
  state.taps.push(now);if(state.taps.length>64)state.taps.shift();
  $('#tap-count').textContent=`${state.taps.length} / ${state.taps.length<8?8:16}`;
  const grid=estimateTempo(state.taps);
  if(!grid){status(state.taps.length<8?'tapMore':'tapUnsteady',{n:8-state.taps.length});return;}
  state.grid=grid;state.saved={v:1,id:transport.id,mode:'grid',bpm:grid.bpm,phase:Math.max(0,grid.phase),duration:transport.duration};state.replay=false;
  if(state.phase==='playing'){
    // Keep history and visible approach notes intact; only future notes move.
    const cutoff=transport.time+3;
    const chart=shapeNotes(generateChart({...grid,duration:transport.duration,difficulty:state.difficulty,start:cutoff,lanes:laneTotal()}));
    const keep=state.scorer.notes.filter(n=>n.time<cutoff);
    const previousEnd=Math.max(cutoff,...keep.map(n=>n.time+n.duration+.12));
    state.scorer.notes=[...keep,...chart.filter(n=>n.time>=previousEnd).map((n,i)=>({...n,id:keep.length+i,status:'pending'}))];state.chart=state.scorer.notes;
  }
  saveChart();status(state.phase==='playing'?'gridRefined':'gridReady',{bpm:Math.round(grid.bpm)});refreshControls();
}

const recordHeld=new Map();
function recordDown(lane){
  if(state.recorded.length>=10000){status('recordLimit');return;}
  const time=Math.max(0,state.transport.time-state.offset/1000);
  const note={time,lane,duration:0};state.recorded.push(note);recordHeld.set(lane,note);
  feedback({lane,time,kind:'perfect',holding:true});
}
function recordRelease(lane){
  const n=recordHeld.get(lane);if(!n)return;
  const length=Math.max(0,Math.min(30,state.transport.time-state.offset/1000-n.time,state.transport.duration-n.time));
  n.duration=state.setup.longNotes&&length>.22?length:0;recordHeld.delete(lane);state.view.record({lane,time:n.time,kind:'perfect'});
}
function closeRecordedHolds(){for(const lane of recordHeld.keys())recordRelease(lane);}
// YouTube reports a duration of 0 until the video has started once.
async function knownDuration(transport){
  if(transport.duration>0)return true;
  await transport.play();
  for(let i=0;i<80&&!(transport.duration>0);i++)await new Promise(resolve=>setTimeout(resolve,100));
  return transport.duration>0&&state.transport===transport;
}
async function toggleRecording(){
  if(['recording','record-paused'].includes(state.phase)){finishRecording();return;}
  if(laneTotal()>4){status('recordLanes',{},true);return;}
  if(state.transport?.kind!=='youtube')return;
  if(!await knownDuration(state.transport)){status('liveUnsupported');return;}
  state.transport.seek(0);state.recorded=[];recordHeld.clear();state.auto=false;state.scorer=null;state.phase='recording';state.view.reset(state.transport.duration);releaseAll(false);activeUI();
  await state.transport.play();status('recordReady');
}
function finishRecording(){
  closeRecordedHolds();releaseAll(false);state.transport.pause();state.phase='idle';
  if(!state.recorded.length){idleUI();status('nothingRecorded');return;}
  state.recorded.sort((a,b)=>a.time-b.time);
  state.saved={v:1,id:state.transport.id,mode:'record',duration:state.transport.duration,notes:packNotes(state.recorded)};state.grid=null;state.replay=true;
  saveChart();idleUI();status('recordSaved',{n:state.recorded.length});
}
async function shareChart(){
  if(!state.saved)return;
  try{
    const hash=encodeChart(state.saved);history.replaceState(null,'',`${location.pathname}${location.search}${hash}`);
    try{await navigator.clipboard.writeText(location.href);status('chartCopied');}
    catch{status('chartInAddress');}
  }catch(error){report(error);}
}
// The guided start is for hands that need more time: wider windows, same notes.
function kindWindows(){
  if(!guided())return;
  const {perfect,good}=DIFFICULTIES[state.difficulty];
  state.scorer.windows={perfect:perfect*1.4,good:Math.min(good*1.6,.32)};
}
async function loadLocal(event){
  const file=event.target.files?.[0];if(!file||state.busy)return;
  state.busy=true;refreshControls();status('analyzing',{n:0});
  try{
    await audioContext().resume();state.local=await localAudio(file,p=>status('analyzing',{n:Math.round(p*100)}));
    $('#file-name').textContent=file.name;$('#duration').textContent=timeLabel(state.local.buffer.duration);state.phase='idle';state.scorer=null;$('#results').hidden=true;
    status(state.local.onsets.length?'fileReady':'noOnsets',{n:state.local.onsets.length});
  }catch(error){state.local=null;report(error);}
  finally{state.busy=false;refreshControls();}
}

// Bars on the road only where the beat is really known.
function songBeat(){
  if(state.source==='builtin')return {bpm:SONG.bpm,phase:0};
  const grid=state.grid||state.saved;return state.source==='youtube'&&grid?.bpm&&Number.isFinite(grid.phase)?grid:null;
}
// A missed note may be a finger that tried but did not close as much as in the camera check.
function easeTouch(event,time){
  if(event.kind!=='miss'||event.duration>0||state.auto||state.input!=='hand'||state.setup.anyFinger)return;
  const at=performance.now()+(event.time+state.offset/1000-time)*1000,reach=(DIFFICULTIES[state.difficulty].good+.1)*1000;
  state.hand?.missed(event.lane,at-reach,at+reach);
}
function frame(now){
  requestAnimationFrame(frame);calibrationFrame(now);
  const transport=state.transport,time=transport?.time||0;
  if(state.phase==='playing'&&transport?.playing){
    if(state.listen){$('#scene-status').textContent=state.listen.beat?t('running'):t('listening',{n:Math.floor(state.listen.map.heard)});refineListen();}
    if(state.auto){
      for(const note of state.scorer.notes){if(note.status==='pending'&&note.time<=time)feedback(state.scorer.hit(note.lane,note.time));}
    }
    for(const e of state.scorer.update(time-(state.auto?0:state.offset/1000))){feedback(e);easeTouch(e,time);}
    if(time>=transport.duration-.025)finish();
  }
  if(state.phase==='recording'&&transport?.playing&&time>=transport.duration-.025)finishRecording();
  if(now>feedbackUntil)$('#judgment').classList.remove('on');
  const idle=!['playing','paused','recording','record-paused','results'].includes(state.phase);
  if(state.view&&(now-renderAt>=15||!renderAt)){
    state.view.render({time:idle?0:time,notes:state.scorer?.notes||[],speed:DIFFICULTIES[state.difficulty].speed,idle,levels:transport?.playing?(state.listen?.capture?.levels()||transport.levels?.()):null,beat:guided()?songBeat():null});renderAt=now;
  }
  if(Math.abs(time-lastTime)>.08){$('#elapsed').textContent=timeLabel(time);$('#song-progress').style.width=`${Math.min(100,time/(transport?.duration||72)*100)}%`;lastTime=time;}
}

$$('[data-source]').forEach(b=>b.addEventListener('click',()=>switchSource(b.dataset.source)));
$$('[data-input]').forEach(b=>b.addEventListener('click',()=>chooseInput(b.dataset.input)));
$$('[data-difficulty]').forEach(b=>b.addEventListener('click',()=>{state.difficulty=b.dataset.difficulty;selected('[data-difficulty]','difficulty',state.difficulty);$('#results').hidden=true;if(state.phase==='results'){state.phase='idle';idleUI();}}));
$$('[data-chart-mode]').forEach(b=>b.addEventListener('click',()=>{state.chartMode=b.dataset.chartMode;selected('[data-chart-mode]','chartMode',state.chartMode);refreshControls();}));
$('#start').addEventListener('click',()=>start());$('#play-again').addEventListener('click',()=>start());
$('#pause').addEventListener('click',()=>state.phase==='paused'||state.phase==='record-paused'?resume():pause());$('#resume').addEventListener('click',resume);$('#quit').addEventListener('click',finish);
$('#close-results').addEventListener('click',()=>{state.phase='idle';$('#results').hidden=true;idleUI();});
$('#calibrate').addEventListener('click',calibrate);$('#cancel-calibration').addEventListener('click',cancelCalibration);$('#offset').addEventListener('input',event=>setOffset(Number(event.target.value)));
$('#youtube-form').addEventListener('submit',loadYouTube);$('#tap-tempo').addEventListener('pointerdown',event=>{event.preventDefault();tapTempo();});$('#tap-tempo').addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();if(!event.repeat)tapTempo();}});
$('#listen-start').addEventListener('click',startListening);$('#record-start').addEventListener('click',toggleRecording);$('#share-chart').addEventListener('click',shareChart);$('#audio-file').addEventListener('change',loadLocal);
$('#ad-gate').addEventListener('click',()=>{
  if(state.transport?.kind!=='youtube')return;
  const active=!state.transport.manualGate;closeRecordedHolds();releaseAll(false);state.transport.adGate(active);
  $('#ad-gate').setAttribute('aria-pressed',String(active));$('#ad-gate').textContent=t(active?'adResume':'adPause');status(active?'adHeld':'seekReset');
});
$('#help-button').addEventListener('click',()=>{$('#field-guide').hidden=!$('#field-guide').hidden;if(!$('#field-guide').hidden)$('#field-guide').scrollIntoView({block:'start'});});$('#close-guide').addEventListener('click',()=>{$('#field-guide').hidden=true;$('#help-button').focus();});
function changeLanguage(lang){setLanguage(lang);store('yema:language',lang);refreshControls();}
$('#language').addEventListener('click',()=>{changeLanguage(getLanguage()==='en'?'es':'en');status(...lastStatus);if(state.summary)renderResults(state.summary,state.auto,state.setup.channels);});
document.addEventListener('keydown',event=>{
  if(['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))return;
  const lane=LANE_KEYS[laneTotal()].indexOf(event.code);
  if(lane>=0){event.preventDefault();if(!event.repeat)input(lane,true,performance.now(),'key');}
  if(guided()){if(event.code==='Escape'&&!event.repeat)guide.escape();return;}
  if(event.code==='Escape'&&!event.repeat){if(state.calibration)cancelCalibration();else if(['paused','record-paused'].includes(state.phase))resume();else pause();}
  if(event.code==='Space'&&state.source==='youtube'&&event.target.tagName!=='BUTTON'){event.preventDefault();if(!event.repeat)tapTempo();}
});
document.addEventListener('keyup',event=>{const lane=LANE_KEYS[laneTotal()].indexOf(event.code);if(lane>=0)input(lane,false,performance.now(),'key');});
const padTarget=event=>event.target.closest?.('.pad');
$('#pads').addEventListener('pointerdown',event=>{const pad=padTarget(event);if(!pad)return;event.preventDefault();pad.setPointerCapture(event.pointerId);input(Number(pad.dataset.lane),true,performance.now(),`pointer${event.pointerId}`);});
const padRelease=event=>{const pad=padTarget(event);if(!pad)return;input(Number(pad.dataset.lane),false,performance.now(),`pointer${event.pointerId}`);};
$('#pads').addEventListener('pointerup',padRelease);$('#pads').addEventListener('pointercancel',padRelease);$('#pads').addEventListener('lostpointercapture',padRelease);
$('#pads').addEventListener('keydown',event=>{const pad=padTarget(event);if(!pad||!['Enter',' '].includes(event.key))return;event.preventDefault();event.stopPropagation();if(!event.repeat)input(Number(pad.dataset.lane),true,performance.now(),'accessible');});
$('#pads').addEventListener('keyup',event=>{const pad=padTarget(event);if(!pad||!['Enter',' '].includes(event.key))return;event.preventDefault();event.stopPropagation();input(Number(pad.dataset.lane),false,performance.now(),'accessible');});
window.addEventListener('blur',()=>releaseAll());
document.addEventListener('visibilitychange',()=>{if(document.hidden){pause();if(state.calibration)cancelCalibration();}});
window.addEventListener('pagehide',()=>{state.hand?.stop();stopListening();state.transport?.pause();});

async function demo(){
  if(state.busy)return;
  if(state.calibration)cancelCalibration();
  if(['playing','paused','recording','record-paused'].includes(state.phase)){state.transport?.pause();state.phase='idle';}
  switchSource('builtin');await start(true);return state;
}
$('#demo').addEventListener('click',demo);
window.__game={state,get guide(){return guide;},demo,get summary(){return state.summary;},get setup(){return state.setup;},get listen(){const l=state.listen;return Object.freeze({active:Boolean(l),latency:l?.latency??0,measured:Boolean(l?.measured),tries:l?.tries??0,beat:l?.beat??null,heard:l?.map.heard??0,onsets:l?l.map.onsets(l.onsets):[]});},setSetup};
const offsets=read('yema:offsets');
if(offsets&&['keyboard','touch','hand'].every(k=>Number.isFinite(offsets[k])&&offsets[k]>=-250&&offsets[k]<=350)){state.offsets=offsets;state.offset=offsets.keyboard;}
if(!navigator.mediaDevices?.getDisplayMedia){state.chartMode='grid';selected('[data-chart-mode]','chartMode','grid');}
renderHandConfig();
$('#any-finger').addEventListener('click',()=>setSetup({anyFinger:!state.setup.anyFinger}));
$('#long-notes').addEventListener('click',()=>setSetup({longNotes:!state.setup.longNotes}));
$('#reach').addEventListener('input',event=>setSetup({reach:Number(event.target.value)}));
const guideAPI={
  state,
  unlockAudio(){audioContext().resume().catch(()=>{});},
  warm(){ensureScene().catch(console.error);if(state.source==='builtin')synthesize().catch(console.error);},
  warmCamera(){import('./input/hand.mjs').then(hand=>hand.loadModel()).catch(console.error);},
  async configure({channels,difficulty,source,input}){
    if(state.source!==source)switchSource(source);
    state.difficulty=difficulty;selected('[data-difficulty]','difficulty',difficulty);
    setSetup({channels,longNotes:false,anyFinger:false});
    await ensureScene();syncScene();
    const lanes=activeChannels(channels).map((id,lane,all)=>{const {finger,hand}=channelInfo(id);return {id:['index','middle','ring','pinky'].indexOf(finger),side:hand,name:t(finger),color:FINGER_COLOR[finger],key:KEY_LABEL[LANE_KEYS[all.length][lane]]};});
    state.view.setGuided({lanes,hands:['left','right'].filter(side=>lanes.some(lane=>lane.side===side)),keys:input==='keyboard'});
  },
  async openCamera(live){state.input='';await chooseInput('hand',live);if(!state.hand)throw new Error('HAND_LOAD');},
  closeCamera(){handGeneration++;state.hand?.stop();state.hand=null;if(state.input==='hand')state.input='touch';},
  async useInput(mode){if(mode!=='hand')await chooseInput(mode);},
  // Without a rhythm calibration, the measured camera delay is the best starting point.
  cameraDelay(ms){if(!state.offsets.hand&&Number.isFinite(ms))setOffset(Math.max(0,Math.min(250,ms)));},
  async start(){const phase=state.phase;if(phase==='paused')state.phase='idle';await start();return state.phase==='playing'?null:t(...lastStatus);},
  // Leave a game without results.
  abort(){stopListening();releaseAll(false);state.transport?.pause();state.scorer=null;state.phase='idle';if(state.source==='youtube')state.replay=true;idleUI();},
  // The road starts where the numbers end; a video in the corner takes the place of one hand.
  frameStage(top,blocked){const stage=state.view?.stage;if(!stage)return;if(stage.blocked!==blocked){stage.blocked=blocked;stage.resize();}stage.setTop(top);},
  progress(){return state.transport?.duration?state.transport.time/state.transport.duration:0;},
  pause,resume,finish,
  async loadFile(file){if(state.source!=='local')switchSource('local');await loadLocal({target:{files:[file]}});return state.local?.onsets.length?null:t(...lastStatus);},
  hasFile:()=>state.source==='local'&&Boolean(state.local),
  async loadVideo(id){
    if(state.source!=='youtube')switchSource('youtube');
    if(state.transport?.kind!=='youtube'||state.transport.id!==id){$('#youtube-url').value=`https://www.youtube.com/watch?v=${id}`;await loadYouTube();}
    return state.transport?.kind==='youtube'?{ready:Boolean(state.saved),title:state.transport.player.getVideoData?.().title||''}:{error:t(...lastStatus)};
  },
  // Phones, Safari and Firefox cannot share the sound of a tab.
  canListen:Boolean(navigator.mediaDevices?.getDisplayMedia)&&/Chrome\//.test(navigator.userAgent)&&!/Android|iPhone|iPad|Mobile/.test(navigator.userAgent),
  async listen(){await startListening();return state.phase==='playing'?null:t(...lastStatus);},
  tap(){tapTempo();return {taps:state.taps.length,ready:Boolean(state.saved)};},
  forgetBeat(){state.saved=null;state.grid=null;state.taps=[];},
  replay(){state.transport?.pause();state.replay=true;},
  changeLanguage,
  leave(){state.view?.setGuided(null);$('#results').hidden=true;state.phase='idle';idleUI();this.closeCamera();if(state.input!=='keyboard'){state.input='';chooseInput('keyboard');}},
};
setLanguage(read('yema:language')==='en'?'en':'es');refreshControls();requestAnimationFrame(frame);
if(location.hash.startsWith('#chart=')){
  try{sharedChart=decodeChart(location.hash);switchSource('youtube');$('#youtube-url').value=`https://www.youtube.com/watch?v=${sharedChart.id}`;status('sharedLoaded');}
  catch(error){status('Invalid chart link',{},true);}
}
// A shared pattern goes straight to the full panel, which knows how to open it.
guide=new Guide(guideAPI);
if(sharedChart)guide.showAdvanced();else guide.go('who');
