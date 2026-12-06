import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { Field, MerkleTree } from 'o1js';
import {
  InvalidOperationError,
  LEAF_COUNT,
  MerkleBatchProver,
  MerkleOp,
  RecursiveMerkle,
  TREE_HEIGHT,
  commitOps,
  type ProofProgress,
} from '../src/index.js';
import { assertField, assertState } from './helpers.js';

before(async () => {
  await RecursiveMerkle.compile({ proofsEnabled: false });
});

const batch = [
  MerkleOp.write(1, 0, 100),
  MerkleOp.read(1, 100),
  MerkleOp.write(7, 0, 5),
  MerkleOp.write(1, 100, 250),
  MerkleOp.read(42, 0),
];

describe('MerkleBatchProver', () => {
  it('proves a mixed batch of reads and writes', async () => {
    const prover = new MerkleBatchProver();
    const initialRoot = prover.root;

    const { proof, initialState, finalState } = await prover.prove(batch);

    const reference = new MerkleTree(TREE_HEIGHT);
    reference.setLeaf(1n, Field(250));
    reference.setLeaf(7n, Field(5));

    assertField(initialState.root, initialRoot);
    assertState(proof.publicInput, initialState);
    assertState(proof.publicOutput, finalState);
    assertField(finalState.root, reference.getRoot());
    assertField(finalState.commitment, commitOps(batch));
    assertField(finalState.count, batch.length);
    assertField(prover.root, reference.getRoot());
    assertField(prover.getLeaf(1), 250);
    assertField(prover.getLeaf(7), 5);
  });

  it('proves an empty batch as the identity transition', async () => {
    const prover = new MerkleBatchProver();
    const { initialState, finalState } = await prover.prove([]);

    assertState(finalState, initialState);
    assertField(finalState.count, 0);
  });

  for (const segmentSize of [1, 2, 4]) {
    it(`gives the same result when proven in segments of ${segmentSize}`, async () => {
      const prover = new MerkleBatchProver();
      const expected = prover.plan(batch).at(-1)!.after;
      const events: ProofProgress[] = [];

      const { proof } = await prover.prove(batch, {
        segmentSize,
        onProgress: (event) => events.push(event),
      });

      const segments = Math.ceil(batch.length / segmentSize);
      assertState(proof.publicOutput, expected);
      assert.equal(events.filter((e) => e.kind === 'base').length, segments);
      assert.equal(events.filter((e) => e.kind === 'step').length, batch.length);
      assert.equal(events.filter((e) => e.kind === 'merge').length, segments - 1);
    });
  }

  it('continues from the root left by the previous batch', async () => {
    const prover = new MerkleBatchProver();
    await prover.prove([MerkleOp.write(3, 0, 1)]);
    const rootAfterFirst = prover.root;

    const { initialState, finalState } = await prover.prove([MerkleOp.write(3, 1, 2)]);

    assertField(initialState.root, rootAfterFirst);
    assertField(initialState.count, 0);
    assertField(finalState.count, 1);
    assertField(prover.getLeaf(3), 2);
  });

  it('rejects a stale "from" value before proving and keeps its state', async () => {
    const prover = new MerkleBatchProver();
    const rootBefore = prover.root;
    const ops = [MerkleOp.write(1, 0, 10), MerkleOp.write(1, 0, 20)];

    await assert.rejects(prover.prove(ops), (error: unknown) => {
      assert.ok(error instanceof InvalidOperationError);
      assert.equal(error.position, 1);
      assert.match(error.message, /"from" is 0 but the leaf holds 10/);
      return true;
    });
    assertField(prover.root, rootBefore);
    assertField(prover.getLeaf(1), 0);
  });

  it('rejects an index outside the tree', () => {
    const prover = new MerkleBatchProver();
    assert.throws(() => prover.plan([MerkleOp.write(LEAF_COUNT, 0, 1)]), /index must be below/);
  });

  it('rejects an invalid segment size', async () => {
    const prover = new MerkleBatchProver();
    await assert.rejects(prover.prove(batch, { segmentSize: 0 }), RangeError);
  });

  it('starts from a copy of an existing tree', async () => {
    const tree = new MerkleTree(TREE_HEIGHT);
    tree.setLeaf(9n, Field(99));
    const rootBefore = tree.getRoot();
    const prover = new MerkleBatchProver(tree);

    await prover.prove([MerkleOp.write(9, 99, 100)]);

    assertField(tree.getRoot(), rootBefore);
    assertField(prover.getLeaf(9), 100);
  });

  it('rejects a tree of the wrong height', () => {
    assert.throws(() => new MerkleBatchProver(new MerkleTree(8)), /expected a tree of height/);
  });
});
