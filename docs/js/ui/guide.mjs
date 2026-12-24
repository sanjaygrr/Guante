import { activeChannels, channelInfo, FINGER_COLOR } from '../core/setup.mjs';
import { videoId } from '../core/codec.mjs';
import { ReachCheck } from '../core/check.mjs';
import * as people from '../core/people.mjs';
import { getLanguage } from '../i18n.mjs';
import { g } from './texts.mjs';
import { el, icon } from './dom.mjs';
import { handPicture } from './hand-picture.mjs';
import { CameraView } from './camera-view.mjs';
import { HOURS } from '../view/stage-layout.mjs';

const SPEEDS = ['calm', 'drift', 'pulse', 'surge'];
const TAPS = 12;
const agent = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
const insideApp = /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Line\/|; wv\)/.test(agent);
const firstExercise = () => ({ input: 'hand', channels: [false, false, false, false, true, true, false, false], difficulty: 'calm', source: 'builtin', song: '', video: '' });
const handsOf = channels => { const left = channels.slice(0, 4).some(Boolean), right = channels.slice(4).some(Boolean); return left && right ? 'both' : left ? 'left' : 'right'; };
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Play on. */ } };
const recall = key => { try { return localStorage.getItem(key); } catch { return null; } };

export class Guide {
  constructor(api) {
    this.api = api; this.root = document.querySelector('#guide'); this.open = true;
    this.data = people.load(); this.id = null; this.exercise = firstExercise(); this.screen = 'who'; this.trail = [];
    this.camera = new CameraView(); this.timers = new Set();
    addEventListener('visibilitychange', () => { if (!document.hidden) { this.camera.wake(); if (this.playing) this.stayAwake(); } });
  }

  // ---- Frame shared by every screen ----
  get person() { return this.data.people.find(p => p.id === this.id) || null; }
  after(ms, run) { const id = setTimeout(() => { this.timers.delete(id); run(); }, ms); this.timers.add(id); }
  every(ms, run) { const id = setInterval(run, ms); this.timers.add(id); }
  quiet() { for (const id of this.timers) { clearTimeout(id); clearInterval(id); } this.timers.clear(); }
  button(text, run, kind = 'option', more = {}) {
    // Phones only allow sound after a touch, so every button also wakes the audio.
    return el('button', { type: 'button', className: `g-${kind}`, onclick: () => { this.api.unlockAudio(); run(); }, ...more }, ...[text].flat());
  }
  paint(mode, ...content) {
    this.quiet(); this.root.hidden = false; this.root.dataset.mode = mode; this.root.replaceChildren(...content.flat().filter(Boolean));
    document.body.classList.toggle('guide-video', mode === 'video');
    if (mode !== 'camera' && !this.playing) this.camera.show('off');
    const title = this.root.querySelector('h1'); if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
    this.root.scrollTop = 0;
  }
  page(back, body, { mode = 'page', foot = [], top = null } = {}) {
    this.goBack = back;
    this.paint(mode,
      el('div', { className: 'g-top' }, back ? this.button([icon('back'), g('back')], back, 'back') : el('span', { className: 'g-brand' }, 'guante'), top),
      el('div', { className: 'g-body' }, body), foot.length ? el('div', { className: 'g-foot' }, foot) : null);
  }
  go(screen, ...rest) { this.screen = screen; this[screen](...rest); }
  escape() {
    if (this.sheet) { this.sheet === 'pause' ? this.unpause() : null; return; }
    if (this.playing) { this.api.pause(); return; }
    if (!this.root.hidden) this.goBack?.();
  }
  store(next) { this.data = next; this.savedOk = people.save(next); return this.savedOk; }

  // ---- Advanced panel ----
  showAdvanced() {
    this.leaveCamera(); this.open = false; this.quiet(); this.root.hidden = true; document.body.classList.remove('guided', 'guide-video', 'guided-playing');
    this.api.leave(); this.api.warm();
    document.body.append(this.exit = this.button(g('backToGame'), () => { this.exit.remove(); this.api.abort(); this.open = true; document.body.classList.add('guided'); scrollTo(0, 0); this.go('who'); }, 'exit'));
  }

  // ---- Who is playing ----
  who() {
    this.id = null; this.trustSide = false; this.leaveCamera();
    const list = this.data.people;
    if (!list.length) { this.newPerson(true); return; }
    this.page(null, [
      el('h1', {}, g('who')),
      el('div', { className: 'g-list' }, list.map(p => { const s = people.stats(p); return this.button([el('b', {}, p.name), el('span', {}, `${g('level', { n: s.level })} · ${this.when(p.sessions.at(-1)?.date)}`)], () => { this.id = p.id; this.exercise = p.last ? { ...p.last, channels: p.last.channels.slice() } : firstExercise(); this.go('home'); }, 'person'); })),
      this.button(g('addPerson'), () => this.newPerson(false)),
      this.button(g('guest'), () => this.asGuest(), 'link'),
    ], { top: this.corner(), foot: [el('p', { className: 'g-note' }, g('onlyHere'))] });
  }
  corner() {
    return el('div', { className: 'g-corner' }, this.button(g('language'), () => { this.api.changeLanguage(getLanguage() === 'es' ? 'en' : 'es'); this.go('who'); }, 'small', { lang: getLanguage() === 'es' ? 'en' : 'es' }), this.button(g('advanced'), () => this.showAdvanced(), 'small'));
  }
  newPerson(first) {
    const input = el('input', { type: 'text', className: 'g-input', maxLength: 40, autocomplete: 'off', placeholder: g('name'), 'aria-label': g('name') });
    const form = el('form', { className: 'g-form', onsubmit: event => {
      event.preventDefault(); this.api.unlockAudio();
      if (!input.value.trim()) { input.focus(); return; }
      this.store(people.add(this.data, input.value)); navigator.storage?.persist?.().catch(() => {});
      this.id = this.data.people.at(-1).id; this.exercise = firstExercise(); this.go('home');
    } }, input, el('button', { type: 'submit', className: 'g-primary' }, g('save')));
    this.page(first ? null : () => this.go('who'), [el('h1', {}, g(first ? 'whoFirst' : 'who')), form, this.button(g('guest'), () => this.asGuest(), 'link')], { top: first ? this.corner() : null, foot: [el('p', { className: 'g-note' }, g('onlyHere'))] });
  }
  asGuest() { this.id = null; this.exercise = firstExercise(); this.go('steps', 0); }
  when(date) {
    if (!date) return g('never');
    const day = value => new Date(new Date(value).toDateString()).getTime(), days = Math.round((day(Date.now()) - day(date)) / 864e5);
    return days <= 0 ? g('today') : days === 1 ? g('yesterday') : g('daysAgo', { n: days });
  }
  describe(exercise = this.exercise) {
    const hand = handsOf(exercise.channels), names = [...new Set(activeChannels(exercise.channels).map(id => channelInfo(id).finger))];
    const fingers = ['index', 'middle', 'ring', 'pinky'].filter(f => names.includes(f)).map(f => g(f));
    const list = fingers.length > 1 ? `${fingers.slice(0, -1).join(', ')} ${g('and')} ${fingers.at(-1)}` : fingers[0];
    return [g(`${hand}Hand${hand === 'both' ? 's' : ''}`), list, g(exercise.difficulty), g({ hand: 'camera', touch: 'touch', keyboard: 'keyboard' }[exercise.input]), exercise.source === 'builtin' ? g('builtin') : exercise.song || g(exercise.source)].join(' · ');
  }
  home() {
    const p = this.person; if (!p) { this.go('who'); return; }
    this.leaveCamera(); this.api.warm();
    const s = people.stats(p);
    this.page(() => this.go('who'), [
      el('h1', {}, p.name),
      el('p', { className: 'g-level' }, icon('star', true), el('b', {}, String(s.stars)), ` ${g('level', { n: s.level })}`, el('small', {}, g(s.toNext === 1 ? 'toNext1' : 'toNext', { n: s.toNext, level: s.level + 1 }))),
      this.button(g('play'), () => p.last ? this.play() : this.go('steps', 0), 'primary', { className: 'g-primary g-huge' }),
      el('p', {}, p.last ? this.describe(p.last) : g('first')),
      p.last && this.button(g('change'), () => this.go('steps', 0)),
      p.sessions.length > 0 && this.button(g('progress'), () => this.go('progress')),
    ]);
  }

  // ---- The four steps ----
  steps(n) {
    this.api.warm();
    const back = () => n ? this.go('steps', n - 1) : this.go(this.person ? 'home' : 'who');
    const next = () => n < 3 ? this.go('steps', n + 1) : this.musicNext();
    const body = [el('p', { className: 'g-step' }, g('step', { n: n + 1 })), ...this[['stepHand', 'stepFingers', 'stepSpeed', 'stepMusic'][n]](n)];
    this.page(back, body, { foot: [this.nextButton = this.button(g('next'), next, 'primary')] });
    if (n === 0 && this.exercise.input === 'hand') this.api.warmCamera();
  }
  pick(options, current, choose, kind = 'choice') {
    return el('div', { className: `g-${kind}s` }, options.map(([id, label, info]) => this.button([el('b', {}, label), info && el('span', {}, info)], () => choose(id), kind, { 'aria-pressed': String(id === current) })));
  }
  stepHand() {
    const ex = this.exercise, setHand = hand => {
      const f = [0, 1, 2, 3].map(i => ex.channels[4 + i] || ex.channels[3 - i]);
      this.trustSide = false; ex.channels = [...(hand === 'right' ? [0, 0, 0, 0] : [f[3], f[2], f[1], f[0]]), ...(hand === 'left' ? [0, 0, 0, 0] : f)].map(Boolean); this.go('steps', 0);
    };
    const ways = [['hand', g('camera')], ['touch', g('touch')]]; if (matchMedia('(pointer:fine)').matches) ways.push(['keyboard', g('keyboard')]);
    return [el('h1', {}, g('whichHand')), this.pick([['left', g('left')], ['right', g('right')], ['both', g('both')]], handsOf(ex.channels), setHand),
      el('h2', {}, g('how')), this.pick(ways, ex.input, id => { ex.input = id; this.go('steps', 0); }, 'row')];
  }
  stepFingers() {
    const ex = this.exercise, hand = handsOf(ex.channels), sides = hand === 'both' ? ['left', 'right'] : [hand];
    const toggle = id => {
      const own = id < 4 ? ex.channels.slice(0, 4) : ex.channels.slice(4);
      if (ex.channels[id] && own.filter(Boolean).length === 1) { help.textContent = g('oneFinger'); help.classList.add('g-alert'); return; }
      ex.channels[id] = !ex.channels[id]; this.go('steps', 1);
    };
    const help = el('p', { role: 'status' }, g('fingersHelp'));
    return [el('h1', {}, g('fingers')), help, el('div', { className: `g-hands n${sides.length}` }, sides.map(side => el('div', {}, sides.length > 1 && el('h2', {}, g(`${side}Hand`)), handPicture(side, ex.channels, toggle))))];
  }
  stepSpeed() { return [el('h1', {}, g('speed')), this.pick(SPEEDS.map(id => [id, g(id), g(`${id}Info`)]), this.exercise.difficulty, id => { this.exercise.difficulty = id; this.go('steps', 2); }, 'row')]; }
  stepMusic() {
    const ex = this.exercise;
    const body = [el('h1', {}, g('music')), this.pick(['builtin', 'youtube', 'local'].map(id => [id, g(id), g(`${id}Info`)]), ex.source, id => { if (ex.source !== id) { ex.source = id; ex.song = ''; ex.video = ''; } this.go('steps', 3); }, 'row')];
    this.message = el('p', { className: 'g-alert', role: 'status' });
    if (ex.source === 'youtube') body.push(this.link = el('input', { type: 'text', inputMode: 'url', className: 'g-input', autocomplete: 'off', placeholder: g('paste'), 'aria-label': g('paste'), value: ex.video ? `https://youtu.be/${ex.video}` : '' }));
    if (ex.source === 'local') {
      const file = el('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.wav,.ogg', className: 'g-file', onchange: () => this.takeFile(file.files[0]) });
      body.push(el('label', { className: 'g-option' }, ex.song && this.api.hasFile() ? ex.song : g('chooseFile'), file));
    }
    body.push(this.message, el('p', { className: 'g-note' }, g('silent')));
    return body;
  }
  async takeFile(file) {
    if (!file) return;
    this.api.unlockAudio(); this.message.textContent = g('loading'); this.nextButton.disabled = true;
    const error = await this.api.loadFile(file);
    if (this.screen !== 'steps') return;
    if (error) { this.message.textContent = error; this.nextButton.disabled = false; return; }
    this.exercise.song = file.name.replace(/\.\w+$/, '').slice(0, 80); this.go('steps', 3);
  }
  async musicNext() {
    const ex = this.exercise;
    if (ex.source === 'local' && !this.api.hasFile()) { this.message.textContent = g('chooseFile'); return; }
    if (ex.source === 'youtube') {
      const id = videoId(this.link.value.trim()); if (!id) { this.message.textContent = g('badLink'); this.link.focus(); return; }
      this.message.textContent = g('loading'); this.nextButton.disabled = true;
      const video = await this.api.loadVideo(id);
      if (this.screen !== 'steps') return;
      if (video.error) { this.message.textContent = video.error; this.nextButton.disabled = false; return; }
      ex.video = id; ex.song = video.title.slice(0, 80);
    }
    this.play();
  }

  // ---- From "play" to the first note ----
  play() {
    if (this.exercise.source === 'local' && !this.api.hasFile()) { this.go('steps', 3); return; }
    if (this.person) this.store(people.setLast(this.data, this.id, this.exercise));
    if (this.exercise.input !== 'hand') { this.leaveCamera(); this.music(); }
    else if (insideApp) this.trouble('inApp');
    else if (this.live) this.checkHands();
    else if (recall('guante:camera') === 'yes') this.turnOn();
    else this.go('askCamera');
  }
  askCamera() {
    this.api.warmCamera();
    this.page(() => this.go('steps', 3), [el('h1', {}, g('cameraAsk')), el('p', {}, g('cameraAskInfo')), el('p', { className: 'g-note' }, g('cameraPrivate'))], { foot: [this.button(g('cameraOn'), () => this.turnOn(), 'primary')] });
  }
  async turnOn() {
    // First thing after the touch: some phones refuse the camera later.
    const asked = navigator.mediaDevices?.getUserMedia ? navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } } }) : Promise.reject(Object.assign(new Error(), { name: 'NotFoundError' }));
    let stream; this.screen = 'camera'; this.stage(g('cameraAsk'), g('cameraAskInfo')); const turn = this.turn = {};
    try { stream = await asked; } catch (error) {
      if (this.turn !== turn) return;
      remember('guante:camera', 'no'); this.trouble(['NotAllowedError', 'SecurityError'].includes(error.name) ? 'denied' : ['NotFoundError', 'OverconstrainedError'].includes(error.name) ? 'missing' : 'busy'); return;
    }
    if (this.turn !== turn) { stream.getTracks().forEach(track => track.stop()); return; }
    remember('guante:camera', 'yes'); this.stream = stream; this.camera.attach(stream); this.camera.show('full'); this.say(g('almost'));
    try {
      await this.api.configure(this.exercise);
      await this.api.openCamera({ stream, video: this.camera.video, onAnalysis: data => this.see(data), onProgress: share => { if (this.turn === turn && !this.live) this.say(share < 1 ? g('preparing', { n: Math.round(share * 100) }) : g('almost'), '', share); } });
    } catch { stream.getTracks().forEach(track => track.stop()); if (this.turn === turn) this.trouble('loadFailed'); return; }
    if (this.turn !== turn) { this.api.closeCamera(); stream.getTracks().forEach(track => track.stop()); return; }
    this.live = true; this.checkHands();
  }
  leaveCamera() { this.turn = null; this.check = null; if (this.stream) { this.api.closeCamera(); this.stream.getTracks().forEach(track => track.stop()); this.stream = null; } this.live = false; this.camera.stop(); }
  stage(text, info = '', back = () => { this.leaveCamera(); this.go('steps', 3); }) {
    this.goBack = back;
    this.line = el('p', { className: 'g-say', 'aria-live': 'polite' }); this.info = el('p', { className: 'g-info' }); this.bar = el('i'); this.extra = el('div', { className: 'g-extra' });
    this.paint('camera', el('div', { className: 'g-top' }, this.button([icon('back'), g('back')], back, 'back')), el('div', { className: 'g-band' }, el('div', { className: 'g-bar' }, this.bar), this.line, this.info, this.extra));
    this.camera.show(this.stream ? 'full' : 'off'); this.camera.above(this.root.querySelector('.g-band')); this.say(text, info);
  }
  say(text, info = '', share = 0, color = '#eeeae0') {
    if (this.line.textContent !== text) this.line.textContent = text;
    if (this.info.textContent !== info) this.info.textContent = info;
    this.bar.style.width = `${share * 100}%`; this.bar.style.background = color;
  }
  async checkHands(fresh = false) {
    this.screen = 'camera'; this.stage(g('almost')); await this.api.configure(this.exercise);
    if (this.screen !== 'camera' || !this.live) return;
    const channels = this.exercise.channels, stored = !fresh && (this.person?.fits || this.guestFits) || null;
    const plan = ['left', 'right'].map(side => {
      const fingers = [0, 1, 2, 3].filter(f => channels[side === 'left' ? 3 - f : 4 + f]);
      return { side, fingers, known: Boolean(stored && fingers.every(f => stored[side]?.[f])) };
    }).filter(p => p.fingers.length);
    this.known = plan.every(p => p.known); this.stored = stored; this.check = new ReachCheck(plan); this.asked = ''; this.waitingSince = performance.now();
    if (this.known) this.extra.append(this.button(g('measureAgain'), () => this.checkHands(true), 'link'));
  }
  // Every camera frame passes here.
  see({ hands, ratios, stamp, pipeline }) {
    const check = this.check;
    const finger = check?.finger === null || !check ? null : ['index', 'middle', 'ring', 'pinky'][check.finger];
    this.camera.draw(hands, finger && { finger, side: check.hand.side });
    if (this.sheet === 'lost') {
      if (!hands.length) this.backSince = null; else if (stamp - (this.backSince ??= stamp) > 1000) { this.backSince = null; this.unpause(); }
      return;
    }
    if (!check || this.screen !== 'camera') return;
    // With one hand chosen, the other one would put every finger in the opposite lane.
    if (check.step === 'show' && check.plan.length === 1 && !this.trustSide && hands.length && hands[0].real !== check.hand.side) {
      if (stamp - (this.otherSince ??= stamp) > 700) this.askSide(hands[0].real);
      return;
    }
    this.otherSince = null;
    const turned = hands.some(hand => !hand.palm) && g('turnHand');
    const count = check.count, step = check.step, index = check.index;
    check.feed(ratios[check.hand.side], stamp / 1000);
    if (check.step === 'done') { this.check = null; this.checked(check, pipeline); return; }
    const two = check.plan.length > 1, side = check.hand.side;
    if (step === 'touch' && (check.count > count || check.index !== index || check.step !== step)) this.cheer = stamp;
    if (check.step === 'show') {
      if (hands.length) this.waitingSince = stamp; else if (stamp - this.waitingSince > 9000) this.api.state.hand?.useCPU();
      this.say(two ? g(`showSide.${side}`) : g('show'), stamp - this.waitingSince > 7000 ? g('noHandHelp') : turned || g('showInfo'), check.progress);
    } else if (check.step === 'open') this.say(g('open'), turned || g('openInfo'), check.progress);
    else {
      const now = ['index', 'middle', 'ring', 'pinky'][check.finger], asked = `${side}${now}${check.stuck}`;
      this.say(stamp - (this.cheer || 0) < 700 ? g('nice') : g('pinch', { finger: g(now) }), check.stuck ? g('stuck') : `${two ? `${g(`${side}Hand`)}. ` : ''}${g('pinchInfo', { n: check.count })}`, Math.max(.04, check.progress), FINGER_COLOR[now]);
      if (asked !== this.asked) { this.asked = asked; this.extra.replaceChildren(); if (check.stuck) this.offerHelp(check); }
    }
    if (check.step !== 'touch' && this.asked) { this.asked = ''; this.extra.replaceChildren(); }
  }
  askSide(real) {
    this.check = null; this.otherSince = null;
    this.say(g(`seen.${real}`), g('seenInfo'));
    this.extra.replaceChildren(
      this.button(g(`seenYes.${real}`), () => { this.exercise.channels = this.exercise.channels.slice().reverse(); this.checkHands(); }, 'primary'),
      this.button(g(`seenNo.${real}`), () => { this.trustSide = true; this.checkHands(); }));
  }
  offerHelp(check) {
    const remove = () => {
      const id = check.hand.side === 'left' ? 3 - check.finger : 4 + check.finger, left = this.exercise.channels.slice(); left[id] = false;
      if (!left.some(Boolean)) { this.check = null; this.page(() => this.go('steps', 1), [el('h1', {}, g('noFingers')), this.button(g('touchInstead'), () => this.playByTouch(), 'primary'), this.button(g('measureAgain'), () => this.checkHands(true))]); return; }
      this.exercise.channels = left; check.skipFinger();
    };
    this.extra.append(this.button(g('useReach'), () => { if (!check.useReach()) check.wait(); }), this.button(g('removeFinger'), remove));
  }
  async checked(check, pipeline) {
    this.api.cameraDelay(pipeline); this.extra.replaceChildren(); this.say(g('ready'), '', 1, '#35C48D');
    const fits = { left: check.fits.left || this.stored?.left || [], right: check.fits.right || this.stored?.right || [] };
    // Fingers measured another day stay known.
    for (const side of ['left', 'right']) fits[side] = [0, 1, 2, 3].map(f => fits[side][f] || this.stored?.[side]?.[f] || null);
    if (this.person) { let next = people.setFits(this.data, this.id, fits); next = people.setLast(next, this.id, this.exercise); this.store(next); } else this.guestFits = fits;
    await this.api.configure(this.exercise); this.api.state.hand?.setFits(fits);
    this.after(700, () => this.music());
  }
  trouble(kind) {
    this.leaveCamera(); this.screen = 'trouble';
    const info = kind === 'denied' ? g(isIOS ? 'deniedIOS' : /Android/.test(agent) ? 'deniedAndroid' : 'deniedOther') : g(`${kind}Info`);
    const copy = this.button(g('copyLink'), async () => { try { await navigator.clipboard.writeText(location.href.split('#')[0]); copy.textContent = g('copied'); } catch { copy.textContent = location.href.split('#')[0]; } }, 'primary');
    this.page(() => this.go('steps', 3), [el('h1', {}, g(kind)), el('p', {}, info), kind === 'inApp' ? copy : kind === 'missing' ? null : this.button(g('retry'), () => this.turnOn(), 'primary'), this.button(g('touchInstead'), () => this.playByTouch(), kind === 'missing' ? 'primary' : 'option')]);
  }
  playByTouch() { this.exercise.input = 'touch'; this.play(); }

  // ---- Music that needs something first ----
  async music() {
    const ex = this.exercise; this.screen = 'song';
    if (ex.source !== 'youtube') { this.begin(); return; }
    this.page(() => this.go('steps', 3), [el('h1', {}, g('loading'))]);
    const video = await this.api.loadVideo(ex.video);
    if (this.screen !== 'song') return;
    if (video.error) { this.failed(video.error); return; }
    await this.api.useInput(ex.input); await this.api.configure(ex);
    if (this.screen !== 'song') return;
    if (video.ready) this.page(() => this.go('steps', 3), [el('h1', {}, g('songReady')), el('p', {}, ex.song)], { mode: 'video', foot: [this.button(g('start'), () => this.begin(), 'primary'), this.button(g('again'), () => { this.api.forgetBeat(); this.api.canListen ? this.listen() : this.tapping(); }, 'link')] });
    else if (this.api.canListen) this.listen();
    else this.tapping();
  }
  listen() {
    this.page(() => this.go('steps', 3), [el('h1', {}, g('listenTitle')), el('p', {}, g('listenInfo'))], { mode: 'video', foot: [this.button(g('start'), () => this.begin(() => this.api.listen()), 'primary'), this.button(g('byHand'), () => this.tapping(), 'link')] });
  }
  tapping() {
    this.api.forgetBeat();
    const title = el('h1', {}, g('tapPlay')), info = el('p', {}, g('tapPlayInfo')), count = el('span', {}, g('tapCount', { n: 0, total: TAPS }));
    const pad = el('button', { type: 'button', className: 'g-tap', disabled: true }, el('b', {}, g('tapBeat')), count);
    pad.addEventListener('pointerdown', event => {
      event.preventDefault(); this.api.unlockAudio();
      const { taps, ready } = this.api.tap(); count.textContent = g('tapCount', { n: Math.min(taps, TAPS), total: TAPS });
      if (ready && taps >= TAPS) { this.api.replay(); this.page(() => this.go('steps', 3), [el('h1', {}, g('songReady')), el('p', {}, this.exercise.song)], { mode: 'video', foot: [this.button(g('start'), () => this.begin(), 'primary'), this.button(g('again'), () => this.tapping(), 'link')] }); }
    });
    this.page(() => { this.api.replay(); this.go('steps', 3); }, [title, info, pad], { mode: 'video' });
    this.every(250, () => { const on = Boolean(this.api.state.transport?.playing); pad.disabled = !on; title.textContent = on ? g('tapNow') : g('tapPlay'); });
  }
  failed(message) { this.stopPlaying(); this.screen = 'trouble'; this.page(() => this.go('steps', 3), [el('h1', {}, g('problem')), el('p', {}, message), this.button(g('retry'), () => this.play(), 'primary'), this.exercise.source === 'youtube' && this.button(g('byHand'), () => { this.screen = 'song'; this.tapping(); })]); }

  // ---- The game ----
  async begin(start = null) {
    this.screen = 'game'; this.playing = true; this.sheet = null; this.streak = 0; this.hits = 0;
    if (start) {
      // The browser wants its question to come straight from the touch: no countdown here.
      const error = await start();
      if (error) { this.failed(error); return; }
      this.enterGame(); return;
    }
    try { await this.api.useInput(this.exercise.input); await this.api.configure(this.exercise); } catch { this.failed(g('loadFailedInfo')); return; }
    this.enterGame();
    this.countdown(async () => { const error = await this.api.start(); if (error) this.failed(error); });
  }
  enterGame() {
    document.body.classList.add('guided-playing'); document.body.classList.remove('guide-video'); document.body.dataset.play = this.exercise.input;
    this.hud?.remove();
    this.hint = el('p', { className: 'g-hint', role: 'status' }); this.tally = el('b', {}, '0'); this.row = el('b', {}, '0');
    this.parts = HOURS.map(hour => el('i', { style: { '--part': hour.bar } }));
    const song = { builtin: g('builtin'), youtube: this.exercise.song || g('youtube'), local: this.exercise.song || g('local') }[this.exercise.source];
    this.meter = el('div', { className: 'g-meter' }, el('p', { className: 'g-song' }, song), el('div', { className: 'g-parts', 'aria-hidden': 'true' }, this.parts));
    this.hud = el('div', { className: 'g-hud' }, this.button([icon('pause'), g('pause')], () => this.api.pause(), 'pause'), this.meter,
      el('div', { className: 'g-tally' }, el('span', {}, g('notes')), this.tally), el('div', { className: 'g-tally g-streak' }, el('span', {}, g('row')), this.row), this.hint);
    document.body.append(this.hud); this.quiet(); this.root.hidden = true; if (this.live) this.camera.show('small');
    this.stayAwake();
    let still = 0; this.frame();
    this.every(300, () => {
      this.frame();
      const { transport, listen, phase } = this.api.state; still = phase === 'playing' && transport?.kind === 'youtube' && !transport.playing ? still + 1 : 0;
      this.hint.textContent = still > 8 ? g('pressPlay') : listen && !listen.beat ? g('listening') : '';
    });
  }
  // Tells the stage where the numbers end, and fills the bar of the song.
  frame() {
    const box = document.querySelector('#stage').getBoundingClientRect(), small = this.camera.mode === 'small' ? this.camera.root.getBoundingClientRect().bottom : 0;
    const wide = box.width >= box.height * 1.15; this.hud.dataset.wide = String(wide);
    const end = Math.max((wide ? this.tally : this.meter).getBoundingClientRect().bottom, small); this.hud.style.setProperty('--road', `${end + 6}px`);
    document.body.style.setProperty('--judge', wide ? '5%' : `${end - box.top + 12}px`);
    this.api.frameStage(end - box.top + 6, wide && document.body.classList.contains('youtube'));
    const at = this.api.progress() * this.parts.length;
    this.parts.forEach((part, i) => part.style.setProperty('--full', `${Math.max(0, Math.min(1, at - i)) * 100}%`));
  }
  async stayAwake() { try { this.lock = await navigator.wakeLock?.request('screen'); } catch { /* Not every browser can. */ } }
  over(...content) { this.root.hidden = false; this.root.dataset.mode = 'over'; this.root.replaceChildren(...content); }
  countdown(done) {
    const number = el('strong', { className: 'g-count' }), token = this.counting = {}; let n = 3;
    this.over(el('p', { className: 'g-say' }, g('get')), number);
    const tick = () => { if (this.counting !== token) return; if (!n) { this.root.hidden = true; this.counting = null; done(); return; } number.textContent = String(n--); setTimeout(tick, 800); };
    tick();
  }
  onNote(event, score) {
    const judgment = document.querySelector('#judgment'); judgment.textContent = g(event.kind); judgment.style.color = event.kind === 'miss' ? '#eeeae0' : FINGER_COLOR[channelInfo(activeChannels(this.exercise.channels)[event.lane]).finger];
    if (event.kind !== 'miss') this.tally.textContent = String(++this.hits);
    this.row.textContent = String(score.combo);
  }
  onPause(reason, message) {
    if (!this.playing || this.sheet) return;
    this.counting = null;
    const finish = this.button(g('finish'), () => { this.sheet = null; this.api.finish(); });
    if (reason === 'HAND_LOST') {
      this.sheet = 'lost'; this.backSince = null; this.camera.show('full');
      this.root.hidden = false; this.root.dataset.mode = 'camera';
      this.root.replaceChildren(el('div', { className: 'g-band' }, el('p', { className: 'g-say', role: 'alert' }, g('noHand')), el('p', { className: 'g-info' }, g('noHandInfo')), finish)); this.camera.above(this.root.querySelector('.g-band')); return;
    }
    this.sheet = 'pause';
    const sound = this.button(g(this.api.state.sound ? 'soundOn' : 'soundOff'), () => { this.api.state.sound = !this.api.state.sound; sound.textContent = g(this.api.state.sound ? 'soundOn' : 'soundOff'); }, 'link');
    this.over(el('div', { className: 'g-sheet' }, el('h1', {}, g('paused')), reason && reason !== 'takeBreath' && el('p', {}, message), this.button(g('resume'), () => this.unpause(), 'primary'), this.button(g('restart'), () => { this.sheet = null; this.api.abort(); this.stopPlaying(); this.music(); }), finish, sound));
  }
  unpause() { this.sheet = null; if (this.live) this.camera.show('small'); this.countdown(async () => { await this.api.resume(); if (this.api.state.phase === 'paused') this.onPause('HAND_LOST'); }); }
  onCameraEnded() { if (this.playing) this.api.abort(); this.stopPlaying(); this.leaveCamera(); this.page(() => this.go(this.person ? 'home' : 'who'), [el('h1', {}, g('cameraEnded')), this.button(g('cameraOn'), () => this.turnOn(), 'primary'), this.button(g('touchInstead'), () => this.playByTouch())]); }
  onStopped(message) { this.failed(message); }
  stopPlaying() { this.playing = false; this.sheet = null; this.counting = null; this.hud?.remove(); this.hud = null; document.body.classList.remove('guided-playing'); this.lock?.release?.().catch(() => {}); this.lock = null; this.camera.show('off'); }

  // ---- Results ----
  onFinish(summary, seconds, channels) {
    if (!this.playing) return;
    this.stopPlaying(); this.screen = 'results';
    const ids = activeChannels(channels), hit = summary.fingers.reduce((n, f) => n + f.hits, 0), total = summary.total, stars = people.starsFor(hit, total);
    const before = people.stats(this.person), previous = people.previousLike(this.person, this.exercise);
    const keep = this.person && total >= 5;
    const ok = keep && this.store(people.addSession(this.data, this.id, { date: new Date().toISOString(), seconds, exercise: this.exercise, hit, total, fingers: summary.fingers.map(f => ({ channel: ids[f.lane], hits: f.hits, total: f.total, error: f.error })) }));
    const now = people.stats(this.person), at = SPEEDS.indexOf(this.exercise.difficulty), rate = total ? hit / total : 0;
    const shift = by => { this.exercise.difficulty = SPEEDS[at + by]; this.play(); }, both = handsOf(channels) === 'both';
    const suggest = by => SPEEDS[at + by] && (by > 0 ? rate >= .85 : total > 0 && rate < .55) ? 'option g-suggested' : 'option';
    this.page(() => this.go(this.person ? 'home' : 'who'), [
      el('div', { className: 'g-stars', role: 'img', 'aria-label': g('stars', { n: stars }) }, [1, 2, 3].map(n => { const star = icon('star', true); if (n > stars) star.classList.add('off'); return star; })),
      el('h1', {}, g(`great.${stars}`, { name: this.person ? `, ${this.person.name}` : '' })),
      el('p', { className: 'g-big' }, g('ofNotes', { hit, total })),
      previous && el('p', {}, g('compared', { hit: previous.hit, total: previous.total })),
      keep && now.level > before.level && el('p', { className: 'g-levelup' }, g('levelUp', { n: now.level })),
      el('div', { className: 'g-fingers' }, summary.fingers.filter(f => f.total).map(f => { const info = channelInfo(ids[f.lane]); return el('div', { style: { '--finger': FINGER_COLOR[info.finger], '--share': `${f.accuracy}%` } }, el('span', {}, `${g(info.finger)}${both ? ` (${g(info.hand).toLowerCase()})` : ''}`), el('i'), el('b', {}, `${f.hits}/${f.total}`)); })),
      this.person && el('p', { className: keep && !ok ? 'g-alert' : 'g-note' }, keep ? g(ok ? 'saved' : 'notSaved') : g('tooShort')),
    ], { foot: [this.button(g('playAgain'), () => this.play(), 'primary'), el('div', { className: 'g-pair' }, this.button(g('easier'), () => shift(-1), suggest(-1), { disabled: at === 0 }), this.button(g('harder'), () => shift(1), suggest(1), { disabled: at === 3 })), this.button(g('finish'), () => this.go(this.person ? 'home' : 'who'), 'link')] });
  }

  // ---- Progress ----
  progress() {
    const p = this.person, s = people.stats(p), last = p.sessions.slice(-12), rate = x => x.total ? Math.round(x.hit / x.total * 100) : 0;
    const day = date => new Date(date).toLocaleDateString(getLanguage() === 'es' ? 'es-CL' : 'en', { day: '2-digit', month: '2-digit', year: '2-digit' });
    this.page(() => this.go('home'), [
      el('h1', {}, g('progressOf', { name: p.name })),
      el('div', { className: 'g-totals' }, [[s.sessions, 'timesPlayed'], [Math.ceil(s.seconds / 60), 'minutes'], [s.stars, 'starsWord']].map(([n, label]) => el('p', {}, el('b', {}, String(n)), g(label)))),
      last.length ? el('h2', {}, g('lastGames')) : el('p', {}, g('noGames')),
      last.length > 0 && el('div', { className: 'g-chart' }, last.map(x => el('div', { style: { '--share': `${Math.max(2, rate(x))}%` } }, el('b', {}, `${rate(x)}%`), el('i'), el('span', {}, day(x.date).slice(0, 5))))),
      el('ul', { className: 'g-games' }, p.sessions.slice(-30).reverse().map(x => el('li', {}, el('b', {}, day(x.date)), el('span', {}, x.exercise ? this.describe(x.exercise) : ''), el('strong', {}, `${x.hit}/${x.total}`)))),
      this.button(g('download'), () => this.download(p)), el('p', { className: 'g-note' }, g('keepCopy')),
      this.button(g('deletePerson'), () => this.confirmDelete(p), 'link'),
    ]);
  }
  download(p) {
    const two = n => String(n).padStart(2, '0');
    const rows = [[g('date'), g('time'), g('exercise'), g('minutesCol'), g('hitCol'), g('totalCol'), g('precision'), ...['left', 'right'].flatMap(side => ['index', 'middle', 'ring', 'pinky'].map(f => `${g(f)} (${g(side).toLowerCase()})`))]];
    for (const x of p.sessions) {
      const d = new Date(x.date), per = [3, 2, 1, 0, 4, 5, 6, 7].map(id => { const f = x.fingers.find(f => f.channel === id); return f?.total ? Math.round(f.hits / f.total * 100) : ''; });
      rows.push([`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, `${two(d.getHours())}:${two(d.getMinutes())}`, x.exercise ? this.describe(x.exercise) : '', (x.seconds / 60).toFixed(1).replace('.', getLanguage() === 'es' ? ',' : '.'), x.hit, x.total, x.total ? Math.round(x.hit / x.total * 100) : '', ...per]);
    }
    const url = URL.createObjectURL(new Blob([people.csv(rows)], { type: 'text/csv;charset=utf-8' }));
    const link = el('a', { href: url, download: `Guante ${p.name.replace(/[^\p{L}\p{N} _-]/gu, '')}.csv` }); document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  confirmDelete(p) {
    this.page(() => this.go('progress'), [el('h1', {}, g('confirmDelete', { name: p.name })), el('p', {}, g('confirmInfo')), this.button(g('cancel'), () => this.go('progress'), 'primary'), this.button(g('yesDelete'), () => { this.store(people.remove(this.data, p.id)); this.go('who'); })]);
  }
}
