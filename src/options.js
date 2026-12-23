// Author: Minakus
// The words after `shot` in a recipe: url=./demo.html selector=".card" dark

const NUMBERS = { width: [1280, 100, 4000], height: [800, 100, 4000], scale: [2, 1, 4] };
const STRINGS = ['url', 'term', 'selector', 'title'];
const STEPS = ['wait', 'click', 'type'];
const FLAGS = ['dark', 'full'];
const TOKEN = /\s*([a-z]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s"']\S*)))?(?=\s|$)/y;

export function parseOptions(text) {
  const src = text.trim();
  const shot = { steps: [], dark: false, full: false };
  for (const [key, [value]] of Object.entries(NUMBERS)) shot[key] = value;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(src);
    if (!match) throw new Error(`cannot read options near: ${src.slice(at).trim()}`);
    const key = match[1];
    const value = match[2] ?? match[3] ?? match[4];
    if (FLAGS.includes(key)) {
      if (value !== undefined) throw new Error(`${key} takes no value`);
      shot[key] = true;
      continue;
    }
    if (!(key in NUMBERS) && !STRINGS.includes(key) && !STEPS.includes(key)) {
      throw new Error(`unknown option: ${key}`);
    }
    if (!value) throw new Error(`${key} needs a value, for example ${key}=...`);
    if (key in NUMBERS) {
      const [, min, max] = NUMBERS[key];
      const number = Number(value);
      if (!Number.isInteger(number) || number < min || number > max) {
        throw new Error(`${key} must be a whole number from ${min} to ${max}`);
      }
      shot[key] = number;
    } else if (STEPS.includes(key)) {
      shot.steps.push(parseStep(key, value));
    } else {
      shot[key] = value;
    }
  }
  if (!shot.url === !shot.term) throw new Error('a recipe needs url=... or term=... (not both)');
  return shot;
}

function parseStep(kind, value) {
  if (kind === 'wait' && /^\d+$/.test(value)) {
    if (Number(value) > 30000) throw new Error('wait is limited to 30000 ms');
    return { kind, ms: Number(value) };
  }
  if (kind !== 'type') return { kind, selector: value };
  // Split at the first "=" that is not inside [attr=value].
  const match = /^((?:\[[^\]]*\]|[^=[])+)=([\s\S]*)$/.exec(value);
  if (!match) throw new Error('type needs selector=text, for example type="#search=tide"');
  return { kind, selector: match[1], text: match[2] };
}
