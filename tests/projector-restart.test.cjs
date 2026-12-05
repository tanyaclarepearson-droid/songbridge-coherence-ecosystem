const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../projector.js'), 'utf8');
const brighter = require('../timings/brighter-than-before-lyric-cues.json');

// Small DOM/media fixture: dispatch the production projector's event handlers.
// Media time and layout are controlled here; real audio/browser rendering is a
// separate acceptance check. No implementation functions are extracted or replaced.
class Element {
  constructor() {
    this.children = []; this.listeners = {}; this.dataset = {};
    this.classes = new Set(); this.scrollTop = 0; this.offsetTop = 0;
    this.clientHeight = 400; this.currentTime = 0; this.paused = true;
    this.checked = true;
    this.classList = {
      remove: name => this.classes.delete(name),
      toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name)
    };
  }
  setAttribute() {}
  append(child) { child.offsetTop = this.children.length * 100; this.children.push(child); }
  replaceChildren() { this.children = []; }
  querySelectorAll() { return this.children; }
  scrollTo({top}) { this.scrollTop = top; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  emit(type, event = {}) { for (const fn of this.listeners[type] || []) fn(event); }
  pause() { this.paused = true; }
  showModal() { this.open = true; }
}

async function fixture(timed = true) {
  const stage = new Element(), nodes = new Map();
  stage.querySelector = selector => {
    if (!nodes.has(selector)) nodes.set(selector, new Element());
    return nodes.get(selector);
  };
  const document = new Element();
  document.body = new Element();
  document.createElement = tag => tag === 'dialog' ? stage : new Element();
  document.querySelectorAll = () => [];
  const context = {
    document, window: {SONGBRIDGE_TIMINGS: timed ? {7: 'brighter.json'} : {}},
    SONGS: [{id: 7, title: 'Brighter Than Before', language: 'English',
      variants: {English: brighter.cues.map(c => c.text).join('\n')}}],
    recordings: new Map(), esc: String,
    fetch: async () => ({ok: true, json: async () => brighter})
  };
  vm.runInNewContext(source, context);
  document.emit('click', {target: {closest: () => ({dataset: {display: '7'}})}});
  await new Promise(resolve => setImmediate(resolve));
  const audio = nodes.get('#projectionAudio'), lyrics = nodes.get('#projectionLyrics');
  const follow = nodes.get('#projectionFollow');
  return {
    audio, lyrics, follow,
    highlighted: () => lyrics.children.filter(p => p.classes.has('current')),
    seek(time) { audio.currentTime = time; audio.emit('seeking'); audio.emit('seeked'); },
    tick(time) { audio.currentTime = time; audio.emit('timeupdate'); },
    next() { nodes.get('#projectionNext').onclick(); },
    enableFollow() { follow.checked = true; follow.onchange({target: follow}); },
    restart() {
      // The current player's button sets currentTime synchronously before the
      // click bubbles to the dialog. Already-at-zero need not emit seeking.
      audio.currentTime = 0;
      stage.emit('click', {target: {closest: selector => selector === '.sb-restart' ? {} : null}});
    }
  };
}

for (const playing of [false, true]) {
  test(`Restart resets lyrics and preserves ${playing ? 'playing' : 'paused'} state`, async () => {
    const f = await fixture(); f.seek(245); f.audio.paused = !playing;
    assert.equal(f.highlighted()[0].textContent, 'Morning light on open doorways');
    assert.ok(f.lyrics.scrollTop > 0);
    f.restart();
    assert.equal(f.audio.currentTime, 0);
    assert.equal(f.lyrics.scrollTop, 0);
    assert.equal(f.highlighted().length, 0);
    assert.equal(f.audio.paused, !playing);
    assert.equal(f.follow.checked, true);
  });
}

test('manual Restart and repeated Restart at zero clear lyrics without enabling Follow', async () => {
  const f = await fixture(); f.seek(245); f.next();
  assert.equal(f.follow.checked, false);
  for (let i = 0; i < 2; i++) {
    f.next(); f.lyrics.scrollTop = 800;
    f.restart();
    assert.equal(f.lyrics.scrollTop, 0);
    assert.equal(f.highlighted().length, 0);
    assert.equal(f.follow.checked, false);
  }
});

test('seeking into the intro resets followed lyrics; first cue resumes at keeper time', async () => {
  const f = await fixture(); f.seek(245); f.seek(5);
  assert.equal(f.lyrics.scrollTop, 0);
  assert.equal(f.highlighted().length, 0);
  assert.equal(brighter.cues[0].time, 13.456);
  f.tick(13.455); assert.equal(f.highlighted().length, 0);
  f.tick(13.456); assert.equal(f.highlighted()[0].textContent, brighter.cues[0].text);
});

test('seeking to zero also resets manual mode; re-enabling Follow uses current audio', async () => {
  const f = await fixture(); f.seek(245); f.next(); f.seek(0);
  assert.equal(f.lyrics.scrollTop, 0); assert.equal(f.highlighted().length, 0);
  assert.equal(f.follow.checked, false);
  f.seek(245); f.enableFollow();
  assert.equal(f.highlighted()[0].textContent, 'Morning light on open doorways');
});

test('untimed songs retain manual scrolling during playback and seeking', async () => {
  const f = await fixture(false);
  f.lyrics.scrollTop = 800; f.tick(10); f.seek(20);
  assert.equal(f.lyrics.scrollTop, 800);
  f.next(); f.next(); f.lyrics.scrollTop = 900; f.tick(30);
  assert.equal(f.lyrics.scrollTop, 900);
  assert.equal(f.highlighted().length, 1);
  f.restart(); assert.equal(f.lyrics.scrollTop, 0); assert.equal(f.highlighted().length, 0);
});
