Test fixtures.

- `github-repos.json`: a real response from the GitHub repository search API (2 results), captured 2026-11-28.
- `arxiv-atom.xml` and `openalex-works.json`: hand-written in the documented response formats of
  the arXiv Atom API and the OpenAlex works API. The build sandbox could not reach those hosts, so
  these are format fixtures with fictional content, not real records. They must never be loaded
  into a live database.
