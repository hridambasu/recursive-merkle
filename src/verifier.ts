import { Field, verify, type VerificationKey } from 'o1js';
import { RecursiveMerkle } from './program.js';
import type { MerkleProof } from './prover.js';
import { EMPTY_COMMITMENT, MerkleOp, commitOps } from './types.js';

/** What the verifier expects the proof to cover. */
export interface ExpectedBatch {
  /** Root of the tree before the batch. */
  initialRoot: Field;
  /** The operations, in the order they must have been applied. */
  ops: readonly MerkleOp[];
}

export type VerificationResult =
  { ok: true; finalRoot: Field; opCount: number } | { ok: false; reason: string };

/**
 * Check that a proof's public statement covers exactly the expected batch:
 * it starts from `initialRoot` with no operations applied, and ends after
 * `ops.length` operations whose hash chain matches `ops`.
 *
 * This does not check the proof itself; use {@link verifyBatch} for that.
 */
export function checkStatement(proof: MerkleProof, expected: ExpectedBatch): VerificationResult {
  const start = proof.publicInput;
  const end = proof.publicOutput;
  const opCount = expected.ops.length;

  if (!eq(start.root, expected.initialRoot)) {
    return fail('proof starts from a different root');
  }
  if (!eq(start.commitment, EMPTY_COMMITMENT) || !eq(start.count, Field(0))) {
    return fail('proof does not start at the beginning of a batch');
  }
  if (!eq(end.count, Field(opCount))) {
    return fail(`proof covers ${end.count.toString()} operations, expected ${opCount}`);
  }
  if (!eq(end.commitment, commitOps(expected.ops))) {
    return fail('operations do not match the commitment in the proof');
  }
  return { ok: true, finalRoot: end.root, opCount };
}

/**
 * Verify a proof and check that it covers exactly the expected batch.
 *
 * Pass the `verificationKey` returned by `RecursiveMerkle.compile()` to verify
 * against a specific key (for example in a separate process that only received
 * the key and a serialized proof). Without it, the proof is checked by the
 * locally compiled program.
 */
export async function verifyBatch(
  proof: MerkleProof,
  expected: ExpectedBatch & { verificationKey?: VerificationKey | string },
): Promise<VerificationResult> {
  const valid = expected.verificationKey
    ? await verify(proof, expected.verificationKey)
    : await RecursiveMerkle.verify(proof);
  if (!valid) return fail('proof is not valid');
  return checkStatement(proof, expected);
}

function eq(a: Field, b: Field): boolean {
  return a.toBigInt() === b.toBigInt();
}

function fail(reason: string): VerificationResult {
  return { ok: false, reason };
}
