# Working in this repository

## Tests

- After a code change, run only the tests related to it. [CONTRIBUTING.md](CONTRIBUTING.md) lists the command for each area. For Agent, use `npm run build && node --test tests/agent.test.js`.
- Do not run the full `npm test` locally unless asked. CI runs it on every push to `main` and every pull request, except when only Markdown files change.
- CI does not run `npm run test:native`. Run it locally after changes to the iOS Simulator path.
- Changes to documentation or CI configuration need no tests.
- When asked to commit directly, commit without running tests, and say that they were not run.

## Documentation

- Keep `README.md` and `README.zh-CN.md` in sync. The Chinese version is the source of truth.
- When you add or remove a supported Swift API, update the lists in `agent/guide.js`. Agent relies on them to know what it can use. Update the roadmap too if it names the API.
