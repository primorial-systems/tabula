/**
 * Browser-level test: drive real Chromium over CDP, open the app, click the
 * 'hello' sample chip, and capture console errors + exceptions + the
 * rendered transcript — exactly what the user sees.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const CHROME =
  process.env.CHROME_BIN ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('no CDP target');
}

async function main() {
  const wsUrl = await getTarget();
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (raw) => {
    const msg = JSON.parse(raw.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.exceptionThrown' || msg.method === 'Runtime.consoleAPICalled' || msg.method === 'Log.entryAdded') {
      events.push(msg);
    }
  };
  const call = (method, params = {}) =>
    new Promise((resolve) => {
      const callId = ++id;
      pending.set(callId, resolve);
      ws.send(JSON.stringify({ id: callId, method, params }));
    });

  await call('Runtime.enable');
  await call('Log.enable');
  await call('Page.enable');
  await call('Network.enable');
  const network = [];
  ws.onmessage = (raw) => {
    const msg = JSON.parse(raw.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Network.responseReceived' || msg.method === 'Network.requestWillBeSent') {
      network.push(msg);
    } else if (msg.method === 'Runtime.exceptionThrown' || msg.method === 'Runtime.consoleAPICalled' || msg.method === 'Log.entryAdded') {
      events.push(msg);
    }
  };
  await call('Page.navigate', { url: 'http://localhost:5173/' });
  await sleep(5000); // app boot + server probe

  // Click the 'hello' sample chip.
  await call('Runtime.evaluate', {
    expression: `(() => {
      const buttons = [...document.querySelectorAll('button')];
      const chip = buttons.find((b) => b.textContent.trim() === 'hello');
      if (!chip) return 'NO CHIP FOUND';
      chip.click();
      return 'CLICKED';
    })()`,
    returnByValue: true
  });
  await sleep(4000);

  const body = await call('Runtime.evaluate', {
    expression: 'document.body.innerText',
    returnByValue: true
  });
  const store = await call('Runtime.evaluate', {
    expression: 'localStorage.getItem("tabula.conversations.v1")',
    returnByValue: true
  });
  const active = await call('Runtime.evaluate', {
    expression: 'localStorage.getItem("tabula.conversations.active.v1")',
    returnByValue: true
  });

  console.log('=== PAGE TEXT ===');
  console.log(body.result?.result?.value ?? '(no text)');
  console.log('=== STORED TRANSCRIPT ===');
  console.log(store.result?.result?.value ?? '(none)');
  console.log('=== ACTIVE ID ===');
  console.log(active.result?.result?.value ?? '(none)');
  const transcript = await call('Runtime.evaluate', {
    expression: `(() => {
      const bubbles = [...document.querySelectorAll('[class*=max-w-\\[80]'), ...document.querySelectorAll('.whitespace-pre-wrap')].map((n) => n.innerText);
      return JSON.stringify(bubbles);
    })()`,
    returnByValue: true
  });
  console.log('=== TRANSCRIPT BUBBLES ===');
  console.log(transcript.result?.result?.value ?? '(none)');
  console.log('=== NETWORK (api requests) ===');
  for (const event of network) {
    if (event.method === 'Network.requestWillBeSent') {
      const u = event.params.request.url;
      if (u.includes('/api/')) console.log('REQ', event.params.request.method, u, event.params.request.postData ?? '');
    } else if (event.method === 'Network.responseReceived') {
      const u = event.params.response.url;
      if (u.includes('/api/')) console.log('RES', event.params.response.status, u);
    }
  }
  console.log('=== EXCEPTIONS / ERRORS ===');
  for (const event of events) {
    if (event.method === 'Runtime.exceptionThrown') {
      const d = event.params.exceptionDetails;
      console.log('EXCEPTION:', d.exception?.description ?? d.text);
      console.log('  at:', d.stackTrace?.callFrames?.slice(0, 3).map((f) => `${f.functionName ?? ''} ${f.url}:${f.lineNumber}`).join(' | '));
    } else if (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error') {
      console.log('CONSOLE ERROR:', event.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    } else if (event.method === 'Log.entryAdded' && event.params.entry.level === 'error') {
      console.log('LOG ERROR:', event.params.entry.text, '|', event.params.entry.url ?? '');
    }
  }

  const screenshot = await call('Page.captureScreenshot', { format: 'png' });
  if (screenshot.result?.data) {
    writeFileSync('/tmp/tabula-chat-browser.png', Buffer.from(screenshot.result.data, 'base64'));
    console.log('SCREENSHOT: /tmp/tabula-chat-browser.png');
  }
  ws.close();
  chrome.kill();
  process.exit(0);
}

main().catch((error) => {
  console.error('TEST HARNESS FAILURE:', error);
  chrome.kill();
  process.exit(1);
});
