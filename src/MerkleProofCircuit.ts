import {
  Field,
  MerkleMap,
  MerkleMapWitness,
  Circuit,
  Struct,
  Poseidon,
  MerkleWitness,
  SelfProof,
  RecursiveProvable,
  ZkProgram
} from 'o1js';

const TREE_HEIGHT = 20;

export class MyMerkleWitness extends MerkleWitness(TREE_HEIGHT) {}

export class MerkleOp extends Struct({
  key: Field,
  oldValue: Field,
  newValue: Field,
  witness: MyMerkleWitness,
}) {}

export class MerkleState extends Struct({
  root: Field
}) {}

export const MerkleProgram = ZkProgram({
  name: 'MerkleRecursive',

  publicInput: MerkleState,

  methods: {
    base: {
      privateInputs: [MerkleOp],

      method(state: MerkleState, op: MerkleOp) {
        const calculatedRoot = op.witness.calculateRoot(Poseidon.hash([op.key, op.oldValue]));
        calculatedRoot.assertEquals(state.root);

        const newRoot = op.witness.calculateRoot(Poseidon.hash([op.key, op.newValue]));

        return new MerkleState({ root: newRoot });
      },
    },

    step: {
      privateInputs: [MerkleOp, SelfProof],

      method(state: MerkleState, op: MerkleOp, earlierProof: SelfProof<MerkleState, MerkleOp>) {
        earlierProof.verify();

        const prevRoot = earlierProof.publicInput.root;

        const calculatedRoot = op.witness.calculateRoot(Poseidon.hash([op.key, op.oldValue]));
        calculatedRoot.assertEquals(prevRoot);

        const newRoot = op.witness.calculateRoot(Poseidon.hash([op.key, op.newValue]));

        return new MerkleState({ root: newRoot });
      },
    },
  },
});

export const MerkleProof = RecursiveProvable(MerkleProgram);
