/**
 * Formal Verification Core: Explicit-State LTL Model Checker
 * via Nondeterministic Büchi Automata (NBA), Generalized Büchi Degeneralization,
 * Synchronous Product Construction (M × B_{¬φ}), Tarjan SCC Accepting-Cycle Search,
 * and Courcoubetis–Vardi–Wolper Nested DFS cross-verification.
 */

export type AtomicPropSet = ReadonlySet<string>;

export interface KripkeTransition<S> {
  action: string;
  to: S;
}

export interface KripkeStructure<S> {
  name: string;
  initialStates: S[];
  stateKey: (s: S) => string;
  label: (s: S) => AtomicPropSet;
  transitions: (s: S) => KripkeTransition<S>[];
}

/**
 * Nondeterministic Büchi Automaton (NBA): B = (Q, Q0, δ, F)
 * Reads infinite words over 2^AP (state labels of Kripke structure M).
 */
export interface BuchiAutomaton {
  name: string;
  ltlFormula: string;
  negatedFormula: string;
  initialStates: number[];
  acceptingStates: ReadonlySet<number>;
  step: (q: number, props: AtomicPropSet) => number[];
}

export interface CounterexampleTrace {
  kind: 'lasso';
  /** Finite prefix leading to the accepting cycle */
  prefix: Array<{ stateKey: string; action: string | null; props: string[] }>;
  /** Non-empty infinite cycle v such that prefix · (v)^ω violates φ */
  cycle: Array<{ stateKey: string; action: string; props: string[] }>;
}

export interface VerificationResult {
  modelName: string;
  propertyName: string;
  ltlFormula: string;
  satisfied: boolean;
  kripkeStatesExplored: number;
  productStatesExplored: number;
  productEdgesExplored: number;
  ndfsAgreed: boolean;
  counterexample: CounterexampleTrace | null;
}

// ============================================================================
// Standard LTL -> Negated Nondeterministic Büchi Automaton (NBA) Constructors
// ============================================================================

/**
 * Safety / Invariance: φ = G(p)
 * Negation: ¬φ = F(¬p)
 * NBA accepts iff ¬p is seen at least once, then loops forever in accepting state q1.
 */
export function buchiForAlways(
  name: string,
  propP: string,
  formulaText?: string
): BuchiAutomaton {
  return {
    name,
    ltlFormula: formulaText ?? `G(${propP})`,
    negatedFormula: `F(!${propP})`,
    initialStates: [0],
    acceptingStates: new Set([1]),
    step: (q, props) => {
      if (q === 0) {
        return props.has(propP) ? [0] : [1];
      }
      // Once ¬p occurred, accept all infinite suffixes
      return [1];
    },
  };
}

/**
 * Safety Implication: φ = G(p -> q)
 * Negation: ¬φ = F(p ∧ ¬q)
 */
export function buchiForAlwaysImplies(
  name: string,
  propP: string,
  propQ: string,
  formulaText?: string
): BuchiAutomaton {
  return {
    name,
    ltlFormula: formulaText ?? `G(${propP} -> ${propQ})`,
    negatedFormula: `F(${propP} & !${propQ})`,
    initialStates: [0],
    acceptingStates: new Set([1]),
    step: (q, props) => {
      if (q === 0) {
        return props.has(propP) && !props.has(propQ) ? [1] : [0];
      }
      return [1];
    },
  };
}

/**
 * Liveness / Response: φ = G(p -> F q)
 * Negation: ¬φ = F(p ∧ G ¬q)
 * Nondeterministic Büchi Automaton:
 *   q0 --[any]--> q0
 *   q0 --[p ∧ ¬q]--> q1 (accepting)
 *   q1 --[¬q]--> q1 (accepting)
 */
export function buchiForResponse(
  name: string,
  propP: string,
  propQ: string,
  formulaText?: string
): BuchiAutomaton {
  return {
    name,
    ltlFormula: formulaText ?? `G(${propP} -> F ${propQ})`,
    negatedFormula: `F(${propP} & G !${propQ})`,
    initialStates: [0],
    acceptingStates: new Set([1]),
    step: (q, props) => {
      if (q === 0) {
        const next = [0];
        if (props.has(propP) && !props.has(propQ)) {
          next.push(1);
        }
        return next;
      }
      // q === 1: must maintain ¬q forever
      return props.has(propQ) ? [] : [1];
    },
  };
}

/**
 * Fair Liveness / Response under Strong Fairness Assumption:
 *   φ = (G F fair) -> G(p -> F q)
 * Negation:
 *   ¬φ = (G F fair) ∧ F(p ∧ G ¬q)
 *
 * Generalized Büchi Automaton with two acceptance sets:
 *   - stay in q_wait (seeing ¬q forever after p)
 *   - visit `fair` infinitely often
 * Degeneralized into a standard 3-state NBA:
 *   q0: searching for trigger p ∧ ¬q
 *   q1: triggered, waiting for `fair` (while ¬q holds)
 *   q2 (ACCEPTING): saw `fair` while ¬q holds -> immediately returns to q1 (or q2 if still fair)
 */
export function buchiForFairResponse(
  name: string,
  fairProp: string,
  propP: string,
  propQ: string,
  formulaText?: string
): BuchiAutomaton {
  return {
    name,
    ltlFormula: formulaText ?? `(G F ${fairProp}) -> G(${propP} -> F ${propQ})`,
    negatedFormula: `(G F ${fairProp}) & F(${propP} & G !${propQ})`,
    initialStates: [0],
    acceptingStates: new Set([2]),
    step: (q, props) => {
      const hasP = props.has(propP);
      const hasQ = props.has(propQ);
      const isFair = props.has(fairProp);

      if (q === 0) {
        const next = [0];
        if (hasP && !hasQ) {
          next.push(isFair ? 2 : 1);
        }
        return next;
      }
      if (hasQ) return [];
      // q === 1 or q === 2, and ¬q holds:
      return isFair ? [2] : [1];
    },
  };
}

// ============================================================================
// Synchronous Product M × B_{¬φ} + Tarjan SCC + Nested DFS (CVW)
// ============================================================================

interface ProductNode {
  id: number;
  stateKey: string;
  buchiState: number;
  accepting: boolean;
  props: string[];
  edges: Array<{ to: number; action: string }>;
}

/**
 * Builds the reachable synchronous product graph P = M × B_{¬φ}.
 * Deadlock states in M are automatically closed with a self-loop (`stutter`)
 * so every finite run extends to an infinite ω-run as required by LTL semantics.
 */
function buildProductGraph<S>(
  model: KripkeStructure<S>,
  buchi: BuchiAutomaton
): {
  nodes: ProductNode[];
  initialNodeIds: number[];
  kripkeStateCount: number;
  edgeCount: number;
} {
  const nodes: ProductNode[] = [];
  const nodeMap = new Map<string, number>();
  const kripkeStates = new Set<string>();
  const queue: Array<{ id: number; s: S; q: number }> = [];
  const initialNodeIds: number[] = [];

  const getOrCreate = (s: S, q: number): { id: number; created: boolean } => {
    const sk = model.stateKey(s);
    kripkeStates.add(sk);
    const key = `${sk}::q${q}`;
    const existing = nodeMap.get(key);
    if (existing !== undefined) return { id: existing, created: false };

    const id = nodes.length;
    const props = Array.from(model.label(s)).sort();
    nodes.push({
      id,
      stateKey: sk,
      buchiState: q,
      accepting: buchi.acceptingStates.has(q),
      props,
      edges: [],
    });
    nodeMap.set(key, id);
    return { id, created: true };
  };

  for (const s0 of model.initialStates) {
    for (const q0 of buchi.initialStates) {
      const { id, created } = getOrCreate(s0, q0);
      initialNodeIds.push(id);
      if (created) queue.push({ id, s: s0, q: q0 });
    }
  }

  let edgeCount = 0;
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    const props = model.label(curr.s);
    const nextBuchiStates = buchi.step(curr.q, props);
    if (nextBuchiStates.length === 0) continue;

    let trans = model.transitions(curr.s);
    if (trans.length === 0) {
      trans = [{ action: 'stutter', to: curr.s }];
    }

    const node = nodes[curr.id];
    for (const tr of trans) {
      for (const qNext of nextBuchiStates) {
        const { id: toId, created } = getOrCreate(tr.to, qNext);
        node.edges.push({ to: toId, action: tr.action });
        edgeCount++;
        if (created) {
          queue.push({ id: toId, s: tr.to, q: qNext });
        }
      }
    }
  }

  return {
    nodes,
    initialNodeIds,
    kripkeStateCount: kripkeStates.size,
    edgeCount,
  };
}

/**
 * Tarjan's Strongly Connected Components (SCC) algorithm (iterative to avoid stack overflow)
 * to detect any reachable non-trivial accepting SCC in P = M × B_{¬φ}.
 */
function findAcceptingSccAndLasso(
  nodes: ProductNode[],
  initialNodeIds: number[]
): CounterexampleTrace | null {
  const n = nodes.length;
  const index = new Int32Array(n).fill(-1);
  const lowlink = new Int32Array(n).fill(0);
  const onStack = new Uint8Array(n);
  const stack: number[] = [];
  let nextIndex = 0;

  const acceptingSccs: number[][] = [];

  for (let start = 0; start < n; start++) {
    if (index[start] !== -1) continue;

    // Iterative Tarjan frames: [nodeId, edgeCursor]
    const callStack: Array<{ v: number; edgeIdx: number }> = [{ v: start, edgeIdx: 0 }];
    index[start] = lowlink[start] = nextIndex++;
    stack.push(start);
    onStack[start] = 1;

    while (callStack.length > 0) {
      const frame = callStack[callStack.length - 1];
      const v = frame.v;
      const edges = nodes[v].edges;

      if (frame.edgeIdx < edges.length) {
        const w = edges[frame.edgeIdx++].to;
        if (index[w] === -1) {
          index[w] = lowlink[w] = nextIndex++;
          stack.push(w);
          onStack[w] = 1;
          callStack.push({ v: w, edgeIdx: 0 });
        } else if (onStack[w]) {
          if (index[w] < lowlink[v]) lowlink[v] = index[w];
        }
      } else {
        callStack.pop();
        if (callStack.length > 0) {
          const parent = callStack[callStack.length - 1].v;
          if (lowlink[v] < lowlink[parent]) lowlink[parent] = lowlink[v];
        }

        if (lowlink[v] === index[v]) {
          const scc: number[] = [];
          while (true) {
            const w = stack.pop()!;
            onStack[w] = 0;
            scc.push(w);
            if (w === v) break;
          }
          const hasAccepting = scc.some((u) => nodes[u].accepting);
          if (hasAccepting) {
            const isNonTrivial =
              scc.length > 1 || nodes[scc[0]].edges.some((e) => e.to === scc[0]);
            if (isNonTrivial) {
              acceptingSccs.push(scc);
            }
          }
        }
      }
    }
  }

  if (acceptingSccs.length === 0) return null;

  // Pick the accepting node with the shortest BFS distance from initialNodeIds
  const dist = new Int32Array(n).fill(-1);
  const parentNode = new Int32Array(n).fill(-1);
  const parentAction: Array<string | null> = new Array(n).fill(null);
  const bfsQueue: number[] = [];

  for (const initId of initialNodeIds) {
    if (dist[initId] === -1) {
      dist[initId] = 0;
      bfsQueue.push(initId);
    }
  }

  let qHead = 0;
  while (qHead < bfsQueue.length) {
    const u = bfsQueue[qHead++];
    for (const e of nodes[u].edges) {
      if (dist[e.to] === -1) {
        dist[e.to] = dist[u] + 1;
        parentNode[e.to] = u;
        parentAction[e.to] = e.action;
        bfsQueue.push(e.to);
      }
    }
  }

  let bestAnchor = -1;
  let bestSccSet: Set<number> | null = null;
  let bestDist = Infinity;

  for (const scc of acceptingSccs) {
    const sccSet = new Set(scc);
    for (const u of scc) {
      if (nodes[u].accepting && dist[u] !== -1 && dist[u] < bestDist) {
        bestDist = dist[u];
        bestAnchor = u;
        bestSccSet = sccSet;
      }
    }
  }

  if (bestAnchor === -1 || !bestSccSet) return null;

  // Reconstruct shortest prefix: initial -> ... -> bestAnchor
  const prefixIds: Array<{ id: number; action: string | null }> = [];
  let cur = bestAnchor;
  while (cur !== -1) {
    prefixIds.push({ id: cur, action: parentAction[cur] });
    cur = parentNode[cur];
  }
  prefixIds.reverse();

  // Reconstruct shortest non-empty cycle: bestAnchor -> ... -> bestAnchor within bestSccSet
  const cycParent = new Int32Array(n).fill(-1);
  const cycAction: Array<string | null> = new Array(n).fill(null);
  const cycVisited = new Uint8Array(n);
  const cycQueue: number[] = [];
  let foundCycle = false;

  for (const e of nodes[bestAnchor].edges) {
    if (!bestSccSet.has(e.to)) continue;
    if (e.to === bestAnchor) {
      // Direct self-loop!
      return {
        kind: 'lasso',
        prefix: prefixIds.map((p) => ({
          stateKey: nodes[p.id].stateKey,
          action: p.action,
          props: nodes[p.id].props,
        })),
        cycle: [
          {
            stateKey: nodes[bestAnchor].stateKey,
            action: e.action,
            props: nodes[bestAnchor].props,
          },
        ],
      };
    }
    if (!cycVisited[e.to]) {
      cycVisited[e.to] = 1;
      cycParent[e.to] = bestAnchor;
      cycAction[e.to] = e.action;
      cycQueue.push(e.to);
    }
  }

  let cHead = 0;
  let lastBeforeAnchor = -1;
  let closingAction = '';
  while (cHead < cycQueue.length && !foundCycle) {
    const u = cycQueue[cHead++];
    for (const e of nodes[u].edges) {
      if (!bestSccSet.has(e.to)) continue;
      if (e.to === bestAnchor) {
        lastBeforeAnchor = u;
        closingAction = e.action;
        foundCycle = true;
        break;
      }
      if (!cycVisited[e.to]) {
        cycVisited[e.to] = 1;
        cycParent[e.to] = u;
        cycAction[e.to] = e.action;
        cycQueue.push(e.to);
      }
    }
  }

  const cycleSteps: Array<{ stateKey: string; action: string; props: string[] }> = [];
  if (foundCycle && lastBeforeAnchor !== -1) {
    const rev: Array<{ id: number; action: string }> = [
      { id: bestAnchor, action: closingAction },
    ];
    let x = lastBeforeAnchor;
    while (x !== bestAnchor && x !== -1) {
      rev.push({ id: x, action: cycAction[x] || '' });
      x = cycParent[x];
    }
    rev.reverse();
    for (const step of rev) {
      cycleSteps.push({
        stateKey: nodes[step.id].stateKey,
        action: step.action,
        props: nodes[step.id].props,
      });
    }
  }

  return {
    kind: 'lasso',
    prefix: prefixIds.map((p) => ({
      stateKey: nodes[p.id].stateKey,
      action: p.action,
      props: nodes[p.id].props,
    })),
    cycle: cycleSteps,
  };
}

/**
 * Independent Courcoubetis–Vardi–Wolper Nested DFS (NDFS) emptiness check.
 * Used as a cross-check against Tarjan's SCC algorithm to verify our own engine!
 */
function nestedDfsHasAcceptingCycle(
  nodes: ProductNode[],
  initialNodeIds: number[]
): boolean {
  const n = nodes.length;
  const blue = new Uint8Array(n); // outer DFS visited
  const red = new Uint8Array(n); // inner DFS visited

  const innerDfs = (seed: number): boolean => {
    const stack: number[] = [];
    for (const e of nodes[seed].edges) {
      if (e.to === seed) return true;
      if (!red[e.to]) {
        red[e.to] = 1;
        stack.push(e.to);
      }
    }
    while (stack.length > 0) {
      const u = stack.pop()!;
      for (const e of nodes[u].edges) {
        if (e.to === seed) return true;
        if (!red[e.to]) {
          red[e.to] = 1;
          stack.push(e.to);
        }
      }
    }
    return false;
  };

  for (const initId of initialNodeIds) {
    if (blue[initId]) continue;
    const outerStack: Array<{ v: number; edgeIdx: number }> = [{ v: initId, edgeIdx: 0 }];
    blue[initId] = 1;

    while (outerStack.length > 0) {
      const top = outerStack[outerStack.length - 1];
      const v = top.v;
      const edges = nodes[v].edges;
      if (top.edgeIdx < edges.length) {
        const w = edges[top.edgeIdx++].to;
        if (!blue[w]) {
          blue[w] = 1;
          outerStack.push({ v: w, edgeIdx: 0 });
        }
      } else {
        outerStack.pop();
        // Post-order on accepting state triggers inner red DFS
        if (nodes[v].accepting && innerDfs(v)) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Verifies M ⊨ φ by proving L(M × B_{¬φ}) = ∅.
 */
export function verifyLtlProperty<S>(
  model: KripkeStructure<S>,
  buchi: BuchiAutomaton
): VerificationResult {
  const { nodes, initialNodeIds, kripkeStateCount, edgeCount } = buildProductGraph(
    model,
    buchi
  );
  const counterexample = findAcceptingSccAndLasso(nodes, initialNodeIds);
  const ndfsCycle = nestedDfsHasAcceptingCycle(nodes, initialNodeIds);
  const tarjanCycle = counterexample !== null;

  return {
    modelName: model.name,
    propertyName: buchi.name,
    ltlFormula: buchi.ltlFormula,
    satisfied: !tarjanCycle,
    kripkeStatesExplored: kripkeStateCount,
    productStatesExplored: nodes.length,
    productEdgesExplored: edgeCount,
    ndfsAgreed: tarjanCycle === ndfsCycle,
    counterexample,
  };
}
