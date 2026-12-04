# TypeScript

- Data that crosses in (storage reads, runtime or window messages, parsed JSON) starts as `unknown` and is parsed into its type where it enters; [CODING_STANDARDS.md](../../CODING_STANDARDS.md) → Types covers the rest.
- State lives in services, never in module-level globals. Use constants (`StorageKeys`, CSS class constants) instead of repeated string literals.
- Business logic lives in `features/*/services/` or custom hooks, not in UI components. Log through `LoggerService`.
- Tests: `chrome` is mocked globally in `src/tests/setup.ts`; mock storage per test with `vi.mocked(chrome.storage.sync.get).mockResolvedValue(...)`.
