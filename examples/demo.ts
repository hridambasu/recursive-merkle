/**
 * End-to-end walkthrough: prove a batch of reads and writes, hand the proof to
 * a verifier as JSON, and check it against the operations the verifier expects.
 *
 *   npm run demo                         # real proofs (a few minutes)
 *   npm run demo:fast                    # proofs disabled, runs in seconds
 *   npm run demo -- --segment-size 2     # prove in segments and merge them
 */
import { parseArgs } from 'node:util';
import type { Field } from 'o1js';
import {
  MerkleBatchProver,
  MerkleOp,
  RecursiveMerkle,
  RecursiveMerkleProof,
  verifyBatch,
  type ProofProgress,
} from '../src/index.js';

const { values: args } = parseArgs({
  options: {
    'no-proofs': { type: 'boolean', default: false },
    'segment-size': { type: 'string' },
  },
});
const proofsEnabled = !args['no-proofs'];
const segmentSize = args['segment-size'] ? Number(args['segment-size']) : undefined;

const ops = [
  MerkleOp.write(1, 0, 100),
  MerkleOp.write(2, 0, 50),
  MerkleOp.read(1, 100),
  MerkleOp.write(1, 100, 75),
  MerkleOp.write(2, 50, 75),
  MerkleOp.read(3, 0),
];

console.log(`recursive-merkle demo (proofs ${proofsEnabled ? 'enabled' : 'disabled'})\n`);
console.log(`Batch of ${ops.length} operations:`);
ops.forEach((op, i) => {
  const kind = op.isRead().toBoolean() ? 'read ' : 'write';
  console.log(`  #${i + 1}  ${kind}  leaf ${op.toString()}`);
});

let start = performance.now();
process.stdout.write('\nCompiling... ');
const { verificationKey } = await RecursiveMerkle.compile({ proofsEnabled });
console.log(`done in ${seconds(start)}`);

const prover = new MerkleBatchProver();
const initialRoot = prover.root;

console.log('Proving...');
start = performance.now();
const { proof, finalState } = await prover.prove(ops, { segmentSize, onProgress: logProgress });
console.log(`Proved ${ops.length} operations in ${seconds(start)}`);
console.log(`  initial root  ${short(initialRoot)}`);
console.log(`  final root    ${short(finalState.root)}`);
console.log(`  commitment    ${short(finalState.commitment)}`);

// The verifier only sees the JSON proof, the verification key, the starting
// root and the list of operations it expects to have been applied.
const json = JSON.stringify(proof.toJSON());
const received = await RecursiveMerkleProof.fromJSON(JSON.parse(json));
const key = proofsEnabled ? verificationKey : undefined;

console.log(`\nVerifying (${(json.length / 1024).toFixed(1)} KiB proof)...`);
start = performance.now();
const result = await verifyBatch(received, { initialRoot, ops, verificationKey: key });
if (!result.ok) throw new Error(`verification failed: ${result.reason}`);
console.log(
  `  accepted in ${seconds(start)}: ${result.opCount} operations, final root ${short(result.finalRoot)}`,
);

const reordered = [ops[1]!, ops[0]!, ...ops.slice(2)];
const rejected = await verifyBatch(received, { initialRoot, ops: reordered, verificationKey: key });
console.log(
  `  same proof, operations reordered: ${rejected.ok ? 'accepted (unexpected!)' : `rejected (${rejected.reason})`}`,
);

function logProgress(event: ProofProgress): void {
  switch (event.kind) {
    case 'base':
      console.log(`  base   segment ${event.segment}/${event.segments}`);
      break;
    case 'step':
      console.log(`  step   operation ${event.position}/${event.total}`);
      break;
    case 'merge':
      console.log(`  merge  ${event.merged}/${event.merges}`);
      break;
  }
}

function seconds(since: number): string {
  return `${((performance.now() - since) / 1000).toFixed(1)}s`;
}

function short(value: Field): string {
  const digits = value.toString();
  return digits.length > 16 ? `${digits.slice(0, 8)}…${digits.slice(-6)}` : digits;
}
