// Minimal Chrome DevTools Protocol driver — no Playwright, no version coupling.
// Drives a dedicated Chrome seeded with the user's cookies so logins carry over.
import { spawn } from 'node:child_process';
import net from 'node:net';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;

let ws, msgId = 0;
const pending = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const portOpen = (port) => new Promise((res) => {
  const s = net.createConnection({ port, host: '127.0.0.1' }, () => { s.end(); res(true); });
  s.on('error', () => res(false));
});

function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error(`${method} timed out`)); }
    }, 45000);
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true, allowUnsafeEvalBlockedByCSP: true,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result?.value;
}

export async function launch(userDataDir) {
  if (!(await portOpen(PORT))) {
    const p = spawn(CHROME, [
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run', '--no-default-browser-check',
      '--disable-session-crashed-bubble', '--restore-last-session=false',
      '--window-size=1500,1000',
      'https://www.doordash.com/',
    ], { detached: true, stdio: 'ignore' });
    p.unref();
    for (let i = 0; i < 80 && !(await portOpen(PORT)); i++) await sleep(500);
  }
  await sleep(1500);

  // Pick a real page target (skip devtools/extension targets).
  let target;
  for (let i = 0; i < 20 && !target; i++) {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && !t.url.startsWith('devtools://'));
    if (!target) await sleep(500);
  }
  if (!target) {
    target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  }

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP socket failed')); });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id); pending.delete(m.id);
      m.error ? reject(new Error(m.error.message)) : resolve(m.result);
    }
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
  return true;
}

export async function goto(url) {
  await send('Page.navigate', { url });
  await sleep(3800);
  const info = await evaluate('JSON.stringify({u:location.href,t:document.title})');
  const { u, t } = JSON.parse(info);
  return `Navigated to ${u} — ${t}`;
}

const SNAP = `(() => {
  document.querySelectorAll('[data-pz]').forEach(e => e.removeAttribute('data-pz'));
  const sel = 'a,button,input,select,textarea,[role=button],[role=link],[role=radio],[role=checkbox],[role=tab],[role=option],[onclick]';
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  let n = 0; const lines = [];
  for (const e of document.querySelectorAll(sel)) {
    if (!vis(e)) continue;
    const ref = ++n; e.setAttribute('data-pz', String(ref));
    const tag = e.tagName.toLowerCase();
    const label = (e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || e.getAttribute('name') || '')
      .replace(/\\s+/g, ' ').trim().slice(0, 110);
    const type = e.getAttribute('type') || '';
    const state = e.getAttribute('aria-checked') || e.getAttribute('aria-selected') || '';
    lines.push('[' + ref + '] <' + tag + (type ? ' type=' + type : '') + '> ' + label + (state ? ' {' + state + '}' : ''));
  }
  const text = (document.body.innerText || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 9000);
  return JSON.stringify({ url: location.href, title: document.title, controls: lines.slice(0, 230), text });
})()`;

export async function snapshot() {
  const s = JSON.parse(await evaluate(SNAP));
  return `URL: ${s.url}\nTITLE: ${s.title}\n\n--- PAGE TEXT ---\n${s.text}\n\n` +
    `--- INTERACTIVE (use ref with browser_click / browser_type) ---\n${s.controls.join('\n')}`;
}

// Scroll into view, then dispatch REAL mouse events at the element centre so
// React/marketplace handlers fire exactly as they would for a human.
export async function click(ref) {
  const box = await evaluate(`(() => {
    const e = document.querySelector('[data-pz="${ref}"]');
    if (!e) return null;
    e.scrollIntoView({block:'center', inline:'center'});
    const r = e.getBoundingClientRect();
    return JSON.stringify({x: r.left + r.width/2, y: r.top + r.height/2});
  })()`);
  if (!box) return `No element with ref ${ref}. Re-run browser_read.`;
  const { x, y } = JSON.parse(box);
  await sleep(350);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  }
  await sleep(2400);
  return `Clicked [${ref}]. Now at ${await evaluate('location.href')}`;
}

export async function type(ref, text, submit = false) {
  const found = await evaluate(`(() => {
    const e = document.querySelector('[data-pz="${ref}"]');
    if (!e) return false;
    e.scrollIntoView({block:'center'}); e.focus();
    if ('value' in e) {
      const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, '');
      e.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return true;
  })()`);
  if (!found) return `No element with ref ${ref}. Re-run browser_read.`;
  await send('Input.insertText', { text });
  await evaluate(`(() => { const e = document.querySelector('[data-pz="${ref}"]');
    if (e) { e.dispatchEvent(new Event('input', {bubbles:true})); e.dispatchEvent(new Event('change', {bubbles:true})); } })()`);
  if (submit) {
    for (const t of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type: t, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    }
    await sleep(3000);
  }
  await sleep(800);
  return `Typed into [${ref}]${submit ? ' and pressed Enter' : ''}.`;
}

export async function findText(q) {
  const out = await evaluate(`(() => {
    const re = new RegExp(${JSON.stringify(q)}, 'i'); const o = [];
    for (const e of document.querySelectorAll('[data-pz]')) {
      const t = (e.innerText || e.getAttribute('aria-label') || '').replace(/\\s+/g,' ').trim();
      if (re.test(t)) o.push('[' + e.getAttribute('data-pz') + '] ' + t.slice(0,120));
    }
    return o.slice(0,40).join('\\n');
  })()`);
  return out || `No tagged element matching "${q}". Re-run browser_read first.`;
}

export async function screenshot() {
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 55 });
  return r.data;
}

export async function scroll(direction = 'down') {
  await send('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x: 750, y: 500, deltaX: 0, deltaY: direction === 'up' ? -700 : 700,
  });
  await sleep(1300);
  return `Scrolled ${direction}.`;
}

// Low-level native input — works across cross-origin iframes (Stripe Elements).
export const __cdp = {
  async click(x, y) {
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await sleep(700);
  },
  async insert(text) { await send('Input.insertText', { text }); await sleep(500); },
};
__cdp.url = async () => evaluate('location.href');
