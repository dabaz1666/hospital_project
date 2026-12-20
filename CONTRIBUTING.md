# Contribution and pull-request policy

## Branches

- `main` is protected and must always contain runnable code.
- Every work item is implemented in a separate branch.
- Branch names use `feature/<work-item-id>-short-name`, `fix/<work-item-id>-short-name`, or `docs/<work-item-id>-short-name`.

## Pull requests

1. Link the Azure DevOps work item in the PR description.
2. Require at least one teammate approval before merge.
3. The author cannot approve their own PR.
4. All automated checks and the local Docker smoke test must pass.
5. Use squash merge and delete the source branch after merge.
6. Do not commit secrets, `.env`, generated build output, or local editor settings.

## Definition of ready for review

- The requested behavior works end to end.
- Error and empty states are handled.
- Relevant documentation is updated.
- The author ran `docker compose up --build` and tested the change.

