# 9. People can bring their own AI

**Status:** accepted

## Context
Which model looks at a photo decides how much it notices. The local ones are free and private, but small, and slow without a
good graphics card. Better ones cost money at a company, and we neither have an account for everybody nor want one: whoever
runs this app would pay for every stranger's photo.

## Decision
- Everybody picks for themselves, on the scan page: this computer (still the default), their own key for Google, OpenAI or
  Anthropic, or OpenRouter, where they sign in, buy credit and get a key for this browser.
- The browser keeps the key and sends it along with each request that needs an AI, as a header. The server uses it for that
  request. It isn't stored, logged, traced or repeated in an error, and `test_your_key_is_kept_nowhere` looks for it in all
  of these places.
- A request names a company and never an address, so nobody can point our server at a place of their choosing.
- The lists of models are asked live. Only what they cost is written down (`llm/prices.py`), with the day we looked it up.
- Nothing is asked more than twice, because somebody pays for it.
- If the picked AI fails, the person hears why and what to do. No other one steps in, because they didn't pick it.

## What was considered
- **Keys on the server.** Safer against a script in the page, but there's no sign-in, so there's nobody to keep them for.
- **Calling the companies from the browser.** Our server wouldn't see the key, but then the rules about wording, urgency and
  prices would run where anybody can switch them off.
- **One key of ours for everybody.** See above.

## Consequences
- Whoever can run a script on our page can read the key. The page loads no code from elsewhere, and a key from OpenRouter
  starts with a limit of $5 and ends after 90 days. On a computer that others use too, "Forget it" takes the key out.
- The photo leaves the computer, and the page says to whom before it's sent.
- Prices go out of date. An unknown one is shown as unknown.
