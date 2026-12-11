import type { ToolStatus } from '../../src/types/api';
import { findExecutable, getEnhancedEnv } from '../platform';

export { getEnhancedEnv };

export async function detectToolStatus(): Promise<ToolStatus> {
  const [latexmk, pdflatex, xelatex, lualatex, synctex, tlmgr, mpm] = await Promise.all([
    findExecutable('latexmk'),
    findExecutable('pdflatex'),
    findExecutable('xelatex'),
    findExecutable('lualatex'),
    findExecutable('synctex'),
    findExecutable('tlmgr'),
    findExecutable('mpm'),
  ]);
  return {
    latexmk: Boolean(latexmk),
    pdflatex: Boolean(pdflatex),
    xelatex: Boolean(xelatex),
    lualatex: Boolean(lualatex),
    synctex: Boolean(synctex),
    tlmgr: Boolean(tlmgr),
    mpm: Boolean(mpm),
  };
}
