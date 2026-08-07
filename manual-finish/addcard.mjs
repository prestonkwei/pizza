import * as B from './browser.mjs';
import fs from 'node:fs';
await B.launch(process.argv[2]);
await B.__cdp.click(885, 606);            // Add Card
await new Promise(r => setTimeout(r, 6000));
fs.writeFileSync('shot.jpg', Buffer.from(await B.screenshot(),'base64'));
console.log('add card clicked');
process.exit(0);
