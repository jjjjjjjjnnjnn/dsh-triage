# Contributing to dsh-triage

Thank you for contributing to **dsh-triage**!

## Development Setup

- **Node.js**: `>= 22.19`
- **pnpm**: `12.15.0`

```bash
pnpm install
pnpm run verify
node scripts/gate.mjs --mutate
```

## Read-Only & Safety Boundaries

- **Read-only default**: Diagnostics (`status`, `why`, `audit`, `check`, `probe` dry-run) are read-only by default and write nothing to `~/.dsh`.
- **Writable seams**: Only explicit `--apply` mutates configuration — `fix --apply` writes `<profile>/compatibility.json`, and `rescue --apply` writes `dsh.profile.bundles` — always with a backup, journal, and byte-exact `--undo`.
- **No security assurances**: `dsh-triage` verifies declaration compatibility and runtime loading only; it does not provide security assurances.

## License

MIT — see [LICENSE](LICENSE).
