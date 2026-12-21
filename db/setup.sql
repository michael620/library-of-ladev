-- First-time setup / migration for the Library of Ladev database.
--
-- Sails never creates or changes tables (`migrate: 'safe'`), so run this by hand:
--   PGCLIENTENCODING=UTF8 psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/setup.sql
--
-- - New database: creates every table, index, function and trigger the app needs.
-- - Existing database: safe to re-run. It skips what already exists and adds what is
--   missing (e.g. subtitle.text_normalized on databases created before punctuation-
--   insensitive search). Adding that column to a large subtitle table rewrites the table
--   and blocks searches while it runs (about 80 s for 3.8 million rows).
--
-- Requires PostgreSQL 12+ (generated columns), UTF8 encoding and a non-C locale such as
-- en_US.utf8. The client encoding must be UTF8: this file contains ’ and Japanese text.
-- Everything runs in one transaction: on any error, nothing is changed.

BEGIN;

-- Give up instead of queueing behind long-running queries (which would block all reads).
SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Punctuation-insensitive search: lowercase, apostrophes removed, other punctuation
-- turned into spaces. subtitle.text_normalized is generated from it. If you change this
-- function, drop and re-add that column so existing rows are recomputed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION search_normalize(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT btrim(regexp_replace(
           regexp_replace(
             regexp_replace(lower(coalesce(t, '')), '[''’]', '', 'g'),  -- drop apostrophes
             '[^[:alnum:][:space:]]', ' ', 'g'),                         -- other punctuation -> space
           '\s+', ' ', 'g'));                                            -- collapse whitespace
$$;

-- Stop if the database locale would strip non-ASCII letters (e.g. a C locale).
DO $$
BEGIN
  IF search_normalize('日本 Café') <> '日本 café' THEN
    RAISE EXCEPTION 'search_normalize strips non-ASCII letters: check the database locale';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Videos and multiple sources: every video belongs to a stream_group, looked up by its
-- unique maintainer_key (uploads use ON CONFLICT (maintainer_key)). default_video_id is
-- the source shown by default. The two foreign keys point at each other, so they are
-- added after both tables exist.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stream_group (
  id serial PRIMARY KEY,
  maintainer_key text,
  default_video_id integer,
  created_at bigint,
  updated_at bigint
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_stream_group_maintainer_key ON stream_group (maintainer_key);

CREATE TABLE IF NOT EXISTS video (
  id serial PRIMARY KEY,
  url text UNIQUE,
  title text,
  date text,
  group_id integer NOT NULL,
  created_at bigint,
  updated_at bigint
);
CREATE INDEX IF NOT EXISTS idx_video_date ON video (date);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_video_group') THEN
    ALTER TABLE video ADD CONSTRAINT fk_video_group
      FOREIGN KEY (group_id) REFERENCES stream_group (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_group_default_video') THEN
    ALTER TABLE stream_group ADD CONSTRAINT fk_group_default_video
      FOREIGN KEY (default_video_id) REFERENCES video (id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Subtitles (default search). Searches without quotes match text_normalized.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subtitle (
  id serial PRIMARY KEY,
  "startTime" integer,
  "endTime" integer,
  text text,
  speaker text,
  owner integer,
  created_at bigint,
  updated_at bigint
);
CREATE INDEX IF NOT EXISTS idx_subtitle_owner_start_time ON subtitle (owner, "startTime");

ALTER TABLE subtitle
  ADD COLUMN IF NOT EXISTS text_normalized text GENERATED ALWAYS AS (search_normalize(text)) STORED;

-- ---------------------------------------------------------------------------
-- Full Text Search: search_vector is filled by the trigger on every insert and update
-- (the upload code never writes it) and searched through the GIN index.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transcript (
  id serial PRIMARY KEY,
  text text NOT NULL,
  search_vector tsvector,
  owner integer NOT NULL,
  created_at bigint,
  updated_at bigint
);
CREATE INDEX IF NOT EXISTS search_vector_idx ON transcript USING gin (search_vector);

CREATE OR REPLACE FUNCTION update_search_vector() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector := to_tsvector('english', NEW.text);
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'update_search_vector_trigger' AND tgrelid = 'transcript'::regclass
  ) THEN
    CREATE TRIGGER update_search_vector_trigger
      BEFORE INSERT OR UPDATE ON transcript
      FOR EACH ROW EXECUTE FUNCTION update_search_vector();
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Tags: names are unique (uploads use ON CONFLICT (name)). tag_type is 'Appearances',
-- 'Cameos' or 'Stream Content', read when the server starts. Deleting a video or a tag
-- also removes its tagmap rows.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tag (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  tag_type text NOT NULL DEFAULT 'Appearances'
);

CREATE TABLE IF NOT EXISTS tagmap (
  video_id integer NOT NULL REFERENCES video (id) ON DELETE CASCADE,
  tag_id integer NOT NULL REFERENCES tag (id) ON DELETE CASCADE,
  PRIMARY KEY (video_id, tag_id)
);

COMMIT;
