CREATE SEQUENCE IF NOT EXISTS server_mutation_seq
  START WITH 1
  INCREMENT BY 1
  MINVALUE 1;

CREATE TABLE IF NOT EXISTS sync_records (
  entity_name TEXT NOT NULL,
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  record_json JSONB,
  deleted_at TIMESTAMPTZ,
  server_updated_at TIMESTAMPTZ NOT NULL,
  version INTEGER NOT NULL,
  last_mutation_id BIGINT NOT NULL,
  client_mutation_id TEXT,
  PRIMARY KEY (entity_name, id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_records_user_entity
  ON sync_records (user_id, entity_name);

CREATE INDEX IF NOT EXISTS idx_sync_records_pull_cursor
  ON sync_records (user_id, entity_name, last_mutation_id);

CREATE INDEX IF NOT EXISTS idx_sync_records_pull_since
  ON sync_records (user_id, entity_name, server_updated_at);

CREATE TABLE IF NOT EXISTS applied_mutations (
  user_id TEXT NOT NULL,
  client_mutation_id TEXT NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, client_mutation_id)
);
