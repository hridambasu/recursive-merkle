import { Field, MerkleTree, type Proof } from 'o1js';
import { RecursiveMerkle } from './program.js';
import { LEAF_COUNT, MerkleOp, MerkleState, MerkleTreeWitness, TREE_HEIGHT } from './types.js';

/** A proof produced by {@link RecursiveMerkle}: `publicInput -> publicOutput`. */
export type MerkleProof = Proof<MerkleState, MerkleState>;

/** An operation together with the witness and states needed to prove it. */
export interface PlannedStep {
  op: MerkleOp;
  witness: MerkleTreeWitness;
  before: MerkleState;
  after: MerkleState;
}

/** Progress events emitted while a batch is being proven. */
export type ProofProgress =
  | { kind: 'base'; segment: number; segments: number }
  | { kind: 'step'; position: number; total: number }
  | { kind: 'merge'; merged: number; merges: number };

export interface ProveOptions {
  /**
   * Split the batch into independent segments of this many operations, prove
   * each segment as its own recursive chain, then combine the segments with
   * `merge` in a binary tree. Defaults to a single sequential chain.
   */
  segmentSize?: number;
  /** Called before each proof is generated. */
  onProgress?: (event: ProofProgress) => void;
}

export interface BatchProof {
  proof: MerkleProof;
  initialState: MerkleState;
  finalState: MerkleState;
}

/** Thrown when an operation cannot be applied to the current tree. */
export class InvalidOperationError extends Error {
  constructor(
    readonly position: number,
    readonly op: MerkleOp,
    reason: string,
  ) {
    super(`operation #${position} (${op.toString()}): ${reason}`);
    this.name = 'InvalidOperationError';
  }
}

/**
 * Keeps the off-chain Merkle tree and turns batches of operations into a single
 * recursive proof.
 *
 * The tree is only updated once a batch has been fully proven, so a rejected
 * operation or a failed proof leaves the prover's state untouched.
 */
export class MerkleBatchProver {
  #tree: MerkleTree;

  constructor(tree: MerkleTree = new MerkleTree(TREE_HEIGHT)) {
    if (tree.height !== TREE_HEIGHT) {
      throw new Error(`expected a tree of height ${TREE_HEIGHT}, got ${tree.height}`);
    }
    this.#tree = tree.clone();
  }

  /** Current Merkle root. */
  get root(): Field {
    return this.#tree.getRoot();
  }

  /** Current value of a leaf. Unset leaves are zero. */
  getLeaf(index: bigint | number): Field {
    return this.#tree.getLeaf(BigInt(index));
  }

  /** A copy of the current tree. */
  snapshot(): MerkleTree {
    return this.#tree.clone();
  }

  /**
   * Check every operation against the current tree and compute its witness,
   * without changing the prover's state.
   *
   * @throws {InvalidOperationError} if an index is out of range or a `from`
   *   value does not match the leaf at that point in the batch.
   */
  plan(ops: readonly MerkleOp[]): PlannedStep[] {
    return this.#simulate(ops).steps;
  }

  /** Prove a batch of operations and apply it to the tree. */
  async prove(ops: readonly MerkleOp[], options: ProveOptions = {}): Promise<BatchProof> {
    const { steps, tree } = this.#simulate(ops);
    const initialState = MerkleState.initial(this.root);
    const segmentSize = options.segmentSize ?? Math.max(steps.length, 1);
    if (!Number.isInteger(segmentSize) || segmentSize < 1) {
      throw new RangeError(`segmentSize must be a positive integer, got ${segmentSize}`);
    }

    const segments = chunk(steps, segmentSize);
    const segmentProofs: MerkleProof[] = [];
    for (const [i, segment] of segments.entries()) {
      const start = segment[0]?.before ?? initialState;
      options.onProgress?.({ kind: 'base', segment: i + 1, segments: segments.length });
      segmentProofs.push(await proveChain(start, segment, i * segmentSize, steps.length, options));
    }

    const proof = await mergeAll(segmentProofs, options);
    this.#tree = tree;
    return { proof, initialState, finalState: proof.publicOutput };
  }

  #simulate(ops: readonly MerkleOp[]): { steps: PlannedStep[]; tree: MerkleTree } {
    const tree = this.#tree.clone();
    let state = MerkleState.initial(tree.getRoot());
    const steps: PlannedStep[] = [];

    ops.forEach((op, position) => {
      const index = op.index.toBigInt();
      if (index >= LEAF_COUNT) {
        throw new InvalidOperationError(position, op, `index must be below ${LEAF_COUNT}`);
      }
      const current = tree.getLeaf(index);
      if (current.toBigInt() !== op.from.toBigInt()) {
        throw new InvalidOperationError(
          position,
          op,
          `"from" is ${op.from.toString()} but the leaf holds ${current.toString()}`,
        );
      }

      const witness = new MerkleTreeWitness(tree.getWitness(index));
      tree.setLeaf(index, op.to);
      const after = new MerkleState({
        root: tree.getRoot(),
        commitment: op.commit(state.commitment),
        count: state.count.add(1),
      });
      steps.push({ op, witness, before: state, after });
      state = after;
    });

    return { steps, tree };
  }
}

async function proveChain(
  start: MerkleState,
  steps: readonly PlannedStep[],
  offset: number,
  total: number,
  { onProgress }: ProveOptions,
): Promise<MerkleProof> {
  let { proof } = await RecursiveMerkle.base(start);
  for (const [i, { op, witness }] of steps.entries()) {
    onProgress?.({ kind: 'step', position: offset + i + 1, total });
    ({ proof } = await RecursiveMerkle.step(start, proof, op, witness));
  }
  return proof;
}

async function mergeAll(proofs: MerkleProof[], { onProgress }: ProveOptions): Promise<MerkleProof> {
  const merges = proofs.length - 1;
  let merged = 0;
  let level = proofs;
  while (level.length > 1) {
    const next: MerkleProof[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]!;
      const right = level[i + 1];
      if (right === undefined) {
        next.push(left);
        continue;
      }
      onProgress?.({ kind: 'merge', merged: ++merged, merges });
      const { proof } = await RecursiveMerkle.merge(left.publicInput, left, right);
      next.push(proof);
    }
    level = next;
  }
  return level[0]!;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  if (items.length === 0) return [[]];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
