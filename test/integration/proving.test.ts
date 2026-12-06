/**
 * End-to-end test with real proofs: compiles the circuit, proves a batch with
 * every method (base, step and merge), serializes the proof and verifies it
 * against the verification key.
 *
 * Takes a few minutes. Run with `npm run test:prove`.
 */
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { Field, JsonProof, VerificationKey } from 'o1js';
import {
  MerkleBatchProver,
  MerkleOp,
  RecursiveMerkle,
  RecursiveMerkleProof,
  verifyBatch,
  type MerkleProof,
} from '../../src/index.js';
import { assertField } from '../helpers.js';

const ops = [
  MerkleOp.write(0, 0, 10),
  MerkleOp.write(1, 0, 20),
  MerkleOp.read(0, 10),
  MerkleOp.write(1, 20, 21),
];

describe('RecursiveMerkle with proofs enabled', () => {
  let verificationKey: VerificationKey;
  let prover: MerkleBatchProver;
  let initialRoot: Field;
  let proof: MerkleProof;

  before(async () => {
    ({ verificationKey } = await RecursiveMerkle.compile({ proofsEnabled: true }));
    prover = new MerkleBatchProver();
    initialRoot = prover.root;
    // Two segments of two operations: exercises base, step and merge.
    ({ proof } = await prover.prove(ops, { segmentSize: 2 }));
  });

  it('verifies a serialized proof against the verification key', async () => {
    const restored = await RecursiveMerkleProof.fromJSON(proof.toJSON());

    const result = await verifyBatch(restored, { initialRoot, ops, verificationKey });

    assert.ok(result.ok, result.ok ? undefined : result.reason);
    assertField(result.finalRoot, prover.root);
    assert.equal(result.opCount, ops.length);
  });

  it('rejects a proof whose public output was altered', async () => {
    const json: JsonProof = proof.toJSON();
    const forged = await RecursiveMerkleProof.fromJSON({
      ...json,
      publicOutput: ['12345', ...json.publicOutput.slice(1)],
    });

    const result = await verifyBatch(forged, { initialRoot, ops, verificationKey });

    assert.deepEqual(result, { ok: false, reason: 'proof is not valid' });
  });
});
