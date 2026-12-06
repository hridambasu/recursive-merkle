# recursive-merkle

[![CI](https://github.com/hridambasu/recursive-merkle/actions/workflows/ci.yml/badge.svg)](https://github.com/hridambasu/recursive-merkle/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![o1js](https://img.shields.io/badge/o1js-3.x-7a5cff.svg)](https://github.com/o1-labs/o1js)

A recursive zk-SNARK, written in [o1js](https://github.com/o1-labs/o1js), that proves an arbitrarily
long sequence of reads and writes on a Merkle tree. However many operations a batch contains, the
result is one constant-size proof that says:

> Starting from root `R₀`, these exact operations were applied in this exact order, and the tree
> ended at root `Rₙ`.

A verifier checks that statement with only the starting root, the list of operations it expects,
and the proof. It never needs the tree.

## Contents

- [How it works](#how-it-works)
- [Getting started](#getting-started)
- [Usage](#usage)
- [Performance](#performance)
- [Design notes](#design-notes)
- [Project layout](#project-layout)

## How it works

### Operations

Every operation is written `index: from -> to`. The value currently stored at leaf `index` must
equal `from`; the leaf is then set to `to`. A **read** is an operation where `from` and `to` are
equal: it proves the current value without changing the tree. Leaves that were never written hold
`0`.

```ts
MerkleOp.write(7, 0, 100); // leaf 7: 0 -> 100
MerkleOp.read(7, 100); // leaf 7: 100 -> 100
```

### Public state

Each proof attests to a transition between two `MerkleState` values:

| Field        | Meaning                                                                        |
| ------------ | ------------------------------------------------------------------------------ |
| `root`       | Merkle root of the tree (height 32, so 2³¹ leaves)                             |
| `commitment` | Running Poseidon hash chain over every operation applied since the batch began |
| `count`      | Number of operations applied since the batch began                             |

The commitment is `Cᵢ = Poseidon(Cᵢ₋₁, indexᵢ, fromᵢ, toᵢ)` with `C₀ = 0`, using a domain-separated
prefix. It binds the proof to the full, ordered list of operations while keeping the public
input and output a fixed size, no matter how long the batch is.

A proof for a whole batch therefore has:

```
publicInput  = { root: R₀, commitment: 0,  count: 0 }
publicOutput = { root: Rₙ, commitment: Cₙ, count: n }
```

The verifier recomputes `Cₙ` from the operations it expects. If the proof is valid and the
commitment and count match, every one of those operations was applied, in order, starting from
`R₀`.

### The recursive program

`RecursiveMerkle` is a single `ZkProgram` with three methods. Every proof covers a segment
`publicInput -> publicOutput`:

| Method                  | Proves                                                  | Verifies |
| ----------------------- | ------------------------------------------------------- | -------- |
| `base(s)`               | `s -> s`: the empty segment                             | 0 proofs |
| `step(s, prev, op, w)`  | `prev: s -> t` extended by one operation: `s -> t'`     | 1 proof  |
| `merge(s, left, right)` | `left: s -> t` and `right: t -> u` joined into `s -> u` | 2 proofs |

Inside `step`, the circuit checks that the Merkle path `w` belongs to `op.index`, that hashing
`op.from` up the path gives the current root, and then recomputes the root with `op.to`.

A batch can be proven as one sequential chain, or split into segments that are proven
independently (in parallel, or on different machines) and merged pairwise:

```mermaid
flowchart LR
    subgraph seg1 [Segment 1]
        B1["base(S₀)"] --> A1["step op₁"] --> A2["step op₂"]
    end
    subgraph seg2 [Segment 2]
        B2["base(S₂)"] --> A3["step op₃"] --> A4["step op₄"]
    end
    A2 --> M["merge: S₀ → S₄"]
    A4 --> M
```

## Getting started

Requires Node.js 20 or later.

```sh
git clone https://github.com/hridambasu/recursive-merkle.git
cd recursive-merkle
npm install

npm test            # unit tests with proofs disabled (~30 s)
npm run demo:fast   # the walkthrough below, without real proofs
npm run demo        # the same with real proofs
npm run test:prove  # end-to-end test with real proofs and verification
```

The first real-proof run compiles the circuit and caches the prover keys in `~/.cache/o1js`;
later runs reuse them.

To use it from another project, install it straight from GitHub (it builds on install):

```sh
npm install github:hridambasu/recursive-merkle
```

## Usage

### Proving

`MerkleBatchProver` keeps the off-chain tree, builds the Merkle witnesses and produces the proof.

```ts
import { MerkleBatchProver, MerkleOp, RecursiveMerkle } from 'recursive-merkle';

const { verificationKey } = await RecursiveMerkle.compile();

const prover = new MerkleBatchProver(); // or new MerkleBatchProver(existingTree)
const initialRoot = prover.root;

const ops = [
  MerkleOp.write(1, 0, 100),
  MerkleOp.write(2, 0, 50),
  MerkleOp.read(1, 100),
  MerkleOp.write(1, 100, 75),
];

const { proof, finalState } = await prover.prove(ops);
// or: await prover.prove(ops, { segmentSize: 2, onProgress: console.log });
```

Before any proving starts, every operation is checked against the tree. A stale `from` value or
an out-of-range index throws an `InvalidOperationError` naming the operation, and the prover's
tree is only updated once the whole batch has been proven.

### Verifying

```ts
import { RecursiveMerkleProof, verifyBatch } from 'recursive-merkle';

const received = await RecursiveMerkleProof.fromJSON(proofJson);
const result = await verifyBatch(received, { initialRoot, ops, verificationKey });

if (result.ok) {
  console.log(`applied ${result.opCount} operations, new root ${result.finalRoot}`);
} else {
  console.error(result.reason); // e.g. "operations do not match the commitment in the proof"
}
```

`verifyBatch` checks the proof against the verification key and then calls `checkStatement`,
which confirms the proof starts from `initialRoot` at the beginning of a batch and that its
commitment and count match `ops`. Changing, reordering, dropping or adding a single operation is
rejected.

### Faster iteration

Compile with `proofsEnabled: false` to run every method's logic, including all assertions,
without generating real proofs:

```ts
await RecursiveMerkle.compile({ proofsEnabled: false });
```

This is how the unit tests run. `npm run test:prove` and `npm run demo` check that the circuit
also compiles, proves and verifies for real.

## Performance

Circuit size (`npm run analyze`):

| Method  | Rows | Notes                                                                        |
| ------- | ---: | ---------------------------------------------------------------------------- |
| `base`  |    0 | Identity                                                                     |
| `step`  |  941 | Two 31-level Merkle path recomputations, index check and one commitment hash |
| `merge` |    0 | State equalities are wire constraints; proof verification happens in Pickles |

Every method fits comfortably within a single 2¹⁶-row circuit, so no chunking is needed.

Measured with real proofs on a 2-vCPU cloud VM (Node.js 22, o1js 3.1). Expect it to be
noticeably faster on a multi-core workstation.

| Step                                  |   Time |
| ------------------------------------- | -----: |
| Compile, first run (keys then cached) | ~3 min |
| Compile, cached keys                  |   12 s |
| `base` proof                          |   30 s |
| `step` proof                          |   44 s |
| `merge` proof                         |   59 s |
| Verify                                |  2.3 s |
| Serialized proof size (JSON)          | 35 KiB |

Proving time is dominated by the fixed cost of recursion, not by the Merkle logic. A sequential
batch of `n` operations costs one `base` plus `n` `step` proofs. With segments, each segment
can be proven on its own machine and the merges add `⌈log₂(segments)⌉` rounds.

## Design notes

- **Constant-size statement.** The public input and output are three field elements each,
  whatever the batch size. The hash chain is order-sensitive, so the verifier learns the exact
  sequence that was applied, not just the set.
- **Sequential and tree-shaped proving.** `step` alone handles batches of any length; `merge`
  lets segments be proven independently and combined in `log₂(segments)` rounds. Both produce
  proofs of the same type, so they compose freely.
- **Fail before proving.** The prover replays the batch off-chain first, so an invalid operation
  is reported immediately with its position instead of surfacing as a circuit failure minutes
  into proving.
- **Tree size.** `TREE_HEIGHT` in `src/types.ts` is 32. Each level adds two Poseidon hashes to
  `step`, so the height trades tree capacity against circuit size.
- **Privacy is not a goal.** The verifier must know every operation to recompute the commitment.
  Hiding the values would need a different statement, for example committing to the operations
  with a salt.

## Project layout

```
src/
  types.ts       MerkleOp, MerkleState, witness type and the commitment helper
  program.ts     The recursive ZkProgram (base, step, merge)
  prover.ts      MerkleBatchProver: off-chain tree, witnesses, segmented proving
  verifier.ts    verifyBatch and checkStatement
  index.ts       Public exports
test/
  circuit.test.ts             Circuit rules, called directly
  prover.test.ts              Batch proving, segmenting and error handling
  verifier.test.ts            Accepting and rejecting statements
  integration/proving.test.ts Real proofs: compile, prove, serialize, verify, forge
examples/
  demo.ts        End-to-end walkthrough
  analyze.ts     Prints the circuit size of each method
```

## References

- [o1js: Recursion](https://docs.minaprotocol.com/zkapps/o1js/recursion)
- [o1js: Merkle trees](https://docs.minaprotocol.com/zkapps/o1js/merkle-tree)

## License

[MIT](LICENSE)
