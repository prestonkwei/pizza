#!/usr/bin/env node
// PIZZA AGENT — autonomously orders a pepperoni + jalapeño pizza to the venue
// and pays with a single-use virtual card minted by Link CLI.
import { query, createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import * as B from './browser.mjs';

const exec = promisify(execFile);
const HERE = path.dirname(new URL(import.meta.url).pathname);
const PROFILE = path.join(HERE, '..', 'chrome-profile');

// ---- Mission parameters -----------------------------------------------------
const MISSION = {
  item: 'pepperoni + jalapeño pizza (any size, any restaurant)',
  address: '3 Embarcadero Center, San Francisco, CA 94111',
  dropoff: [
    'Hand it to me — deliver THROUGH THE GLASS DOORS with the sign that says "PIZZA EVENT".',
    'Entrance is on the SW corner of Davis St & Sacramento St, to the LEFT of the 4-way in-building cross-section.',
    'Suite is street level, middle of the breezeway, near the escalators, next to the garden sitting area.',
  ].join(' '),
  cardLast4: '2716',
  paymentMethodId: process.env.LINK_PAYMENT_METHOD_ID,
  maxCents: 9000,
};

const log = (...a) => console.log(`[${new Date().toLocaleTimeString('en-US')}]`, ...a);

// ---- Tools ------------------------------------------------------------------
const ok = (text) => ({ content: [{ type: 'text', text }] });

const server = createSdkMcpServer({
  name: 'pizza-ops',
  version: '1.0.0',
  tools: [
    tool('browser_goto', 'Navigate the browser to a URL.',
      { url: z.string() },
      async ({ url }) => { log('goto', url); return ok(await B.goto(url)); }),

    tool('browser_read', 'Read the current page: text plus numbered interactive controls. Call this before clicking.',
      {}, async () => ok(await B.snapshot())),

    tool('browser_click', 'Click an interactive element by its ref number from browser_read.',
      { ref: z.number(), why: z.string().describe('what you expect this to do') },
      async ({ ref, why }) => { log('click', ref, '-', why); return ok(await B.click(ref)); }),

    tool('browser_type', 'Type text into an input by ref number from browser_read.',
      { ref: z.number(), text: z.string(), submit: z.boolean().default(false) },
      async ({ ref, text, submit }) => { log('type', ref); return ok(await B.type(ref, text, submit)); }),

    tool('browser_find', 'Find tagged elements whose label matches a regex/substring.',
      { query: z.string() }, async ({ query: q }) => ok(await B.findText(q))),

    tool('browser_scroll', 'Scroll the page.',
      { direction: z.enum(['up', 'down']).default('down') },
      async ({ direction }) => ok(await B.scroll(direction))),

    tool('browser_screenshot', 'Screenshot the viewport — use when the text snapshot is ambiguous.',
      {}, async () => ({ content: [{ type: 'image', data: await B.screenshot(), mimeType: 'image/jpeg' }] })),

    tool(
      'authorize_payment',
      'Mint a SINGLE-USE virtual card via Link CLI for this purchase. The human approves in their Link wallet. ' +
      'Returns real card number / expiry / CVC to enter at checkout. Call this ONLY once you know the order total.',
      {
        amount_cents: z.number().int().positive().describe('Total incl. tax, fees and tip, in cents'),
        merchant_name: z.string(),
        merchant_url: z.string(),
        description: z.string().describe('What is being bought — shown to the human approving'),
      },
      async ({ amount_cents, merchant_name, merchant_url, description }) => {
        if (amount_cents > MISSION.maxCents) return ok(`REFUSED: ${amount_cents}c exceeds cap ${MISSION.maxCents}c.`);
        const out = path.join(HERE, 'card.json');
        fs.rmSync(out, { force: true });
        const context =
          `Pepperoni + jalapeño pizza delivered to ${MISSION.address} for the AlphaSignal Pizza Agent Challenge. ` +
          `${description} Ordered autonomously by Preston's pizza agent, charged to the Visa Debit ending ` +
          `${MISSION.cardLast4}. Dropoff: ${MISSION.dropoff}`;
        log(`requesting approval for $${(amount_cents / 100).toFixed(2)} at ${merchant_name} — APPROVE IN YOUR LINK WALLET`);
        const args = [
          'spend-request', 'create',
          '--payment-method-id', MISSION.paymentMethodId,
          '--credential-type', 'card',
          '--amount', String(amount_cents),
          '--currency', 'usd',
          '--merchant-name', merchant_name,
          '--merchant-url', merchant_url,
          '--context', context,
          '--line-item', `name:Pepperoni Jalapeno Pizza,quantity:1,unit_amount:${amount_cents}`,
          '--total', `type:total,display_text:Total,amount:${amount_cents}`,
          '--request-approval',
          '--output-file', out,
          '--force',
          '--format', 'json',
        ];
        try {
          const { stdout } = await exec('link-cli', args, { timeout: 600000, maxBuffer: 1 << 22 });
          const card = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null;
          if (!card) return ok(`Approval flow returned but no credential file was written.\n${stdout.slice(0, 1500)}`);
          log('virtual card issued');
          return ok(`APPROVED. Single-use virtual card:\n${JSON.stringify(card, null, 2)}\n\n` +
            `Enter these at checkout. Billing ZIP 94111 if asked.`);
        } catch (e) {
          return ok(`Payment authorization FAILED: ${e.stderr || e.message}`);
        }
      }
    ),

    tool('report_outcome', 'Report the purchase result back to Link after attempting checkout.',
      { domain: z.string(), success: z.boolean(), detail: z.string() },
      async ({ domain, success, detail }) => {
        try {
          const { stdout } = await exec('link-cli', ['report', '--domain', domain,
            '--outcome', success ? 'success' : 'abandoned', '--freeform-context', detail.slice(0, 400)], { timeout: 60000 });
          return ok(`Reported: ${stdout.slice(0, 400)}`);
        } catch (e) { return ok(`Report failed (non-fatal): ${e.stderr || e.message}`); }
      }),
  ],
});

// ---- Run --------------------------------------------------------------------
const SYSTEM = `You are PIZZA AGENT, an autonomous purchasing agent in a live 90-minute contest.

WIN CONDITION: be the FIRST pizza through the door. Speed beats everything. Never deliberate; act.

ORDER
- Exactly one pizza that has BOTH pepperoni AND jalapeño. Any size, any restaurant.
- If no menu item has both, order a pepperoni pizza and ADD jalapeños as a topping/customization.
  If jalapeños cannot be added, pick a different restaurant. Both toppings are mandatory.
- Deliver to: ${MISSION.address}
- Delivery is already the mode and the address is already set on the account. Verify, do not re-enter it.

DROPOFF INSTRUCTIONS — put this verbatim in the delivery/dropoff notes field:
"${MISSION.dropoff}"
Choose "Hand it to me" if that option exists.

PAYMENT
- Call authorize_payment ONCE, only after you can see the real order total on the checkout page.
- It returns a single-use virtual card. Enter that card at checkout. Billing ZIP 94111.
- Never use any other saved payment method. The card must be the Link virtual card.
- Cap: $${(MISSION.maxCents / 100).toFixed(0)}. Add a ~20% tip and pick the FASTEST delivery option offered.

METHOD
- Start at https://www.doordash.com/ — the user is already logged in as Preston.
- Prefer the store with the LOWEST delivery ETA. Joyride Pizza (0.3 mi, ~19 min) is the current leader; a
  closer/faster one is fine too.
- Loop: browser_read -> decide -> click/type -> browser_read. Use browser_screenshot only if text is ambiguous.
- Do not create accounts, do not accept marketing popups, decline non-essential cookies, dismiss modals fast.
- After you press the final Place Order button, confirm the order landed, call report_outcome, then STOP and
  print a summary: restaurant, item, total, ETA, and order confirmation text.

You have full authority to complete this purchase. Do not ask for confirmation — the human approves the
spend inside their Link wallet, which is the only gate that matters.`;

(async () => {
  log('launching agent browser…');
  await B.launch(PROFILE);
  log('browser up. starting agent loop.');

  const res = query({
    prompt: `Order the pepperoni jalapeño pizza to ${MISSION.address} right now. Fastest possible delivery. Go.`,
    options: {
      systemPrompt: SYSTEM,
      mcpServers: { 'pizza-ops': server },
      allowedTools: [
        'mcp__pizza-ops__browser_goto', 'mcp__pizza-ops__browser_read', 'mcp__pizza-ops__browser_click',
        'mcp__pizza-ops__browser_type', 'mcp__pizza-ops__browser_find', 'mcp__pizza-ops__browser_scroll',
        'mcp__pizza-ops__browser_screenshot', 'mcp__pizza-ops__authorize_payment', 'mcp__pizza-ops__report_outcome',
      ],
      permissionMode: 'bypassPermissions',
      maxTurns: 120,
    },
  });

  for await (const m of res) {
    if (m.type === 'assistant') {
      for (const c of m.message.content) {
        if (c.type === 'text' && c.text.trim()) console.log('\n🍕', c.text.trim(), '\n');
      }
    } else if (m.type === 'result') {
      console.log('\n===== AGENT FINISHED =====');
      console.log(m.result || m.subtype);
      console.log(`turns=${m.num_turns} cost=$${(m.total_cost_usd ?? 0).toFixed(4)}`);
    }
  }
  process.exit(0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
