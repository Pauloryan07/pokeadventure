const fs = require('node:fs');
const base = 'C:/Users/pauli/AppData/Local/Temp/';
for (const [source, destination] of [
  ['codex-clipboard-5af4afc5-fd0b-4147-b6a4-644114846665.png', 'public/assets/gyms/lavaridge-interior.png'],
  ['codex-clipboard-912ea6e1-756d-458c-b817-5702ac1bfcff.png', 'public/assets/gyms/lavaridge-exterior.png'],
  ['codex-clipboard-fa233fcb-cb04-45de-bb29-89d32d572e77.png', 'public/assets/gyms/insignia-ira.png'],
  ['codex-clipboard-2866ead1-1ae3-4510-b37b-d5592ba62df5.png', 'public/assets/characters/kaien.png'],
]) fs.copyFileSync(base + source, destination);
const html = fs.readFileSync('C:/Users/pauli/.codex/attachments/901ee867-af31-47da-9a7d-6233b3a42654/Texto colado.txt', 'utf8');
const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'))
  .split('\n').filter(line => !line.includes('@import') && !line.includes('.k-start')).join('\n');
fs.writeFileSync('src/battle/kaienIntro.css', css);
