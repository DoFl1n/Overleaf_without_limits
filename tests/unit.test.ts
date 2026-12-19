import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { parseLatexLog } from '../electron/services/latexCompiler';
import { execTool } from '../electron/platform';
import { detectRequiredEngine } from '../electron/services/customTemplates';
import { escapeLatexText } from '../electron/services/templates';
import {
  compareSemver,
  isAllowedUpdateDownloadUrl,
} from '../electron/services/updateService';
import { compileMathExpr } from '../src/utils/graphTikz';
import { compileOdeExpr } from '../src/utils/odeSolver';

const ROOT_DIR = process.cwd();

test('parseLatexLog unwraps 79-column TeX errors and detects missing fontspec fonts', () => {
  const wrappedLine1 =
    '/usr/share/texmf-dist/tex/latex/fontspec/fontspec.sty:101: Fatal Package fontsp';
  const wrappedLine2 = 'ec Error: The font "Montserrat" cannot be found.';
  const rawLog = [
    wrappedLine1,
    wrappedLine2,
    "! LaTeX Error: File `tcolorbox.sty' not found.",
    'Missing character: There is no П (U+041F) in font [lmroman10-regular]!',
  ].join('\n');

  const parsed = parseLatexLog(rawLog);
  assert.ok(parsed.missingFonts.includes('Montserrat'));
  assert.ok(parsed.missingPackages.includes('Montserrat'));
  assert.ok(parsed.missingPackages.includes('tcolorbox'));
  assert.ok(
    parsed.logs.some(
      (l) => l.severity === 'error' && l.message.includes('The font "Montserrat" cannot be found')
    )
  );
  assert.ok(
    parsed.logs.some(
      (l) => l.severity === 'warning' && l.message.includes('кириллические символы')
    )
  );
});

test('parseLatexLog detects fontspec/luacode requiring Unicode TeX engine', () => {
  const log = '! Fatal Package fontspec Error: The fontspec package requires either XeTeX or LuaTeX.';
  const parsed = parseLatexLog(log);
  assert.equal(parsed.requiresUnicodeEngine, true);
});

test('parseLatexLog detects Russian babel "- / microtype cdash conflict', () => {
  const log = [
    './main.tex:337: LaTeX Error: Invalid UTF-8 byte sequence.',
    './main.tex:337: Wrong usage of cdash.',
  ].join('\n');
  const parsed = parseLatexLog(log);
  assert.equal(parsed.babelCdashConflict, true);
  assert.ok(parsed.logs.some((l) => l.severity === 'warning' && l.message.includes('microtype')));
});

test('execTool rejects promptly on timeout even if child spawns grandchild holding stdout', async () => {
  const started = Date.now();
  await assert.rejects(
    execTool(
      process.execPath,
      [
        '-e',
        'const { spawn } = require("node:child_process"); spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" }); setInterval(() => {}, 1000);',
      ],
      { timeout: 400 }
    ),
    /Превышено время ожидания/
  );
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 2500, `Expected prompt timeout rejection, took ${elapsed}ms`);
});

test('detectRequiredEngine chooses Unicode engines accurately while ignoring comments & ifPDFTeX', () => {
  assert.equal(detectRequiredEngine('\\usepackage{amsmath}\n\\usepackage{geometry}'), 'pdflatex');
  assert.equal(detectRequiredEngine('% \\usepackage{fontspec}\n\\usepackage{amsmath}'), 'pdflatex');
  assert.equal(detectRequiredEngine('\\usepackage{fontspec}\n\\setmainfont{PT Serif}'), 'lualatex');
  assert.equal(
    detectRequiredEngine('\\usepackage{fontspec}\n\\setmainfont{PT Serif}', 'xelatex'),
    'xelatex'
  );
  assert.equal(detectRequiredEngine('\\usepackage{luacode}\n\\directlua{tex.print(1)}', 'xelatex'), 'lualatex');
  assert.equal(
    detectRequiredEngine('\\usepackage{iftex}\n\\ifPDFTeX\n\\else\n\\usepackage{fontspec}\n\\fi'),
    'pdflatex'
  );
});

test('isAllowedUpdateDownloadUrl enforces HTTPS & official GitHub release hosts', () => {
  assert.equal(
    isAllowedUpdateDownloadUrl(
      'https://github.com/DoFl1n/Overleaf_without_limits/releases/download/v1.0.5/app.dmg'
    ),
    true
  );
  assert.equal(
    isAllowedUpdateDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset/123'),
    true
  );
  assert.equal(isAllowedUpdateDownloadUrl('http://github.com/DoFl1n/app.exe'), false);
  assert.equal(isAllowedUpdateDownloadUrl('https://evil.example.com/malware.exe'), false);
  assert.equal(isAllowedUpdateDownloadUrl('file:///tmp/app.exe'), false);
  assert.equal(isAllowedUpdateDownloadUrl('not-a-url'), false);
});

test('compareSemver orders versions and pre-releases properly', () => {
  assert.ok(compareSemver('v1.0.10', '1.0.2') > 0);
  assert.equal(compareSemver('v1.2.3', '1.2.3'), 0);
  assert.ok(compareSemver('1.0.0', '1.0.0-beta.1') > 0);
  assert.ok(compareSemver('1.0.4', '1.0.5') < 0);
});

test('escapeLatexText escapes special LaTeX characters safely', () => {
  assert.equal(escapeLatexText('100% & $a_1$ # {x}'), '100\\% \\& \\$a\\_1\\$ \\# \\{x\\}');
  assert.equal(escapeLatexText('a^b~c\\d'), 'a\\textasciicircum{}b\\textasciitilde{}c\\textbackslash{}d');
});

test('compileMathExpr & compileOdeExpr preserve mathematical precedence', () => {
  const m = compileMathExpr('-x^2');
  assert.ok(m.fn);
  assert.equal(m.fn(3), -9);

  const powRight = compileMathExpr('2^3^2');
  assert.ok(powRight.fn);
  assert.equal(powRight.fn(0), 512);

  const negExp = compileMathExpr('2^-3');
  assert.ok(negExp.fn);
  assert.equal(negExp.fn(0), 0.125);

  const cbrtSgn = compileMathExpr('cbrt(-27) + sgn(-5)');
  assert.ok(cbrtSgn.fn);
  assert.equal(cbrtSgn.fn(0), -4);

  const ode = compileOdeExpr("-y'' - 2y' + x^2");
  assert.ok(ode.fn);
  assert.equal(ode.maxReferencedDerivative, 2);
  assert.equal(ode.fn(3, [1, 4, 5]), -5 - 8 + 9);
});

test('install.ps1 stays pure 7-bit ASCII without BOM, uses Out-Host pipe, and balances braces', () => {
  const buf = fs.readFileSync(path.join(ROOT_DIR, 'install.ps1'));
  assert.ok(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), 'UTF-8 BOM is forbidden');
  for (let i = 0; i < buf.length; i++) {
    assert.ok(buf[i] <= 127, `Non-ASCII byte ${buf[i]} at offset ${i}`);
  }
  const src = buf.toString('ascii');
  const openBraces = (src.match(/\{/g) || []).length;
  const closeBraces = (src.match(/\}/g) || []).length;
  assert.equal(openBraces, closeBraces, 'Unbalanced braces in install.ps1');
  assert.ok(src.includes('| Out-Host'), 'Invoke-Native must pipe child output to Out-Host');
  assert.ok(src.includes('npm.cmd'), 'install.ps1 must call npm.cmd instead of npm.ps1');
});

test('PdfViewer uses legacy pdfjs-dist build compatible with Electron 35 / Chromium 134', () => {
  const viewerSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'components', 'PdfViewer.tsx'),
    'utf8'
  );
  assert.ok(
    viewerSrc.includes("pdfjs-dist/legacy/build/pdf.mjs"),
    'PdfViewer must import pdfjs-dist/legacy/build/pdf.mjs (Chromium 134 lacks Uint8Array.prototype.toHex)'
  );
  assert.ok(
    viewerSrc.includes("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
    'PdfViewer must import the matching legacy PDF.js worker'
  );
});

test('PAL architectural boundary: zero process.platform outside electron/platform/', () => {
  const scanDirs = [
    path.join(ROOT_DIR, 'electron', 'services'),
    path.join(ROOT_DIR, 'src'),
  ];
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  for (const dir of scanDirs) {
    for (const file of walk(dir)) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(
        !content.includes('process.platform'),
        `Direct process.platform check found outside PAL in ${path.relative(ROOT_DIR, file)}`
      );
    }
  }
});
