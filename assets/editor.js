(() => {
  'use strict';
  const by = id => document.getElementById(id);
  const frame = by('preview');
  let files = new Map(), currentPath = '', currentName = '', dirty = false;
  let originalBodyEditable = null, originalSpellcheck = null, doctype = '<!doctype html>';
  let artifactToken = '', ready = false, objectURLs = [], loadVersion = 0;
  let savedRange = null;
  let currentHandle = null, fileHandles = new Map(), originalSource = '';
  let savingOriginal = false, editRevision = 0;
  const linkedStyles = new WeakMap();
  const formatButtons = Array.from(document.querySelectorAll('.formatbar button'));
  function rememberSelection() {
    if (!ready) return;
    const selection = frame.contentWindow.getSelection();
    if (selection.rangeCount && frame.contentDocument.body.contains(selection.anchorNode)) {
      savedRange = selection.getRangeAt(0).cloneRange();
    }
    if (document.activeElement !== by('block-format')) {
      const node = selection.anchorNode;
      const element = node && (node.nodeType === 1 ? node : node.parentElement);
      const block = element?.closest('p,h1,h2,h3,h4,h5,h6,pre,blockquote,li,div');
      by('block-format').value = block && /^H[1-6]$/.test(block.tagName) ? block.localName : 'p';
    }
    for (const button of formatButtons) {
      if (button.hasAttribute('aria-pressed')) {
        button.setAttribute('aria-pressed', String(frame.contentDocument.queryCommandState(button.dataset.command)));
      }
    }
  }
  function restoreSelection() {
    frame.contentWindow.focus();
    const selection = frame.contentWindow.getSelection();
    if (savedRange && savedRange.startContainer.isConnected) {
      selection.removeAllRanges(); selection.addRange(savedRange);
    } else {
      const range = frame.contentDocument.createRange();
      range.selectNodeContents(frame.contentDocument.body); range.collapse(false);
      selection.removeAllRanges(); selection.addRange(range);
    }
  }
  function changed() {
    editRevision++;
    dirty = true;
    status(currentName + ' — есть изменения. Нажмите «Сохранить изменения» или скачайте копию.');
  }
  function command(name, value = null) {
    if (!ready) return false;
    restoreSelection();
    const applied = frame.contentDocument.execCommand(name, false, value);
    if (applied) changed();
    rememberSelection();
    return applied;
  }
  for (const button of [...formatButtons, by('undo'), by('redo')]) {
    button.addEventListener('mousedown', event => event.preventDefault());
  }
  for (const button of formatButtons.filter(button => button.dataset.command)) {
    button.addEventListener('click', () => command(button.dataset.command, button.dataset.value || null));
  }
  by('block-format').addEventListener('mousedown', rememberSelection);
  by('block-format').addEventListener('change', event => {
    const value = event.target.value;
    if (/^(p|h[1-6])$/.test(value)) command('formatBlock', value);
  });
  const codeDialog = by('code-dialog');
  let codeRange = null, codeVersion = 0, codeBlock = null;
  by('code').addEventListener('click', () => {
    if (!ready) return;
    restoreSelection(); rememberSelection();
    codeRange = savedRange.cloneRange(); codeVersion = loadVersion;
    const node = codeRange.startContainer;
    const element = node.nodeType === 1 ? node : node.parentElement;
    const candidate = element.closest('pre');
    codeBlock = candidate && candidate.contains(codeRange.endContainer) ? candidate : null;
    by('code-title').textContent = codeBlock ? 'Изменить блок кода' : 'Вставить блок кода';
    by('code-value').value = codeBlock ? codeBlock.innerText : frame.contentWindow.getSelection().toString();
    codeDialog.returnValue = 'cancel'; codeDialog.showModal(); by('code-value').focus();
  });
  by('code-value').addEventListener('keydown', event => {
    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      const input = event.target;
      input.setRangeText('  ', input.selectionStart, input.selectionEnd, 'end');
    }
  });
  codeDialog.addEventListener('close', () => {
    if (!ready || codeVersion !== loadVersion) return;
    savedRange = codeRange;
    if (codeDialog.returnValue !== 'apply') { restoreSelection(); return; }
    const value = by('code-value').value;
    if (!value) return;
    const doc = frame.contentDocument;
    const pre = codeBlock ? codeBlock.cloneNode(false) : doc.createElement('pre');
    // Keep the code panel self-contained when the edited HTML is downloaded.
    Object.assign(pre.style, {
      display: 'block', boxSizing: 'border-box', maxWidth: '100%',
      margin: '20px 0', padding: '20px 24px', border: 'none', borderColor: 'transparent', borderImage: 'none',
      borderRadius: '12px',
      background: 'rgb(225, 225, 225)', color: 'rgb(0, 0, 0)',
      fontFamily: 'Consolas, "Cascadia Code", "Liberation Mono", monospace',
      fontSize: '14px', lineHeight: '1.7', fontWeight: '400', fontStyle: 'normal',
      whiteSpace: 'pre', overflowWrap: 'normal', wordBreak: 'normal',
      overflowX: 'auto', tabSize: '2', textAlign: 'left', textIndent: '0',
      boxShadow: '0 4px 16px rgba(15, 23, 42, 0.12)', colorScheme: 'light'
    });
    const code = doc.createElement('code');
    code.style.cssText = 'display:block;font:inherit;color:inherit;background:transparent;padding:0;margin:0;border:0;white-space:inherit;tab-size:inherit;text-shadow:none';
    code.textContent = value; pre.append(code);
    if (codeBlock) {
      if (!codeBlock.isConnected) return;
      savedRange = doc.createRange(); savedRange.selectNode(codeBlock);
    }
    command('insertHTML', (codeBlock ? '' : '<p><br></p>') + pre.outerHTML + (codeBlock ? '' : '<p><br></p>'));
  });
  const colorDialog = by('color-dialog');
  const colors = { foreColor: '#19283c', hiliteColor: '#fff09a' };
  let colorCommand = 'foreColor', colorRange = null, colorVersion = 0;
  for (const [id, name, title] of [
    ['text-color', 'foreColor', 'Цвет шрифта'],
    ['highlight-color', 'hiliteColor', 'Цвет фона текста']
  ]) {
    by(id).addEventListener('click', () => {
      if (!ready) return;
      restoreSelection(); rememberSelection();
      colorRange = savedRange && savedRange.cloneRange();
      colorVersion = loadVersion; colorCommand = name;
      by('color-title').textContent = title;
      by('color-value').value = colors[name];
      colorDialog.returnValue = 'cancel';
      colorDialog.showModal();
    });
  }
  colorDialog.addEventListener('close', () => {
    if (!ready || colorVersion !== loadVersion) return;
    savedRange = colorRange;
    if (colorDialog.returnValue === 'apply') {
      const color = by('color-value').value;
      colors[colorCommand] = color;
      command(colorCommand, color);
      const icon = document.querySelector(colorCommand === 'foreColor' ? '.text-color-icon' : '.highlight-color-icon');
      icon.style.setProperty('--chosen-color', color);
    } else restoreSelection();
  });
  by('link').addEventListener('click', () => {
    if (!ready) return;
    restoreSelection();
    const selection = frame.contentWindow.getSelection();
    if (selection.isCollapsed) { status('Сначала выделите текст, который нужно сделать ссылкой.'); return; }
    rememberSelection();
    const input = prompt('Адрес ссылки (https://…, mailto:…, #раздел или относительный путь):', 'https://');
    if (input === null || !input.trim()) return;
    const url = input.trim();
    const compact = url.replace(/[\u0000-\u0020]/g, '');
    if (/^[a-z][a-z\d+.-]*:/i.test(compact) && !/^(https?:|mailto:|tel:)/i.test(compact)) {
      status('Используйте http, https, mailto, tel или относительный адрес.'); return;
    }
    command('createLink', url);
  });
  by('image').addEventListener('click', () => {
    if (!ready) return;
    rememberSelection(); by('image-file').click();
  });
  by('image-file').addEventListener('change', async event => {
    const file = event.target.files[0]; event.target.value = '';
    if (!file || !ready) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { status('Выберите PNG, JPEG, WebP или GIF.'); return; }
    const version = loadVersion;
    const insertionRange = savedRange && savedRange.cloneRange();
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
        reader.readAsDataURL(file);
      });
      if (version !== loadVersion || !ready) return;
      const alt = prompt('Краткое описание картинки:', file.name);
      if (alt === null) return;
      const image = frame.contentDocument.createElement('img');
      image.src = data; image.alt = alt;
      image.style.maxWidth = '100%'; image.style.height = 'auto';
      savedRange = insertionRange;
      command('insertHTML', image.outerHTML);
    } catch (error) { status(error.message); }
  });
  const tableDialog = by('table-dialog');
  let tableRange = null, tableVersion = 0, tableCell = null;
  const tableRows = table => Array.from(table.rows);
  function simpleTable(table) {
    const rows = tableRows(table), width = rows[0]?.cells.length;
    return width && !table.querySelector('table,colgroup,col') && rows.every(row =>
      row.cells.length === width && Array.from(row.cells).every(cell => cell.rowSpan === 1 && cell.colSpan === 1));
  }
  function emptyCell(doc, tag = 'td') {
    const cell = doc.createElement(tag);
    cell.style.cssText = 'border:1px solid #82958d;padding:8px;min-width:40px';
    if (tag === 'th') cell.setAttribute('scope', 'col');
    cell.append(doc.createElement('br'));
    return cell;
  }
  by('table').addEventListener('click', () => {
    if (!ready) return;
    restoreSelection(); rememberSelection();
    tableRange = savedRange.cloneRange(); tableVersion = loadVersion;
    const node = tableRange.startContainer;
    tableCell = (node.nodeType === 1 ? node : node.parentElement).closest('td,th');
    const editing = Boolean(tableCell);
    by('table-title').textContent = editing ? 'Редактировать таблицу' : 'Создать таблицу';
    by('table-create').hidden = editing; by('table-edit').hidden = !editing;
    by('table-insert').hidden = editing;
    for (const id of ['table-rows', 'table-columns']) by(id).disabled = editing;
    const supported = editing && simpleTable(tableCell.closest('table'));
    tableDialog.querySelectorAll('[data-structure]').forEach(button => { button.disabled = !supported; });
    by('table-notice').textContent = editing && !supported
      ? 'Для таблиц с объединёнными ячейками, вложенными таблицами или особой сеткой доступно редактирование текста и удаление таблицы.' : '';
    tableDialog.returnValue = 'cancel'; tableDialog.showModal();
  });
  tableDialog.addEventListener('close', () => {
    if (!ready || tableVersion !== loadVersion) return;
    savedRange = tableRange;
    const action = tableDialog.returnValue;
    if (!action || action === 'cancel') { restoreSelection(); return; }
    const doc = frame.contentDocument;
    let replacement, targetRow = 0, targetColumn = 0;
    if (action === 'insert') {
      const rows = Number(by('table-rows').value), columns = Number(by('table-columns').value);
      if (!Number.isInteger(rows) || rows < 1 || rows > 50 || !Number.isInteger(columns) || columns < 1 || columns > 20) return;
      replacement = doc.createElement('table');
      replacement.style.cssText = 'border-collapse:collapse;width:100%;margin:16px 0';
      const body = replacement.createTBody();
      for (let r = 0; r < rows; r++) {
        const row = body.insertRow();
        for (let c = 0; c < columns; c++) row.append(emptyCell(doc, r === 0 && by('table-heading').checked ? 'th' : 'td'));
      }
    } else {
      if (!tableCell?.isConnected) return;
      const original = tableCell.closest('table');
      replacement = original.cloneNode(true);
      targetRow = tableRows(original).indexOf(tableCell.parentElement);
      targetColumn = tableCell.cellIndex;
      if (action !== 'delete' && !simpleTable(original)) return;
      const rows = tableRows(replacement), row = rows[targetRow];
      if (action === 'delete' || (action === 'row-delete' && rows.length === 1) ||
        (action === 'column-delete' && row.cells.length === 1)) {
        replacement = null;
      } else if (action.startsWith('row-')) {
        if (action === 'row-delete') row.remove();
        else {
          const newRow = doc.createElement('tr');
          for (const cell of row.cells) newRow.append(emptyCell(doc, row.parentElement.tagName === 'THEAD' ? 'th' : 'td'));
          if (action === 'row-before') row.before(newRow);
          else { row.after(newRow); targetRow++; }
        }
        // Empty row groups can otherwise leave a misleading header/footer behind.
        replacement.querySelectorAll('thead,tbody,tfoot').forEach(group => { if (!group.rows.length) group.remove(); });
      } else if (action.startsWith('column-')) {
        for (const existingRow of rows) {
          const cell = existingRow.cells[targetColumn];
          if (action === 'column-delete') cell.remove();
          else if (action === 'column-before') cell.before(emptyCell(doc, cell.localName));
          else cell.after(emptyCell(doc, cell.localName));
        }
        if (action === 'column-after') targetColumn++;
      }
      savedRange = doc.createRange(); savedRange.selectNode(original);
    }
    // Replace the table through the browser's editing command to retain undo/redo.
    const marker = 'table-' + Math.random().toString(36).slice(2);
    if (replacement) replacement.setAttribute('data-editor-table-target', marker);
    const applied = command('insertHTML', replacement ? replacement.outerHTML + (action === 'insert' ? '<p><br></p>' : '') : '');
    const inserted = doc.querySelector(`[data-editor-table-target="${marker}"]`);
    if (inserted) {
      inserted.removeAttribute('data-editor-table-target');
      const rows = tableRows(inserted), row = rows[Math.min(targetRow, rows.length - 1)];
      const cell = row?.cells[Math.min(targetColumn, row.cells.length - 1)];
      if (cell) {
        savedRange = doc.createRange(); savedRange.selectNodeContents(cell); savedRange.collapse(true);
        restoreSelection(); rememberSelection();
      }
    }
    if (!applied) status('Не удалось изменить таблицу. Поставьте курсор на странице и повторите действие.');
  });
  const status = text => { by('status').textContent = text; };
  const canLeave = () => {
    if (savingOriginal) { status('Дождитесь завершения сохранения.'); return false; }
    return !dirty || confirm('Есть несохранённые изменения. Открыть другую страницу и потерять эти изменения?');
  };
  function resolvePath(base, ref) {
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(ref)) return null;
    const parts = (ref.startsWith('/') ? '' : base.slice(0, base.lastIndexOf('/') + 1)) + ref.split(/[?#]/)[0];
    const result = [];
    for (const part of parts.split('/')) {
      if (part === '..') result.pop();
      else if (part && part !== '.') { try { result.push(decodeURIComponent(part)); } catch { result.push(part); } }
    }
    return result.join('/');
  }
  async function cssWithAssets(text, path) {
    // Relative images and fonts in local stylesheets also remain local.
    return text.replace(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi, (whole, quote, ref) => {
      const resolved = resolvePath(path, ref);
      const file = resolved && files.get(resolved);
      if (!file) return whole;
      const url = URL.createObjectURL(file); objectURLs.push(url);
      return `url("${url}${ref.includes('#') ? '#' + ref.split('#')[1] : ''}")`;
    });
  }
  async function openPage(file, path, handle = null) {
    const version = ++loadVersion;
    ready = false; savedRange = null; by('save').disabled = true;
    currentHandle = null; updateSaveOriginal();
    by('styles').disabled = true;
    by('block-format').disabled = true;
    formatButtons.forEach(button => { button.disabled = true; });
    status('Открываю страницу…');
    const source = await file.text();
    if (version !== loadVersion) return;
    currentHandle = handle; originalSource = source;
    objectURLs.forEach(url => URL.revokeObjectURL(url)); objectURLs = [];
    const doc = new DOMParser().parseFromString(source, 'text/html');
    if (doc.querySelector('frameset')) throw new Error('Страницы с frameset не поддерживаются.');
    currentPath = path; currentName = file.name;
    doctype = source.match(/<!doctype[^>]*>/i)?.[0] || '';
    originalBodyEditable = doc.body.getAttribute('contenteditable');
    originalSpellcheck = doc.body.getAttribute('spellcheck');
    artifactToken = 'editor-' + Math.random().toString(36).slice(2);
    let loaded = 0, missing = 0;
    for (const link of doc.querySelectorAll('link[rel~="stylesheet"]')) {
      const ref = resolvePath(path, link.getAttribute('href') || '');
      const local = ref && files.get(ref);
      if (!local) { missing++; continue; }
      const style = doc.createElement('style');
      style.setAttribute('data-editor-artifact', artifactToken);
      if (link.media) style.media = link.media;
      style.textContent = await cssWithAssets(await local.text(), ref);
      // The parsed document is copied into the frame; identify its preview style there.
      style.setAttribute('data-editor-css', ref);
      link.after(style); loaded++;
    }
    if (version !== loadVersion) return;
    // Disable navigation and editing of controls, while retaining their source markup.
    const editorStyle = doc.createElement('style');
    editorStyle.setAttribute('data-editor-artifact', artifactToken);
    editorStyle.textContent = 'body[contenteditable="true"]{outline:none!important}body[contenteditable="true"] :is(p,h1,h2,h3,h4,li,td,figcaption):hover{outline:1px dashed #0a737b;outline-offset:3px}';
    doc.head.append(editorStyle);
    frame.onload = () => {
      if (version !== loadVersion) return;
      const body = frame.contentDocument.body;
      for (const link of frame.contentDocument.querySelectorAll('link[rel~="stylesheet"]')) {
        const style = link.nextElementSibling;
        if (style?.getAttribute('data-editor-artifact') === artifactToken && style.hasAttribute('data-editor-css')) linkedStyles.set(link, style);
      }
      body.contentEditable = 'true'; body.spellcheck = true;
      frame.contentDocument.execCommand('defaultParagraphSeparator', false, 'p');
      body.addEventListener('input', changed);
      body.addEventListener('click', event => { if (event.target.closest('a,button,input,select,textarea')) event.preventDefault(); });
      body.addEventListener('submit', event => event.preventDefault());
      body.addEventListener('paste', event => {
        event.preventDefault();
        const text = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
        if (!text) return;
        const doc = frame.contentDocument;
        const node = frame.contentWindow.getSelection().anchorNode;
        const inCode = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('pre');
        if (inCode || !text.includes('\n')) {
          doc.execCommand('insertText', false, text);
        } else {
          const lines = text.split('\n').filter(line => line.trim().length > 0);
          if (!lines.length) return;
          const paragraphs = lines.map(line => {
            const paragraph = doc.createElement('p');
            paragraph.textContent = line;
            return paragraph.outerHTML;
          }).join('');
          doc.execCommand('insertHTML', false, paragraphs);
        }
      });
      body.addEventListener('keydown', shortcut);
      ready = true; dirty = false;
      updateSaveOriginal();
      by('block-format').disabled = false; by('block-format').value = 'p';
      by('styles').disabled = false;
      frame.contentDocument.addEventListener('selectionchange', rememberSelection);
      formatButtons.forEach(button => { button.disabled = false; });
      ['save', 'undo', 'redo'].forEach(id => { by(id).disabled = false; });
      status(`${currentName} — можно редактировать. ${loaded ? 'Подключено CSS-файлов: ' + loaded + '.' : ''}${missing ? ' Если оформление отсутствует, нажмите «Подключить CSS» или откройте папку проекта.' : ''}`);
    };
    frame.srcdoc = (doctype ? doctype + '\n' : '') + doc.documentElement.outerHTML;
    frame.hidden = false; by('welcome').hidden = true;
  }
  by('styles').addEventListener('change', async event => {
    const selected = Array.from(event.target.files); event.target.value = '';
    if (!ready || !selected.length) return;
    const version = loadVersion, doc = frame.contentDocument;
    by('styles').disabled = true;
    try {
      const prepared = [];
      for (const link of doc.querySelectorAll('link[rel~="stylesheet"]')) {
        const ref = resolvePath(currentPath, link.getAttribute('href') || '');
        if (!ref) continue;
        const matches = selected.filter(file => file.name === ref.split('/').pop());
        if (matches.length !== 1) continue;
        prepared.push({ link, ref, file: matches[0], css: await matches[0].text() });
      }
      if (version !== loadVersion || !ready) return;
      for (const item of prepared) files.set(item.ref, item.file);
      for (const { link, ref, css } of prepared) {
        const text = await cssWithAssets(css, ref);
        if (version !== loadVersion || !ready) return;
        let style = linkedStyles.get(link);
        if (!style?.isConnected) {
          style = doc.createElement('style');
          style.setAttribute('data-editor-artifact', artifactToken);
          link.after(style); linkedStyles.set(link, style);
        }
        style.media = link.media;
        style.textContent = text;
      }
      const used = new Set(prepared.map(item => item.file));
      status(prepared.length
        ? `CSS подключён: ${used.size} файл(ов). Текущие правки сохранены.${selected.length > used.size ? ' Часть выбранных файлов не указана в ссылках страницы.' : ''}`
        : 'Подходящих ссылок на CSS в HTML не найдено. Выберите файлы с исходными именами или откройте папку проекта.');
    } catch (error) {
      if (version === loadVersion) status('Не удалось подключить CSS: ' + error.message);
    } finally {
      if (version === loadVersion && ready) by('styles').disabled = false;
    }
  });
  function serializePage() {
    const clone = frame.contentDocument.documentElement.cloneNode(true);
    clone.querySelectorAll('[data-editor-table-target]').forEach(table => table.removeAttribute('data-editor-table-target'));
    clone.querySelectorAll('[data-editor-artifact]').forEach(node => {
      if (node.getAttribute('data-editor-artifact') === artifactToken) node.remove();
    });
    const body = clone.querySelector('body');
    for (const [name, value] of [['contenteditable', originalBodyEditable], ['spellcheck', originalSpellcheck]]) {
      if (value === null) body.removeAttribute(name); else body.setAttribute(name, value);
    }
    return (doctype ? doctype + '\n' : '') + clone.outerHTML + '\n';
  }
  function save() {
    if (!ready) return;
    const html = serializePage();
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = currentName;
    document.body.append(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    status('Копия передана браузеру для скачивания. Исходный файл не изменён.');
  }
  function updateSaveOriginal() {
    by('save-original').disabled = !ready || !currentHandle || savingOriginal;
    by('save-help').textContent = currentHandle
      ? '«Сохранить изменения» и Ctrl+S записывают правки в ' + currentPath + ' на прежнем месте, без дубликата.'
      : 'Для записи в исходный файл откройте HTML или папку в браузере с поддержкой доступа к файлам. Сейчас доступно скачивание копии.';
  }
  async function saveOriginal() {
    if (!ready || savingOriginal) return;
    if (!currentHandle) {
      status('Запись в исходный файл недоступна. Откройте его через «Открыть HTML» в поддерживаемом браузере или скачайте копию.');
      return;
    }
    const handle = currentHandle, version = loadVersion, revision = editRevision;
    const source = originalSource, path = currentPath;
    savingOriginal = true; updateSaveOriginal();
    let stream = null;
    try {
      const html = serializePage();
      const permission = {mode: 'readwrite'};
      if (await handle.queryPermission(permission) !== 'granted' &&
          await handle.requestPermission(permission) !== 'granted') {
        throw new Error('Браузер не разрешил запись. Правки остаются в редакторе.');
      }
      const diskFile = await handle.getFile();
      if (await diskFile.text() !== source) {
        throw new Error('Файл на диске изменён другой программой. Скачайте свои правки отдельной копией и заново откройте исходный файл.');
      }
      stream = await handle.createWritable();
      await stream.write(html);
      await stream.close();
      stream = null;
      if (version === loadVersion && currentHandle === handle) {
        originalSource = html;
        if (revision === editRevision) dirty = false;
        status('Изменения сохранены в исходный файл: ' + path +
          (revision === editRevision ? '.' : '. Есть новые правки — сохраните ещё раз.'));
      }
    } catch (error) {
      if (stream) { try { await stream.abort(); } catch {} }
      if (version === loadVersion) status('Не удалось сохранить: ' + error.message);
    } finally {
      savingOriginal = false; updateSaveOriginal();
    }
  }
  function shortcut(event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); saveOriginal(); }
  }
  // Keep the original handles: downloading or choosing an output folder cannot
  // reliably identify the source file, especially for nested project pages.
  by('open').addEventListener('click', async event => {
    if (typeof window.showOpenFilePicker !== 'function') return;
    event.preventDefault();
    if (!canLeave()) return;
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false, types: [{description: 'HTML', accept: {'text/html': ['.html', '.htm']}}]
      });
      const file = await handle.getFile();
      files = new Map(); fileHandles = new Map(); by('pages').hidden = true;
      await openPage(file, file.name, handle);
    } catch (error) {
      if (error.name !== 'AbortError') status('Не удалось открыть файл: ' + error.message);
    }
  });
  async function readProject(directory, prefix, projectFiles, handles) {
    for await (const [name, handle] of directory.entries()) {
      const path = prefix + name;
      if (handle.kind === 'directory') {
        if (name !== '.git' && name !== 'node_modules') await readProject(handle, path + '/', projectFiles, handles);
      } else {
        projectFiles.set(path, await handle.getFile());
        handles.set(path, handle);
      }
    }
  }
  async function selectProjectPage(path) {
    const handle = fileHandles.get(path);
    const file = handle ? await handle.getFile() : files.get(path);
    await openPage(file, path, handle || null);
  }
  async function showProject(projectFiles, handles = new Map()) {
    const pages = Array.from(projectFiles.keys()).filter(path => /\.html?$/i.test(path) && !/(^|\/)editor\.html$/i.test(path)).sort();
    if (!pages.length) { status('В выбранной папке нет HTML-страниц.'); return; }
    files = projectFiles; fileHandles = handles;
    by('pages').replaceChildren();
    for (const path of pages) { const option = document.createElement('option'); option.value = path; option.textContent = path; by('pages').append(option); }
    by('pages').hidden = false;
    await selectProjectPage(pages[0]);
  }
  by('folder').addEventListener('click', async event => {
    if (typeof window.showDirectoryPicker !== 'function') return;
    event.preventDefault();
    if (!canLeave()) return;
    try {
      const directory = await window.showDirectoryPicker({mode: 'read'});
      const projectFiles = new Map(), handles = new Map();
      await readProject(directory, '', projectFiles, handles);
      await showProject(projectFiles, handles);
    } catch (error) {
      if (error.name !== 'AbortError') status('Не удалось открыть папку: ' + error.message);
    }
  });
  by('open').addEventListener('change', async event => {
    const file = event.target.files[0]; event.target.value = '';
    if (!file || !canLeave()) return;
    files = new Map(); fileHandles = new Map(); by('pages').hidden = true;
    try { await openPage(file, file.name); } catch (error) { status('Не удалось открыть файл: ' + error.message); }
  });
  by('folder').addEventListener('change', async event => {
    const selected = Array.from(event.target.files); event.target.value = '';
    if (!selected.length || !canLeave()) return;
    const projectFiles = new Map(selected.map(file => [file.webkitRelativePath.split('/').slice(1).join('/'), file]));
    try { await showProject(projectFiles); } catch (error) { status('Не удалось открыть файл: ' + error.message); }
  });
  by('pages').addEventListener('change', async event => {
    const path = event.target.value;
    if (!canLeave()) { event.target.value = currentPath; return; }
    try { await selectProjectPage(path); } catch (error) { status('Не удалось открыть файл: ' + error.message); }
  });
  by('save').addEventListener('click', save);
  by('save-original').addEventListener('click', saveOriginal);
  for (const command of ['undo', 'redo']) by(command).addEventListener('click', () => {
    if (!ready) return;
    restoreSelection();
    if (frame.contentDocument.execCommand(command)) changed();
    rememberSelection();
  });
  document.addEventListener('keydown', shortcut);
  window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
})();


//  Скрытие и отображение header

const header = document.getElementById("header");
const hideHeader = document.getElementById("hideHeader");
const showHeader = document.getElementById("showHeader");

hideHeader.addEventListener("click", function () {
  header.hidden = true;
  showHeader.hidden = false;
});

showHeader.addEventListener("click", function () {
  header.hidden = false;
  showHeader.hidden = true;
});
