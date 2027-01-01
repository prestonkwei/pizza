# Pizza Agent

**I gave an AI agent one sentence and a spending limit. Seventeen minutes after
the order went in, there was a pizza.**

> Order a pepperoni + jalapeño pizza to 3 Embarcadero Center, San Francisco.
> Fastest box through the door wins.

Built from scratch in 90 minutes at AlphaSignal's Pizza Agent Challenge. It won
second place and $1,500, and
[Brave wrote about it](https://brave.com/blog/alphasignal-hackathon/).

**[Read the full story on prestonkwei.com →](https://prestonkwei.com/projects/pizza-agent?utm_source=github&utm_medium=readme&utm_campaign=pizza)**

[![One sentence goes in: order a pepperoni and jalapeño pizza. One receipt comes out: delivered in 17 minutes, $31.35 total](docs/images/hero.png)](https://prestonkwei.com/projects/pizza-agent?utm_source=github&utm_medium=readme&utm_campaign=pizza&utm_content=hero)

## It reads the page like a list

Every button and field gets a number. The agent says "click 4", and a real mouse
click lands in the middle of it. No guessing at pixels.

![The pizza page with every control numbered. The agent reads the list and answers: click 4, for jalapeño](docs/images/reads.png)

## It never touches your real card

When the agent knows the total, it asks. You get a request on your phone with
the amount and the store, and you tap approve. Only then does it get a virtual
card, good for one purchase, at that store, for that amount. Ask for more than
the limit and it's refused before you're even bothered.

![An approval request on a phone for $31.35 at Joyride Pizza, next to the one-time card it creates](docs/images/approve.png)

## It works things out

No pizza on the menu had both toppings, so it opened the pepperoni and added
jalapeño. Its first click collapsed the topping list instead of selecting
anything. It noticed, opened the list again, and carried on. Nobody told it to.

## The receipt

| | |
|---|---|
| Ordered | 6:42 PM |
| Delivered | 6:59 PM |
| Total, with a 20% tip | $31.35 |
| Limit on the card | $31.35 |

## One tap

Approving the card was the only step a person did. AI agents did the rest: they
found the restaurant, built the order, entered the card and placed it.

It took two of them. Claude Code, which I built this with, ranked DoorDash's 854
pizza results by delivery time and handed over the fastest. The pizza agent took
it from there to an approved card. When it couldn't see DoorDash's card form,
Claude Code stepped back in, filled it out and placed the order. The
[technical guide](docs/technical.md#what-actually-happened) has the full
account, including how to fix the card form.

## Look inside

It's two files: an agent loop on the Claude Agent SDK, and a small browser
driver with no dependencies.

**[Read the technical guide →](docs/technical.md)** Read it before you run
anything, because a run spends real money.

## Built by Preston Kwei

I build AI agents that do things in the real world, and the infrastructure they
run on.

**[Meet the agents that run my day](https://prestonkwei.com/ai-agents?utm_source=github&utm_medium=readme&utm_campaign=pizza)** ·
**[How to let an agent spend money safely](https://prestonkwei.com/notes/ai-agent-spending-approval?utm_source=github&utm_medium=readme&utm_campaign=pizza)** ·
**[Get new essays by email](https://prestonkwei.com/subscribe?utm_source=github&utm_medium=readme&utm_campaign=pizza)** ·
**[Talk to me about building one](https://prestonkwei.com/contact?utm_source=github&utm_medium=readme&utm_campaign=pizza)**
