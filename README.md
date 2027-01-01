# Pizza Agent

An agent that orders a pizza on DoorDash and pays for it with a single-use
virtual card. Given one sentence, it configures the order, reads the total off
the checkout page, and asks a human to approve a card that works once, for
exactly that amount.

It was built from scratch on a 90-minute clock at AlphaSignal's Pizza Agent
Challenge (August 6, 2026) and took second place and $1,500. The pizza arrived
in 17 minutes. Brave, which supplied the search API for the event,
[wrote it up](https://brave.com/blog/alphasignal-hackathon/).

**[The full story, on prestonkwei.com](https://prestonkwei.com/projects/pizza-agent?utm_source=github&utm_medium=readme&utm_campaign=pizza)**

This README is the engineering version, including an honest account of which
steps were the agent's and which were not. See
[What actually happened](#what-actually-happened).

## The brief

> Order a pepperoni + jalapeño pizza to 3 Embarcadero Center, San Francisco.
> Fastest box through the door wins.

## How it works

```
agent.mjs ── Claude Agent SDK (query loop, autonomous, maxTurns=120)
   │
   ├── mcp: "pizza-ops"  (in-process SDK MCP server)
   │     ├── browser_goto / browser_read / browser_click
   │     ├── browser_type / browser_find / browser_scroll / browser_screenshot
   │     ├── authorize_payment   ── link-cli spend-request create → virtual card
   │     └── report_outcome      ── link-cli report
   │
   └── browser.mjs ── raw Chrome DevTools Protocol over Node's built-in WebSocket
                       └── dedicated Chrome, seeded with the user's cookie jar
```

### Three decisions that mattered

**1. Raw CDP instead of Playwright.** Chrome 151 against playwright-core 1.62
threw `Browser context management is not supported` on `connectOverCDP`. Rather
than chase a version match on a 90-minute clock, `browser.mjs` speaks CDP
directly over Node's global `WebSocket`. Three domains (`Page`, `Runtime`,
`Input`) cover everything: navigate, evaluate, real mouse and key events. There
are no browser dependencies at all.

**2. Cookie transplant for session reuse.** My everyday Chrome had the DoorDash
login but no debugging port, and Chrome only accepts `--remote-debugging-port`
at launch. Restarting it mid-contest was not an option. Instead, `Cookies`,
`Local State`, `Login Data` and `Preferences` are copied into a throwaway
profile, and the agent launches its own Chrome against that. Same machine and
same user means the macOS Keychain still decrypts the cookie jar, so the
session carries over and the everyday browser is never touched.

**3. Element refs, not coordinates.** `browser_read` tags every visible
interactive element with `data-pz="N"` and returns a compact list alongside the
page text. The model answers `[47]` instead of guessing pixels, then the driver
dispatches a native `Input.dispatchMouseEvent` at that element's centre, so
React handlers fire exactly as they would for a person. Typing goes through
`Input.insertText` plus a native setter-based clear, which controlled inputs
accept.

### Payment

The agent never sees a real card. At checkout it calls `authorize_payment` with
the total it read off the page. `link-cli` creates a spend request, the human
approves it in their Link wallet, and a single-use virtual card scoped to that
amount and merchant comes back. A hard cap (`maxCents`) is enforced in-process
before the request is even made. That approval is the one human gate in the
run.

## Run it

This is contest code, kept as it ran. The mission (item, address, dropoff
note, spending cap) is hardcoded in `MISSION` at the top of `agent.mjs`, and
**a run spends real money**: every `authorize_payment` call creates a real
spend request. Read the code and edit `MISSION` before you run it.

You need:

- macOS with Google Chrome (the path is hardcoded in `browser.mjs`)
- Node 22 or newer, for the built-in `WebSocket`
- A Claude Code login, which the Agent SDK uses for auth
- Link's `link-cli` on your `PATH`, signed in, with a payment method
- A Chrome profile at `../chrome-profile` (one level above this folder) that is
  signed in to DoorDash with the delivery address set. Copying `Cookies`,
  `Local State`, `Login Data` and `Preferences` from your own profile does it.

```bash
npm install
export LINK_PAYMENT_METHOD_ID=csmrpd_...   # from: link-cli payment-methods list
node agent.mjs
```

## Files

| File | Role |
|---|---|
| `agent.mjs` | Mission spec, tool definitions, agent loop |
| `browser.mjs` | CDP driver: launch, navigate, snapshot, click, type |
| `manual-finish/` | The scripts a human used to finish checkout by hand (see below) |
| `card.json` | Virtual card credentials, written at run time. Gitignored and single-use |

## What actually happened

Run of record: **the agent configured the order and authorized payment; a
human picked the restaurant and clicked the final three buttons.**

**The restaurant was not the agent's choice.** A human ranked DoorDash's 854
pizza results by ETA beforehand and hardcoded the winner into the system prompt
("Joyride Pizza (0.3 mi, ~19 min) is the current leader"). The agent loaded the
DoorDash home page once and clicked straight through to that store. It never
ran a search and never applied a sort.

What the agent did on its own, once inside the store: opened the pepperoni
item, inspected the menu and determined no pizza carried both required
toppings, added jalapeño as a customization, selected the size, added to cart,
advanced to checkout, chose "Meet at a location", typed the dropoff
instructions, set a 20% tip, read the live order total off the page, and called
`authorize_payment` to mint a real single-use virtual card. When its first
jalapeño click collapsed the option group instead of registering, it noticed
and re-expanded the section without help.

**Then it stopped, and never placed the order.** DoorDash renders card fields
inside a cross-origin Stripe iframe. `browser_read` tags elements by walking
the top document, so those inputs were invisible to it: no `data-pz` ref meant
nothing to click. A human finished the last three steps (fill card, Add Card,
Place Order) using the scripts in `manual-finish/`, which click fixed pixel
coordinates derived from one screenshot. Those coordinates assume a 1500x1000
window at 2x DPR and are not robust.

### The fix

Native CDP input events (`Input.dispatchMouseEvent`, `Input.insertText`) cross
iframe boundaries where DOM queries cannot, which is why the manual finish
worked. Exposing them to the model as `browser_click_at(x, y)` and
`browser_type_at(x, y, text)`, with a prompt rule to fall back to
screenshot-and-click when a payment form shows no card fields, closes the gap.
That is not implemented here.

### Other known rough edges

- `authorize_payment` did not write its credential file on the first call,
  sending the agent into one retry (about 40 seconds lost). Only one spend
  request was ever created.
- Re-running is not idempotent: the DoorDash cart and any saved card persist
  server-side, so a second run meets a different checkout UI.
- There is no dry-run mode.

## Restaurant discovery (Brave Search API)

Local restaurant discovery ran on the Brave Search API, using the key Brave
provided to all entrants. Two queries, both during recon, before the agent
existed.

**Query 1**, `pizza delivery near 3 Embarcadero Center San Francisco 94111 order online`,
surfaced Gochees Pizza at 2 Embarcadero Center as the top result: the building
physically adjacent to the venue, ground floor at Clay St, roughly a 200-foot
walk. On paper the ideal answer. Pulling their site showed hours of Mon-Fri
9:00am-2:30pm against a 6:30pm start. A weekday lunch counter, closed for
hours. Eliminated.

**Query 2** checked the national chains. No Domino's anywhere in the Financial
District (nearest is 3116 Noriega, across the city, far outside any delivery
radius). Amici's East Coast Pizzeria's closest location is 1200 Market, over a
mile out. Both eliminated.

**Net effect: Brave removed three candidates in about ninety seconds and
returned no usable restaurant.** That is a real contribution. The Gochees
result was tempting enough that sending the agent at a closed storefront was
the likely failure mode, and Brave is what caught it.

It could not produce the winner, and the reason is structural: static web
results carry proximity but not "open right now" and not how fast a courier can
actually arrive. Those are live facts. The final pick came from DoorDash's own
ETA sort across 854 stores, where Joyride Pizza surfaced at 0.3 mi and 19 min.

## What the pizza cost

Ordered 6:42 PM, delivered 6:59 PM. That is 17 minutes door to door, beating
the 19-minute estimate.

| Line | Amount |
|---|---|
| 1x "02) YOLO 'Roni Pepperoni", Regular, + Jalapeño | $28.00 |
| Regulatory bag fee | $0.25 |
| Delivery fee ($0.49, waived by DashPass) | $0.00 |
| Service fee ($4.20, reduced by DashPass) | $1.99 |
| Estimated tax | $2.86 |
| Promotional discount (25% off $12+) | -$7.00 |
| **Subtotal before tip** | **$26.10** |
| Dasher tip (~20%) | $5.25 |
| **Total charged** | **$31.35** |

Sticker price before DashPass and deals was $41.05, so $9.70 was saved
automatically. The jalapeño customization accounted for $2.00 of the $28.00
item price.

Payment ran on a single-use Link virtual card (Visa ...4968) minted by the
agent for exactly $31.35 at this merchant, funded by a Visa Debit. The card is
scoped to that amount and merchant and cannot be reused. The account's own
default card was never touched.

## Built by

I'm [Preston Kwei](https://prestonkwei.com/?utm_source=github&utm_medium=readme&utm_campaign=pizza).
I build AI agents that do things in the real world, and the infrastructure
they run on.

- [Pizza Agent, the full story](https://prestonkwei.com/projects/pizza-agent?utm_source=github&utm_medium=readme&utm_campaign=pizza)
- [How to let an AI agent spend money safely](https://prestonkwei.com/notes/ai-agent-spending-approval?utm_source=github&utm_medium=readme&utm_campaign=pizza)
- [Does DoorDash accept virtual cards?](https://prestonkwei.com/notes/doordash-virtual-card?utm_source=github&utm_medium=readme&utm_campaign=pizza)
- [The agents that run my day](https://prestonkwei.com/ai-agents?utm_source=github&utm_medium=readme&utm_campaign=pizza)
- [New essays by email](https://prestonkwei.com/subscribe?utm_source=github&utm_medium=readme&utm_campaign=pizza)
- [Get in touch](https://prestonkwei.com/contact?utm_source=github&utm_medium=readme&utm_campaign=pizza)
  if you want an agent like this built
