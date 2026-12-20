import type { Migration } from './types.ts';

export const v357: Migration = {
  // Local fork patch (renumbered v150→…→v354 (v354 claimed by upstream chunk-fts-projection in v0.60.858.0, upstream head at v355, hence v356; v356 claimed by upstream write-gate-receipt-acknowledgments in v0.60.871.0, hence v357)→v316→v317→v320→v325 (v320 claimed by upstream owner-only-lineage in v0.60.740.0, upstream head at v324 (secret-store v324, token-read-shared v323, owner-only-marks v322, unbacked-entity-keys-guards v321), hence v325; v317 claimed by upstream pages-projection-waiting-index in v0.60.736.0, upstream head at v319 (guard-ledgers-fail-closed v318, principal-private-facts v319), hence v320; v316 claimed by upstream pages-source-type-index in v0.60.732.0, hence v317; v312 claimed by upstream guest-notes in v0.60.725.0, upstream head at v315, hence v316; v311 claimed by upstream concept-inputs-private in v0.60.721.0, hence v312; v308 claimed by upstream access-labelled-only in v0.60.711.0, hence v311; v303 claimed by upstream access-page-rules in v0.60.699.0, hence v308; v298 claimed by upstream attest-read in v0.60.675.0, hence v303; v297 claimed by upstream chronicle-judge-window in v0.60.648.0, hence v298; v295 claimed by upstream refresh-retry-hint-history-index in v0.60.615.0, hence v297; v292 claimed by upstream refresh-write-barrier in v0.60.607.0, hence v295; v290 claimed by upstream wake-subscriptions in v0.60.593.0, hence v292; v287 claimed by upstream multi-page-recovery-record in v0.60.582.0, hence v290; v282 claimed by upstream member-read-access in v0.60.550.0, hence v287; v281 claimed by upstream derived-state-maintainers-fail-closed in v0.60.538.0, hence v282; v280 claimed by upstream principal-private-pages in v0.60.529.0, hence v281; v278 claimed by upstream writer-fence-fail-closed in v0.60.482.0, upstream head at v279 hence v280; v277 claimed by upstream function-search-path-pg-temp in v0.60.472.0, upstream head at v277 hence v278; v273 claimed by upstream segment-derivations in v0.60.466.0, upstream head at v276 hence v277; (v270 claimed by upstream pages-source-created-index in v0.60.452.0, upstream head at v272 hence v273; v267 claimed by upstream pages-title-search-index in v0.60.428.0, upstream head at v269 hence v270; v265 claimed by upstream derived-generations in v0.60.404.0, upstream head at v266 hence v267; v252 claimed by upstream Wave B segmented-storage migrations v252-v260 in v0.60.301.0; v250 claimed by upstream persistence-request-id-index in v0.60.289.0; v225 claimed; v239 claimed by upstream extract-rollup-halt-reasons in v0.60.177.0; v238 claimed by upstream persistence-client-request-id in v0.60.175.0; v238 claimed by upstream drop-duplicate-embedding-null-index in v0.60.172.0; v240 claimed by upstream pages-name-lookup-indexes in v0.60.208.0; v243 claimed by upstream persistence-consumer-process-start in v0.60.243.0; v248 claimed by upstream segmented-page-storage in v0.60.265.0; v263 claimed by upstream try-jsonb-function in v0.60.343.0, upstream head at v264 hence v265) —
  // upstream claimed v150 for canonical_page_revisions_and_guards).
  // Chinese-first search (PMBrain v109 port): extend the existing
  // GIN-backed content_chunks.search_vector with CJK unigram +
  // adjacent-bigram lexemes so CJK keyword queries ride the indexed
  // FTS path instead of the full-table ILIKE scan. English lexemes and
  // ranking weights stay unchanged. Idempotent: CREATE OR REPLACE for
  // both functions, DROP TRIGGER IF EXISTS before re-create, and the
  // backfill recomputes search_vector from the source columns, so a
  // re-run converges to the same state.
  version: 357,
  name: 'cjk_bigram_fts',
  idempotent: true,
  sql: `
      CREATE OR REPLACE FUNCTION gbrain_cjk_search_tokens(input_text TEXT) RETURNS TEXT
      LANGUAGE SQL IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public AS $cjkfn$
        WITH chars AS (
          SELECT ch, ord
          FROM regexp_split_to_table(COALESCE(input_text, ''), '') WITH ORDINALITY AS t(ch, ord)
          WHERE ch ~ '[一-鿿぀-ゟ゠-ヿ가-힯]'
        )
        SELECT COALESCE(string_agg(
          CASE WHEN next_char.ch IS NOT NULL
            THEN current_char.ch || ' ' || current_char.ch || next_char.ch
            ELSE current_char.ch
          END,
          ' ' ORDER BY current_char.ord
        ), '')
        FROM chars current_char
        LEFT JOIN chars next_char ON next_char.ord = current_char.ord + 1
      $cjkfn$;

      CREATE OR REPLACE FUNCTION update_chunk_search_vector() RETURNS TRIGGER SET search_path = pg_catalog, public AS $cjktrg$
      BEGIN
        NEW.search_vector :=
          setweight(to_tsvector('english', gbrain_fts_input(COALESCE(NEW.doc_comment, ''))), 'A') ||
          setweight(to_tsvector('english', gbrain_fts_input(COALESCE(NEW.symbol_name_qualified, ''))), 'A') ||
          setweight(to_tsvector('english', gbrain_fts_input(COALESCE(NEW.chunk_text, ''))), 'B') ||
          setweight(to_tsvector('simple', gbrain_cjk_search_tokens(COALESCE(NEW.doc_comment, ''))), 'A') ||
          setweight(to_tsvector('simple', gbrain_cjk_search_tokens(COALESCE(NEW.symbol_name_qualified, ''))), 'A') ||
          setweight(to_tsvector('simple', gbrain_cjk_search_tokens(COALESCE(NEW.chunk_text, ''))), 'B');
        RETURN NEW;
      END;
      $cjktrg$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS chunk_search_vector_trigger ON content_chunks;
      CREATE TRIGGER chunk_search_vector_trigger
        BEFORE INSERT OR UPDATE OF chunk_text, doc_comment, symbol_name_qualified
        ON content_chunks
        FOR EACH ROW EXECUTE FUNCTION update_chunk_search_vector();

      UPDATE content_chunks
      SET search_vector =
        setweight(to_tsvector('english', gbrain_fts_input(COALESCE(doc_comment, ''))), 'A') ||
        setweight(to_tsvector('english', gbrain_fts_input(COALESCE(symbol_name_qualified, ''))), 'A') ||
        setweight(to_tsvector('english', gbrain_fts_input(COALESCE(chunk_text, ''))), 'B') ||
        setweight(to_tsvector('simple', gbrain_cjk_search_tokens(COALESCE(doc_comment, ''))), 'A') ||
        setweight(to_tsvector('simple', gbrain_cjk_search_tokens(COALESCE(symbol_name_qualified, ''))), 'A') ||
        setweight(to_tsvector('simple', gbrain_cjk_search_tokens(COALESCE(chunk_text, ''))), 'B')
      WHERE chunk_text IS NOT NULL;
    `,
};
