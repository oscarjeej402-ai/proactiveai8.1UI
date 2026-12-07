# ProactiveAI — GitHub Pages edition

A browser-hosted proactive assistant with agents, Council discussions, memory, scheduled tasks, missions, evolution tools, and a shared multi-provider AI router.

## Deploy

1. Extract the ZIP.
2. Publish the folder contents to the root of a GitHub Pages repository (keep `.nojekyll`).
3. Open the published site, open **API**, add one or more provider keys, select a model, and use **Test**.
4. Add multiple providers and order them from primary to backup. The router automatically skips providers in cooldown after rate limits, authentication failures, unavailable models, and network/server errors.

No Node.js runtime, server, Ollama, or local model is required by the deployed site. `app.js`, `renderer.js`, and `api-tab.js` run in the browser. The Node.js test script under `tests/` is optional development tooling only.

## Provider availability labels

- **Permanent free tier**: ongoing free allowance, subject to provider quotas and model availability.
- **Free models only**: only model IDs explicitly designated free (for example OpenRouter `:free`) are free.
- **Limited free access**: developer/prototyping or trial-key allowance with restrictions.
- **Trial credits**: promotional credits that expire or run out; not permanent free usage.
- **Paid / credits**: provider endpoint is supported, but a free account may have no inference allowance.
- **Paid API**: included as an optional compatible endpoint, not represented as free.

Provider plans change frequently. The label describes the kind of offer, not a guarantee that a particular account or model is currently eligible. Always check the provider's own dashboard and pricing page. The app never promises unlimited usage.

## Gemini key compatibility

Gemini uses Google's OpenAI-compatible endpoint at `generativelanguage.googleapis.com/v1beta/openai`. That compatibility endpoint requires `Authorization: Bearer YOUR_API_KEY`. The router supports both legacy `AIzaSy...` keys and newer `AQ.` keys without rewriting or truncating the key. Google's native `:generateContent` endpoint uses a different `x-goog-api-key` authentication method; this project does not call that native endpoint.

## Security and privacy

GitHub Pages has no private server to hold API keys. In this browser edition, provider keys are saved in browser-local app storage and are sent directly to the selected provider over HTTPS. Anyone with access to the same browser profile may be able to access that profile's data. Do not enter a key you are not allowed to use, and remove keys from the API tab before using a shared device. Each provider receives the prompts and context sent to it; review its privacy and data-use terms.

## Shared routing

Normal chat, Auto orchestration, individual agents, tool-enabled agent turns, Council contributions, and Council synthesis all call the same `llm` API router. That router owns provider ordering, cooldowns, retry-after parsing, failure classification, streaming, and failover. A tool-capable agent uses the same router with the tool-call payload.

## Development checks

Run `node tests/provider-router.test.js` and `node tests/factory.test.js` from this folder with a current Node.js release. These check JavaScript syntax, Gemini authentication for both key formats, model listing auth, shared routing, provider failover, Factory JSON extraction/repair, non-streamed Factory requests, and both single-agent and team generation paths. Node is only needed to run this optional test; it is not needed to host the GitHub Pages app.

## Notes

- GitHub Models is not listed because its hosted inference service was retired in July 2026.
- Mistral, Hugging Face, Cerebras, Together, Fireworks, DeepInfra, Novita, and DeepSeek are included as compatible endpoints, but are not described as permanent free tiers.
- CORS support varies by provider. Use the API tab's **Test** action; a browser may block a provider even when its API key is valid.


## Multi-model deployment

The **Multi** tab lets you choose one configured API provider as the Boss and any number of configured providers as Workers. Selections are stored in this browser only (provider IDs, not API keys).

1. Add and test providers in the **Api** tab.
2. Open **Multi**, choose one Boss, and check one or more Workers.
3. In Chat, enter `/deploy describe the task`.
4. The Boss creates a delegation plan, each Worker receives its own provider-specific request in parallel, and the Boss synthesizes the worker reports.

The Boss and each Worker call are pinned to their selected provider; normal chat failover does not silently change their assigned roles. A provider that is rate-limited or unavailable can fail its Worker assignment. Worker reports are bounded before the final Boss synthesis to limit oversized requests. Multi-model calls send the task and relevant reports to the selected external API providers. GitHub Pages mode coordinates model responses but does not grant those models direct access to your repository or local files.
