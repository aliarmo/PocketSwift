# Security

## Reporting a vulnerability

Please use **Security → Report a vulnerability** on GitHub instead of a public issue. Include the revision, steps to reproduce and the impact. Only the latest revision of `main` receives fixes.

## What to expect from PocketSwift

PocketSwift is a local development tool for one user. It has no accounts or authentication.

- **Keep the server on loopback.** It compiles the source it receives, and the compiler can read files available to the server process. Do not expose it to the internet.
- **Only open code you trust.** Compiled previews run in a browser worker. Simulator builds run as native programs.
- **Agent** starts your own Claude Code CLI with file tools confined to the project's `App` directory and no shell. It is disabled when `HOST` or `ORIGIN` is not a loopback address. Your messages and project files are sent to Claude.
- **Exported files are executable.** A Play page also contains the complete project source.

A way around any of these limits is a vulnerability. Examples are another website reaching the local server, Agent touching files outside `App`, or an isolated snapshot escaping its sandbox.
