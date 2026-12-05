# Pi-function maintenance

| Requirement | Regression guard |
| --- | --- |
| `/function` must see its own full Find Skills receipt before a proposal, even when Context Mode folds the transcript copy. Keep `ctx_search` and task execution blocked during assembly. | `npm run test:sdk` exercises the model-facing context with a folded receipt; `PI_FUNCTION_TEST_CONTEXT_MODE` can load the actual plugin. `tests/enable-31-gap-search.test.mjs` checks the scope and tool gate. |
| Separate already enabled cross-task retention from task-specific selection in each project proposal. The model judges anew; neither a fixed list nor the retention label may activate extra tools or bypass exclusions. | `tests/enable-14-project-context.test.mjs` checks both entry points, active retention, exclusion and re-evaluation; `npm run test:sdk` checks the separate retention section after real receipt replay. |
