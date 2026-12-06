import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { Field } from 'o1js';
import {
  MerkleBatchProver,
  MerkleOp,
  RecursiveMerkle,
  checkStatement,
  verifyBatch,
  type MerkleProof,
} from '../src/index.js';
import { assertField } from './helpers.js';

const ops = [
  MerkleOp.write(0, 0, 10),
  MerkleOp.write(1, 0, 20),
  MerkleOp.read(0, 10),
  MerkleOp.write(1, 20, 21),
];

let prover: MerkleBatchProver;
let initialRoot: Field;
let proof: MerkleProof;

before(async () => {
  await RecursiveMerkle.compile({ proofsEnabled: false });
  prover = new MerkleBatchProver();
  initialRoot = prover.root;
  ({ proof } = await prover.prove(ops));
});

describe('verifyBatch', () => {
  it('accepts the exact batch and reports the final root', async () => {
    const result = await verifyBatch(proof, { initialRoot, ops });

    assert.equal(result.ok, true);
    assert.ok(result.ok);
    assertField(result.finalRoot, prover.root);
    assert.equal(result.opCount, ops.length);
  });

  const tampered: [string, () => MerkleOp[], RegExp][] = [
    ['a changed value', () => [ops[0]!, MerkleOp.write(1, 0, 99), ops[2]!, ops[3]!], /commitment/],
    ['reordered operations', () => [ops[1]!, ops[0]!, ops[2]!, ops[3]!], /commitment/],
    ['a dropped operation', () => ops.slice(0, 3), /covers 4 operations, expected 3/],
    ['an extra operation', () => [...ops, MerkleOp.read(1, 21)], /covers 4 operations, expected 5/],
  ];

  for (const [name, makeOps, reason] of tampered) {
    it(`rejects ${name}`, async () => {
      const result = await verifyBatch(proof, { initialRoot, ops: makeOps() });
      assert.equal(result.ok, false);
      assert.ok(!result.ok);
      assert.match(result.reason, reason);
    });
  }

  it('rejects a different starting root', async () => {
    const result = await verifyBatch(proof, { initialRoot: initialRoot.add(1), ops });
    assert.deepEqual(result, { ok: false, reason: 'proof starts from a different root' });
  });

  it('rejects a proof that starts in the middle of a batch', async () => {
    const middle = new MerkleBatchProver().plan(ops)[1]!.after;
    const { proof: partial } = await RecursiveMerkle.base(middle);

    const result = checkStatement(partial, { initialRoot: middle.root, ops: [] });
    assert.deepEqual(result, {
      ok: false,
      reason: 'proof does not start at the beginning of a batch',
    });
  });
});
