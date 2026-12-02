/**
 * Pure security-status classification for the Network & Security page.
 * Every classifier returns an honest state — never a hardcoded green.
 */
import type { NetworkState } from "../client/api";
/** Minimal participant shape the security summary needs. */
export interface SecurityParticipant {
  keyMatch: boolean | null;
  pqc: { registered: boolean; possessionProven: boolean } | null;
}

export type CheckState = "pass" | "fail" | "warn" | "unknown";

export interface SecurityCheck {
  key: string;
  label: string;
  state: CheckState;
  detail: string;
}

/**
 * Overall connection classification from the live network read:
 * connected / degraded / disconnected / unable to verify.
 */
export interface NetworkCheckInput {
  reachable?: boolean | null;
  registryDeployed?: boolean | null;
  verifierDeployed?: boolean | null;
}

export function classifyNetwork(
  n: NetworkCheckInput | null,
): { state: CheckState; label: string; detail: string } {
  if (!n || n.reachable == null) {
    return { state: "unknown", label: "Unable to verify", detail: "No network check has completed." };
  }
  if (!n.reachable) {
    return {
      state: "fail",
      label: "Disconnected",
      detail: "The EVM RPC endpoint did not respond to the last check.",
    };
  }
  if (n.registryDeployed === false || n.verifierDeployed === false) {
    return {
      state: "warn",
      label: "Degraded",
      detail: "The node responds, but a required contract is not deployed at the configured address.",
    };
  }
  if (n.registryDeployed == null || n.verifierDeployed == null) {
    return {
      state: "unknown",
      label: "Partially verified",
      detail: "Connectivity confirmed; contract presence not yet checked.",
    };
  }
  return {
    state: "pass",
    label: "Connected",
    detail: "RPC responding and both contracts return deployed bytecode.",
  };
}

/** Per-participant PQC presentation state from the live verifier read. */
export function pqcState(pqc: {
  registered: boolean;
  possessionProven: boolean;
} | null): { state: CheckState; label: string } {
  if (!pqc) return { state: "unknown", label: "Not checked" };
  if (pqc.registered && pqc.possessionProven) return { state: "pass", label: "Registered · proven" };
  if (pqc.registered) return { state: "warn", label: "Registered · possession unproven" };
  return { state: "fail", label: "Not registered" };
}

/** Authorization-window presentation state from the live REST read. */
export function windowState(w: {
  found: boolean;
  live: boolean;
} | null): { state: CheckState; label: string } {
  if (!w) return { state: "unknown", label: "Not checked" };
  if (w.live) return { state: "pass", label: "Live" };
  if (w.found) return { state: "warn", label: "Expired or exhausted" };
  return { state: "warn", label: "No window" };
}

/**
 * The workspace security summary. Every entry is computed from a real check
 * result; anything unchecked is "unknown", never green.
 */
export function securityChecks(input: {
  network: { reachable: boolean | null; registryDeployed: boolean | null; verifierDeployed: boolean | null } | null;
  precompiles: { pqcVerify: { referencedByVerifierCode: boolean }; pqcKeyStatus: { referencedByVerifierCode: boolean } } | null;
  participants: SecurityParticipant[] | null;
  window: { found: boolean; live: boolean } | null;
  checkedParticipant: boolean;
}): SecurityCheck[] {
  const net = classifyNetwork(input.network);
  const checks: SecurityCheck[] = [
    {
      key: "network",
      label: "Network connectivity",
      state: net.state,
      detail: net.detail,
    },
    {
      key: "registry",
      label: "CoordinationRegistry deployed",
      state:
        input.network?.registryDeployed == null
          ? "unknown"
          : input.network.registryDeployed
            ? "pass"
            : "fail",
      detail:
        input.network?.registryDeployed == null
          ? "Not checked."
          : input.network.registryDeployed
            ? "Deployed bytecode present at the configured address."
            : "No bytecode at the configured address.",
    },
    {
      key: "verifier",
      label: "PqcVerifier deployed",
      state:
        input.network?.verifierDeployed == null
          ? "unknown"
          : input.network.verifierDeployed
            ? "pass"
            : "fail",
      detail:
        input.network?.verifierDeployed == null
          ? "Not checked."
          : input.network.verifierDeployed
            ? "Deployed bytecode present at the configured address."
            : "No bytecode at the configured address.",
    },
    {
      key: "precompiles",
      label: "PQC precompiles in use",
      state:
        input.precompiles == null
          ? "unknown"
          : input.precompiles.pqcVerify.referencedByVerifierCode &&
              input.precompiles.pqcKeyStatus.referencedByVerifierCode
            ? "pass"
            : "fail",
      detail:
        input.precompiles == null
          ? "Not checked."
          : input.precompiles.pqcVerify.referencedByVerifierCode &&
              input.precompiles.pqcKeyStatus.referencedByVerifierCode
            ? "The deployed verifier's bytecode references pqcVerify (0x0A01) and pqcKeyStatus (0x0A02)."
            : "The deployed verifier bytecode does not reference the expected precompiles.",
    },
  ];

  if (input.checkedParticipant) {
    const participants = input.participants ?? [];
    if (participants.length === 0) {
      checks.push({
        key: "keys",
        label: "Participant keys registered",
        state: "unknown",
        detail: "No participants configured.",
      });
    } else {
      const registered = participants.filter((p) => p.pqc?.registered).length;
      const proven = participants.filter((p) => p.pqc?.possessionProven).length;
      const matched = participants.filter((p) => p.keyMatch === true).length;
      checks.push({
        key: "keys",
        label: "Participant keys registered",
        state: registered === participants.length ? "pass" : registered > 0 ? "warn" : "fail",
        detail: `${registered}/${participants.length} registered on-chain.`,
      });
      checks.push({
        key: "pop",
        label: "Proof of possession verified",
        state: proven === participants.length ? "pass" : proven > 0 ? "warn" : "fail",
        detail: `${proven}/${participants.length} proven on-chain.`,
      });
      checks.push({
        key: "keymatch",
        label: "Registered keys match keystore",
        state:
          matched === participants.length
            ? "pass"
            : matched > 0
              ? "warn"
              : participants.some((p) => p.keyMatch === false)
                ? "fail"
                : "unknown",
        detail:
          matched === participants.length
            ? "Every on-chain key equals the keystore's ML-DSA public key (fingerprint comparison)."
            : participants.some((p) => p.keyMatch === false)
              ? "At least one on-chain key does not match the keystore key."
              : "Key fingerprints could not be compared.",
      });
    }
    const w = windowState(input.window);
    checks.push({
      key: "window",
      label: "Authorization window (connected participant)",
      state: w.state,
      detail: w.label === "Live" ? "A bounded EVM window is live for the connected participant." : w.label + ".",
    });
  }

  return checks;
}
