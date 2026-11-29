/**
 * Standing ingestion queries for the first live theme. Each run is bounded by maxDocuments.
 * Changing these is a methodology change: keep them in version control.
 */
export const WATCH_QUERIES = [
  {
    id: "qec-arxiv",
    opportunitySlug: "qec-below-threshold",
    sourceKey: "arxiv",
    query: { searchQuery: 'cat:quant-ph AND (abs:"surface code" OR abs:"logical qubit" OR abs:"error correction") AND abs:threshold', pageSize: 50 },
    maxDocuments: 100,
  },
  {
    id: "qec-openalex",
    opportunitySlug: "qec-below-threshold",
    sourceKey: "openalex",
    query: { search: "quantum error correction logical qubit below threshold", filter: "from_publication_date:2024-01-01", pageSize: 50 },
    maxDocuments: 100,
  },
  {
    id: "qec-github",
    opportunitySlug: "qec-below-threshold",
    sourceKey: "github",
    query: { q: "quantum error correction decoder in:name,description,topics", maxPages: 1 },
    maxDocuments: 30,
  },
] as const;
