# Testing strategy

Every behavior change needs evidence. Show the failure on the base when possible, then repeat the same check on the candidate and record the result in the PR. A temporary probe or capture can prove a narrow fix.

Keep a regression test when it catches a realistic failure that types, lint and existing checks miss. Prioritize account boundaries, user data, permissions, protocol compatibility, migrations, interrupted work and [bundle budgets](../../../scripts/bundle-size.md). For selectors, mount or teardown, and SPA navigation, keep a focused DOM case. Exercise browser-dependent timing in a loaded extension. A simulated page cannot verify a live host change.

Extend the smallest existing suite that fails. Share repeated setup, keep site-specific assertions, and add table rows for distinct cases. Before removing a test, identify the surviving assertion for each behavior and run the affected suites. If permanent automation adds no useful signal, explain why and include the temporary evidence.

Run the [required workflow](required-workflow.md). For performance work, include the measured workload and the before/after numbers on the same machine. Prefer deterministic counts of DOM reads, allocations or bytes for CI over elapsed time.
