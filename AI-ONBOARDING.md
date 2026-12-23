# AI onboarding

A prompt for an AI coding agent (Claude Code, Codex, OpenCode or another) that sets up the
AI tooling for this repository, for example after a fresh clone. Give the text below to
the agent, or tell the agent to read this file and follow it.

---

You are setting up the AI tooling for TerraBake. Work in the repository root.

## 1. AGENTS.md

Create `AGENTS.md` in the repository root if it is not there. It is the one instruction
file every agent here reads; do not create a `CLAUDE.md` beside it. Write into it what an
agent needs to work in this repository and cannot read from the code: what the project
is, how to build, test and lint it, and where the documents (`docs/`) and the specs
(`openspec/`) are.

## 2. OpenSpec

The specs and changes in `openspec/` are written with OpenSpec 2.1.1
(`@fission-ai/openspec`, MIT, needs Node 22.20 or newer). Install it the way you prefer,
for example:

```bash
npm install -g @fission-ai/openspec@2.1.1
```

Then add its skills for the agents you use (`claude`, `codex`, `opencode`, comma-separated).
`init` keeps the existing `openspec/` folder. With `--scope project` the skills go into
the project; without it OpenSpec 2.1 installs them globally.

```bash
openspec init --tools claude
```

## 3. Check

- A new agent session started in the repository root lists the `openspec-*` skills.
- `git status` shows no new files.

Report what was installed and what was not checked.
