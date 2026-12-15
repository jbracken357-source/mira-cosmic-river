# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root: this repo's glossary, under its legacy name.
- **`docs/adr/`**: ADRs that touch the area you are about to work in.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) updates them lazily when terms or decisions actually get resolved.

## Legacy glossary name

Current skills speak of `GLOSSARY.md`. In this repo the glossary is **`CONTEXT.md`** (the older name). Treat every mention of `GLOSSARY.md` in a skill as `CONTEXT.md`: read terms from it and append new terms there. Do not create a second glossary file; if a `GLOSSARY.md` ever appears, merge it into `CONTEXT.md` and delete it.

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, either you are inventing language the project doesn't use (reconsider) or there is a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
