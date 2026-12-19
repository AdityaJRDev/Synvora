// Executed only by the sandboxed preview document. No host APIs are available here.
function boot(proof) {
  'use strict';
  const { port1, port2 } = new MessageChannel();
  const send = port1.postMessage.bind(port1);
  const parse = window.acorn.parse;
  delete window.acorn;
  let count = 0;
  let entry;
  let files;
  const sourceName = path => 'synvora:///' + encodeURI(path);

  function log(level, text, path = entry, line = 0) {
    if (count++ < 100) send({ type: 'log', level, text: String(text).slice(0, 2000), path, line });
    else if (count === 101) send({ type: 'log', level: 'warn', text: 'Output limited to 100 messages.', path: entry });
  }
  function fail(path, message, line) {
    throw Object.assign(new Error(message), { path, line });
  }
  function report(error, fallback = entry) {
    const match = /synvora:\/\/\/([^:\n)]+):(\d+)/.exec(error?.stack || '');
    let path = error?.path || fallback;
    if (match) {
      try { path = decodeURI(match[1]); } catch { /* Keep fallback. */ }
    }
    log('error', error?.message || error, path, error?.line || Number(match?.[2]) || 0);
  }
  function display(value) {
    if (value instanceof Error) return value.message;
    if (typeof value === 'object') {
      try { return JSON.stringify(value)?.slice(0, 2000) ?? String(value); } catch { return '[Object]'; }
    }
    return String(value).slice(0, 2000);
  }

  function resolve(from, spec, extension, line) {
    if (!spec || /^(?:[a-z][\w+.-]*:|\/\/)|[\\\0]/i.test(spec))
      fail(from, 'Only project files can be loaded. Check ' + spec, line);
    const parts = spec.startsWith('/') ? [] : from.split('/').slice(0, -1);
    for (const segment of spec.split(/[?#]/)[0].split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') {
        if (!parts.length) fail(from, 'Path leaves the project: ' + spec, line);
        parts.pop();
      } else parts.push(segment);
    }
    const path = parts.join('/');
    if (!files.has(path)) fail(from, 'Missing project file: ' + path, line);
    if (!path.toLowerCase().endsWith(extension)) fail(from, 'Expected a ' + extension + ' file: ' + path, line);
    return path;
  }

  const imports = Object.create(null);
  const key = path => '@project/' + encodeURI(path);
  const asModule = code => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code);
  function compile(path, code, module, offset = 0) {
    let ast;
    try { ast = parse(code, { ecmaVersion: 'latest', sourceType: module ? 'module' : 'script', locations: true }); }
    catch (err) { fail(path, err.message, (err.loc?.line ?? 1) + offset); }
    const edits = [];
    function dependency(node) {
      const spec = node?.value;
      const line = (node?.loc.start.line || 1) + offset;
      if (typeof spec !== 'string' || !/^(\.\/|\.\.\/|\/)/.test(spec))
        fail(path, 'Use a relative JavaScript import such as ./lib/filter.js', line);
      const target = resolve(path, spec, '.js', line);
      const alias = key(target);
      if (!(alias in imports)) {
        imports[alias] = null; // Break cycles. Native modules handle evaluation order.
        imports[alias] = asModule(compile(target, files.get(target), true));
      }
      edits.push({ start: node.start, end: node.end, replacement: JSON.stringify(alias) });
    }
    const stack = [ast];
    while (stack.length) {
      const node = stack.pop();
      if (node.type === 'ImportExpression' || node.type === 'ImportDeclaration' ||
          (node.type.startsWith('Export') && node.source)) dependency(node.source);
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) {
          for (const value of child) if (value?.type) stack.push(value);
        } else if (child?.type) stack.push(child);
      }
    }
    for (const edit of edits.sort((a, b) => b.start - a.start))
      code = code.slice(0, edit.start) + edit.replacement + code.slice(edit.end);
    return '\n'.repeat(offset) + code + '\n//# sourceURL=' + sourceName(path);
  }

  async function render() {
    const html = files.get(entry);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let budget = 1024000;
    function include(path) {
      const code = files.get(path);
      budget -= code.length;
      if (budget < 0) fail(entry, 'Too many repeated scripts or stylesheets.');
      return code;
    }
    for (const node of doc.querySelectorAll('base, meta[http-equiv], iframe, frame, object, embed, link:not([rel~="stylesheet" i])'))
      node.remove();
    for (const link of doc.querySelectorAll('link[rel~="stylesheet" i]')) {
      const path = resolve(entry, link.getAttribute('href'), '.css');
      const style = doc.createElement('style');
      if (link.media) style.media = link.media;
      style.textContent = include(path);
      link.replaceWith(style);
    }
    let cursor = 0;
    const scripts = [];
    for (const node of [...doc.scripts]) {
      const type = node.type.trim().toLowerCase();
      if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) continue;
      if (node.noModule) { node.remove(); continue; }
      const external = node.hasAttribute('src');
      const path = external ? resolve(entry, node.getAttribute('src'), '.js') : entry;
      const text = external ? include(path) : node.textContent;
      const pos = external ? -1 : html.indexOf(text, cursor);
      if (pos >= 0) cursor = pos + text.length;
      const offset = pos < 0 ? 0 : html.slice(0, pos).split('\n').length - 1;
      scripts.push({ path, module: type === 'module', deferred: node.defer || type === 'module',
        code: compile(path, text, type === 'module', offset) });
      node.remove();
    }
    document.replaceChild(document.adoptNode(doc.documentElement), document.documentElement);
    const map = document.createElement('script');
    map.type = 'importmap';
    map.textContent = JSON.stringify({ imports });
    document.head.append(map);
    for (const script of scripts.sort((a, b) => a.deferred - b.deferred)) {
      if (script.module) {
        try { await import(asModule(script.code)); } catch (err) { report(err, script.path); }
      } else {
        const tag = document.createElement('script');
        tag.textContent = script.code;
        document.head.append(tag);
      }
    }
    document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
    window.dispatchEvent(new Event('load'));
    send({ type: 'ready' });
  }

  port1.onmessage = event => {
    port1.onmessage = null;
    entry = event.data.entry;
    files = new Map(event.data.files);
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
      console[level] = (...args) => {
        if (count <= 100) log(level, args.slice(0, 20).map(display).join(' '));
      };
    }
    window.addEventListener('error', e => {
      if (e.error) report(e.error);
      else if (e.message) log('error', e.message, entry, e.lineno);
    });
    window.addEventListener('unhandledrejection', e => report(e.reason));
    window.addEventListener('securitypolicyviolation', e => {
      log('warn', 'Blocked by preview policy: ' + e.effectiveDirective);
    });
    document.addEventListener('click', e => {
      const link = e.target.closest?.('a[href]');
      if (!link) return;
      e.preventDefault();
      const href = link.getAttribute('href');
      if (href.startsWith('#')) document.getElementById(href.slice(1))?.scrollIntoView();
      else {
        try { send({ type: 'navigate', path: resolve(entry, href, '.html') }); }
        catch (err) { report(err); }
      }
    }, true);
    document.addEventListener('submit', event => event.preventDefault());
    setInterval(() => send({ type: 'heartbeat' }), 500);
    render().catch(err => { report(err); send({ type: 'failed' }); });
  };
  parent.postMessage({ type: 'synvora-preview', proof }, '*', [port2]);
}
