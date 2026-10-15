# ADR-0018: Code quality tooling and git workflow

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

Tooling:

- ESLint with `@nuxt/eslint` (flat config, `eslint.config.mjs`) including stylistic rules; formatting through ESLint stylistic or Prettier, not both.
- Enforce architectural boundaries with `no-restricted-imports` (`app/` must not import `server/`, `shared/` imports neither, routes must not import repositories).
- `nuxt typecheck`, lint, and tests run in CI; the same checks run locally in a pre-commit hook (Lefthook or Husky + lint-staged) on staged files.
- `.editorconfig` with LF line endings; `.gitattributes` with `* text=auto eol=lf` (important on Windows).

Git workflow:

- Trunk-based: short-lived feature branches off `main`, merged by squash via pull request; `main` is always releasable and protected (required checks, 1+ review, no force-push).
- Conventional Commits (`feat:`, `fix:`, `chore:`...) validated by commitlint; PR title follows the same format, enabling automated changelogs.
- PR template with checklist (tests, migrations, docs/ADR updated, screenshots for UI).
- `CODEOWNERS` for sensitive areas (`server/database/migrations`, auth, CI).
- Small PRs (aim for under 400 changed lines).

## Consequences

- Positive: consistent code, boundaries enforced by machines, clean history.
- Negative: initial setup time; strict hooks can annoy until the team adapts.
