# Environment Setup — Bidhayathu Noor AI Studio

Copy `.env.example` to `.env.local` for local development, and add the same variables in **Vercel Project Settings → Environment Variables**.

## Required Variables

| Variable | Description |
| --- | --- |
| `BRAND_NAME` | Display name of the brand (e.g., `Bidhayathu Noor`) |
| `BRAND_NICHE` | Short niche description used in Gemini prompts |
| `DEFAULT_ADS_CITY` | Default Meta Ads city (e.g., `Malappuram`) |
| `DEFAULT_ADS_KEYWORD` | Default Meta Ads keyword (e.g., `return gift`) |
| `DEFAULT_ADS_REGION` | Regional backup term for Meta Ads (e.g., `kerala`) |
| `STUDIO_SECRET` | Shared secret for `/api/apify-callback`, `/api/cron/sunday`, and `/api/studio/*` |
| `APP_BASE_URL` | Public Vercel URL with no trailing slash (e.g., `https://your-studio.vercel.app`) |
| `TELEGRAM_BOT_TOKEN` | Bot token from `@BotFather` |
| `ALLOWED_CHAT_IDS` | Comma-separated numeric Telegram chat IDs allowed to access the bot |
| `TELEGRAM_WEBHOOK_SECRET` | Optional secret token verified via `x-telegram-bot-api-secret-token` |
| `GEMINI_API_KEY` | Google AI Studio API key |
| `GEMINI_MODEL` | Gemini model ID (default: `gemini-3.5-flash-lite`) |
| `APIFY_TOKEN` | Apify API token for async Actor runs and dataset reads |
| `GOOGLE_SHEET_ID` | Google Spreadsheet ID containing `Studio_Config`, `Studio_Ads`, `Studio_Content`, `Studio_Strategy` |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Google Cloud Service Account email (share the Sheet with this email as Editor) |
| `GOOGLE_PRIVATE_KEY` | Service Account private key with `\n` escaped on a single line |

## Optional Tab Name Overrides
- `SHEET_TAB_CONFIG` (default: `Studio_Config`)
- `SHEET_TAB_ADS` (default: `Studio_Ads`)
- `SHEET_TAB_CONTENT` (default: `Studio_Content`)
- `SHEET_TAB_STRATEGY` (default: `Studio_Strategy`)
