// Author: Minakus
// Find an installed Chrome, Edge or Chromium and start it headless. Nothing is downloaded.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { connect } from './cdp.js';

export function candidates(platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const bases = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    const apps = ['Google\\Chrome\\Application\\chrome.exe',
      'Microsoft\\Edge\\Application\\msedge.exe', 'Chromium\\Application\\chrome.exe'];
    return apps.flatMap((app) => bases.map((base) => `${base}\\${app}`));
  }
  if (platform === 'darwin') {
    const apps = ['Google Chrome', 'Microsoft Edge', 'Chromium']
      .map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);
    return [...apps, ...apps.map((app) => `${env.HOME}${app}`)];
  }
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    'microsoft-edge'];
  return names.flatMap((name) => (env.PATH ?? '').split(delimiter).map((dir) => join(dir, name)));
}

export function findBrowser(explicit = process.env.SHOTNOTE_BROWSER, list = candidates()) {
  if (explicit) {
    if (existsSync(explicit)) return explicit;
    throw new Error(`browser not found at ${explicit}`);
  }
  const found = list.find((path) => existsSync(path));
  if (found) return found;
  throw new Error('No Chrome, Edge or Chromium found. Install one, or point to it with '
    + '--browser <path> or SHOTNOTE_BROWSER.');
}

export async function launch(path) {
  const profile = mkdtempSync(join(tmpdir(), 'shotnote-'));
  // Without --disable-sync Edge signs the new profile in, then shows its favourites bar during a capture.
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
    '--disable-sync', '--disable-background-networking', '--hide-scrollbars', '--disable-gpu',
    '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text',
    // A throwaway profile must not ask for the macOS Keychain or a Linux keyring: the prompt blocks the browser.
    '--use-mock-keychain', '--password-store=basic'];
  // Chromium refuses to sandbox as root (containers).
  if (process.getuid?.() === 0 || process.env.SHOTNOTE_NO_SANDBOX) args.push('--no-sandbox');
  const child = spawn(path, [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  // Not 'close': that also waits for helper processes that inherited stderr and outlive the browser.
  const exited = new Promise((done) => child.once('exit', done));
  const remove = () => rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  try {
    const endpoint = await new Promise((done, fail) => {
      let log = '';
      const give = (why) => fail(new Error(`could not start ${path}: ${why}\n${log.slice(-800)}`));
      const timer = setTimeout(give, 30000, 'no DevTools address after 30 s');
      child.on('error', (error) => { clearTimeout(timer); give(error.message); });
      child.on('exit', (code) => {
        clearTimeout(timer);
        // Its last words may still be in the pipe. 'close' says they are all here, unless a helper holds the pipe.
        const report = () => give(`it exited with code ${code}`);
        child.on('close', report);
        setTimeout(report, 1000).unref();
      });
      child.stderr.on('data', (chunk) => {
        log = (log + chunk).slice(-4000);
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(log);
        if (match) { clearTimeout(timer); done(match[1]); }
      });
    });
    const cdp = await connect(endpoint);
    return {
      cdp,
      async close() {
        // A browser that hangs does not answer this either. Healthy ones were gone within 0.8 s.
        const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
        cdp.send('Browser.close').catch(() => child.kill());
        await exited;
        clearTimeout(timer);
        child.stderr.destroy();
        // Windows may hold the profile for a moment; a leftover temp folder is not a failure.
        try { remove(); } catch (error) { console.warn(`could not delete ${profile}: ${error.code}`); }
      },
    };
  } catch (error) {
    child.kill();
    child.stderr.destroy();
    try { remove(); } catch { console.warn(`could not delete ${profile}`); }
    throw error;
  }
}
