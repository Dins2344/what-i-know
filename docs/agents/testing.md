# Testing (TDD)

- Behavior changes start with a failing test, run and seen failing for the right reason before the code is written.
- Tests hit the real Postgres (`docker compose up -d db`). Never mock the database, RLS or auth; mock only paid external APIs (Anthropic, Voyage), at the client boundary in `packages/ai`.
- Each test names the break it catches and asserts behavior with hand-written expected values, not values computed by the code under test.
- Privacy, deletion and verification tests get a mutation check: break the code on purpose, watch the test fail, restore.
- Bug fix = a regression test that reproduces it first.
- Expected values must have one right answer. Don't assert an order between rows that tie (equal vector distance, equal timestamps): HNSW and `now()` return ties in any order, and the test turns flaky.
- Tests never need API keys. CI runs with none, so a test that reaches Claude or Voyage fails there instead of spending money.
- Warnings in test output are failures to investigate, not noise.
