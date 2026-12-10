import type { Tx } from "@app/db";
import { sql } from "drizzle-orm";

export type Candidate = {
  id: string;
  documentId: string;
  versionId: string;
  title: string;
  versionNo: number;
  page: number;
  kind: "text" | "table" | "scanned";
  content: string;
};

// Hybrid retrieval in one statement: the 50 nearest current chunks by meaning and the 50 best by
// keyword, merged by reciprocal rank fusion (k = 60). RLS limits both to the caller's rows, so
// this must run inside withUser.
export async function search(tx: Tx, query: { text: string; vector: number[] }, limit = 40): Promise<Candidate[]> {
  // Without this, HNSW returns its first 40-odd neighbours and RLS/is_current filtering can leave
  // too few. relaxed_order keeps scanning until enough rows pass the filters.
  await tx.execute(sql`set local hnsw.iterative_scan = relaxed_order`);
  const vector = JSON.stringify(query.vector);
  // Keyword leg: any word of the question may match (OR), so a wordy question still finds the
  // exact reference in it. The 'simple' config keeps numbers and IDs unstemmed.
  const { rows } = await tx.execute<Candidate>(sql`
    with sem as (
      select id, row_number() over (order by distance) as r
      from (select id, embedding <=> ${vector}::vector as distance from chunks
            where is_current order by distance limit 50) s
    ),
    lex as (
      select id, row_number() over (order by rank desc) as r
      from (select id, ts_rank_cd(tsv, q) as rank
            from chunks, to_tsquery('simple', replace(plainto_tsquery('simple', ${query.text})::text, '&', '|')) q
            where is_current and tsv @@ q order by rank desc limit 50) s
    ),
    fused as (
      select id, sum(1.0 / (60 + r)) as score from (select * from sem union all select * from lex) u group by id
    )
    select c.id, c.document_id as "documentId", c.version_id as "versionId", d.title,
           v.version_no as "versionNo", c.page_start as page, c.kind, c.content
    from fused f
    join chunks c on c.id = f.id
    join document_versions v on v.id = c.version_id
    join documents d on d.id = c.document_id
    order by f.score desc, c.id
    limit ${limit}
  `);
  return rows;
}
