-- Extensions required by the schema. pg_trgm is a "trusted" extension in PostgreSQL 13+, so the
-- database owner (the application role) can create it without superuser rights.
-- It backs bilingual partial-match search (GIN trigram indexes on the search_text columns).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
