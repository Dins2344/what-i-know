# What I Know: chat with your documents

ViralLens take-home: users sign up, upload documents, and chat with them via RAG. Every shown sentence must be backed by a verbatim quote.
`docs/design.md` is the source of truth for schema, pipelines, endpoints and tests. Read the relevant section before building a feature.

Every agent working in this repo follows the rules below. If one blocks the task, say so; don't route around it.

## Rules, by topic

Each file is imported below, so it loads with this one. When rules seem to conflict, the invariants win.

- Non-negotiable invariants (privacy, verification, versions, deletion): @docs/agents/invariants.md
- Project layout, commands and models: @docs/agents/project.md
- Before writing code, and the definition of done: @docs/agents/workflow.md
- Testing (TDD): @docs/agents/testing.md
- Code standards: @docs/agents/code.md
- Production, CI/CD and secrets: @docs/agents/production.md
- Git: @docs/agents/git.md
