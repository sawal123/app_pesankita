# Taste

## Communication

- Writes in Indonesian (Bahasa Indonesia) and expects replies in Indonesian. Confidence: 0.7

## Architecture & Cost

- Prefers business/operational parameters (fees, minimums, feature toggles) to live as admin-editable master data in settings tables rather than being hardcoded. Confidence: 0.55
- Cost-conscious: expects integrations to lead with free/self-hosted providers and only fall back to paid APIs when necessary, and to be sized for the app's real current scale (early dev / ~1–100 users) rather than speculative scale — explicitly rejects options with high per-transaction/admin fees (e.g. Midtrans) or that require heavyweight business partnerships (e.g. banks). Confidence: 0.75

## Product / UX

- Judges features by how they behave for non-technical ("orang awam") end users: expects flows to work correctly without manual correction or specialized knowledge. Confidence: 0.55
- Wants destructive actions to be guarded by an explicit confirmation modal (not immediate deletion) and every successful mutation to surface a visible success notification. Confidence: 0.55
