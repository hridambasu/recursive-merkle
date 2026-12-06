import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { Field, MerkleTree } from 'o1js';
import { MerkleOp, MerkleState, RecursiveMerkle, TREE_HEIGHT, commitOps } from '../src/index.js';
import { assertField, assertState, witnessFor } from './helpers.js';

before(async () => {
  await RecursiveMerkle.compile({ proofsEnabled: false });
});

describe('RecursiveMerkle circuit', () => {
  it('base proves the identity transition', async () => {
    const state = MerkleState.initial(new MerkleTree(TREE_HEIGHT).getRoot());
    const { proof } = await RecursiveMerkle.base(state);

    assertState(proof.publicInput, state);
    assertState(proof.publicOutput, state);
  });

  it('step applies a write and advances the commitment', async () => {
    const tree = new MerkleTree(TREE_HEIGHT);
    const start = MerkleState.initial(tree.getRoot());
    const op = MerkleOp.write(5, 0, 42);

    const { proof: base } = await RecursiveMerkle.base(start);
    const { proof } = await RecursiveMerkle.step(start, base, op, witnessFor(tree, 5));
    tree.setLeaf(5n, op.to);

    assertState(proof.publicInput, start);
    assertField(proof.publicOutput.root, tree.getRoot());
    assertField(proof.publicOutput.commitment, commitOps([op]));
    assertField(proof.publicOutput.count, 1);
  });

  it('step treats a read as a check that leaves the root unchanged', async () => {
    const tree = new MerkleTree(TREE_HEIGHT);
    tree.setLeaf(3n, Field(9));
    const start = MerkleState.initial(tree.getRoot());
    const op = MerkleOp.read(3, 9);

    const { proof: base } = await RecursiveMerkle.base(start);
    const { proof } = await RecursiveMerkle.step(start, base, op, witnessFor(tree, 3));

    assert.equal(op.isRead().toBoolean(), true);
    assertField(proof.publicOutput.root, start.root);
    assertField(proof.publicOutput.commitment, commitOps([op]));
    assertField(proof.publicOutput.count, 1);
  });

  it('step rejects a "from" value that is not the current leaf', async () => {
    const tree = new MerkleTree(TREE_HEIGHT);
    const start = MerkleState.initial(tree.getRoot());
    const { proof: base } = await RecursiveMerkle.base(start);

    await assert.rejects(
      RecursiveMerkle.step(start, base, MerkleOp.write(5, 1, 2), witnessFor(tree, 5)),
      /"from" value is not the current value of the leaf/,
    );
  });

  it('step rejects a witness for a different index', async () => {
    const tree = new MerkleTree(TREE_HEIGHT);
    const start = MerkleState.initial(tree.getRoot());
    const { proof: base } = await RecursiveMerkle.base(start);

    await assert.rejects(
      RecursiveMerkle.step(start, base, MerkleOp.write(5, 0, 2), witnessFor(tree, 6)),
      /witness path does not match the operation index/,
    );
  });

  it('step rejects a previous proof that starts from another state', async () => {
    const tree = new MerkleTree(TREE_HEIGHT);
    const start = MerkleState.initial(tree.getRoot());
    const elsewhere = MerkleState.initial(start.root.add(1));
    const { proof: base } = await RecursiveMerkle.base(elsewhere);

    await assert.rejects(
      RecursiveMerkle.step(start, base, MerkleOp.write(0, 0, 1), witnessFor(tree, 0)),
      /previous proof starts elsewhere/,
    );
  });

  describe('merge', () => {
    const tree = new MerkleTree(TREE_HEIGHT);
    const first = MerkleOp.write(1, 0, 10);
    const second = MerkleOp.write(2, 0, 20);
    let s0: MerkleState;
    let left: Awaited<ReturnType<typeof RecursiveMerkle.step>>['proof'];
    let right: typeof left;

    before(async () => {
      s0 = MerkleState.initial(tree.getRoot());
      const w1 = witnessFor(tree, 1);
      ({ proof: left } = await RecursiveMerkle.step(
        s0,
        (await RecursiveMerkle.base(s0)).proof,
        first,
        w1,
      ));
      tree.setLeaf(1n, first.to);

      const s1 = left.publicOutput;
      const w2 = witnessFor(tree, 2);
      ({ proof: right } = await RecursiveMerkle.step(
        s1,
        (await RecursiveMerkle.base(s1)).proof,
        second,
        w2,
      ));
      tree.setLeaf(2n, second.to);
    });

    it('joins contiguous proofs into one transition', async () => {
      const { proof } = await RecursiveMerkle.merge(s0, left, right);

      assertState(proof.publicInput, s0);
      assertField(proof.publicOutput.root, tree.getRoot());
      assertField(proof.publicOutput.commitment, commitOps([first, second]));
      assertField(proof.publicOutput.count, 2);
    });

    it('rejects proofs that are not contiguous', async () => {
      await assert.rejects(
        RecursiveMerkle.merge(s0, left, left),
        /merge: proofs are not contiguous/,
      );
    });

    it('rejects a left proof that starts from another state', async () => {
      await assert.rejects(
        RecursiveMerkle.merge(left.publicOutput, left, right),
        /merge: left proof starts elsewhere/,
      );
    });
  });
});
