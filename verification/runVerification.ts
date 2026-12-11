/**
 * Main entry point for Formal Verification of Overleaf Without Limits.
 *
 * Modes:
 *   --mode=legacy  -> runs Büchi LTL models matching the pre-fix codebase + live PDA/CFG checks
 *   --mode=fixed   -> runs Büchi LTL models matching the fixed codebase + live PDA/CFG checks
 */

import { type CounterexampleTrace, type VerificationResult } from './buchi';
import { type ModelMode, runAllBuchiModels } from './models';
import {
  type FormalSuiteSummary,
  verifyMathAndOdeGrammar,
  verifyPathConfinement,
  verifyTexInserterPda,
  verifyUpdateLogic,
} from './parserPda';

function formatLasso(trace: CounterexampleTrace): string {
  const lines: string[] = [];
  lines.push('    Prefix u:');
  trace.prefix.forEach((step, idx) => {
    const act = step.action ? `--[${step.action}]--> ` : 'INIT: ';
    lines.push(`      ${idx}. ${act}${step.stateKey}`);
  });
  lines.push('    Infinite Cycle (v)^ω:');
  trace.cycle.forEach((step, idx) => {
    lines.push(`      ↻${idx}. --[${step.action}]--> ${step.stateKey}`);
  });
  return lines.join('\n');
}

function printBuchiResults(results: VerificationResult[]): number {
  let failed = 0;
  let currentModel = '';
  for (const r of results) {
    if (r.modelName !== currentModel) {
      currentModel = r.modelName;
      console.log(`\n━━━ ${currentModel} ━━━`);
    }
    const status = r.satisfied ? 'PASS' : 'FAIL (COUNTEREXAMPLE)';
    const cross = r.ndfsAgreed ? 'Tarjan==NDFS' : 'ALGORITHM MISMATCH!';
    console.log(
      `  [${status}] ${r.propertyName}\n` +
        `    LTL: ${r.ltlFormula} | Kripke states=${r.kripkeStatesExplored}, Product states=${r.productStatesExplored}, Edges=${r.productEdgesExplored} (${cross})`
    );
    if (!r.ndfsAgreed) {
      failed++;
      console.error('    CRITICAL: Tarjan SCC and Nested DFS disagreed!');
    }
    if (!r.satisfied && r.counterexample) {
      failed++;
      console.log(formatLasso(r.counterexample));
    }
  }
  return failed;
}

function printSuiteSummary(summary: FormalSuiteSummary): number {
  console.log(`\n━━━ ${summary.suite} ━━━`);
  console.log(`  Checks: ${summary.passed}/${summary.totalChecks} passed`);
  if (summary.failures.length > 0) {
    for (const f of summary.failures.slice(0, 12)) {
      console.log(`  [FAIL] ${f.caseName}`);
      console.log(`         ${f.details}`);
    }
    if (summary.failures.length > 12) {
      console.log(`  ... and ${summary.failures.length - 12} more failures`);
    }
  }
  return summary.failures.length;
}

function main() {
  const modeArg = process.argv.find((a) => a.startsWith('--mode='));
  const mode: ModelMode = modeArg === '--mode=legacy' ? 'legacy' : 'fixed';

  console.log('======================================================================');
  console.log(` OVERLEAF WITHOUT LIMITS — FORMAL VERIFICATION SUITE (mode=${mode})`);
  console.log('======================================================================');

  const buchiResults = runAllBuchiModels(mode);
  const buchiFailures = printBuchiResults(buchiResults);

  const pdaSummary = verifyTexInserterPda();
  const cfgSummary = verifyMathAndOdeGrammar();
  const pathSummary = verifyPathConfinement();
  const updateSummary = verifyUpdateLogic();

  const pdaFailures = printSuiteSummary(pdaSummary);
  const cfgFailures = printSuiteSummary(cfgSummary);
  const pathFailures = printSuiteSummary(pathSummary);
  const updateFailures = printSuiteSummary(updateSummary);

  const totalProduct = buchiResults.reduce((a, r) => a + r.productStatesExplored, 0);
  const totalBuchiProps = buchiResults.length;
  const totalFormalChecks =
    pdaSummary.totalChecks +
    cfgSummary.totalChecks +
    pathSummary.totalChecks +
    updateSummary.totalChecks;
  const formalFailures = pdaFailures + cfgFailures + pathFailures + updateFailures;
  const totalFailures = buchiFailures + formalFailures;

  console.log('\n======================================================================');
  console.log(
    ` SUMMARY: Büchi LTL properties=${totalBuchiProps - buchiFailures}/${totalBuchiProps} passed ` +
      `(product states=${totalProduct}), Formal PDA/CFG/Path/Update checks=${totalFormalChecks - formalFailures}/${totalFormalChecks} passed.`
  );
  console.log(` TOTAL FAILURES / COUNTEREXAMPLES: ${totalFailures}`);
  console.log('======================================================================');

  process.exit(totalFailures === 0 ? 0 : 1);
}

main();
