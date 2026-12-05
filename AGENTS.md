# Pi-function maintenance

| Requirement | Regression guard |
| --- | --- |
| `/function` must see its own full Find Skills receipt before a proposal, even when Context Mode folds the transcript copy. Keep `ctx_search` and task execution blocked during assembly. | `npm run test:sdk` exercises the model-facing context with a folded receipt; `PI_FUNCTION_TEST_CONTEXT_MODE` can load the actual plugin. `tests/enable-31-gap-search.test.mjs` checks the scope and tool gate. |
