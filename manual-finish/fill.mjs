import * as B from './browser.mjs';
import fs from 'node:fs';
const raw = JSON.parse(fs.readFileSync('card.json','utf8'));
const c = (raw[0]||raw).card;
const num = String(c.number), cvc = String(c.cvc);
const exp = String(c.exp_month).padStart(2,'0') + String(c.exp_year).slice(-2);
await B.launch(process.argv[2]);
const P = B.__cdp;
// CSS-pixel coords derived from the modal screenshot
const at = async (x,y,label) => { await P.click(x,y); console.log('clicked', label); };
await at(655,368,'card number'); await P.insert(num);
await at(920,368,'cvc');         await P.insert(cvc);
await at(611,475,'expiration');  await P.insert(exp);
await at(875,475,'zip');         await P.insert('94111');
await at(496,542,'uncheck DashPass default');
fs.writeFileSync('shot.jpg', Buffer.from(await B.screenshot(),'base64'));
console.log('filled: card', num.slice(0,6)+'…'+num.slice(-4), 'exp', exp, 'zip 94111');
process.exit(0);
