// Author: Minakus
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { findBrowser, launch } from './browser.js';
import { duplicates, loadShots, outputs, runFile } from './run.js';

const HELP = `shotnote - retake the screenshots in your README

Usage: shotnote [options] [file.md ...]        (default: README.md)

A recipe sits right above its image:
  <!-- shot url=./demo.html selector=".card" width=900 dark -->
  ![Card](docs/card.png)

Options
  --check             write nothing; exit 1 if a picture is out of date
  --dry-run           list what would be captured, without a browser
  --only <text>       only images whose path contains <text>
  --tolerance <n%>    changed pixels allowed by --check (default 0.002%)
  --threshold <0-255> channel difference that counts as changed (default 32)
  --timeout <ms>      per page load and wait (default 15000)
  --browser <path>    Chrome, Edge or Chromium (or set SHOTNOTE_BROWSER)
  -h, --help          -v, --version

Recipe options
  url=  term=  selector=  width=  height=  scale=  full  dark  title=
  wait=<ms|selector>  click=<selector>  type="<selector>=<text>"

Exit codes: 0 fine, 1 out of date (--check), 2 error.`;

const COLORS = { ok: 32, wrote: 36, stale: 33, error: 31 };

function number(value, name, min, max) {
  if (value === undefined) return undefined;
  const result = Number(value.replace(/%$/, ''));
  if (!(value.trim() && result >= min && result <= max)) {
    throw new Error(`--${name} must be a number from ${min} to ${max}`);
  }
  return result;
}

export async function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: {
    check: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, only: { type: 'string' },
    tolerance: { type: 'string' }, threshold: { type: 'string' }, timeout: { type: 'string' },
    browser: { type: 'string' }, help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean', short: 'v' },
  } });
  if (values.help) return console.log(HELP), 0;
  if (values.version) {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return console.log(pkg.version), 0;
  }
  const tolerance = number(values.tolerance, 'tolerance', 0, 100);
  const options = {
    check: values.check ?? false,
    tolerance: tolerance === undefined ? undefined : tolerance / 100,
    threshold: number(values.threshold, 'threshold', 0, 255),
    timeout: number(values.timeout, 'timeout', 100, 120000),
  };

  const count = { ok: 0, wrote: 0, stale: 0, error: 0 };
  const color = process.env.FORCE_COLOR ? true : process.stdout.isTTY && !process.env.NO_COLOR;
  const report = (kind, name, detail) => {
    count[kind]++;
    const label = color ? `\x1b[${COLORS[kind]}m${kind.padEnd(6)}\x1b[0m` : kind.padEnd(6);
    console.log(`${label} ${name}${detail ? `  ${color ? `\x1b[2m${detail}\x1b[0m` : detail}` : ''}`);
  };

  const files = positionals.length ? positionals : ['README.md'];
  const loaded = [];
  for (const file of new Set(files.map((name) => resolve(name)))) {
    try {
      loaded.push(await loadShots(relative(process.cwd(), file) || file, values.only));
    } catch (error) {
      const name = relative(process.cwd(), file) || file;
      report('error', name, error.code === 'ENOENT' ? 'file not found' : error.message);
    }
  }
  const total = loaded.reduce((sum, item) => sum + item.shots.length, 0);
  if (!total) {
    // Exit 2 on purpose: a CI check must not pass because the recipes went missing.
    if (!count.error) console.error(`no shot recipes found in ${files.join(', ')}`
      + (values.only ? ` matching "${values.only}"` : '') + ' (see --help)');
    return 2;
  }

  const clashes = duplicates(loaded);
  if (clashes.length) {
    for (const [name, message] of clashes) report('error', name, message);
    return 2; // before any picture is touched
  }
  for (const { file, all } of loaded) if (!all.length) console.log(`note: no shot recipes in ${file}`);

  if (values['dry-run']) {
    for (const { file, shots } of loaded) {
      for (const shot of shots) {
        try {
          const names = outputs(shot, file).map((target) => target.name);
          console.log(`${file}:${shot.line}  ${shot.url ?? shot.term} -> ${names.join(', ')}`);
        } catch (error) {
          report('error', shot.image.light, `${error.message} (${file}:${shot.line})`);
        }
      }
    }
    return count.error ? 2 : 0;
  }

  const browser = await launch(findBrowser(values.browser));
  try {
    for (const item of loaded) {
      if (item.shots.length) await runFile(item, { ...options, cdp: browser.cdp, report });
    }
  } finally {
    await browser.close();
  }
  const summary = Object.entries(count).filter(([, n]) => n).map(([kind, n]) => `${n} ${kind}`);
  console.log(summary.join(', '));
  if (count.stale) console.log('Run shotnote without --check to retake, then commit the images.');
  return count.error ? 2 : count.stale ? 1 : 0;
}
