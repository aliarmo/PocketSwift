# Security

## Reporting a vulnerability

Please use **Security → Report a vulnerability** on GitHub instead of a public issue. Include the revision, steps to reproduce and the impact. Only the latest revision of `main` receives fixes.

## What to expect from PocketSwift

PocketSwift is a local development tool for one user. It has no accounts.

- **Keep the server on loopback.** It compiles the source it receives, and the compiler can read files available to the server process. Do not expose it to the internet. With any other `HOST`, including the Docker image, every request needs the key in the printed link. The key is not a substitute for HTTPS: on a plain HTTP network others can read it.
- **Only open code you trust.** Compiled previews run in a browser worker. Simulator builds run as native programs.
- **Agent** starts your own Claude Code or Codex CLI. Claude Code gets file tools confined to the project's `App` directory and no shell. Codex has a shell, confined by the Codex sandbox to `App` and system files, with no network or temporary directories. It is disabled when `HOST` or `ORIGIN` is not a loopback address. Your messages and project files are sent to the agent you select.
- **The MCP server** in `mcp` is used by an agent you run yourself. That agent's own permissions apply, not the limits above. PocketSwift reads and writes supported files at the top level of the project directory the agent names. Web pages cannot choose that directory. When you send a message in the page of such a project, **Agent** works in that directory instead of `App`, with the same limits.
- **Exported files are executable.** A Play page also contains the complete project source.

A way around any of these limits is a vulnerability. Examples are another website reaching the local server, a compile request without the key, Agent touching files outside its project directory, or an isolated snapshot escaping its sandbox.
