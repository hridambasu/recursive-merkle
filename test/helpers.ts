import assert from 'node:assert/strict';
import { Field, MerkleTree } from 'o1js';
import { MerkleState, MerkleTreeWitness } from '../src/index.js';

export function assertField(actual: Field, expected: Field | bigint | number, message?: string) {
  assert.equal(actual.toBigInt(), Field(expected).toBigInt(), message);
}

export function assertState(actual: MerkleState, expected: MerkleState) {
  assertField(actual.root, expected.root, 'root');
  assertField(actual.commitment, expected.commitment, 'commitment');
  assertField(actual.count, expected.count, 'count');
}

export function witnessFor(tree: MerkleTree, index: bigint | number): MerkleTreeWitness {
  return new MerkleTreeWitness(tree.getWitness(BigInt(index)));
}
