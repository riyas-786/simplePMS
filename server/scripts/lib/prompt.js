const readline = require('readline');

// Asks one question on the console. With { hidden: true } the typed letters show as * (passwords).
function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const tty = Boolean(process.stdin.isTTY);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: tty });

    if (hidden && tty) {
      process.stdout.write(question);
      rl._writeToOutput = (text) => {
        rl.output.write(/^[\x20-\x7e\u00a0-\uffff]+$/.test(text) ? '*'.repeat(text.length) : text);
      };
      rl.question('', (answer) => {
        rl.close();
        resolve(answer);
      });
    } else {
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
      });
    }
  });
}

module.exports = { ask };
