# Homa independent managed agent — first implementation slice

The existing pilot creates and deletes a separate read-only research session for each assignment. This branch adds a persistent owner-only Claude session and uses Apps Script as a transport and validated tool gateway rather than the reasoning engine. The new route bypasses triage for ordinary owner shared-chat text, serializes requests, keeps a request marker to prevent replay, and returns only the current turn. The old path is retained for rollback and unsupported attachments.

## Activation and limits

No production activation is performed by this branch. After synthetic CI and a review of data retention/consent, verify both existing managed-agent smoke tests and enable private hosted research. Set script property HOMA_NEXT_ENABLED to 1 only for the test owner. The existing API key, managed agent and private environment configuration are reused; their live state was not independently checked. HOMA_NEXT_OWNER_SESSION is a server-only session pointer. Keep the old path until two-turn live verification succeeds. To disable, set HOMA_NEXT_ENABLED to 0. To reset, archive/delete the old idle session in Claude Console and remove HOMA_NEXT_OWNER_SESSION. Never put credentials or family records into GitHub.

This slice is read-only, network-isolated and uses existing workbook access controls, a bounded table list, memory and sanitized repository discovery. It has no MCP endpoint yet; custom tool events implement the provider's native tool protocol and reuse existing validated queries. Contacts, writes, images, external research, streaming, new thread mapping, and independent transport hosting are subsequent work. The current Apps Script queue can take a minute between processing steps; this is not the intended final latency. The session has a cumulative $5 budget and a bounded event-history limit; reset manually if reached. Managed Agent session history is persisted by Anthropic, so review retention/consent before enabling.

## Tests

Run node tests/homa-next.test.cjs. Also run all existing Homa tests and syntax checks before deploy. Live acceptance: send a harmless schedule question, follow up with a reference to the previous answer, confirm the same session in Console; cancel an active turn and verify cleanup; verify no data writes and no access to excluded tables. Then implement server-authorized mutations with idempotent commit receipts and immediate event streaming before replacing the existing path.
