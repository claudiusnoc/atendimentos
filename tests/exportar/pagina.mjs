// Navegador sem janela e página real com banco simulado, usados pelos testes de exportação e de colunas.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { start } from './server.mjs';

const { stamp } = createRequire(import.meta.url)('../../export-report.js');
export const out = resolve(process.argv[2] || join(tmpdir(), 'tempest-exportar'));
export const part = process.argv[3];
mkdirSync(out, { recursive: true });
const browserPath = [process.env.BROWSER_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(path => path && existsSync(path));
const profile = mkdtempSync(join(tmpdir(), 'tempest-exportar-perfil-'));
const server = await start(0);
export const base = `http://127.0.0.1:${server.address().port}`;
export const sleep = ms => new Promise(done => setTimeout(done, ms));
const results = [];
export const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'ok   ' : 'FALHA'} ${name}${ok ? '' : `  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); };

const browser = spawn(browserPath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
const portFile = join(profile, 'DevToolsActivePort'); // o navegador escreve aqui a porta e o endereço
for (let n = 0; n < 200 && !existsSync(portFile); n += 1) await sleep(50);
if (!existsSync(portFile)) { browser.kill(); console.error('O navegador não abriu.'); process.exit(1); }
await sleep(100);
const wsUrl = `ws://127.0.0.1:${readFileSync(portFile, 'utf8').trim().split('\n').join('')}`;
const socket = new WebSocket(wsUrl);
await new Promise(done => { socket.onopen = done; });
let sequence = 0;
const waiting = new Map();
const events = [];
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) { const { done, fail } = waiting.get(message.id); waiting.delete(message.id); message.error ? fail(new Error(message.error.message)) : done(message.result); } else events.push(message);
};
export const cdp = (method, params = {}, sessionId) => new Promise((done, fail) => { const id = ++sequence; waiting.set(id, { done, fail }); socket.send(JSON.stringify({ id, method, params, sessionId })); });

export async function openPage({ path = '/', region = 'METRO', scenario = 'pequeno', theme = 'light', mobile = false, width = 1366, height = 768 } = {}) {
  const { browserContextId } = await cdp('Target.createBrowserContext');
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => cdp(method, params, sessionId);
  await Promise.all([send('Page.enable'), send('Runtime.enable'), send('Log.enable'), send('Emulation.setFocusEmulationEnabled', { enabled: true }),
    send('Emulation.setDeviceMetricsOverride', mobile ? { width: mobile === true ? 390 : mobile, height: 844, deviceScaleFactor: 2, mobile: true } : { width, height, deviceScaleFactor: 1, mobile: false }),
    send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile })]);
  const setup = `if (location.protocol === 'http:' && !sessionStorage.getItem('__pronto')) {
    localStorage.setItem('__cenario', ${JSON.stringify(scenario)}); localStorage.setItem('tempest.theme.v1', ${JSON.stringify(theme)});
    localStorage.setItem('atendimentos.region.v1', ${JSON.stringify(region)}); localStorage.setItem('atendimentos.region.user.v1.user-1', ${JSON.stringify(region)});
    sessionStorage.setItem('atendimentos.tab', 'T1'); sessionStorage.setItem('atendimentos.view.v1.user-1', 'report'); sessionStorage.setItem('__pronto', '1'); }
    window.print = () => { window.__print = (window.__print || 0) + 1; };`;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: setup });
  await send('Page.navigate', { url: base + path });
  const opener = mobile ? '#open-export-mobile' : '#open-export';
  const page = {
    send, mobile,
    async eval(code) {
      const result = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    },
    async until(code, label, ms = 10000) {
      const end = Date.now() + ms;
      while (Date.now() < end) { try { if (await page.eval(`Boolean(${code})`)) return; } catch { /* carregando */ } await sleep(50); }
      throw new Error(`tempo esgotado: ${label || code}`);
    },
    async key(key, modifiers = 0, code = key, keyCode = { Escape: 27, Enter: 13, Tab: 9, ' ': 32, z: 90 }[key]) {
      const text = { Enter: '\r', ' ': ' ' }[key];
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers, windowsVirtualKeyCode: keyCode, ...(text ? { text } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode: keyCode });
    },
    async shot(name) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64')); },
    async pdf(name) { const { data } = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true }); writeFileSync(join(out, `${name}.pdf`), Buffer.from(data, 'base64')); },
    errors: () => events.filter(event => event.sessionId === sessionId && (event.method === 'Runtime.exceptionThrown' || (event.method === 'Log.entryAdded' && event.params.entry.level === 'error' && !/sw\.js|open-meteo/.test(event.params.entry.url + event.params.entry.text)))).map(event => event.params.exceptionDetails?.exception?.description || event.params.entry?.text + ' ' + event.params.entry?.url),
    // Durante a animação da pasta a página não recebe cliques.
    settled: () => page.until(`!document.getAnimations({ subtree: true }).some(item => item.effect?.pseudoElement?.startsWith('::view-transition')) && document.documentElement.scrollWidth === document.documentElement.clientWidth`, 'fim da animação da pasta'),
    close: () => cdp('Target.disposeBrowserContext', { browserContextId }),
    panel: async () => {
      if (!await page.eval(`document.querySelector('${opener}').getClientRects().length`)) throw new Error('botão Exportar não aparece');
      await page.eval(`document.querySelector('${opener}').focus()`);
      await page.key('Enter');
      await page.until(`document.querySelector('#export-dialog').open && document.querySelector('#export-dialog').getAttribute('aria-busy') === 'false'`, 'painel');
      await sleep(250);
    },
    pick: values => page.eval(`(() => { const wanted = ${JSON.stringify(values)}; for (const input of document.querySelectorAll('#export-regions .export-list input')) if (input.checked !== wanted.includes(input.value)) input.click(); })()`),
    run: () => page.eval(`document.querySelector('#export-run').textContent`),
    print: async name => {
      await page.eval(`document.querySelector('#export-run').click()`);
      await page.until(`window.__print && document.querySelector('#export-document')`, 'documento');
      page.text = await page.eval(`document.querySelector('#export-document').shadowRoot.textContent.length`);
      page.title = await page.eval('document.title');
      await send('Emulation.setEmulatedMedia', { media: 'print' });
      page.scheme = await page.eval(`getComputedStyle(document.documentElement).colorScheme`);
      await send('Emulation.setEmulatedMedia', { media: '' });
      await page.pdf(name);
      page.after = await page.eval(`({ doc: Boolean(document.querySelector('#export-document')), title: document.title, printing: 'printing' in document.documentElement.dataset })`);
    },
    // Tudo que a exportação não pode mudar.
    state: () => page.eval(`JSON.stringify({ local: { ...localStorage }, writes: __sim.writes.length, rows: document.querySelector('#records').innerText + [...document.querySelectorAll('#records input, #records textarea')].map(i => i.value).join('|'), order: [...document.querySelectorAll('#records tr')].map(r => r.dataset.order + r.hidden).join(), sort: [...document.querySelectorAll('#attendance-table thead th')].map(t => t.ariaSort).join(), pending: [...pendingChanges.keys()], search: document.querySelector('#search').value })`),
  };
  if (path.startsWith('/claro')) {
    await page.until(`document.querySelector('#region-setup-dialog[open]') && typeof loadReport === 'function'`, 'portal');
    await sleep(300);
    await page.eval(`document.querySelector('input[name="account-region"][value="${region}"]').click(); document.querySelector('#confirm-account-region').click()`);
  }
  await page.until(`document.body.dataset.auth === 'ready' && cloudLoaded && document.querySelectorAll('#records tr').length`, `abrir ${path}`);
  await page.until(`!document.querySelector('#region-setup-dialog[open]')`, 'pasta fechada');
  await sleep(path === '/' ? 700 : 1500);
  await page.settled();
  return page;
}

// Roda as partes, mostra o resultado e fecha o navegador e o servidor.
export async function finish(work) {
  try { await work(); } catch (error) { check('execução', false, error.stack); }
  console.log(`FIM ${results.filter(Boolean).length}/${results.length}  (${stamp(new Date()).text})  ${out}`);
  await cdp('Browser.close').catch(() => {});
  server.close();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* o navegador ainda segura a pasta temporária */ }
  process.exit(results.every(Boolean) ? 0 : 1);
}
