import { generateChart, chartFromOnsets, DIFFICULTIES } from './core/chart.mjs';
import { Score } from './core/scoring.mjs';
import { estimateTempo, latencyOffset } from './core/tempo.mjs';
import { videoId, encodeChart, decodeChart, validateChart, packNotes, unpackNotes } from './core/codec.mjs';
import { audioContext, AudioTransport, localAudio, click } from './audio/engine.mjs';
import { SONG, synthesize } from './audio/synth.mjs';
import { t, setLanguage, getLanguage } from './i18n.mjs';
import { renderResults } from './view/results.mjs';

const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const pads=$$('.pad');
const state={phase:'idle',source:'builtin',input:'keyboard',difficulty:'pulse',transport:null,chart:[],scorer:null,auto:false,busy:false,offset:0,offsets:{keyboard:0,touch:0,hand:0},taps:[],grid:null,saved:null,recorded:[],chartMode:'grid',summary:null,hand:null,calibration:null,local:null,view:null};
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
  document.body.classList.add('playing');$('#intro').hidden=true;$('#hud').hidden=false;$('#pause').disabled=false;$('#results').hidden=true;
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
  $('#input-hint').textContent=t(state.input==='hand'?'handHint':state.input==='touch'?'touchHint':'keyHint');
  $('#mode-label').textContent=t(state.input==='hand'?'handMode':state.input==='touch'?'touchMode':'keyboard');
  $('#privacy').hidden=state.input!=='hand';
  $('#offset-label').textContent=t('offset',{n:`${state.offset>=0?'+':''}${state.offset}`});$('#offset').value=state.offset;
  $('#youtube-instructions').textContent=t(state.chartMode==='grid'?'ytGridHint':'recordHint');
  $('#record-start').hidden=state.chartMode!=='record';$('#tap-tempo').hidden=state.chartMode!=='grid';
  $('#bpm-label').textContent=state.source==='local'?'SPECTRAL / 4 CH':`${Math.round(state.grid?.bpm||SONG.bpm)} BPM / 4:4`;
}

async function loadScene(){
  try{
    const {SignalScene}=await import('./view/scene.mjs');
    state.view=new SignalScene($('#scene'),$('#raster'));state.view.reset();
  }catch(error){status('WEBGL',{},true);throw error;}
}
const viewReady=loadScene();viewReady.catch(console.error);

function releaseAll(judge=true){
  for(const lane of pressed.keys()){
    if(judge&&state.phase==='playing')feedback(state.scorer?.release(lane,(state.transport?.time||0)-state.offset/1000));
    if(state.phase==='recording')recordRelease(lane);
    pads[lane].classList.remove('down');
  }pressed.clear();
}
function feedback(event){
  if(!event)return;
  state.view?.pulse(event.lane,event.kind,event.time);
  if(!event.holding)state.view?.record(event);
  const pad=pads[event.lane];
  if(event.kind!=='miss'){
    pad.classList.add('flash');setTimeout(()=>pad.classList.remove('flash'),90);
  }
  $('#judgment').textContent=t(event.holding?'hold':event.kind);$('#judgment').classList.add('on');feedbackUntil=performance.now()+300;
  updateScore();
}
function updateScore(){const s=state.scorer;$('#score-value').textContent=String(s?.points||0).padStart(6,'0');$('#combo-value').textContent=s?.combo||0;$('#multiplier').textContent=`×${s?.multiplier||1}`;}
function input(lane,down,stamp=performance.now(),source='manual'){
  if(down){
    const sources=pressed.get(lane)||new Set();if(sources.has(source))return;
    const wasDown=sources.size>0;sources.add(source);pressed.set(lane,sources);pads[lane].classList.add('down');
    if(wasDown)return;
    state.view?.pulse(lane);
    if(state.calibration){state.calibration.taps.push(stamp/1000);return;}
    if(state.phase==='recording'&&state.transport.playing){recordDown(lane);return;}
    if(state.phase==='playing'&&!state.auto&&state.transport?.playing){
      const at=state.transport.time+(stamp-performance.now())/1000-state.offset/1000;
      feedback(state.scorer.hit(lane,at));
    }
  }else{
    const sources=pressed.get(lane);if(!sources)return;sources.delete(source);if(sources.size)return;
    pressed.delete(lane);pads[lane].classList.remove('down');
    if(state.phase==='recording')recordRelease(lane);
    if(state.phase==='playing'&&!state.auto&&state.transport?.playing)feedback(state.scorer.release(lane,state.transport.time-state.offset/1000));
  }
}

function stopTransport(){state.transport?.destroy();state.transport=null;$('#youtube-dock').hidden=true;$('#youtube-dock .player-frame').replaceChildren(Object.assign(document.createElement('div'),{id:'youtube-player'}));document.body.classList.remove('youtube');}
function switchSource(source){
  if(state.busy||['playing','paused','recording','record-paused'].includes(state.phase))return;
  releaseAll(false);stopTransport();state.source=source;state.phase='idle';state.saved=null;state.grid=null;state.taps=[];state.summary=null;state.scorer=null;state.chart=[];state.auto=false;
  selected('[data-source]','source',source);$$('.source-config').forEach(el=>el.hidden=el.id!==`${source}-config`);
  $('#results').hidden=true;$('#tap-count').textContent='0 / 8';$('#elapsed').textContent='00:00';$('#song-progress').style.width='0%';
  state.view?.reset();idleUI();status('ready');
}

function chartForSource(start=0){
  const difficulty=state.difficulty;
  if(state.source==='builtin')return generateChart({bpm:SONG.bpm,duration:SONG.duration,difficulty,start:4});
  if(state.source==='local')return chartFromOnsets(state.local.onsets,difficulty,state.local.buffer.duration);
  if(state.saved?.mode==='record')return unpackNotes(state.saved.notes);
  const grid=state.grid||state.saved;
  return generateChart({bpm:grid.bpm,phase:grid.phase,duration:state.transport.duration||state.saved.duration,difficulty,start});
}

async function start(auto=false){
  if(state.busy)return;
  if(state.phase==='paused'){await resume();return;}
  if(state.phase==='playing'){pause();return;}
  if(['recording','record-paused'].includes(state.phase))return;
  state.busy=true;refreshControls();
  try{
    // Resume in the initiating gesture, before network or synthesis awaits.
    await audioContext().resume();await viewReady;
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
    state.scorer=new Score(state.chart,state.difficulty,from);state.view.reset(state.transport.duration);
    state.auto=auto;state.phase='playing';lastTime=from;state.summary=null;releaseAll(false);activeUI();updateScore();$('#pause-sheet').hidden=true;
    await state.transport.play();status(auto?'demoStatus':'ready');
    $('#duration').textContent=timeLabel(state.transport.duration);
    if(innerWidth<801)$('#stage').scrollIntoView({behavior:'instant',block:'start'});
    if(state.source==='youtube'&&innerWidth<801)$('#youtube-dock').scrollIntoView({behavior:'instant',block:'start'});
  }catch(error){report(error);state.phase='idle';idleUI();}
  finally{state.busy=false;refreshControls();}
}

function pause(reason='takeBreath'){
  if(!['playing','recording'].includes(state.phase))return;
  releaseAll();state.transport?.pause();state.phase=state.phase==='recording'?'record-paused':'paused';
  $('#pause-reason').textContent=t(reason);$('#pause-sheet').hidden=false;$('#pause').textContent=t('resume');refreshControls();
}
async function resume(){
  if(!['paused','record-paused'].includes(state.phase))return;
  if(state.input==='hand'&&(!state.hand?.active||state.hand?.lost)){status('HAND_LOST',{},true);return;}
  releaseAll(false);state.phase=state.phase==='record-paused'?'recording':'playing';$('#pause-sheet').hidden=true;$('#pause').textContent=t('pause');
  await state.transport?.play();activeUI();
}
function finish(){
  if(state.phase==='recording'||state.phase==='record-paused'){finishRecording();return;}
  if(!state.scorer)return;
  releaseAll();state.transport?.pause();state.phase='results';state.summary=state.scorer.summary();
  renderResults(state.summary,state.auto);$('#results').hidden=false;$('#pause-sheet').hidden=true;$('#hud').hidden=true;$('#pause').disabled=true;$('#intro').hidden=true;document.body.classList.remove('playing');refreshControls();status('finished');
}

async function chooseInput(mode){
  if(state.busy||state.calibration)return;
  if(mode===state.input&&(mode!=='hand'||state.hand?.active))return;
  if(state.phase==='playing')pause();
  const generation=++handGeneration;releaseAll();state.hand?.stop();state.hand=null;state.input=mode;
  state.offset=state.offsets[mode]||0;selected('[data-input]','input',mode);state.view?.hand(null,mode==='hand');refreshControls();
  if(mode!=='hand'){status('ready');return;}
  state.busy=true;refreshControls();status('loadingHand');
  try{
    const {HandInput}=await import('./input/hand.mjs');
    const hand=new HandInput({onInput:(lane,down,stamp)=>input(lane,down,stamp,'hand'),onFrame:points=>state.view?.hand(points),onStatus:key=>{
      status(key,{},key==='HAND_LOST'||key==='HAND_LOAD');
      if(key==='HAND_LOST'&&['playing','recording'].includes(state.phase)&&!state.auto)pause('HAND_LOST');
    }});
    await hand.start();if(generation!==handGeneration){hand.stop();return;}state.hand=hand;
    hand.stream.getVideoTracks()[0].onended=()=>{hand.stop();status('frameLost',{},true);pause('frameLost');};
    state.busy=false;await calibrate();
  }catch(error){report(error);state.input='keyboard';state.offset=state.offsets.keyboard;selected('[data-input]','input','keyboard');state.view?.hand(null,false);}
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
  state.calibration?.nodes.forEach(node=>{try{node?.stop();}catch{}});state.hand?.finishCalibration();state.calibration=null;
  $('#calibration-sheet').hidden=true;$('#intro').hidden=state.phase!=='idle';releaseAll(false);refreshControls();
}
function calibrationFrame(now){
  const c=state.calibration;if(!c)return;
  const elapsed=now/1000-c.begin;
  $('#cal-count').textContent=Math.max(0,Math.ceil(10-elapsed));
  $('#cal-instruction').textContent=t(elapsed<2?(state.input==='hand'?'calOpen':'calReady'):(state.input==='hand'?'calPinch':'calTap'));
  $('#calibration-sheet').classList.toggle('pulse',elapsed>=2&&elapsed%1<.1);
  if(now/1000<c.end)return;
  const offset=latencyOffset(c.taps.filter(t=>t>=c.begin+1.6),c.cues);
  const camera=state.hand?.finishCalibration();cancelCalibration();
  if(camera){$('#pipeline').hidden=false;$('#pipeline').textContent=t('pipeline',{n:camera.pipeline,kind:t(camera.measured?'measured':'estimated')});}
  if(offset===null){status('calFailed',{},true);return;}
  setOffset(offset);status('calDone',{offset:`${offset>=0?'+':''}${offset}`});
}
function setOffset(value){state.offset=Math.max(-250,Math.min(350,Math.round(value)));state.offsets[state.input]=state.offset;store('guante:offsets',state.offsets);refreshControls();}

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
    const candidate=sharedChart?.id===id?sharedChart:read(`guante:chart:${id}`);
    if(candidate){
      try{state.saved=validateChart(candidate);state.grid=candidate.mode==='grid'?candidate:null;state.replay=true;state.chartMode=candidate.mode;selected('[data-chart-mode]','chartMode',state.chartMode);status('savedLoaded');}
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
    if(state.phase==='playing'&&state.scorer){releaseAll(false);state.scorer=new Score(state.chart,state.difficulty,data+.15);state.view.reset(state.transport.duration);updateScore();status('seekReset');}
    lastTime=data;
  }
}
function saveChart(){
  if(!state.saved)return;
  try{validateChart(state.saved);if(!store(`guante:chart:${state.saved.id}`,state.saved))status('storageUnavailable');}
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
    const chart=generateChart({...grid,duration:transport.duration,difficulty:state.difficulty,start:cutoff});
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
  n.duration=length>.22?length:0;recordHeld.delete(lane);state.view.record({lane,time:n.time,kind:'perfect'});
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

function frame(now){
  requestAnimationFrame(frame);calibrationFrame(now);
  const transport=state.transport,time=transport?.time||0;
  if(state.phase==='playing'&&transport?.playing){
    if(state.auto){
      for(const note of state.scorer.notes){if(note.status==='pending'&&note.time<=time)feedback(state.scorer.hit(note.lane,note.time));}
    }
    for(const e of state.scorer.update(time-(state.auto?0:state.offset/1000)))feedback(e);
    if(time>=transport.duration-.025)finish();
  }
  if(state.phase==='recording'&&transport?.playing&&time>=transport.duration-.025)finishRecording();
  if(now>feedbackUntil)$('#judgment').classList.remove('on');
  const idle=!['playing','paused','recording','record-paused','results'].includes(state.phase);
  if(state.view&&(now-renderAt>=15||!renderAt)){
    state.view.render({time:idle?0:time,notes:state.scorer?.notes||[],speed:DIFFICULTIES[state.difficulty].speed,idle,levels:transport?.playing?transport.levels?.():null});renderAt=now;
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
$('#record-start').addEventListener('click',toggleRecording);$('#share-chart').addEventListener('click',shareChart);$('#audio-file').addEventListener('change',loadLocal);
$('#ad-gate').addEventListener('click',()=>{
  if(state.transport?.kind!=='youtube')return;
  const active=!state.transport.manualGate;closeRecordedHolds();releaseAll(false);state.transport.adGate(active);
  $('#ad-gate').setAttribute('aria-pressed',String(active));$('#ad-gate').textContent=t(active?'adResume':'adPause');status(active?'adHeld':'seekReset');
});
$('#help-button').addEventListener('click',()=>{$('#field-guide').hidden=!$('#field-guide').hidden;if(!$('#field-guide').hidden)$('#field-guide').scrollIntoView({block:'start'});});$('#close-guide').addEventListener('click',()=>{$('#field-guide').hidden=true;$('#help-button').focus();});
$('#language').addEventListener('click',()=>{setLanguage(getLanguage()==='en'?'es':'en');refreshControls();status(...lastStatus);if(state.summary)renderResults(state.summary,state.auto);});
const codes=['KeyD','KeyF','KeyJ','KeyK'];
document.addEventListener('keydown',event=>{
  if(['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))return;
  const lane=codes.indexOf(event.code);
  if(lane>=0){event.preventDefault();if(!event.repeat)input(lane,true,performance.now(),'key');}
  if(event.code==='Escape'&&!event.repeat){if(state.calibration)cancelCalibration();else if(['paused','record-paused'].includes(state.phase))resume();else pause();}
  if(event.code==='Space'&&state.source==='youtube'&&event.target.tagName!=='BUTTON'){event.preventDefault();if(!event.repeat)tapTempo();}
});
document.addEventListener('keyup',event=>{const lane=codes.indexOf(event.code);if(lane>=0)input(lane,false,performance.now(),'key');});
pads.forEach((pad,lane)=>{
  pad.addEventListener('pointerdown',event=>{event.preventDefault();pad.setPointerCapture(event.pointerId);input(lane,true,performance.now(),`pointer${event.pointerId}`);});
  const release=event=>input(lane,false,performance.now(),`pointer${event.pointerId}`);
  pad.addEventListener('pointerup',release);pad.addEventListener('pointercancel',release);pad.addEventListener('lostpointercapture',release);
  pad.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();if(!event.repeat)input(lane,true,performance.now(),'accessible');}});
  pad.addEventListener('keyup',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();input(lane,false,performance.now(),'accessible');}});
});
window.addEventListener('blur',()=>releaseAll());
document.addEventListener('visibilitychange',()=>{if(document.hidden){pause();if(state.calibration)cancelCalibration();}});
window.addEventListener('pagehide',()=>{state.hand?.stop();state.transport?.pause();});

async function demo(){
  if(state.busy)return;
  if(state.calibration)cancelCalibration();
  if(['playing','paused','recording','record-paused'].includes(state.phase)){state.transport?.pause();state.phase='idle';}
  switchSource('builtin');await start(true);return state;
}
$('#demo').addEventListener('click',demo);
window.__game={state,demo,get summary(){return state.summary;}};
const offsets=read('guante:offsets');
if(offsets&&['keyboard','touch','hand'].every(k=>Number.isFinite(offsets[k])&&offsets[k]>=-250&&offsets[k]<=350)){state.offsets=offsets;state.offset=offsets.keyboard;}
setLanguage('en');refreshControls();requestAnimationFrame(frame);
if(location.hash.startsWith('#chart=')){
  try{sharedChart=decodeChart(location.hash);switchSource('youtube');$('#youtube-url').value=`https://www.youtube.com/watch?v=${sharedChart.id}`;status('sharedLoaded');}
  catch(error){status('Invalid chart link',{},true);}
}
