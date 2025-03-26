# recursive-merkle

Implement a recursive zk-circuit in o1js, that applies a series of merkle tree reads and writes, advancing the root hash of the merkle tree in a provable manner. The circuit must be able to handle arbitrarily sized input, and must contain all the necessary commitments for the verifier to determine if all the provided merkle tree operations were applied successfully.

Merkle tree operations are denoted as a pair of `from -> to` values, where the `from` value must be the current tree's value, and the `to` value will be the new tree value.

Privacy is not a concern in this implementation.

Developer's tip: use `proofsEnabled: false` for quicker iteration during development, but don't forget to test if your circuit compiles and proves in the end too!
