/**
 * Formal Kripke Structures faithfully extracted from Overleaf Without Limits:
 *   Model 1: Project Switch / Compile / Auto-Compile / AI-Agent Live-Sync Protocol
 *            (src/App.tsx, electron/services/agentApiServer.ts)
 *   Model 2: Editor Dirty Buffer / Async Save / Delete-File Persistence Protocol
 *            (src/App.tsx: handleEditorChange, saveAllDirty, handleDeleteFile)
 *   Model 3: Async File Open / Image Preview Ordering Protocol
 *            (src/App.tsx: openFile, handleInverseSync)
 *   Model 4: Per-Project Compile Queue Coalescing & Mutual Exclusion Protocol
 *            (electron/services/latexCompiler.ts: compileLatexProject)
 *
 * Each model can be instantiated in:
 *   - 'legacy': exact semantics of the pre-verification codebase
 *   - 'fixed':  semantics with monotonic generation tokens, timer cancellation,
 *               versioned dirty clearing, delete cleanup, and compile coalescing.
 */

import {
  buchiForAlways,
  buchiForAlwaysImplies,
  buchiForFairResponse,
  type BuchiAutomaton,
  type KripkeStructure,
  type KripkeTransition,
  type VerificationResult,
  verifyLtlProperty,
} from './buchi';

export type ModelMode = 'legacy' | 'fixed';

// ============================================================================
// MODEL 1: Project Switch / Compile / Auto-Compile / AI Live-Sync Protocol
// ============================================================================

type ProjId = 'A' | 'B';
type OptProj = 'none' | ProjId;

interface CompileProtocolState {
  activeProj: ProjId;
  /** Whether Project A / B currently has an async compile RPC in flight */
  inFlightA: boolean;
  inFlightB: boolean;
  /** Latest active project compile generation matches inFlightA / inFlightB */
  activeHasFreshInFlight: boolean;
  /** UI spinner state (`isCompiling`) */
  isCompilingUi: boolean;
  /** Which project produced the currently rendered PDF & logs */
  displayedPdfOwner: OptProj;
  /** Armed 1200ms autoCompile timer owner */
  autoTimerOwner: OptProj;
  /** An AI `compiled` event emitted for a project that is still traveling over IPC */
  pendingAiCompiledFor: OptProj;
  /** Safety flag: stale auto-compile timer fired after switching to another project */
  staleTimerFired: boolean;
  /** Safety flag: PDF/logs shown belong to a project other than activeProj */
  pdfCorrupted: boolean;
  /** Per-channel fairness markers (Baier & Katoen weak fairness) */
  justFinishedActiveCompile: boolean;
  justSettledTimer: boolean;
}

export function buildCompileProtocolModel(mode: ModelMode): KripkeStructure<CompileProtocolState> {
  return {
    name: `M1: Compile & Project-Switch Protocol (${mode})`,
    initialStates: [
      {
        activeProj: 'A',
        inFlightA: false,
        inFlightB: false,
        activeHasFreshInFlight: false,
        isCompilingUi: false,
        displayedPdfOwner: 'A',
        autoTimerOwner: 'none',
        pendingAiCompiledFor: 'none',
        staleTimerFired: false,
        pdfCorrupted: false,
        justFinishedActiveCompile: true,
        justSettledTimer: true,
      },
    ],
    stateKey: (s) =>
      `proj=${s.activeProj}|inF=${s.inFlightA ? 'A' : ''}${s.inFlightB ? 'B' : ''}${!s.inFlightA && !s.inFlightB ? '-' : ''}` +
      `|fresh=${+s.activeHasFreshInFlight}|spin=${+s.isCompilingUi}|pdf=${s.displayedPdfOwner}` +
      `|tmr=${s.autoTimerOwner}|ai=${s.pendingAiCompiledFor}|stTmr=${+s.staleTimerFired}|corrupt=${+s.pdfCorrupted}` +
      `|fC=${+s.justFinishedActiveCompile}|fT=${+s.justSettledTimer}`,
    label: (s) => {
      const props = new Set<string>();
      if (!s.pdfCorrupted) props.add('noPdfCorrupt');
      if (!s.staleTimerFired) props.add('noStaleTimer');
      if (s.activeHasFreshInFlight) props.add('activeCompileRunning');
      if (s.isCompilingUi) props.add('isCompilingUi');
      else props.add('notCompilingUi');
      if (s.autoTimerOwner !== 'none') props.add('timerArmed');
      else props.add('timerIdle');
      // Weak fairness for OS TeX process termination (enforced by 120s timeout)
      if (s.justFinishedActiveCompile || !s.activeHasFreshInFlight) props.add('fairCompileExit');
      // Weak fairness for JS event-loop 1200ms timer firing/cancellation
      if (s.justSettledTimer || s.autoTimerOwner === 'none') props.add('fairTimerTick');
      return props;
    },
    transitions: (s): KripkeTransition<CompileProtocolState>[] => {
      const out: KripkeTransition<CompileProtocolState>[] = [];

      // 1. User edits active project -> arms auto-compile timer for activeProj
      if (s.autoTimerOwner === 'none') {
        out.push({
          action: `userEdit(${s.activeProj})`,
          to: {
            ...s,
            autoTimerOwner: s.activeProj,
            justFinishedActiveCompile: false,
            justSettledTimer: false,
          },
        });
      }

      // 2. Manual compile of active project
      const activeBusy = s.activeProj === 'A' ? s.inFlightA : s.inFlightB;
      if (!activeBusy) {
        out.push({
          action: `startCompile(${s.activeProj})`,
          to: {
            ...s,
            inFlightA: s.activeProj === 'A' ? true : s.inFlightA,
            inFlightB: s.activeProj === 'B' ? true : s.inFlightB,
            activeHasFreshInFlight: true,
            isCompilingUi: true,
            autoTimerOwner: s.autoTimerOwner === s.activeProj ? 'none' : s.autoTimerOwner,
            justFinishedActiveCompile: false,
            justSettledTimer: s.autoTimerOwner === s.activeProj,
          },
        });
      }

      // 3. Auto-compile timer fires (1200ms elapsed)
      if (s.autoTimerOwner !== 'none') {
        const wrongProj = s.autoTimerOwner !== s.activeProj;
        out.push({
          action: `autoTimerFire(owner=${s.autoTimerOwner},active=${s.activeProj})`,
          to: {
            ...s,
            autoTimerOwner: 'none',
            staleTimerFired: s.staleTimerFired || wrongProj,
            inFlightA: s.activeProj === 'A' ? true : s.inFlightA,
            inFlightB: s.activeProj === 'B' ? true : s.inFlightB,
            activeHasFreshInFlight: true,
            isCompilingUi: true,
            justFinishedActiveCompile: false,
            justSettledTimer: true,
          },
        });
      }

      // 4. Async compile for A finishes
      if (s.inFlightA) {
        if (mode === 'legacy') {
          const nextPdf: OptProj = 'A';
          const corrupt = nextPdf !== s.activeProj;
          out.push({
            action: 'compileFinish(A)',
            to: {
              ...s,
              inFlightA: false,
              activeHasFreshInFlight: s.activeProj === 'A' ? false : s.activeHasFreshInFlight,
              isCompilingUi: false,
              displayedPdfOwner: nextPdf,
              pdfCorrupted: s.pdfCorrupted || corrupt,
              justFinishedActiveCompile: s.activeProj === 'A',
              justSettledTimer: false,
            },
          });
        } else {
          const isCurrent = s.activeProj === 'A';
          out.push({
            action: 'compileFinish(A)',
            to: {
              ...s,
              inFlightA: false,
              activeHasFreshInFlight: isCurrent ? false : s.activeHasFreshInFlight,
              isCompilingUi: isCurrent ? false : s.isCompilingUi,
              displayedPdfOwner: isCurrent ? 'A' : s.displayedPdfOwner,
              justFinishedActiveCompile: isCurrent,
              justSettledTimer: false,
            },
          });
        }
      }

      // 5. Async compile for B finishes
      if (s.inFlightB) {
        if (mode === 'legacy') {
          const nextPdf: OptProj = 'B';
          const corrupt = nextPdf !== s.activeProj;
          out.push({
            action: 'compileFinish(B)',
            to: {
              ...s,
              inFlightB: false,
              activeHasFreshInFlight: s.activeProj === 'B' ? false : s.activeHasFreshInFlight,
              isCompilingUi: false,
              displayedPdfOwner: nextPdf,
              pdfCorrupted: s.pdfCorrupted || corrupt,
              justFinishedActiveCompile: s.activeProj === 'B',
              justSettledTimer: false,
            },
          });
        } else {
          const isCurrent = s.activeProj === 'B';
          out.push({
            action: 'compileFinish(B)',
            to: {
              ...s,
              inFlightB: false,
              activeHasFreshInFlight: isCurrent ? false : s.activeHasFreshInFlight,
              isCompilingUi: isCurrent ? false : s.isCompilingUi,
              displayedPdfOwner: isCurrent ? 'B' : s.displayedPdfOwner,
              justFinishedActiveCompile: isCurrent,
              justSettledTimer: false,
            },
          });
        }
      }

      // 6. User switches project A <-> B (`loadProject`)
      const otherProj: ProjId = s.activeProj === 'A' ? 'B' : 'A';
      if (mode === 'legacy') {
        out.push({
          action: `switchProject(${s.activeProj}->${otherProj})`,
          to: {
            ...s,
            activeProj: otherProj,
            displayedPdfOwner: 'none',
            inFlightA: otherProj === 'A' ? true : s.inFlightA,
            inFlightB: otherProj === 'B' ? true : s.inFlightB,
            activeHasFreshInFlight: true,
            isCompilingUi: true,
            justFinishedActiveCompile: false,
            justSettledTimer: false,
          },
        });
      } else {
        out.push({
          action: `switchProject(${s.activeProj}->${otherProj})`,
          to: {
            ...s,
            activeProj: otherProj,
            displayedPdfOwner: 'none',
            inFlightA: otherProj === 'A' ? true : s.inFlightA,
            inFlightB: otherProj === 'B' ? true : s.inFlightB,
            activeHasFreshInFlight: true,
            isCompilingUi: true,
            autoTimerOwner: 'none',
            justFinishedActiveCompile: false,
            justSettledTimer: s.autoTimerOwner !== 'none',
          },
        });
      }

      // 7. Local AI Agent emits a `compiled` IPC event for active project
      if (s.pendingAiCompiledFor === 'none') {
        out.push({
          action: `aiEmitCompiled(${s.activeProj})`,
          to: {
            ...s,
            pendingAiCompiledFor: s.activeProj,
            justFinishedActiveCompile: false,
            justSettledTimer: false,
          },
        });
      }

      // 8. IPC delivers AI `compiled` event to Renderer
      if (s.pendingAiCompiledFor !== 'none') {
        const evtProj = s.pendingAiCompiledFor;
        if (mode === 'legacy') {
          const corrupt = evtProj !== s.activeProj;
          out.push({
            action: `aiDeliverCompiled(${evtProj})`,
            to: {
              ...s,
              pendingAiCompiledFor: 'none',
              displayedPdfOwner: evtProj,
              pdfCorrupted: s.pdfCorrupted || corrupt,
              justFinishedActiveCompile: false,
              justSettledTimer: false,
            },
          });
        } else {
          const matches = evtProj === s.activeProj;
          out.push({
            action: `aiDeliverCompiled(${evtProj})`,
            to: {
              ...s,
              pendingAiCompiledFor: 'none',
              displayedPdfOwner: matches ? evtProj : s.displayedPdfOwner,
              justFinishedActiveCompile: false,
              justSettledTimer: false,
            },
          });
        }
      }

      // 9. Idle stutter when quiescent
      if (!s.inFlightA && !s.inFlightB && s.autoTimerOwner === 'none' && s.pendingAiCompiledFor === 'none') {
        out.push({
          action: 'idle',
          to: { ...s, justFinishedActiveCompile: true, justSettledTimer: true },
        });
      }

      return out;
    },
  };
}

export function getCompileProtocolProperties(): BuchiAutomaton[] {
  return [
    buchiForAlways(
      'P1.1 No Cross-Project PDF/Log Corruption',
      'noPdfCorrupt',
      'G(noPdfCorrupt)'
    ),
    buchiForAlwaysImplies(
      'P1.2 Compile Spinner Soundness',
      'activeCompileRunning',
      'isCompilingUi',
      'G(activeCompileRunning -> isCompilingUi)'
    ),
    buchiForAlways(
      'P1.3 No Stale Auto-Compile Timer Across Projects',
      'noStaleTimer',
      'G(noStaleTimer)'
    ),
    buchiForFairResponse(
      'P1.4 Compile Spinner Always Terminates (OS Timeout Fairness)',
      'fairCompileExit',
      'isCompilingUi',
      'notCompilingUi',
      '(G F fairCompileExit) -> G(isCompilingUi -> F !isCompilingUi)'
    ),
    buchiForFairResponse(
      'P1.5 Armed Auto-Compile Timer Always Settles (Timer Fairness)',
      'fairTimerTick',
      'timerArmed',
      'timerIdle',
      '(G F fairTimerTick) -> G(timerArmed -> F !timerArmed)'
    ),
  ];
}

// ============================================================================
// MODEL 2: Dirty Buffer / Async Save / Delete-File Persistence Protocol
// ============================================================================

interface PersistenceState {
  fileExists: boolean;
  bufVer: 0 | 1 | 2;
  diskVer: 0 | 1 | 2;
  dirtyFlag: boolean;
  saveInFlight: boolean;
  saveSnapVer: 0 | 1 | 2;
  resurrected: boolean;
  fairSave: boolean;
}

export function buildPersistenceModel(mode: ModelMode): KripkeStructure<PersistenceState> {
  return {
    name: `M2: Dirty-Buffer / Async-Save / Delete Protocol (${mode})`,
    initialStates: [
      {
        fileExists: true,
        bufVer: 0,
        diskVer: 0,
        dirtyFlag: false,
        saveInFlight: false,
        saveSnapVer: 0,
        resurrected: false,
        fairSave: true,
      },
    ],
    stateKey: (s) =>
      `ex=${+s.fileExists}|buf=${s.bufVer}|disk=${s.diskVer}|dirty=${+s.dirtyFlag}` +
      `|sav=${+s.saveInFlight}|snap=${s.saveSnapVer}|resur=${+s.resurrected}|fair=${+s.fairSave}`,
    label: (s) => {
      const props = new Set<string>();
      const lostDirty = s.fileExists && s.bufVer !== s.diskVer && !s.dirtyFlag && !s.saveInFlight;
      if (!lostDirty) props.add('noLostDirtyFlag');
      if (!s.resurrected) props.add('noGhostResurrection');
      if (s.dirtyFlag) props.add('isDirty');
      if (!s.dirtyFlag || !s.fileExists) props.add('cleanOrDeleted');
      if (s.fairSave) props.add('fairSave');
      return props;
    },
    transitions: (s): KripkeTransition<PersistenceState>[] => {
      const out: KripkeTransition<PersistenceState>[] = [];

      // 1. User types in editor (up to version 2)
      if (s.fileExists && s.bufVer < 2) {
        const nextVer = (s.bufVer + 1) as 1 | 2;
        out.push({
          action: `userType(v${nextVer})`,
          to: {
            ...s,
            bufVer: nextVer,
            dirtyFlag: true,
            fairSave: false,
          },
        });
      }

      // 2. saveAllDirty starts writing dirty file
      if (s.dirtyFlag && !s.saveInFlight) {
        out.push({
          action: `startSave(snap=v${s.bufVer})`,
          to: {
            ...s,
            saveInFlight: true,
            saveSnapVer: s.bufVer,
            fairSave: false,
          },
        });
      }

      // 3. writeFile finishes asynchronously
      if (s.saveInFlight) {
        if (mode === 'legacy') {
          // BUGS in legacy `saveAllDirty`:
          //   (a) blindly executes `setDirtyFiles(new Set())` even if user typed v2 while v1 was saving!
          //   (b) if file was deleted before writeFile ran/completed, writeFile resurrects it!
          const ghost = !s.fileExists;
          out.push({
            action: `finishSave(v${s.saveSnapVer})`,
            to: {
              ...s,
              fileExists: true, // writeFile recreates missing file!
              diskVer: s.saveSnapVer,
              dirtyFlag: false, // BUG: clears dirty flag unconditionally!
              saveInFlight: false,
              resurrected: s.resurrected || ghost,
              fairSave: true,
            },
          });
        } else {
          // FIXED `saveAllDirty`:
          //   (a) only deletes `rel` from dirtyFiles if `buffersRef.current[rel] === savedContent`
          //   (b) cancels/ignores deleted files (fileDeleted guard)
          const stillModified = s.fileExists && s.bufVer !== s.saveSnapVer;
          out.push({
            action: `finishSave(v${s.saveSnapVer})`,
            to: {
              ...s,
              diskVer: s.fileExists ? s.saveSnapVer : s.diskVer,
              dirtyFlag: s.fileExists ? stillModified : false,
              saveInFlight: false,
              fairSave: true,
            },
          });
        }
      }

      // 4. User deletes file in FileTree (`handleDeleteFile`)
      if (s.fileExists) {
        if (mode === 'legacy') {
          // BUG in legacy `handleDeleteFile`: leaves relPath in `dirtyFiles` and `fileBuffers`!
          out.push({
            action: 'deleteFile',
            to: {
              ...s,
              fileExists: false,
              // dirtyFlag NOT cleared in legacy!
              fairSave: false,
            },
          });
        } else {
          // FIXED `handleDeleteFile`: removes relPath from `dirtyFiles` & `fileBuffers` and marks deleted
          out.push({
            action: 'deleteFile',
            to: {
              ...s,
              fileExists: false,
              dirtyFlag: false,
              saveInFlight: false,
              fairSave: true,
            },
          });
        }
      }

      // 5. Idle stutter
      if (!s.dirtyFlag && !s.saveInFlight) {
        out.push({
          action: 'idle',
          to: { ...s, fairSave: true },
        });
      }

      return out;
    },
  };
}

export function getPersistenceProperties(): BuchiAutomaton[] {
  return [
    buchiForAlways(
      'P2.1 Dirty-Flag Soundness (No Lost Unsaved Edits)',
      'noLostDirtyFlag',
      'G((fileExists & bufVer != diskVer & !saveInFlight) -> dirtyFlag)'
    ),
    buchiForAlways(
      'P2.2 No Ghost Resurrection of Deleted Files',
      'noGhostResurrection',
      'G(!resurrectedDeletedFile)'
    ),
    buchiForFairResponse(
      'P2.3 Dirty Edits Eventually Persist or Clear (Fairness)',
      'fairSave',
      'isDirty',
      'cleanOrDeleted',
      '(G F fairSave) -> G(isDirty -> F(!isDirty | !fileExists))'
    ),
  ];
}

// ============================================================================
// MODEL 3: Async File Open / Image Preview Ordering Protocol
// ============================================================================

type ImgChoice = 'none' | 'img1' | 'img2';

interface FileOpenState {
  activeFile: ImgChoice;
  shownPreview: ImgChoice;
  read1InFlight: boolean;
  read2InFlight: boolean;
  /** Monotonic request token of in-flight reads (used in 'fixed' mode) */
  req1Token: number;
  req2Token: number;
  latestToken: number;
  staleOverwriteOccurred: boolean;
  fairIo: boolean;
}

export function buildFileOpenModel(mode: ModelMode): KripkeStructure<FileOpenState> {
  return {
    name: `M3: Async File-Open & Preview Ordering Protocol (${mode})`,
    initialStates: [
      {
        activeFile: 'none',
        shownPreview: 'none',
        read1InFlight: false,
        read2InFlight: false,
        req1Token: 0,
        req2Token: 0,
        latestToken: 0,
        staleOverwriteOccurred: false,
        fairIo: true,
      },
    ],
    stateKey: (s) =>
      `act=${s.activeFile}|show=${s.shownPreview}|r1=${+s.read1InFlight}(${s.req1Token})` +
      `|r2=${+s.read2InFlight}(${s.req2Token})|lat=${s.latestToken}|stale=${+s.staleOverwriteOccurred}|fair=${+s.fairIo}`,
    label: (s) => {
      const props = new Set<string>();
      if (!s.staleOverwriteOccurred) props.add('noStalePreview');
      if (s.activeFile === 'img2') props.add('activeIsImg2');
      if (s.shownPreview === 'img2' || s.activeFile !== 'img2') props.add('img2Consistent');
      if (s.fairIo) props.add('fairIo');
      return props;
    },
    transitions: (s): KripkeTransition<FileOpenState>[] => {
      const out: KripkeTransition<FileOpenState>[] = [];

      // Keep token space finite by capping switches at 2 (sufficient to expose every 2-file race!)
      if (s.latestToken < 2) {
        if (s.activeFile !== 'img1' && !s.read1InFlight) {
          const tok = s.latestToken + 1;
          out.push({
            action: 'selectFile(img1)',
            to: {
              ...s,
              activeFile: 'img1',
              shownPreview: mode === 'fixed' ? 'none' : s.shownPreview,
              read1InFlight: true,
              req1Token: tok,
              latestToken: tok,
              fairIo: false,
            },
          });
        }
        if (s.activeFile !== 'img2' && !s.read2InFlight) {
          const tok = s.latestToken + 1;
          out.push({
            action: 'selectFile(img2)',
            to: {
              ...s,
              activeFile: 'img2',
              shownPreview: mode === 'fixed' ? 'none' : s.shownPreview,
              read2InFlight: true,
              req2Token: tok,
              latestToken: tok,
              fairIo: false,
            },
          });
        }
      }

      if (s.read1InFlight) {
        if (mode === 'legacy') {
          const stale = s.activeFile !== 'img1';
          out.push({
            action: 'resolveRead(img1)',
            to: {
              ...s,
              read1InFlight: false,
              shownPreview: 'img1',
              staleOverwriteOccurred: s.staleOverwriteOccurred || stale,
              fairIo: true,
            },
          });
        } else {
          const isLatest = s.req1Token === s.latestToken && s.activeFile === 'img1';
          out.push({
            action: 'resolveRead(img1)',
            to: {
              ...s,
              read1InFlight: false,
              shownPreview: isLatest ? 'img1' : s.shownPreview,
              fairIo: true,
            },
          });
        }
      }

      if (s.read2InFlight) {
        if (mode === 'legacy') {
          const stale = s.activeFile !== 'img2';
          out.push({
            action: 'resolveRead(img2)',
            to: {
              ...s,
              read2InFlight: false,
              shownPreview: 'img2',
              staleOverwriteOccurred: s.staleOverwriteOccurred || stale,
              fairIo: true,
            },
          });
        } else {
          const isLatest = s.req2Token === s.latestToken && s.activeFile === 'img2';
          out.push({
            action: 'resolveRead(img2)',
            to: {
              ...s,
              read2InFlight: false,
              shownPreview: isLatest ? 'img2' : s.shownPreview,
              fairIo: true,
            },
          });
        }
      }

      if (!s.read1InFlight && !s.read2InFlight) {
        out.push({
          action: 'idle',
          to: { ...s, fairIo: true },
        });
      }

      return out;
    },
  };
}

export function getFileOpenProperties(): BuchiAutomaton[] {
  return [
    buchiForAlways(
      'P3.1 No Stale Async Preview Overwrite',
      'noStalePreview',
      'G(noStalePreview)'
    ),
    buchiForFairResponse(
      'P3.2 Selected Image Eventually Displays Consistently',
      'fairIo',
      'activeIsImg2',
      'img2Consistent',
      '(G F fairIo) -> G(activeIsImg2 -> F(shownIsImg2 | !activeIsImg2))'
    ),
  ];
}

// ============================================================================
// MODEL 4: Per-Project Compile Queue Coalescing & Mutual Exclusion
// ============================================================================

interface CompileQueueState {
  runningCount: 0 | 1;
  /** Number of queued pending compile invocations waiting behind active compile */
  pendingQueueDepth: 0 | 1 | 2 | 3;
  /** True if a newer request arrived after the currently running compile started */
  buildStale: boolean;
  fairFinish: boolean;
}

export function buildCompileQueueModel(mode: ModelMode): KripkeStructure<CompileQueueState> {
  return {
    name: `M4: Per-Project Compile Queue Coalescing (${mode})`,
    initialStates: [
      {
        runningCount: 0,
        pendingQueueDepth: 0,
        buildStale: false,
        fairFinish: true,
      },
    ],
    stateKey: (s) =>
      `run=${s.runningCount}|q=${s.pendingQueueDepth}|stale=${+s.buildStale}|fair=${+s.fairFinish}`,
    label: (s) => {
      const props = new Set<string>();
      if (s.runningCount <= 1) props.add('mutexOk');
      if (s.pendingQueueDepth <= 1) props.add('queueBounded');
      if (s.buildStale) props.add('isStale');
      else props.add('isFresh');
      if (s.fairFinish) props.add('fairFinish');
      return props;
    },
    transitions: (s): KripkeTransition<CompileQueueState>[] => {
      const out: KripkeTransition<CompileQueueState>[] = [];

      // Incoming compile request (e.g. burst of edits or AI + user triggers)
      if (s.runningCount === 0) {
        out.push({
          action: 'enqueueCompile(idle->run)',
          to: {
            runningCount: 1,
            pendingQueueDepth: 0,
            buildStale: false,
            fairFinish: false,
          },
        });
      } else {
        if (mode === 'legacy') {
          // Legacy promise chain queues EVERY request linearly without coalescing!
          if (s.pendingQueueDepth < 3) {
            out.push({
              action: 'enqueueCompile(appendChain)',
              to: {
                runningCount: 1,
                pendingQueueDepth: (s.pendingQueueDepth + 1) as 1 | 2 | 3,
                buildStale: true,
                fairFinish: false,
              },
            });
          }
        } else {
          // FIXED: coalesces all waiting requests into at most ONE pending latest request!
          out.push({
            action: 'enqueueCompile(coalesceLatest)',
            to: {
              runningCount: 1,
              pendingQueueDepth: 1,
              buildStale: true,
              fairFinish: false,
            },
          });
        }
      }

      // Currently running compile finishes
      if (s.runningCount === 1) {
        if (s.pendingQueueDepth > 0) {
          out.push({
            action: 'finishCompile(startNext)',
            to: {
              runningCount: 1,
              pendingQueueDepth: (s.pendingQueueDepth - 1) as 0 | 1 | 2,
              buildStale: s.pendingQueueDepth > 1,
              fairFinish: true,
            },
          });
        } else {
          out.push({
            action: 'finishCompile(toIdle)',
            to: {
              runningCount: 0,
              pendingQueueDepth: 0,
              buildStale: false,
              fairFinish: true,
            },
          });
        }
      }

      if (s.runningCount === 0 && s.pendingQueueDepth === 0) {
        out.push({
          action: 'idle',
          to: { ...s, fairFinish: true },
        });
      }

      return out;
    },
  };
}

export function getCompileQueueProperties(): BuchiAutomaton[] {
  return [
    buchiForAlways(
      'P4.1 Mutual Exclusion on .owl-build Directory',
      'mutexOk',
      'G(runningCount <= 1)'
    ),
    buchiForAlways(
      'P4.2 Bounded Pending Queue (Coalescing Depth <= 1)',
      'queueBounded',
      'G(pendingQueueDepth <= 1)'
    ),
    buchiForFairResponse(
      'P4.3 Fresh Build Guarantee (No Starvation of Latest Edit)',
      'fairFinish',
      'isStale',
      'isFresh',
      '(G F fairFinish) -> G(buildStale -> F !buildStale)'
    ),
  ];
}

export function runAllBuchiModels(mode: ModelMode): VerificationResult[] {
  const results: VerificationResult[] = [];

  const m1 = buildCompileProtocolModel(mode);
  for (const prop of getCompileProtocolProperties()) {
    results.push(verifyLtlProperty(m1, prop));
  }

  const m2 = buildPersistenceModel(mode);
  for (const prop of getPersistenceProperties()) {
    results.push(verifyLtlProperty(m2, prop));
  }

  const m3 = buildFileOpenModel(mode);
  for (const prop of getFileOpenProperties()) {
    results.push(verifyLtlProperty(m3, prop));
  }

  const m4 = buildCompileQueueModel(mode);
  for (const prop of getCompileQueueProperties()) {
    results.push(verifyLtlProperty(m4, prop));
  }

  return results;
}
