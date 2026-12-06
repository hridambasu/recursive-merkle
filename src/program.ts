import { SelfProof, ZkProgram } from 'o1js';
import { MerkleOp, MerkleState, MerkleTreeWitness } from './types.js';

/**
 * Apply one operation to `state` inside the circuit.
 *
 * The witness must be the Merkle path for `op.index`, and recomputing the root
 * from `op.from` along that path must give the current root. The new root is
 * the same path recomputed with `op.to`.
 */
export function applyOp(state: MerkleState, op: MerkleOp, witness: MerkleTreeWitness): MerkleState {
  witness
    .calculateIndex()
    .assertEquals(op.index, 'witness path does not match the operation index');
  witness
    .calculateRoot(op.from)
    .assertEquals(state.root, `"from" value is not the current value of the leaf`);

  return new MerkleState({
    root: witness.calculateRoot(op.to),
    commitment: op.commit(state.commitment),
    count: state.count.add(1),
  });
}

/**
 * Recursive program proving that a sequence of Merkle tree operations moves
 * the tree from one state to another.
 *
 * Every proof attests to a transition `publicInput -> publicOutput`:
 *
 * - `base(s)`      proves `s -> s` (no operations).
 * - `step(s, p, op)` extends a proof `p: s -> t` with one operation, giving `s -> t'`.
 * - `merge(s, l, r)` joins `l: s -> t` and `r: t -> u` into `s -> u`.
 *
 * `step` gives arbitrarily long sequential chains; `merge` lets independent
 * segments of a batch be proven separately (e.g. on different machines) and
 * combined in a binary tree.
 */
export const RecursiveMerkle = ZkProgram({
  name: 'recursive-merkle',
  publicInput: MerkleState,
  publicOutput: MerkleState,

  methods: {
    base: {
      privateInputs: [],
      async method(input: MerkleState) {
        return { publicOutput: input };
      },
    },

    step: {
      privateInputs: [SelfProof, MerkleOp, MerkleTreeWitness],
      async method(
        input: MerkleState,
        previous: SelfProof<MerkleState, MerkleState>,
        op: MerkleOp,
        witness: MerkleTreeWitness,
      ) {
        previous.verify();
        assertSameState(previous.publicInput, input, 'step: previous proof starts elsewhere');
        return { publicOutput: applyOp(previous.publicOutput, op, witness) };
      },
    },

    merge: {
      privateInputs: [SelfProof, SelfProof],
      async method(
        input: MerkleState,
        left: SelfProof<MerkleState, MerkleState>,
        right: SelfProof<MerkleState, MerkleState>,
      ) {
        left.verify();
        right.verify();
        assertSameState(left.publicInput, input, 'merge: left proof starts elsewhere');
        assertSameState(right.publicInput, left.publicOutput, 'merge: proofs are not contiguous');
        return { publicOutput: right.publicOutput };
      },
    },
  },
});

/** Proof produced by {@link RecursiveMerkle}. */
export class RecursiveMerkleProof extends RecursiveMerkle.Proof {}

function assertSameState(actual: MerkleState, expected: MerkleState, context: string): void {
  actual.root.assertEquals(expected.root, `${context} (root)`);
  actual.commitment.assertEquals(expected.commitment, `${context} (commitment)`);
  actual.count.assertEquals(expected.count, `${context} (count)`);
}
