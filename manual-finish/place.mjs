import * as B from './browser.mjs';
import fs from 'node:fs';
await B.launch(process.argv[2]);
await B.__cdp.click(1130, 751);           // Place Order
await new Promise(r => setTimeout(r, 12000));
fs.writeFileSync('shot.jpg', Buffer.from(await B.screenshot(),'base64'));
console.log('URL:', await B.__cdp.url());
process.exit(0);
