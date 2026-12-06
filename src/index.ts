export {
  TREE_HEIGHT,
  LEAF_COUNT,
  EMPTY_COMMITMENT,
  MerkleTreeWitness,
  MerkleOp,
  MerkleState,
  commitOps,
} from './types.js';
export { RecursiveMerkle, RecursiveMerkleProof, applyOp } from './program.js';
export {
  MerkleBatchProver,
  InvalidOperationError,
  type MerkleProof,
  type BatchProof,
  type PlannedStep,
  type ProveOptions,
  type ProofProgress,
} from './prover.js';
export {
  checkStatement,
  verifyBatch,
  type ExpectedBatch,
  type VerificationResult,
} from './verifier.js';
