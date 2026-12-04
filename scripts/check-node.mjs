// Fails early with a clear message when Node.js is too old. Plain JavaScript on purpose:
// it must run before anything is compiled.
const MIN = [24, 15, 0];
const current = process.versions.node.split('.').map(Number);
const ok =
  current[0] > MIN[0] ||
  (current[0] === MIN[0] &&
    (current[1] > MIN[1] || (current[1] === MIN[1] && current[2] >= MIN[2])));
if (!ok) {
  console.error(
    `CareerPilot needs Node.js ${MIN.join('.')} or later (you have ${process.version}).\n` +
      'Install the current LTS (24.x or 26.x) from https://nodejs.org and run "npm run setup" again.',
  );
  process.exit(1);
}
