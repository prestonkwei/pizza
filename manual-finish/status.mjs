import * as B from './browser.mjs';
import fs from 'node:fs';
await B.launch(process.argv[2]);
const s = await B.snapshot();
const txt = s.split('--- INTERACTIVE')[0];
console.log(txt.slice(0, 2000));
fs.writeFileSync('shot.jpg', Buffer.from(await B.screenshot(),'base64'));
process.exit(0);
