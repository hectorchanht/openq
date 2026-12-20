-- 0001: soft delete for alias_claims (Dawn-App-Playbook §A "Soft delete by
-- default", conv-575). A released page name keeps its claim row with
-- deleted_at set (epoch ms) instead of losing it to a hard DELETE, so who
-- owned u/<alias> stays recoverable. Every read filters deleted_at IS NULL;
-- re-claiming a released name revives the row (src/index.js /auth/claim).
-- Applied by `npm run deploy` (wrangler d1 migrations apply → deploy), so
-- the worker never runs against a DB without this column.
ALTER TABLE alias_claims ADD COLUMN deleted_at INTEGER;
