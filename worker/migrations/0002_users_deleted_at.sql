-- 0002: soft delete for users (Dawn-App-Playbook §A, conv-575), the same column
-- @dawn-studio/auth 0.4.0 has in its own schema (its migrations/0001).
-- INTEGER epoch ms, NULL = live. The auth lib skips a deleted user on sign-in
-- and on every session read. Only adds a column, so older code keeps working.
ALTER TABLE users ADD COLUMN deleted_at INTEGER;
