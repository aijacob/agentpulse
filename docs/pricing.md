# Model pricing and cost estimates

AgentPulse shows two kinds of cost, and keeps them apart everywhere:

- **Reported**: a cost the SDK or exporter sent with the span (`span.setCost()`, `span.set_cost()`, `costUsd`, or `agentpulse.cost_usd` in OTLP). Use this when your provider or gateway returns the actual charge.
- **Estimated**: calculated by AgentPulse from token counts and the prices you configure.

## Why there are no built-in prices

Providers change prices, add models and offer discounts, batch rates and cached-token rates. A price table bundled with the software would go stale silently and produce confident but wrong numbers. So AgentPulse ships with **no prices**: every estimate comes from prices you entered and can check.

Estimates are therefore only as accurate as your configuration. They do not account for cached-input discounts, batch pricing, reasoning tokens billed separately, or minimums, unless you reflect them in the prices you enter.

## Configuring prices

Settings → Model pricing. For each model, enter the price in USD per one million input (prompt) tokens and per one million output (completion) tokens, taken from your provider's current price list or your contract.

- `gpt-4o-mini` matches that exact model name (case-insensitive).
- `gpt-4o-mini*` matches every model starting with `gpt-4o-mini`, such as dated versions.
- An exact match wins; otherwise the longest matching prefix wins.

When you save or delete a price, estimated costs for stored data are recalculated. Reported costs are never changed.

## How estimates are calculated

```
cost = (prompt_tokens × input_price + completion_tokens × output_price) / 1,000,000
```

per LLM span, rounded to 8 decimal places. Trace and agent totals are sums over spans. LLM calls with tokens but no matching price show no cost, and the Costs page tells you how many there are.

## Budgets

Budgets are alert rules of type `budget`: daily or monthly (UTC), for the project or one agent, firing when spend (reported plus estimated) reaches a percentage of the amount.
