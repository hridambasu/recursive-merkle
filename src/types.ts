import { Bool, Field, MerkleWitness, Poseidon, Struct } from 'o1js';

/**
 * Height of the Merkle tree. A tree of height `h` has `2^(h-1)` leaves, so the
 * default supports ~2.1 billion leaves while keeping each root recomputation at
 * 31 Poseidon hashes.
 */
export const TREE_HEIGHT = 32;

/** Number of leaves in a tree of height {@link TREE_HEIGHT}. */
export const LEAF_COUNT = 1n << BigInt(TREE_HEIGHT - 1);

/** Merkle path for a single leaf of a {@link TREE_HEIGHT} tree. */
export class MerkleTreeWitness extends MerkleWitness(TREE_HEIGHT) {}

/** Starting value of the running commitment over applied operations. */
export const EMPTY_COMMITMENT = Field(0);

/** Domain separator for the operation hash chain. */
const OPS_CHAIN_PREFIX = 'RecursiveMerkleOps';

type FieldLike = Field | bigint | number;

/**
 * A single tree operation, written `index: from -> to`.
 *
 * `from` must equal the value currently stored at `index`; the leaf is then
 * set to `to`. A read is an operation where `from` and `to` are equal: it
 * proves the current value without changing the tree.
 */
export class MerkleOp extends Struct({
  index: Field,
  from: Field,
  to: Field,
}) {
  /** Change the leaf at `index` from `from` to `to`. */
  static write(index: FieldLike, from: FieldLike, to: FieldLike): MerkleOp {
    return new MerkleOp({ index: Field(index), from: Field(from), to: Field(to) });
  }

  /** Assert that the leaf at `index` currently holds `value`. */
  static read(index: FieldLike, value: FieldLike): MerkleOp {
    return MerkleOp.write(index, value, value);
  }

  /** Whether this operation leaves the tree unchanged. */
  isRead(): Bool {
    return this.from.equals(this.to);
  }

  /** Extend a running commitment with this operation. Works in and out of circuits. */
  commit(previous: Field): Field {
    return Poseidon.hashWithPrefix(OPS_CHAIN_PREFIX, [previous, this.index, this.from, this.to]);
  }

  override toString(): string {
    return `${this.index.toString()}: ${this.from.toString()} -> ${this.to.toString()}`;
  }
}

/**
 * The public state a proof starts from and ends at.
 *
 * - `root`: Merkle root of the tree.
 * - `commitment`: running Poseidon hash chain over every operation applied
 *   since the start of the batch (see {@link commitOps}).
 * - `count`: number of operations applied since the start of the batch.
 */
export class MerkleState extends Struct({
  root: Field,
  commitment: Field,
  count: Field,
}) {
  /** State at the start of a batch: the given root and no operations applied. */
  static initial(root: Field): MerkleState {
    return new MerkleState({ root, commitment: EMPTY_COMMITMENT, count: Field(0) });
  }
}

/**
 * Commitment to an ordered list of operations, computed exactly as the circuit
 * does. A verifier recomputes this from the operations it expects and compares
 * it against the proof's public output.
 */
export function commitOps(ops: readonly MerkleOp[], start: Field = EMPTY_COMMITMENT): Field {
  return ops.reduce((acc, op) => op.commit(acc), start);
}
