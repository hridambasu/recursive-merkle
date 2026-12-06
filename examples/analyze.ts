/**
 * Print the circuit size of each method of the program.
 *
 *   npm run analyze
 */
import { RecursiveMerkle } from '../src/index.js';

const methods = await RecursiveMerkle.analyzeMethods();

console.log(`Program: ${RecursiveMerkle.name}\n`);
console.log('method   rows    proofs verified');
console.log('------   -----   ---------------');
for (const [name, analysis] of Object.entries(methods)) {
  console.log(`${name.padEnd(8)} ${String(analysis.rows).padStart(5)}   ${analysis.proofs.length}`);
}
