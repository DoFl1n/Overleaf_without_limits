import type { TemplateDescriptor } from '../../src/types/api';

export interface LatexTemplate extends TemplateDescriptor {
  generateTex: (title: string, author: string) => string;
}

const LATEX_ESCAPE_MAP: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '#': '\\#',
  '$': '\\$',
  '%': '\\%',
  '&': '\\&',
  '_': '\\_',
  '{': '\\{',
  '}': '\\}',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
};

export function escapeLatexText(input: string): string {
  return input.replace(/[\\#$%&_{}^~]/g, (ch) => LATEX_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Generates an engine-adaptive Cyrillic font preamble so documents render
 * Russian text cleanly on pdfLaTeX, LuaLaTeX, AND XeLaTeX across Windows, macOS, and Linux.
 */
function buildCyrillicPreamble(pdfFont: 'paratype' | 'tempora'): string {
  const mainFallbackChain =
    pdfFont === 'tempora'
      ? `\\IfFontExistsTF{Times New Roman}{\\setmainfont{Times New Roman}}{%\n` +
        `    \\IfFontExistsTF{Liberation Serif}{\\setmainfont{Liberation Serif}}{%\n` +
        `      \\IfFontExistsTF{DejaVu Serif}{\\setmainfont{DejaVu Serif}}{\\setmainfont{CMU Serif}}%\n` +
        `    }%\n` +
        `  }`
      : `\\IfFontExistsTF{PT Serif}{\\setmainfont{PT Serif}}{%\n` +
        `    \\IfFontExistsTF{Times New Roman}{\\setmainfont{Times New Roman}}{%\n` +
        `      \\IfFontExistsTF{Liberation Serif}{\\setmainfont{Liberation Serif}}{%\n` +
        `        \\IfFontExistsTF{DejaVu Serif}{\\setmainfont{DejaVu Serif}}{\\setmainfont{CMU Serif}}%\n` +
        `      }%\n` +
        `    }%\n` +
        `  }`;

  return [
    `\\usepackage{iftex}`,
    `\\ifPDFTeX`,
    `  \\usepackage{${pdfFont}}`,
    `  \\usepackage[utf8]{inputenc}`,
    `  \\usepackage[T2A]{fontenc}`,
    `  \\usepackage[english,russian]{babel}`,
    `\\else`,
    `  \\usepackage{fontspec}`,
    `  \\usepackage[english,russian]{babel}`,
    `  ${mainFallbackChain}`,
    `  \\IfFontExistsTF{PT Sans}{\\setsansfont{PT Sans}}{%`,
    `    \\IfFontExistsTF{Arial}{\\setsansfont{Arial}}{%`,
    `      \\IfFontExistsTF{Liberation Sans}{\\setsansfont{Liberation Sans}}{\\setsansfont{DejaVu Sans}}%`,
    `    }%`,
    `  }`,
    `  \\IfFontExistsTF{PT Mono}{\\setmonofont{PT Mono}}{%`,
    `    \\IfFontExistsTF{Consolas}{\\setmonofont{Consolas}}{\\setmonofont{DejaVu Sans Mono}}%`,
    `  }`,
    `\\fi`,
  ].join('\n');
}

export const LATEX_TEMPLATES: LatexTemplate[] = [
  {
    id: 'kostrikin',
    name: 'Стиль А. И. Кострикина',
    subtitle: 'Введение в алгебру · Физматлит / МГУ',
    category: 'textbook',
    categoryLabel: 'Учебник',
    description:
      'Классическая советско-российская математическая типографика: параграфы «§ 1.», строгие теоремы/леммы/следствия, упражнения в конце параграфа, книжные колонтитулы и гарнитура Times.',
    tags: ['§ параграфы', 'amsthm', 'упражнения', 'книжные колонтитулы'],
    accent: '#d97706',
    recommendedEngine: 'pdflatex',
    previewKind: 'kostrikin',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Введение в алгебру');
      const author = escapeLatexText(rawAuthor || 'Автор');
      return `\\documentclass[11pt,a4paper]{report}

${buildCyrillicPreamble('tempora')}
\\usepackage{xcolor}
\\usepackage{indentfirst}
\\usepackage{amsmath,amssymb,amsthm,mathtools}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{geometry}
\\usepackage{fancyhdr}
\\usepackage{titlesec}
\\usepackage{enumitem}
\\usepackage[colorlinks=true,linkcolor=black,citecolor=black,urlcolor=blue!60!black]{hyperref}

% --- Геометрия книжной полосы в духе Физматлита ---
\\geometry{left=2.6cm,right=2.6cm,top=2.4cm,bottom=2.6cm,headheight=14pt}

% --- Нумерация глав римскими цифрами, параграфов со знаком § ---
\\renewcommand{\\thechapter}{\\Roman{chapter}}
\\renewcommand{\\thesection}{\\arabic{section}}
\\renewcommand{\\theequation}{\\arabic{equation}}
\\numberwithin{equation}{section}

\\titleformat{\\chapter}[display]
  {\\normalfont\\centering\\bfseries}
  {\\large\\MakeUppercase{Глава \\thechapter}}
  {0.6em}
  {\\Large\\MakeUppercase}
\\titlespacing*{\\chapter}{0pt}{-10pt}{22pt}

\\titleformat{\\section}
  {\\normalfont\\large\\bfseries\\centering}
  {\\S\\,\\thesection.}
  {0.5em}
  {}
\\titlespacing*{\\section}{0pt}{18pt}{10pt}

\\titleformat{\\subsection}[runin]
  {\\normalfont\\normalsize\\bfseries}
  {\\arabic{subsection}.}
  {0.45em}
  {}[.]
\\titlespacing*{\\subsection}{\\parindent}{10pt}{0.5em}

% --- Колонтитулы в стиле классического учебника ---
\\pagestyle{fancy}
\\fancyhf{}
\\fancyhead[L]{\\small\\itshape \\leftmark}
\\fancyhead[R]{\\small\\thepage}
\\renewcommand{\\headrulewidth}{0.4pt}
\\renewcommand{\\chaptermark}[1]{\\markboth{Глава \\thechapter. #1}{}}

% --- Математические окружения в стиле Кострикина ---
\\newtheoremstyle{kostrikin}%
  {8pt}{8pt}{\\itshape}{\\parindent}{\\bfseries}{.}{0.5em}{}%
\\theoremstyle{kostrikin}
\\newtheorem{theorem}{Теорема}[section]
\\newtheorem{lemma}[theorem]{Лемма}
\\newtheorem{proposition}[theorem]{Предложение}
\\newtheorem{corollary}{Следствие}[theorem]

\\newtheoremstyle{kostrikinDef}%
  {8pt}{8pt}{\\normalfont}{\\parindent}{\\bfseries}{.}{0.5em}{}%
\\theoremstyle{kostrikinDef}
\\newtheorem{definition}{Определение}[section]
\\newtheorem{example}{Пример}[section]
\\newtheorem{remark}{Замечание}

\\renewcommand{\\proofname}{Доказательство}

% --- Макросы ---
\\newcommand{\\Z}{\\mathbb{Z}}
\\newcommand{\\Q}{\\mathbb{Q}}
\\newcommand{\\R}{\\mathbb{R}}
\\providecommand{\\C}{}
\\renewcommand{\\C}{\\mathbb{C}}
\\newcommand{\\Ker}{\\operatorname{Ker}}
\\newcommand{\\Img}{\\operatorname{Im}}
\\newcommand{\\GL}{\\operatorname{GL}}

\\newenvironment{exercises}{%
  \\par\\medskip\\noindent\\textbf{Упражнения}%
  \\begin{enumerate}[label=\\arabic*.,leftmargin=*,itemsep=3pt,topsep=4pt]%
}{\\end{enumerate}}

\\begin{document}

\\begin{titlepage}
  \\centering
  \\vspace*{2.5cm}
  {\\Large ${author}\\par}
  \\vspace{1.5cm}
  {\\Huge\\bfseries ${title}\\par}
  \\vspace{0.8cm}
  {\\large\\itshape Курс лекций и задач\\par}
  \\vfill
  {\\normalsize \\the\\year\\par}
\\end{titlepage}

\\tableofcontents

\\chapter{Основные алгебраические структуры}

\\section{Группы и подгруппы}

\\subsection{Определение и простейшие свойства}
Множество $G$ с заданной на нём ассоциативной бинарной операцией называется \\emph{группой}, если существует нейтральный элемент $e \\in G$ и для каждого $a \\in G$ найдётся обратный элемент $a^{-1} \\in G$, такой что
\\begin{equation}
  a \\cdot a^{-1} = a^{-1} \\cdot a = e.
\\end{equation}

\\begin{definition}
  Непустое подмножество $H \\subseteq G$ называется \\emph{подгруппой} группы $G$ (пишут $H \\le G$), если $H$ замкнуто относительно групповой операции и взятия обратного элемента.
\\end{definition}

\\subsection{Смежные классы и теорема Лагранжа}
Пусть $H \\le G$. Левым смежным классом по подгруппе $H$ с представителем $g \\in G$ называется множество $gH = \\{gh \\mid h \\in H\\}$.

\\begin{theorem}[Лагранж]
  Порядок любой подгруппы $H$ конечной группы $G$ делит порядок группы $G$:
  \\begin{equation}
    |G| = |H| \\cdot [G : H],
  \\end{equation}
  где $[G : H]$ — индекс подгруппы $H$ в $G$.
\\end{theorem}

\\begin{proof}
  Различные левые смежные классы по подгруппе $H$ образуют разбиение множества $G$. Для любого $g \\in G$ отображение $h \\mapsto gh$ задаёт биекцию между $H$ и $gH$, откуда $|gH| = |H|$. Суммируя мощности всех $[G:H]$ смежных классов, получаем $|G| = |H| \\cdot [G:H]$.
\\end{proof}

\\begin{corollary}
  Порядок любого элемента $a \\in G$ делит порядок конечной группы $G$, и, следовательно, $a^{|G|} = e$.
\\end{corollary}

\\begin{example}
  В мультипликативной группе обратимых матриц $\\GL_n(\\R)$ подмножество матриц с определителем $1$ образует специальную линейную подгруппу $\\operatorname{SL}_n(\\R) \\le \\GL_n(\\R)$.
\\end{example}

\\begin{exercises}
  \\item Докажите, что группа, в которой $g^2 = e$ для всех $g \\in G$, является абелевой.
  \\item Найдите все подгруппы циклической группы $\\Z/12\\Z$ и постройте их решётку включений.
  \\item Покажите, что пересечение любого семейства подгрупп группы $G$ снова является подгруппой.
\\end{exercises}

\\end{document}
`;
    },
  },
  {
    id: 'shiryaev',
    name: 'Стиль А. Н. Ширяева',
    subtitle: 'Вероятность · МЦНМО / МГУ',
    category: 'textbook',
    categoryLabel: 'Учебник',
    description:
      'Академический стиль учебников по теории вероятностей и анализу: иерархия «Глава I / § 1 / пункты 1, 2», готовые вероятностные операторы (P, E, D, сходимость по вероятности), строгие теоремы и задачи.',
    tags: ['P / E / D макросы', '§ параграфы', 'сноски', 'PT Serif'],
    accent: '#0284c7',
    recommendedEngine: 'pdflatex',
    previewKind: 'shiryaev',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Вероятность');
      const author = escapeLatexText(rawAuthor || 'Автор');
      return `\\documentclass[11pt,a4paper]{report}

${buildCyrillicPreamble('paratype')}
\\usepackage{xcolor}
\\usepackage{indentfirst}
\\usepackage{amsmath,amssymb,amsthm,mathtools}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{geometry}
\\usepackage{fancyhdr}
\\usepackage{titlesec}
\\usepackage{enumitem}
\\usepackage[colorlinks=true,linkcolor=blue!45!black,citecolor=blue!45!black,urlcolor=blue!55!black]{hyperref}

\\geometry{left=2.5cm,right=2.5cm,top=2.4cm,bottom=2.5cm,headheight=14pt}

% --- Структура: Глава I, § 1., пункты 1., 2. ---
\\renewcommand{\\thechapter}{\\Roman{chapter}}
\\renewcommand{\\thesection}{\\arabic{section}}
\\numberwithin{equation}{section}

\\titleformat{\\chapter}[display]
  {\\normalfont\\filcenter}
  {\\large\\scshape Глава \\thechapter}
  {0.5em}
  {\\Large\\bfseries}
\\titlespacing*{\\chapter}{0pt}{-12pt}{20pt}

\\titleformat{\\section}
  {\\normalfont\\large\\bfseries}
  {\\S\\,\\thesection.}
  {0.55em}
  {}
\\titlespacing*{\\section}{0pt}{18pt}{8pt}

\\titleformat{\\subsection}[runin]
  {\\normalfont\\normalsize\\bfseries}
  {\\arabic{subsection}.}
  {0.45em}
  {}
\\titlespacing*{\\subsection}{\\parindent}{9pt}{0.55em}

% --- Колонтитулы ---
\\pagestyle{fancy}
\\fancyhf{}
\\fancyhead[L]{\\small\\itshape \\leftmark}
\\fancyhead[R]{\\small\\thepage}
\\renewcommand{\\headrulewidth}{0.35pt}
\\renewcommand{\\chaptermark}[1]{\\markboth{Гл. \\thechapter. #1}{}}

% --- Теоремы и замечания ---
\\newtheoremstyle{shiryaev}%
  {8pt}{8pt}{\\itshape}{\\parindent}{\\bfseries}{.}{0.5em}{}%
\\theoremstyle{shiryaev}
\\newtheorem{theorem}{Теорема}[section]
\\newtheorem{lemma}{Лемма}[section]
\\newtheorem{corollary}{Следствие}[theorem]

\\newtheoremstyle{shiryaevDef}%
  {8pt}{8pt}{\\normalfont}{\\parindent}{\\bfseries}{.}{0.5em}{}%
\\theoremstyle{shiryaevDef}
\\newtheorem{definition}{Определение}[section]
\\newtheorem{remark}{Замечание}
\\newtheorem{problem}{Задача}[section]

% --- Вероятностные обозначения в стиле А. Н. Ширяева ---
\\providecommand{\\Prob}{}
\\renewcommand{\\Prob}{\\mathsf{P}}
\\newcommand{\\Expect}{\\mathsf{E}}
\\newcommand{\\Var}{\\mathsf{D}}
\\newcommand{\\Cov}{\\operatorname{cov}}
\\newcommand{\\Ind}{\\mathbf{1}}
\\newcommand{\\F}{\\mathcal{F}}
\\newcommand{\\B}{\\mathcal{B}}
\\newcommand{\\Om}{\\Omega}
\\newcommand{\\R}{\\mathbb{R}}
\\newcommand{\\convP}{\\xrightarrow{\\Prob}}
\\newcommand{\\convAS}{\\xrightarrow{\\text{п.н.}}}
\\newcommand{\\convD}{\\xrightarrow{d}}

\\begin{document}

\\begin{titlepage}
  \\centering
  \\vspace*{2.2cm}
  {\\large ${author}\\par}
  \\vspace{1.2cm}
  \\rule{0.65\\textwidth}{0.6pt}\\\\[0.5cm]
  {\\Huge\\bfseries ${title}\\par}
  \\vspace{0.35cm}
  {\\normalsize\\itshape Элементарная теория вероятностей и математические основания\\par}
  \\rule{0.65\\textwidth}{0.6pt}
  \\vfill
  {\\normalsize \\the\\year\\par}
\\end{titlepage}

\\tableofcontents

\\chapter{Вероятностные пространства и предельные теоремы}

\\section{Аксиоматика Колмогорова и неравенства}

\\subsection{}
Основным объектом теории вероятностей является \\emph{вероятностное пространство} $(\\Om, \\F, \\Prob)$\\footnote{Аксиоматическое построение теории вероятностей предложено А.\\,Н.~Колмогоровым в 1933~г.}, где $\\Om$ — пространство элементарных событий, $\\F$ — $\\sigma$-алгебра подмножеств $\\Om$, а $\\Prob \\colon \\F \\to [0,1]$ — счётнo-аддитивная нормированная мера: $\\Prob(\\Om) = 1$.

\\begin{definition}
  Отображение $\\xi \\colon \\Om \\to \\R$ называется \\emph{случайной величиной}, если для любого борелевского множества $B \\in \\B(\\R)$ выполнено $\\{\\omega \\in \\Om : \\xi(\\omega) \\in B\\} \\in \\F$.
\\end{definition}

\\subsection{}
Для случайной величины $\\xi$ с конечным вторым моментом $\\Expect\\xi^2 < \\infty$ определим дисперсию $\\Var\\xi = \\Expect(\\xi - \\Expect\\xi)^2$.

\\begin{theorem}[Неравенство Чебышёва]
  Для любой случайной величины $\\xi$ с $\\Expect\\xi^2 < \\infty$ и любого $\\varepsilon > 0$ справедливо неравенство
  \\begin{equation}
    \\Prob\\bigl(|\\xi - \\Expect\\xi| \\ge \\varepsilon\\bigr) \\le \\frac{\\Var\\xi}{\\varepsilon^2}.
  \\end{equation}
\\end{theorem}

\\begin{proof}
  Положим $A = \\{|\\xi - \\Expect\\xi| \\ge \\varepsilon\\}$. Тогда
  \\begin{equation}
    \\Var\\xi = \\Expect(\\xi - \\Expect\\xi)^2 \\ge \\Expect\\bigl[(\\xi - \\Expect\\xi)^2 \\Ind_A\\bigr] \\ge \\varepsilon^2 \\Prob(A),
  \\end{equation}
  откуда немедленно следует утверждение теоремы.
\\end{proof}

\\begin{corollary}[Закон больших чисел]
  Если $\\xi_1, \\xi_2, \\dots$ — последовательность попарно некоррелированных случайных величин с $\\Expect\\xi_k = m$ и $\\Var\\xi_k \\le C$, то
  \\begin{equation}
    \\frac{1}{n}\\sum_{k=1}^{n} \\xi_k \\convP m \\qquad (n \\to \\infty).
  \\end{equation}
\\end{corollary}

\\begin{remark}
  При усилении условий (например, независимость и конечность четвёртого момента или теорема Колмогорова) сходимость по вероятности усиливается до сходимости почти наверное ($\\convAS$).
\\end{remark}

\\begin{problem}
  Пусть $\\xi \\sim \\mathcal{N}(0, 1)$. Сравните оценку хвоста $\\Prob(|\\xi| \\ge t)$ по неравенству Чебышёва с экспоненциальной оценкой Чернова при $t = 3$.
\\end{problem}

\\end{document}
`;
    },
  },
  {
    id: 'classic-textbook',
    name: 'Классический учебник',
    subtitle: 'Академическая книга · Главы, оглавление, теоремы',
    category: 'textbook',
    categoryLabel: 'Учебник',
    description:
      'Полноценная книжная вёрстка: титульный лист, оглавление, нумерация теорем и формул по главам, аккуратные таблицы booktabs, колонтитулы и список литературы.',
    tags: ['book', 'оглавление', 'booktabs', 'библиография'],
    accent: '#4f46e5',
    recommendedEngine: 'pdflatex',
    previewKind: 'textbook',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Основы математического анализа');
      const author = escapeLatexText(rawAuthor || 'Автор');
      return `\\documentclass[11pt,a4paper,oneside]{book}

${buildCyrillicPreamble('paratype')}
\\usepackage{xcolor}
\\usepackage{indentfirst}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{booktabs}
\\usepackage{geometry}
\\usepackage{fancyhdr}
\\usepackage[colorlinks=true,linkcolor=blue!50!black,citecolor=teal!60!black,urlcolor=blue!60!black]{hyperref}

\\geometry{left=2.5cm,right=2.5cm,top=2.5cm,bottom=2.5cm,headheight=14pt}

\\pagestyle{fancy}
\\fancyhf{}
\\fancyhead[L]{\\small\\scshape \\leftmark}
\\fancyhead[R]{\\small\\thepage}
\\renewcommand{\\headrulewidth}{0.4pt}

\\theoremstyle{plain}
\\newtheorem{theorem}{Теорема}[chapter]
\\newtheorem{lemma}[theorem]{Лемма}
\\newtheorem{proposition}[theorem]{Предложение}

\\theoremstyle{definition}
\\newtheorem{definition}{Определение}[chapter]
\\newtheorem{example}{Пример}[chapter]

\\theoremstyle{remark}
\\newtheorem*{remark}{Замечание}

\\begin{document}

\\frontmatter
\\begin{titlepage}
  \\centering
  \\vspace*{3cm}
  {\\large ${author}\\par}
  \\vspace{1.2cm}
  {\\Huge\\bfseries ${title}\\par}
  \\vspace{0.7cm}
  {\\large Учебное пособие\\par}
  \\vfill
  {\\normalsize Москва · \\the\\year\\par}
\\end{titlepage}

\\tableofcontents

\\mainmatter

\\chapter{Пределы и непрерывность}

\\section{Числовые последовательности}
Изучение предельного перехода лежит в основе всего дифференциального и интегрального исчисления.

\\begin{definition}
  Число $A \\in \\mathbb{R}$ называется \\emph{пределом последовательности} $\\{x_n\\}_{n=1}^{\\infty}$, если для любого $\\varepsilon > 0$ существует номер $N(\\varepsilon) \\in \\mathbb{N}$ такой, что $|x_n - A| < \\varepsilon$ при всех $n \\ge N(\\varepsilon)$.
\\end{definition}

\\begin{theorem}[Вейерштрасс]
  Всякая монотонная и ограниченная числовая последовательность сходится.
\\end{theorem}

\\begin{example}
  Последовательность $x_n = \\left(1 + \\frac{1}{n}\\right)^n$ возрастает и ограничена сверху, её предел равен числу $e \\approx 2{,}71828$.
\\end{example}

\\section{Сравнение скоростей роста}
В таблице~\\ref{tab:growth} приведены типичные асимптотики при $n \\to \\infty$.

\\begin{table}[H]
  \\centering
  \\caption{Порядки роста основных функций}
  \\label{tab:growth}
  \\begin{tabular}{@{}lll@{}}
    \\toprule
    Класс & Пример & Поведение при $n \\to \\infty$ \\\\
    \\midrule
    Логарифмический & $\\ln n$ & Медленный рост \\\\
    Полиномиальный & $n^k$ & Степенной рост \\\\
    Экспоненциальный & $e^n$ & Быстрый рост \\\\
    \\bottomrule
  \\end{tabular}
\\end{table}

\\backmatter
\\begin{thebibliography}{9}
  \\bibitem{zorich} В.\\,А.~Зорич. \\emph{Математический анализ.} — М.: МЦНМО, 2019.
\\end{thebibliography}

\\end{document}
`;
    },
  },
  {
    id: 'modern-notes',
    name: 'Современный конспект лекций',
    subtitle: 'Цветные блоки tcolorbox · Чистая типографика',
    category: 'notes',
    categoryLabel: 'Конспект',
    description:
      'Современная эстетика учебных заметок: цветные карточки tcolorbox для определений, теорем, примеров и предупреждений, стильная шапка и отличная читаемость с экрана.',
    tags: ['tcolorbox', 'цветные блоки', 'лекции', 'современный'],
    accent: '#10b981',
    recommendedEngine: 'pdflatex',
    previewKind: 'modern-notes',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Конспект лекций');
      const author = escapeLatexText(rawAuthor || 'Автор');
      return `\\documentclass[11pt,a4paper]{article}

${buildCyrillicPreamble('paratype')}
\\usepackage{amsmath,amssymb,amsthm,mathtools}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{xcolor}
\\usepackage[most]{tcolorbox}
\\usepackage{geometry}
\\usepackage{fancyhdr}
\\usepackage{titlesec}
\\usepackage[colorlinks=true,linkcolor=emeraldDark,urlcolor=indigoDark]{hyperref}

\\geometry{left=2.1cm,right=2.1cm,top=2.2cm,bottom=2.3cm,headheight=14pt}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{6pt}

% --- Палитра ---
\\definecolor{emeraldDark}{HTML}{047857}
\\definecolor{emeraldBg}{HTML}{ECFDF5}
\\definecolor{indigoDark}{HTML}{3730A3}
\\definecolor{indigoBg}{HTML}{EEF2FF}
\\definecolor{amberDark}{HTML}{B45309}
\\definecolor{amberBg}{HTML}{FFFBEB}
\\definecolor{slateText}{HTML}{334155}

% --- Заголовки ---
\\titleformat{\\section}
  {\\Large\\bfseries\\color{indigoDark}}
  {\\thesection.}
  {0.6em}
  {}
  [\\vspace{2pt}{\\color{indigoDark!25}\\titlerule[1pt]}]

\\titleformat{\\subsection}
  {\\large\\bfseries\\color{slateText}}
  {\\thesubsection.}
  {0.5em}
  {}

% --- Колонтитулы ---
\\pagestyle{fancy}
\\fancyhf{}
\\fancyhead[L]{\\small\\color{slateText} ${title}}
\\fancyhead[R]{\\small\\color{slateText} \\thepage}
\\renewcommand{\\headrulewidth}{0.4pt}

% --- Современные блоки tcolorbox ---
\\newtcbtheorem[number within=section]{definition}{Определение}{
  enhanced, breakable,
  colback=emeraldBg, colframe=emeraldDark,
  fonttitle=\\bfseries, coltitle=white,
  boxrule=0.6pt, leftrule=3pt, arc=3pt,
  top=6pt, bottom=6pt
}{def}

\\newtcbtheorem[number within=section]{theorem}{Теорема}{
  enhanced, breakable,
  colback=indigoBg, colframe=indigoDark,
  fonttitle=\\bfseries, coltitle=white,
  boxrule=0.6pt, leftrule=3pt, arc=3pt,
  top=6pt, bottom=6pt
}{thm}

\\newtcolorbox{notebox}[1][Замечание]{
  enhanced, breakable,
  colback=amberBg, colframe=amberDark,
  fonttitle=\\bfseries\\color{amberDark},
  attach title to upper={\\quad},
  title={#1.},
  boxrule=0.5pt, leftrule=3pt, arc=3pt
}

\\begin{document}

% --- Баннер-шапка ---
\\begin{tcolorbox}[
  enhanced, colback=indigoDark, colframe=indigoDark,
  coltext=white, arc=6pt, left=14pt, right=14pt, top=14pt, bottom=14pt
]
  {\\LARGE\\bfseries ${title}}\\\\[6pt]
  {\\small\\color{white!80} ${author} \\hfill \\today}
\\end{tcolorbox}

\\section{Векторные пространства и скалярное произведение}

\\begin{definition}{Евклидово пространство}{euclid}
  Вещественное векторное пространство $V$ называется \\emph{евклидовым}, если на нём задана симметричная билинейная положительно определённая форма $\\langle \\cdot, \\cdot \\rangle \\colon V \\times V \\to \\mathbb{R}$.
\\end{definition}

Норма вектора $x \\in V$ индуцируется скалярным произведением по правилу $\\|x\\| = \\sqrt{\\langle x, x \\rangle}$.

\\begin{theorem}{Неравенство Коши--Буняковского}{cauchy}
  Для любых векторов $x, y \\in V$ выполняется неравенство
  \\[
    |\\langle x, y \\rangle| \\le \\|x\\| \\cdot \\|y\\|,
  \\]
  причём равенство достигается тогда и только тогда, когда $x$ и $y$ линейно зависимы.
\\end{theorem}

\\begin{notebox}[Геометрический смысл]
  Неравенство из теоремы~\\ref{thm:cauchy} позволяет корректно определить угол $\\varphi \\in [0, \\pi]$ между ненулевыми векторами формулой $\\cos\\varphi = \\frac{\\langle x, y \\rangle}{\\|x\\|\\,\\|y\\|}$.
\\end{notebox}

\\section{Иллюстрации и заметки}
Перетащите любое изображение прямо на эту страницу справа — оно автоматически сохранится в папку \\texttt{images/} и аккуратно вставится в код.

\\end{document}
`;
    },
  },
  {
    id: 'scientific-article',
    name: 'Научная статья (2 колонки)',
    subtitle: 'Журнальный формат · Abstract, формулы, литература',
    category: 'article',
    categoryLabel: 'Статья',
    description:
      'Строгая двухколоночная академическая статья с аннотацией и ключевыми словами на всю ширину страницы, математическими окружениями, таблицами и списком литературы.',
    tags: ['twocolumn', 'abstract', 'IEEE / журнал', 'booktabs'],
    accent: '#8b5cf6',
    recommendedEngine: 'pdflatex',
    previewKind: 'article',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Название научной статьи');
      const author = escapeLatexText(rawAuthor || 'И. И. Иванов');
      return `\\documentclass[10pt,a4paper,twocolumn]{article}

${buildCyrillicPreamble('tempora')}
\\usepackage{xcolor}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{booktabs}
\\usepackage{geometry}
\\usepackage{abstract}
\\usepackage[colorlinks=true,linkcolor=black,citecolor=blue!55!black,urlcolor=blue!55!black]{hyperref}

\\geometry{left=1.8cm,right=1.8cm,top=2.0cm,bottom=2.2cm,columnsep=0.75cm}

\\newtheorem{theorem}{Теорема}
\\newtheorem{lemma}{Лемма}

\\title{\\Large\\bfseries ${title}}
\\author{${author}\\\\ \\small\\itshape Факультет / Институт \\\\ \\small\\texttt{author@example.edu}}
\\date{\\small\\today}

\\begin{document}

\\twocolumn[
  \\begin{@twocolumnfalse}
    \\maketitle
    \\begin{abstract}
      \\noindent В данной работе рассматривается постановка задачи и предлагается эффективный метод её решения. Приводятся теоретические оценки точности, а также результаты вычислительных экспериментов, подтверждающие преимущество предложенного подхода.

      \\medskip
      \\noindent\\textbf{Ключевые слова:} оптимизация, численные методы, моделирование, анализ сходимости.
    \\end{abstract}
    \\vspace{12pt}
  \\end{@twocolumnfalse}
]

\\section{Введение}
Задачи оптимизации высокой размерности возникают в машинном обучении, обработке сигналов и вычислительной физике~\\cite{nesterov}. Классические градиентные методы отличаются простотой итерации, однако их скорость сходимости зависит от числа обусловленности задачи.

\\section{Постановка задачи}
Рассмотрим задачу безусловной минимизации гладкой выпуклой функции $f \\colon \\mathbb{R}^d \\to \\mathbb{R}$:
\\begin{equation}
  \\min_{x \\in \\mathbb{R}^d} f(x),
\\end{equation}
где градиент $\\nabla f$ удовлетворяет условию Липшица с константой $L > 0$:
\\begin{equation}
  \\|\\nabla f(x) - \\nabla f(y)\\|_2 \\le L \\|x - y\\|_2.
\\end{equation}

\\begin{theorem}
  При шаге $\\eta = 1/L$ метод градиентного спуска обеспечивает оценку $f(x_k) - f(x^*) \\le \\frac{L\\|x_0 - x^*\\|_2^2}{2k}$.
\\end{theorem}

\\section{Результаты экспериментов}
Сравнение времени работы методов приведено в таблице~\\ref{tab:exp}.

\\begin{table}[H]
  \\centering
  \\caption{Сравнение скорости сходимости}
  \\label{tab:exp}
  \\small
  \\begin{tabular}{@{}lcc@{}}
    \\toprule
    Метод & Итерации & Ошибка \\\\
    \\midrule
    GD & 1200 & $10^{-4}$ \\\\
    NAG & 240 & $10^{-6}$ \\\\
    \\bottomrule
  \\end{tabular}
\\end{table}

\\section{Заключение}
Полученные результаты демонстрируют устойчивое ускорение сходимости и могут быть обобщены на стохастический случай.

\\begin{thebibliography}{9}
  \\bibitem{nesterov} Ю.\\,Е.~Нестеров. \\emph{Методы выпуклой оптимизации.} — М.: МЦНМО, 2010.
\\end{thebibliography}

\\end{document}
`;
    },
  },
  {
    id: 'gost-report',
    name: 'Курсовая / Диплом (ГОСТ 7.32)',
    subtitle: '14 pt Times · Полуторный интервал · Поля ГОСТ',
    category: 'report',
    categoryLabel: 'ВУЗ / Отчёт',
    description:
      'Готовая преамбула по ГОСТ 7.32 для курсовых, ВКР и отчётов по практике: шрифт 14pt, поля 30/15/20/20 мм, интервал 1.5, отступ 1.25 см, титульный лист и оглавление.',
    tags: ['ГОСТ 7.32', '14pt', 'интервал 1.5', 'титульный лист'],
    accent: '#e11d48',
    recommendedEngine: 'pdflatex',
    previewKind: 'gost',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Тема курсовой работы');
      const author = escapeLatexText(rawAuthor || 'Иванов И. И.');
      return `\\documentclass[14pt,a4paper]{extreport}

${buildCyrillicPreamble('tempora')}
\\usepackage{xcolor}
\\usepackage{indentfirst}
\\usepackage{setspace}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{booktabs}
\\usepackage{geometry}
\\usepackage{titlesec}
\\usepackage[colorlinks=true,linkcolor=black,citecolor=black,urlcolor=black]{hyperref}

% --- Параметры страницы по ГОСТ 7.32 ---
\\geometry{left=30mm,right=15mm,top=20mm,bottom=20mm}
\\onehalfspacing
\\setlength{\\parindent}{1.25cm}
\\sloppy

% --- Заголовки разделов ---
\\titleformat{\\chapter}
  {\\normalfont\\normalsize\\bfseries\\centering}
  {\\thechapter}
  {0.8em}
  {\\MakeUppercase}
\\titlespacing*{\\chapter}{0pt}{0pt}{14pt}

\\titleformat{\\section}
  {\\normalfont\\normalsize\\bfseries}
  {\\thesection}
  {0.6em}
  {}
\\titlespacing*{\\section}{\\parindent}{12pt}{6pt}

\\begin{document}

% --- Титульный лист ---
\\begin{titlepage}
  \\begin{center}
    \\footnotesize МИНИСТЕРСТВО НАУКИ И ВЫСШЕГО ОБРАЗОВАНИЯ РОССИЙСКОЙ ФЕДЕРАЦИИ\\\\[4pt]
    \\normalsize\\textbf{НАЗВАНИЕ УНИВЕРСИТЕТА}\\\\[4pt]
    Факультет / Кафедра
  \\end{center}

  \\vfill

  \\begin{center}
    {\\large\\bfseries КУРСОВАЯ РАБОТА}\\\\[12pt]
    на тему:\\\\[6pt]
    {\\large\\bfseries «${title}»}
  \\end{center}

  \\vfill

  \\begin{flushright}
    \\begin{minipage}{0.48\\textwidth}
      \\singlespacing
      Выполнил студент группы XXX:\\\\
      ${author}\\\\[10pt]
      Научный руководитель:\\\\
      д.ф.-м.н., проф. Петров П.\\,П.
    \\end{minipage}
  \\end{flushright}

  \\vfill

  \\begin{center}
    Москва, \\the\\year
  \\end{center}
\\end{titlepage}

\\tableofcontents

\\chapter*{Введение}
\\addcontentsline{toc}{chapter}{Введение}
Актуальность данной работы обусловлена необходимостью разработки надёжных и воспроизводимых методов анализа данных. Целью исследования является проектирование и программная реализация алгоритма, а также оценка его эффективности.

\\chapter{Теоретический обзор}

\\section{Анализ существующих решений}
В данном разделе рассматриваются основные подходы, описанные в научной литературе~\\cite{ref1}, и формулируются требования к разрабатываемой системе.

\\section{Математическая модель}
Целевая функция задачи оптимизации задаётся выражением
\\begin{equation}
  J(\\theta) = \\frac{1}{N} \\sum_{i=1}^{N} \\ell\\bigl(f(x_i; \\theta), y_i\\bigr) + \\lambda \\|\\theta\\|_2^2.
\\end{equation}

\\chapter{Практическая реализация}
Реализация выполнена в модульной архитектуре. В этот раздел можно вставить графики и скриншоты, просто перетащив их на страницу PDF справа.

\\chapter*{Заключение}
\\addcontentsline{toc}{chapter}{Заключение}
В ходе выполнения работы были достигнуты поставленные цели и подтверждена работоспособность предложенного метода.

\\begin{thebibliography}{9}
  \\bibitem{ref1} ГОСТ 7.32–2017. Отчёт о научно-исследовательской работе. Структура и правила оформления.
\\end{thebibliography}

\\end{document}
`;
    },
  },
  {
    id: 'beamer-metropolis',
    name: 'Презентация (Beamer Metropolis)',
    subtitle: 'Слайды 16:9 · Минимализм и формулы',
    category: 'presentation',
    categoryLabel: 'Презентация',
    description:
      'Стильная академическая презентация 16:9 на основе темы Metropolis: чистая типографика, полоса прогресса, блоки теорем/примеров и идеальный рендер формул.',
    tags: ['beamer', 'metropolis', '16:9', 'слайды'],
    accent: '#0d9488',
    recommendedEngine: 'pdflatex',
    previewKind: 'beamer',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Научный доклад');
      const author = escapeLatexText(rawAuthor || 'Автор');
      return `\\documentclass[aspectratio=169,11pt]{beamer}

${buildCyrillicPreamble('paratype')}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{booktabs}

\\usetheme[progressbar=frametitle]{metropolis}

\\title{${title}}
\\subtitle{Презентация доклада}
\\author{${author}}
\\institute{Университет / Лаборатория}
\\date{\\today}

\\begin{document}

\\maketitle

\\begin{frame}{План доклада}
  \\tableofcontents
\\end{frame}

\\section{Постановка задачи}

\\begin{frame}{Основная идея}
  \\begin{itemize}
    \\item Быстрая локальная компиляция LaTeX без ограничений.
    \\item Двусторонняя навигация \\texttt{SyncTeX} по двойному клику.
    \\item Перетаскивание изображений прямо в нужное место слайда.
  \\end{itemize}

  \\begin{block}{Ключевая формула}
    \\[
      \\mathcal{F}\\{f\\}(\\omega) = \\int_{-\\infty}^{+\\infty} f(t)\\, e^{-i\\omega t}\\,dt
    \\]
  \\end{block}
\\end{frame}

\\section{Результаты}

\\begin{frame}{Сравнение подходов}
  \\begin{table}
    \\centering
    \\begin{tabular}{@{}lcc@{}}
      \\toprule
      Метод & Скорость & Точность \\\\
      \\midrule
      Базовый & 1.0x & 91.2\\% \\\\
      Предложенный & \\textbf{3.4x} & \\textbf{96.8\\%} \\\\
      \\bottomrule
    \\end{tabular}
  \\end{table}

  \\begin{alertblock}{Вывод}
    Предложенный метод ускоряет расчёт более чем в 3 раза при росте точности.
  \\end{alertblock}
\\end{frame}

\\begin{frame}[standout]
  Спасибо за внимание!\\\\[6pt]
  {\\small Вопросы?}
\\end{frame}

\\end{document}
`;
    },
  },
  {
    id: 'handwritten-notebook',
    name: 'Рукописная тетрадь',
    subtitle: 'Клетка 5 мм · Синяя ручка · Алгоритм живого почерка (LuaLaTeX)',
    category: 'notes',
    categoryLabel: 'Конспект',
    description:
      'Имитация живого рукописного конспекта без ИИ: тетрадь в клетку 5 мм с красными полями, синяя шариковая ручка, Lua-фильтр естественного дрожания букв и интервалов, рукописные формулы и «живые» TikZ-графики. Поддерживает подгрузку любого .ttf/.otf шрифта.',
    tags: ['LuaLaTeX', 'клетка 5мм', 'живой почерк', 'свой .ttf/.otf'],
    accent: '#2563eb',
    recommendedEngine: 'lualatex',
    previewKind: 'handwritten',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Конспект лекций');
      const author = escapeLatexText(rawAuthor || 'Студент');
      return `% !TEX program = lualatex
\\documentclass[14pt,a4paper]{extarticle}

\\usepackage{fontspec}
\\usepackage[english,russian]{babel}
\\usepackage{amsmath,amssymb}
\\usepackage{unicode-math}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{xcolor}
\\usepackage{geometry}
\\usepackage{eso-pic}
\\usepackage{tikz}
\\usetikzlibrary{decorations.pathmorphing}
\\usepackage{luacode}

% ====================================================================
% 1. НАСТРОЙКИ ТЕТРАДИ И ПОЧЕРКА
% ====================================================================

% Положите свой файл шрифта (.ttf или .otf) в папку fonts/ проекта
% и укажите его имя файла ниже — стиль автоматически переключится на него!
% Если файл не найден, используется встроенный кириллический рукописный miama.otf.
\\newcommand{\\CustomHandFont}{my_handwriting.otf}

% Цвет чернил (синяя шариковая ручка; также: #1e293b чёрная, #3b1d7a фиолетовая)
\\definecolor{inkColor}{HTML}{1B3B8C}
\\definecolor{paperBg}{HTML}{FDFCF7}
\\definecolor{gridColor}{HTML}{C6D8EC}
\\definecolor{marginLineColor}{HTML}{E07A8C}

% Поля и привязка межстрочного интервала к клетке 5 мм (2 клетки = 10 мм)
\\geometry{left=15mm,right=30mm,top=15mm,bottom=15mm}
\\pagestyle{empty}
\\pagecolor{paperBg}
\\color{inkColor}

% Подключение шрифта (свой из fonts/ с автоматическим fallback на miama.otf для недорисованных символов)
\\directlua{
  luaotfload.add_fallback("owlHandFallback", {
    "miama.otf:mode=node;",
  })
}
\\IfFileExists{fonts/\\CustomHandFont}{%
  \\setmainfont{\\CustomHandFont}[Path=fonts/, Scale=1.12, RawFeature={fallback=owlHandFallback}]
}{%
  \\setmainfont{miama.otf}[Scale=1.18, FakeBold=1.4]
}

% Рукописные буквы и цифры внутри математических формул
\\setmathfont{latinmodern-math.otf}
\\setmathfont{miama.otf}[range=it, Scale=1.12]
\\setmathfont{miama.otf}[range=up, Scale=1.12]
\\setmathrm{miama.otf}[Scale=1.12]

% Выравнивание строк по 2 клеткам (10 мм)
\\setlength{\\baselineskip}{10mm}
\\linespread{1.35}\\selectfont
\\setlength{\\parindent}{10mm}
\\setlength{\\parskip}{2mm}

% ====================================================================
% 2. ТЕТРАДНЫЙ ЛИСТ В КЛЕТКУ 5 ММ + КРАСНОЕ ПОЛЕ СПРАВА
% ====================================================================
\\AddToShipoutPictureBG{%
  \\begin{tikzpicture}[remember picture, overlay]
    \\draw[step=5mm, color=gridColor, line width=0.35pt]
      (current page.south west) grid (current page.north east);
    \\draw[color=marginLineColor, line width=0.65pt]
      ([xshift=-25mm]current page.south east) -- ([xshift=-25mm]current page.north east);
  \\end{tikzpicture}%
}

% ====================================================================
% 3. LUA-АЛГОРИТМ «ЖИВОГО ПОЧЕРКА» (БЕЗ ИИ)
%    Добавляет естественное микро-дрожание базовой линии, плавный
%    волнообразный дрейф руки по строке и лёгкую вариацию интервалов.
% ====================================================================
\\begin{luacode*}
local glyph_id = node.id("glyph")
local glue_id  = node.id("glue")
local kern_id  = node.id("kern")
local hlist_id = node.id("hlist")
local vlist_id = node.id("vlist")

local sp_per_pt = 65536
math.randomseed(202612)

-- Автоматическое переключение между 1–3 вариантами каждой буквы (если они нарисованы в вашем .otf)
local font_chars_cache = {}
local function get_font_chars(fid)
  if font_chars_cache[fid] == nil then
    local f = font.getfont(fid)
    font_chars_cache[fid] = (f and f.characters) or false
  end
  return font_chars_cache[fid]
end

local function pick_glyph_variant(fid, cp)
  local chars = get_font_chars(fid)
  if not chars then return cp end
  local cands = { cp }
  if cp >= 0x0021 and cp <= 0x007E then
    local a1 = 0xE000 + (cp - 0x0020)
    local a2 = 0xE200 + (cp - 0x0020)
    if chars[a1] then cands[#cands + 1] = a1 end
    if chars[a2] then cands[#cands + 1] = a2 end
  elseif cp >= 0x0400 and cp <= 0x045F then
    local a1 = 0xE100 + (cp - 0x0400)
    local a2 = 0xE300 + (cp - 0x0400)
    if chars[a1] then cands[#cands + 1] = a1 end
    if chars[a2] then cands[#cands + 1] = a2 end
  end
  if #cands == 1 then return cp end
  return cands[math.random(#cands)]
end

local function jitter_list(head, depth)
  if depth > 4 then return head end
  local n = head
  local phase = math.random() * 6.283
  local idx = 0

  while n do
    local next_n = n.next
    if n.id == glyph_id then
      idx = idx + 1
      -- Вариативность начертаний (если в шрифте несколько вариантов буквы)
      n.char = pick_glyph_variant(n.font, n.char)

      -- Плавный дрейф руки вдоль строки + случайное микро-дрожание по вертикали
      local wave = math.sin(phase + idx * 0.28) * 0.42
      local micro = (math.random() - 0.5) * 0.85
      n.yoffset = (n.yoffset or 0) + math.floor((wave + micro) * sp_per_pt)

      -- Небольшая вариация межбуквенного расстояния
      local dk = (math.random() - 0.45) * 0.35
      local k = node.new(kern_id)
      k.kern = math.floor(dk * sp_per_pt)
      head = node.insert_after(head, n, k)
    elseif n.id == glue_id and n.width and n.width > 0 then
      -- Лёгкая неравномерность пробелов между словами
      local factor = 1.0 + (math.random() - 0.5) * 0.18
      n.width = math.floor(n.width * factor)
    elseif (n.id == hlist_id or n.id == vlist_id) and n.head then
      n.head = jitter_list(n.head, depth + 1)
    end
    n = next_n
  end
  return head
end

luatexbase.add_to_callback("pre_linebreak_filter", function(head)
  return jitter_list(head, 0)
end, "owl_handwriting_jitter")
\\end{luacode*}

% ====================================================================
% 4. РУКОПИСНЫЙ СТИЛЬ ЗАГОЛОВКОВ И ГРАФИКОВ TIKZ
% ====================================================================
\\newcommand{\\topic}[1]{%
  \\par\\vspace{4mm}%
  \\noindent{\\Large\\underline{#1}}%
  \\par\\vspace{2mm}%
}

\\tikzset{
  handdrawn/.style={
    inkColor,
    line width=0.95pt,
    decorate,
    decoration={random steps, segment length=3.2mm, amplitude=0.28mm}
  }
}

\\begin{document}

\\noindent{\\LARGE\\underline{${title}}} \\hfill {\\normalsize ${author} · \\today}

\\vspace{4mm}

\\topic{1. Основные определения и формулы}
Этот конспект свёрстан в стиле \\textbf{рукописной тетради} без использования ИИ: фон в клетку 5~мм, красные поля, цвет шариковой ручки и встроенный Lua-алгоритм живого микро-дрожания букв и интервалов.

Рассмотрим интеграл Гаусса и формулу Эйлера:
\\[
  \\int_{-\\infty}^{+\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}, \\qquad e^{i\\pi} + 1 = 0.
\\]

Если перетащить свой файл шрифта (\\texttt{.ttf} или \\texttt{.otf}) в панель файлов слева, он сохранится в папку \\texttt{fonts/}, и достаточно указать его имя в строке \\texttt{\\textbackslash CustomHandFont} в начале преамбулы.

\\topic{2. Эскиз графика ручкой на клетке}
Даже векторные графики TikZ можно стилизовать под рисунок ручкой с помощью стиля \\texttt{handdrawn}:

\\begin{figure}[H]
  \\centering
  \\begin{tikzpicture}[scale=0.85, >=stealth]
    \\draw[->, handdrawn] (-3.5, 0) -- (3.8, 0) node[right] {$x$};
    \\draw[->, handdrawn] (0, -2.2) -- (0, 2.5) node[above] {$y$};
    \\draw[handdrawn, line width=1.2pt, domain=-3.2:3.2, samples=60, smooth]
      plot (\\x, {1.5*sin(\\x r)});
    \\node[inkColor] at (2.3, 1.85) {$y = 1.5\\sin x$};
  \\end{tikzpicture}
\\end{figure}

\\topic{3. Задачи на дом}
1. Проверить сходимость ряда $\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}$.

2. Решить задачу Коши $y' = 2\\sqrt{|y|}$ и отметить особое решение $y \\equiv 0$.

\\end{document}
`;
    },
  },
  {
    id: 'minimal-clean',
    name: 'Чистый документ',
    subtitle: 'Минимальная преамбула · Быстрый старт',
    category: 'basic',
    categoryLabel: 'Базовый',
    description:
      'Лаконичный шаблон с поддержкой кириллицы, формул и вставки изображений — без лишнего оформления, чтобы быстро написать заметку или собрать свой собственный стиль.',
    tags: ['article', 'минимализм', 'кириллица'],
    accent: '#64748b',
    recommendedEngine: 'pdflatex',
    previewKind: 'minimal',
    generateTex: (rawTitle, rawAuthor) => {
      const title = escapeLatexText(rawTitle || 'Новый документ');
      const author = escapeLatexText(rawAuthor || 'Автор');
      return `\\documentclass[12pt,a4paper]{article}

${buildCyrillicPreamble('paratype')}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{geometry}
\\usepackage{hyperref}

\\geometry{margin=2.2cm}

\\title{${title}}
\\author{${author}}
\\date{\\today}

\\begin{document}

\\maketitle

\\section{Раздел 1}
Начните писать текст здесь. Дважды кликните на любое слово в PDF справа для перехода к коду, или перетащите картинку прямо на страницу PDF.

\\end{document}
`;
    },
  },
];

export function getTemplateDescriptors(): TemplateDescriptor[] {
  return LATEX_TEMPLATES.map(({ generateTex: _gen, ...meta }) => meta);
}

export function getTemplateById(id: string): LatexTemplate {
  return LATEX_TEMPLATES.find((t) => t.id === id) ?? LATEX_TEMPLATES[LATEX_TEMPLATES.length - 1];
}
