// Hand-written stub of the provenance wasm package so `tsc` passes without vendor/provenance (releases before
// v0.2.0 do not have it). The real types come from vendor/provenance/image_forge_provenance.d.ts when present.
declare module "*/vendor/provenance/image_forge_provenance.js" {
  export interface Provenance {
    state: "none" | "invalid" | "unreadable" | "valid" | "trusted";
    claimGenerator?: string;
    signer?: string;
    signedAt?: string;
    actions: string[];
    aiGenerated: boolean;
  }
  export function verifyProvenance(bytes: Uint8Array): Provenance;
  export default function init(input?: unknown): Promise<unknown>;
}
