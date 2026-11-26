const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../assets/editor.js'), 'utf8');
const saveCode = source.slice(source.indexOf('  function updateSaveOriginal()'), source.indexOf('  function shortcut(event)'));
const projectCode = source.slice(source.indexOf('  async function selectProjectPage('), source.indexOf("  by('open').addEventListener('change'"));

function setup(options = {}) {
  const writes = [], elements = new Map();
  let disk = 'original', pending, aborted = false, requests = 0;
  const handle = {
    queryPermission: async () => options.permission || 'granted',
    requestPermission: async () => { requests++; return options.request || 'denied'; },
    getFile: async () => ({name: options.filename || 'first.html', text: async () => disk}),
    createWritable: async () => ({
      write: async html => {
        if (options.duringWrite) options.duringWrite(context);
        if (options.failWrite) throw new Error('disk full');
        pending = html;
      },
      close: async () => { disk = pending; writes.push(pending); },
      abort: async () => { aborted = true; }
    })
  };
  const context = vm.createContext({
    ready: true, savingOriginal: false, currentHandle: handle,
    currentName: 'first.html', currentPath: 'chapters/first.html', window: {}, loadVersion: 1, editRevision: 1,
    originalSource: 'original', dirty: true, message: '',
    serializePage: () => '<html>edited</html>',
    by: id => {
      if (!elements.has(id)) elements.set(id, {});
      return elements.get(id);
    },
    status: text => { context.message = text; },
    files: new Map(), fileHandles: new Map(),
    openPage: async (...args) => { context.opened = args; }
  });
  vm.runInContext(saveCode + projectCode, context);
  return {context, handle, writes, elements, setDisk: value => {disk = value;},
    get aborted() {return aborted;}, get requests() {return requests;}};
}

test('writes to the same handle repeatedly and marks saved only after close', async () => {
  const state = setup();
  await state.context.saveOriginal();
  assert.deepEqual(state.writes, ['<html>edited</html>']);
  assert.equal(state.context.dirty, false);
  assert.equal(state.context.originalSource, '<html>edited</html>');
  state.context.dirty = true;
  await state.context.saveOriginal();
  assert.equal(state.writes.length, 2);
  assert.equal(state.context.currentHandle, state.handle);
});
test('permission refusal preserves edits and does not write', async () => {
  const state = setup({permission: 'prompt'});
  await state.context.saveOriginal();
  assert.equal(state.requests, 1);
  assert.equal(state.writes.length, 0);
  assert.equal(state.context.dirty, true);
  assert.equal(state.context.savingOriginal, false);
});
test('permission can be granted on first save', async () => {
  const state = setup({permission: 'prompt', request: 'granted'});
  await state.context.saveOriginal();
  assert.equal(state.writes.length, 1);
});
test('external changes are not overwritten', async () => {
  const state = setup(); state.setDisk('changed by another application');
  await state.context.saveOriginal();
  assert.equal(state.writes.length, 0);
  assert.equal(state.context.dirty, true);
  assert.match(state.context.message, /другой программой/);
});
test('failed writes abort and preserve unsaved state', async () => {
  const state = setup({failWrite: true});
  await state.context.saveOriginal();
  assert.equal(state.aborted, true);
  assert.equal(state.context.dirty, true);
  assert.equal(state.context.originalSource, 'original');
  assert.equal(state.elements.get('save-original').disabled, false);
});
test('edits made during a write remain unsaved', async () => {
  const state = setup({duringWrite: context => context.editRevision++});
  await state.context.saveOriginal();
  assert.equal(state.context.dirty, true);
  assert.match(state.context.message, /новые правки/);
});
test('missing handle does not silently download or create a new file', async () => {
  const state = setup(); state.context.currentHandle = null;
  await state.context.saveOriginal();
  assert.equal(state.writes.length, 0);
  assert.equal(state.context.dirty, true);
  assert.match(state.context.message, /не поддерживает/);
});
test('project pages reopen using a verified original handle', async () => {
  const state = setup();
  state.context.fileHandles.set('chapters/first.html', state.handle);
  state.setDisk('freshly saved content');
  await state.context.selectProjectPage('chapters/first.html');
  assert.equal(state.context.opened[2], state.handle);
  assert.equal(await state.context.opened[0].text(), 'freshly saved content');
});
test('ordinary opening has no native-picker click interception', () => {
  assert.equal(source.includes("by('open').addEventListener('click'"), false);
  assert.equal(source.includes("by('folder').addEventListener('click'"), false);
  assert.ok(source.includes("by('folder').addEventListener('change'"));
});
test('save is enabled after ordinary input opening and binds original once', async () => {
  const state = setup(); state.context.currentHandle = null;
  state.context.updateSaveOriginal();
  assert.equal(state.elements.get('save-original').disabled, false);
  let picks = 0;
  state.context.window.showOpenFilePicker = async () => { picks++; return [state.handle]; };
  await state.context.saveOriginal();
  assert.equal(state.context.dirty, false);
  assert.equal(state.context.currentHandle, state.handle);
  await state.context.saveOriginal();
  assert.equal(picks, 1);
  assert.equal(state.writes.length, 2);
});
test('cancelling source selection preserves edits and re-enables save', async () => {
  const state = setup(); state.context.currentHandle = null;
  state.context.window.showOpenFilePicker = async () => { const e = new Error(); e.name = 'AbortError'; throw e; };
  await state.context.saveOriginal();
  assert.equal(state.context.dirty, true);
  assert.equal(state.writes.length, 0);
  assert.equal(state.elements.get('save-original').disabled, false);
});
test('selecting a different filename never writes to it', async () => {
  const state = setup({filename: 'other.html'}); state.context.currentHandle = null;
  state.context.window.showOpenFilePicker = async () => [state.handle];
  await state.context.saveOriginal();
  assert.equal(state.writes.length, 0);
  assert.equal(state.context.currentHandle, null);
});
