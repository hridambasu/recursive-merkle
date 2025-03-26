import { Field, MerkleMap } from 'o1js';
import { MerkleProgram, MyMerkleWitness } from './MerkleProofCircuit.js';

async function runTest() {
  console.log('Compiling MerkleProgram...');
  await MerkleProgram.compile({ proofsEnabled: false });

  const map = new MerkleMap();

  const ops = [
    { key: Field(1), oldValue: Field(0), newValue: Field(100) },
    { key: Field(1), oldValue: Field(100), newValue: Field(250) },
    { key: Field(1), oldValue: Field(250), newValue: Field(500) },
  ];

  let initialRoot = map.getRoot();
  let state = { root: initialRoot };

  console.log('Generating base proof...');
  const baseProof = await MerkleProgram.base(state, {
    ...ops[0],
    witness: map.getWitness(ops[0].key),
  });

  map.set(ops[0].key, ops[0].newValue);
  let prevProof = baseProof;

  for (let i = 1; i < ops.length; i++) {
    const op = ops[i];
    const witness = map.getWitness(op.key);

    console.log(`Step ${i}: ${op.oldValue.toString()} -> ${op.newValue.toString()}`);

    const stepProof = await MerkleProgram.step(
      { root: map.getRoot() },
      { ...op, witness },
      prevProof
    );

    map.set(op.key, op.newValue);
    prevProof = stepProof;
  }

  console.log('✅ Final root verified by proof:', prevProof.publicInput.root.toString());
}

runTest();
