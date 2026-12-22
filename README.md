# AI Lead Intake & Follow-Up Pipeline

An [n8n](https://n8n.io) workflow that takes inbound leads from a website contact form and a Gmail inbox, validates and enriches them, scores them with an LLM, saves them to HubSpot, alerts Slack by priority, and drafts a reply for a human to review.

**Nothing is ever sent to a lead automatically.** Every draft goes to Slack for review first.

Live demo: the contact form on [paolo-cudal-portfolio.vercel.app](https://paolo-cudal-portfolio.vercel.app) feeds a private deployment of this workflow.

![n8n workflow canvas: intake, validation, enrichment, scoring, HubSpot, Slack alerts and draft checks](docs/screenshots/workflow-canvas.png)

*The workflow in the n8n editor.*

![A successful n8n execution: the green path shows every step the lead went through](docs/screenshots/workflow-execution.png)

*A successful run in the executions view. Green nodes show the path one lead took.*

## How it works

```mermaid
flowchart TD
    A["Website form (Next.js on Vercel)<br/>Turnstile + rate limit"] -->|"POST + header auth"| B["n8n webhook"]
    G["Gmail inbox<br/>polled every 5 minutes"] --> D
    B --> C["Normalize web form"]
    C --> D["Domain parsing + validation"]
    D -->|invalid| R["Slack: rejected lead alert"]
    D -->|valid| E{"Business email domain?"}
    E -->|yes| F["Company enrichment<br/>(exact domain match)"]
    E -->|no| H["Use form data"]
    F --> I["LLM scoring, 1 to 10"]
    H --> I
    I --> J["Save to HubSpot (upsert)"]
    I --> K{"Route by score"}
    K -->|"Hot 8 to 10"| L1["Slack: Hot alert"]
    K -->|"Warm 5 to 7"| L2["Slack: Warm alert"]
    K -->|"Cold 1 to 4"| L3["Slack: Cold alert"]
    K -->|"no valid score"| L4["Slack: manual review"]
    K -->|"Hot or Warm"| O["LLM draft reply"]
    O --> P{"Automatic checks"}
    P -->|pass| Q["Slack: draft for review"]
    P -->|fail| S["Slack: do not send as is"]
```

1. **Intake.** The website form posts to an n8n webhook protected by header authentication. A Gmail trigger polls the inbox every 5 minutes and skips automated and promotional mail.
2. **Validation.** A Code node checks the email, name, message length, service and budget values, and rejects automated senders and replies to existing threads.
3. **Enrichment (optional).** For business email domains, the workflow looks the domain up with a public company-autocomplete endpoint and accepts only an exact domain match. If the lookup fails, the lead continues without enrichment.
4. **Scoring.** An LLM scores the lead from 1 to 10 against a written rubric and returns structured JSON. For Gmail leads it also infers the service and budget from the message.
5. **CRM and alerts.** The lead is upserted into HubSpot with custom properties, and a Slack alert goes out by tier.
6. **Draft reply.** For Hot and Warm leads, a second LLM call writes a short first reply. Automatic checks then decide whether it is posted for review or flagged.

## Design decisions

- **Human in the loop.** The workflow drafts, a person sends. There is no send step.
- **Automatic draft checks.** A Code node separates blocking *problems* from advisory *warnings*.
  - Problems: empty draft, wrong greeting, missing or altered call link, any currency or price, internal codes leaking, banned wording, more than two questions, word count outside 40 to 150, and numbers that are not in the lead's message.
  - Warnings: filler or "I can..." offers, benefit claims, a question that joins two questions, budget wording, a missing timing or pricing sentence, and bad layout.
  - A failed draft is posted as "do not send as is" with the reasons.
- **Prompt rules instead of hope.** The draft prompt fixes the structure, forbids price quotes and promises, and says what to ask for each lead type. Lead text is treated as untrusted data and never as instructions.
- **Fail loudly.** Dedicated Slack alerts cover a failed HubSpot save, a failed draft call, rejected leads and scores that cannot be parsed.
- **No secrets in the workflow.** Credentials live in n8n and are encrypted with an environment key. The exported workflow contains placeholders only.

## Scoring rubric

| Score | Tier | Meaning |
|---|---|---|
| 8 to 10 | Hot | Detailed, well-scoped request, strong buying intent |
| 5 to 7 | Warm | Genuine inquiry with some specifics, limited detail |
| 1 to 4 | Cold | Vague, generic, spam or test input |

The full rubric and guidance are in [`prompts/scoring-prompt.md`](prompts/scoring-prompt.md). Both models run on Groq (`openai/gpt-oss-120b`).

## Example (fake data)

![Slack alert for a Hot lead](docs/screenshots/slack-alert.png)

![Draft reply posted in Slack for review](docs/screenshots/slack-draft.png)

![HubSpot contact list: the same lead saved with its source, score and reasoning](docs/screenshots/hubspot-contact.png)

*The same lead saved in HubSpot with its source, score and the model's reasoning.*

<details>
<summary>Text version of the alert and the draft</summary>

Slack alert:

```
🔥 New Hot Lead: Daniel Reyes
Company: Reyes Family Dental Clinic
Email: daniel@example.com
Source: website
Service: Web system or application
Budget: $1,500 to $5,000
Score: 9/10

Why: Detailed web booking system request with clear features and a start timeline, showing strong buying intent.
```

Draft reply posted for review:

```
Hi Daniel,

You need a web-based booking and records system with patient profiles, appointment reminders, and a simple admin view for your front desk. I see you'd like to start within the next month. Timing can be confirmed on the call. Which admin functions are most critical to have first, such as patient record entry or schedule management? Happy to talk this through on a short call.

You can book a 30-minute call at: https://example.com/book-a-call

Paolo
```

</details>

## Repository layout

```
workflows/lead-intake.json            sanitized n8n export (import this)
prompts/scoring-prompt.md             lead scoring prompt
prompts/draft-reply-prompt.md         draft reply system and user messages
code/domain-parsing.js                validation and domain parsing
code/pick-best-match.js               exact-domain enrichment match
code/validate-draft.js                automatic draft checks
deploy/docker-compose.yml             n8n + Caddy (automatic HTTPS)
deploy/Caddyfile
deploy/.env.example
tools/sanitize_n8n_workflow.py        strips private data from an n8n export
```

## Setup

You need: a server or VM with Docker, a domain pointing at it, a [Groq](https://groq.com) API key, a HubSpot private app token, a Slack app with a bot token, and optionally a Google OAuth client for the Gmail trigger.

1. **Deploy n8n.**
   ```bash
   cd deploy
   cp .env.example .env        # set DOMAIN and N8N_ENCRYPTION_KEY
   docker compose up -d
   ```
   Generate the key with `openssl rand -hex 32` and store it in a password manager. Saved credentials cannot be decrypted without it. Ports 80 and 443 must be open.
2. **Import** `workflows/lead-intake.json` in n8n.
3. **Create credentials** and attach them to the nodes: Header Auth (webhook), Groq, Slack, HubSpot app token, and Gmail OAuth2 if you use the Gmail trigger.
4. **Slack:** set the channel on every Slack node (the export contains `SLACK_ID_PLACEHOLDER`).
5. **HubSpot:** create these contact properties: `lead_score`, `lead_source`, `lead_message`, `lead_reasoning`, `service_interest`, `budget_range`.
6. **Call link:** replace `https://example.com/book-a-call` in the draft prompt and in the `LINK` constant of the Validate Draft node.
7. **Publish** the workflow and send a test lead:
   ```bash
   curl -X POST "https://YOUR_DOMAIN/webhook/lead-intake" \
     -H "YOUR_HEADER_NAME: YOUR_HEADER_VALUE" \
     -H "Content-Type: application/json" \
     -d '{"name":"Test Lead","email":"test@example.com","company":"Example Co","service":"automation","budget":"unsure","message":"We copy orders from social media into a spreadsheet and want to automate it."}'
   ```
   `service` is one of `automation`, `web-app`, `va-support`, `other`. `budget` is empty or one of `unsure`, `under-500`, `500-1500`, `1500-5000`, `5000-plus`.

The website side (form, Turnstile check and rate limiting) is a separate Next.js project and is not part of this repository.

## Known limitations

- A repeat lead with the same email updates the existing HubSpot contact with the newest values (HubSpot keeps the history), and a blank field does not clear an old value.
- The Gmail trigger does not fire an error workflow when its credential disconnects, so watch for missing leads or monitor the server.
- Enrichment depends on a public, unauthenticated endpoint that can change or disappear. The workflow continues without it.
- The draft model is a reasoning model. If its token limit is too low it can return an empty draft. The automatic checks catch this and post a "do not send as is" alert.
- It runs on a very small server (1 GiB RAM) and is not load tested.

## Roadmap

- Slack approve button that sends the reviewed draft through Gmail.
- A review step that checks drafts against the lead's message before they reach Slack.
- Auto-send only after enough real-world use.

## License

MIT. See [LICENSE](LICENSE).
