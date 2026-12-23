#!/usr/bin/env node
// Author: Minakus
if (typeof WebSocket !== 'function') {
  console.error(`shotnote needs Node.js 22 or newer (this is ${process.version}).`);
  process.exit(2);
}
const { main } = await import('../src/cli.js');
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`shotnote: ${error.message}`);
  process.exitCode = 2;
}
