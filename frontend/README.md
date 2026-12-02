# QoreChain Coordination — Web Workspace

A light, editorial coordination workspace for multi-party agreements on the
QoreChain Diana testnet (EVM chain id 9800). Phase 1 ships the application
shell and the full **Agreement Details** experience, backed by live contract
reads against the deployed `CoordinationRegistry` and `PqcVerifier` from the
POC in `../qore-tests`.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm run typecheck  # strict TypeScript
```

The registry/verifier addresses are read from `../qore-tests/artifacts/deployment.json`
(override with `REGISTRY_ADDRESS` / `VERIFIER_ADDRESS` / `QORE_EVM_RPC_URL`).

## Open the demo agreement

- `/agreements/1` — agreement `QC-POC-001` (the executed end-to-end scenario).
- `?as=buyer|supplier|logistics` connects the corresponding POC demo identity
  (testnet keys held server-side by the coordination service; labeled as such
  in the UI).

## Architecture

```
src/app/                 App Router pages + API routes
  api/network              live chain status (chain id, tip, registry code)
  api/identities           demo participant identities (role + address only)
  api/agreements/[key]     full typed agreement view (live reads + events)
  api/agreements/[key]/actions   sign + broadcast + read-back
src/components/shell/    AppSidebar, AppHeader, Breadcrumbs, NetworkIndicator,
                         WalletIdentity
src/components/ui/       StatusBadge, ConfirmationDialog, TransactionReceipt,
                         Loading/Error/Empty states
src/components/agreement/ AgreementHeader, CommercialSummary, ParticipantCard,
                         ApprovalProgress, LifecycleTimeline, VersionHistory,
                         TermsComparison, CommitmentDisplay, OnChainEvidence,
                         ContextualActionPanel, AgreementDetailsScreen
src/lib/types.ts         presentation-layer types (DataProvenance everywhere)
src/lib/server/          chain boundary: config, registry reads, events,
                         terms verification, keystore, actions
src/lib/client/          identity context, network + agreement hooks, api
```

### Data honesty rules

- Current state, approvals, confirmations, PQC key status: **live contract reads**.
- Lifecycle events: contract event logs when the node still holds them;
  otherwise the recorded run artifact (`../qore-tests/artifacts/e2e-scenario.json`,
  real tx hashes) — every event is labeled with its provenance.
- Commercial terms live off-chain by design (the registry stores SHAKE-256
  commitments only). Terms records in `src/lib/server/terms-records.ts` are
  **verified against the on-chain commitment** before display; unverified
  terms are never shown as facts.
- No explorer URLs are invented: transaction hashes are copy-only unless
  `EXPLORER_URL` is configured.

### POC limitations (labeled in the UI)

- Identity = acting as one of the POC demo participants (ML-DSA-87 signing is
  not available through browser wallets).
- The chain admits EVM transactions only inside per-account authorization
  windows; if a window is exhausted the tx fails and the error is surfaced
  verbatim with the fix (`scripts/open-authorization-windows.ts`).
- Dispute resolution is unanimous and nonce-bound; in this POC the server
  assembles all three demo signatures for that single transaction.
