# Live activation pack

Everything technical is prepared. What is left needs your sign-ins, your secret values typed into the providers' and
GitHub's own screens, and your go-ahead. Nothing here costs money: every account is a free plan, and Groq needs no card.

## Minimum accounts

| Account | Plan | Why it is needed | What you end up with |
| --- | --- | --- | --- |
| Supabase | Free | Database, sign-in and the two server functions | Project ref and **publishable** key (public), an access token (secret) |
| Cloudflare | Free (Pages) | Serves the app at `https://aura-up.pages.dev` | Account ID and an API token limited to Pages (secrets) |
| Brevo | Free (300 emails a day) | Confirmation and password-reset emails to friends. Supabase's own sender only mails your Supabase organisation. | SMTP login and key (secrets) |
| Groq | Free, no card | AI Coach answers. Optional: without it the app uses its built-in offline coach. | One API key (secret) |

The click-by-click steps are in `docs/sprint-04/HOSTING.md` ("Your steps", 8 rows). Values go only into
**github.com/hirenmp10/aura-up → Settings → Environments → `hosted` → Environment secrets / variables**, never into chat.

For Groq, add to the same screen: secret `AI_API_KEY`; variables `AI_ENABLED=true`, `AI_PROVIDER=groq`,
`AI_MODEL=openai/gpt-oss-120b`. No endpoint approval is needed: Groq's official address is built in.

## Groq compatibility: what is verified

| Item | Status |
| --- | --- |
| Request format (OpenAI-compatible chat, `max_completion_tokens`, `reasoning_effort`) | Taken from Groq's own SDK source; covered by unit tests |
| Request id evidence (`x-request-id` header, completion id, model) | Read on the server; unit-tested; needed for LIVE_VERIFIED |
| Our reply schema under strict structured output | Checked offline against the strict rules: only core keywords (`type`, `properties`, `required`, `additionalProperties`, `items`, `enum`, `anyOf`), every object closed with all fields required. **Not checked:** Groq's limits on nesting depth and size, which can't be read from here. |
| If Groq refuses the strict schema | The first live smoke test would end FAILED with the provider's error code in the function log, and nothing is charged. Setting the variable `AI_STRICT_SCHEMA=false` keeps the same server-side validation of every reply. |
| Free-tier limits | Read 2026-12-20 (about 100 requests a day for the account); re-read on console.groq.com before inviting friends. |

## Can existing account connections save you steps?

- **No Supabase, Cloudflare, Brevo or Groq connection exists** on your Claude account today.
- Claude connectors for **Supabase, Cloudflare and Brevo** exist in the connector directory. Connecting Supabase would let
  a later session create the free project and read its ref and publishable key for you, which saves the copying in
  step 1. It would not remove the access token or the GitHub environment: the deploy workflow still needs those to run
  from GitHub. Cloudflare's and Brevo's connectors don't create the Pages token or the SMTP key the deploy needs.
- This session's network can't reach Supabase, Cloudflare, Brevo, Groq or GitHub's settings APIs, so it couldn't use any
  of them directly anyway.
- **Recommendation:** keep the current path. It needs only your sign-ins and pastes, and a connector would save one
  copy step at the cost of granting broad account access.

## Order once the accounts exist

1. You: the 8 rows in HOSTING.md (sign-ins, codes, pastes).
2. You say **"create deploy branch"**. I push `deploy/hosted`; that starts a **dry run** that changes nothing. I read the
   log and report what it would do.
3. You say **"deploy"**. The workflow applies migrations 1–16, switches on the friends-only hook and reads it back,
   deploys the functions, publishes the app and runs the smoke test.
4. You say **"live smoke"**. One run, one request to Groq on a synthetic account that is deleted afterwards. Its verdict
   is LIVE_VERIFIED only if Groq's request id comes back, the model matches and every check passes.
5. You invite friends by adding their emails to `FRIEND_EMAILS`, followed by a `[deploy backend]` run.
