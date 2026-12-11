import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfjsWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  ImagePlus,
  Loader2,
  MousePointerClick,
} from 'lucide-react';
import type { ImagePlacement, SyncTexForwardBox } from '../types/api';
import { OWL_PROJECT_FILE_MIME } from './FileTree';
import { shortcutLabel } from '../utils/platform';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface ForwardSyncHighlight {
  boxes: SyncTexForwardBox[];
  nonce: number;
}

export interface DroppedImagePayload {
  page: number;
  x: number;
  y: number;
  fileName: string;
  existingRelPath?: string;
  sourcePath?: string;
  fileBytes?: Uint8Array;
  widthFraction: number;
  placement: ImagePlacement;
}

interface PdfViewerProps {
  pdfData: Uint8Array | null;
  isCompiling: boolean;
  isInsertingImage: boolean;
  forwardSync: ForwardSyncHighlight | null;
  onInverseSync: (page: number, x: number, y: number) => void;
  onDropImage: (payload: DroppedImagePayload) => void;
}

interface PdfPageViewProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  highlightBoxes: SyncTexForwardBox[];
  highlightNonce: number;
  onInverseSync: (page: number, x: number, y: number) => void;
  onDropImageOnPage: (
    page: number,
    x: number,
    y: number,
    source: { file?: File; existingRelPath?: string }
  ) => void;
  registerPageRef: (page: number, el: HTMLDivElement | null) => void;
}

const ACCEPTED_IMAGE_EXT = /\.(png|jpe?g|gif|webp|pdf|eps)$/i;

const PdfPageView: React.FC<PdfPageViewProps> = React.memo(({
  pdfDoc,
  pageNumber,
  scale,
  highlightBoxes,
  highlightNonce,
  onInverseSync,
  onDropImageOnPage,
  registerPageRef,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: 595 * scale,
    height: 842 * scale,
  });
  const [isVisible, setIsVisible] = useState<boolean>(pageNumber <= 3);
  const [dropGuideY, setDropGuideY] = useState<number | null>(null);
  const [clickRipple, setClickRipple] = useState<{ x: number; y: number; key: number } | null>(
    null
  );

  useEffect(() => {
    const el = containerRef.current;
    registerPageRef(pageNumber, el);
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return () => registerPageRef(pageNumber, null);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
        }
      },
      { rootMargin: '500px 0px' }
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
      registerPageRef(pageNumber, null);
    };
  }, [pageNumber, registerPageRef]);

  // Force-render immediately if forward SyncTeX targets this page
  useEffect(() => {
    if (highlightBoxes.length > 0) setIsVisible(true);
  }, [highlightBoxes]);

  useEffect(() => {
    if (!isVisible) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    async function renderPage() {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        setDimensions({ width: viewport.width, height: viewport.height });

        const canvas = canvasRef.current;
        if (!canvas) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        });
        await renderTask.promise;
        if (cancelled) return;

        // Render lightweight selectable text layer so double-clicking words works naturally
        const textLayerDiv = textLayerRef.current;
        if (textLayerDiv) {
          textLayerDiv.innerHTML = '';
          const textContent = await page.getTextContent();
          if (cancelled) return;

          const frag = document.createDocumentFragment();
          for (const item of textContent.items) {
            if (!('str' in item) || !item.str) continue;
            const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
            const fontHeight = Math.hypot(tx[2], tx[3]);
            const angle = Math.atan2(tx[1], tx[0]);
            const span = document.createElement('span');
            span.textContent = item.str;
            span.style.left = `${tx[4]}px`;
            span.style.top = `${tx[5] - fontHeight}px`;
            span.style.fontSize = `${fontHeight}px`;
            if (Math.abs(angle) > 0.001) {
              span.style.transform = `rotate(${angle}rad)`;
            }
            if (item.width > 0) {
              span.style.width = `${item.width * scale}px`;
            }
            frag.appendChild(span);
          }
          textLayerDiv.appendChild(frag);
        }
      } catch (err: unknown) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name === 'RenderingCancelledException'
        ) {
          return;
        }
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, scale, isVisible]);

  const toPdfPoints = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { ptX: 0, ptY: 0, relX: 0, relY: 0 };
    const rect = el.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const relY = Math.max(0, Math.min(rect.height, clientY - rect.top));
    return {
      ptX: relX / scale,
      ptY: relY / scale,
      relX,
      relY,
    };
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const { ptX, ptY, relX, relY } = toPdfPoints(e.clientX, e.clientY);
    setClickRipple({ x: relX, y: relY, key: Date.now() });
    onInverseSync(pageNumber, ptX, ptY);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    const isExternalFile = e.dataTransfer.types.includes('Files');
    const isProjectFile = e.dataTransfer.types.includes(OWL_PROJECT_FILE_MIME);
    if (!isExternalFile && !isProjectFile) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    const { relY } = toPdfPoints(e.clientX, e.clientY);
    setDropGuideY(relY);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropGuideY(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDropGuideY(null);

    const { ptX, ptY } = toPdfPoints(e.clientX, e.clientY);

    // 1. Check if an existing project image was dragged from FileTree
    const projectRelPath = e.dataTransfer.getData(OWL_PROJECT_FILE_MIME);
    if (projectRelPath) {
      onDropImageOnPage(pageNumber, ptX, ptY, { existingRelPath: projectRelPath });
      return;
    }

    // 2. Otherwise handle external file dragged from Finder / OS
    const files = Array.from(e.dataTransfer.files);
    const imageFile = files.find(
      (f) => f.type.startsWith('image/') || ACCEPTED_IMAGE_EXT.test(f.name)
    );
    if (!imageFile) return;

    onDropImageOnPage(pageNumber, ptX, ptY, { file: imageFile });
  };

  return (
    <div
      ref={containerRef}
      onDoubleClick={handleDoubleClick}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{ width: dimensions.width, height: dimensions.height }}
      className={`relative bg-white shadow-xl shadow-black/40 rounded-[2px] overflow-hidden shrink-0 transition-shadow ${
        dropGuideY !== null ? 'ring-2 ring-emerald-400 shadow-emerald-500/20' : ''
      }`}
    >
      <canvas ref={canvasRef} className="block" />
      <div ref={textLayerRef} className="pdf-text-layer" />

      {/* SyncTeX Forward highlight boxes */}
      {highlightBoxes.map((box, idx) => {
        const left = Math.max(0, box.h * scale - 2);
        const top = Math.max(0, (box.v - box.height) * scale - 2);
        const width = Math.max(24, box.width * scale + 4);
        const height = Math.max(14, box.height * scale + 4);
        return (
          <div
            key={`${highlightNonce}-${idx}`}
            style={{ left, top, width, height }}
            className="pdf-synctex-box pointer-events-none absolute rounded-sm bg-emerald-400/35 border border-emerald-500/80"
          />
        );
      })}

      {/* Double-click visual feedback dot */}
      {clickRipple && (
        <div
          key={clickRipple.key}
          style={{ left: clickRipple.x - 10, top: clickRipple.y - 10 }}
          className="pdf-synctex-box pointer-events-none absolute w-5 h-5 rounded-full bg-emerald-500/35 border-2 border-emerald-500"
        />
      )}

      {/* Drag-and-drop image insertion guide line */}
      {dropGuideY !== null && (
        <div
          style={{ top: Math.max(8, Math.min(dimensions.height - 8, dropGuideY)) }}
          className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
        >
          <div className="h-[3px] w-full bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.9)]" />
          <div className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-medium shadow-lg flex items-center gap-1.5 whitespace-nowrap">
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Вставить изображение сюда (стр. {pageNumber})</span>
          </div>
        </div>
      )}

      {/* Page badge */}
      <div className="pointer-events-none absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-black/45 text-[10px] font-mono text-white/90">
        {pageNumber}
      </div>
    </div>
  );
});

export const PdfViewer: React.FC<PdfViewerProps> = ({
  pdfData,
  isCompiling,
  isInsertingImage,
  forwardSync,
  onInverseSync,
  onDropImage,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.15);
  const [dropPlacement, setDropPlacement] = useState<ImagePlacement>('here');
  const [dropWidth, setDropWidth] = useState<number>(0.8);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const registerPageRef = useCallback((page: number, el: HTMLDivElement | null) => {
    if (el) pageRefs.current.set(page, el);
    else pageRefs.current.delete(page);
  }, []);

  // Load PDF document from Uint8Array whenever a new compile completes
  useEffect(() => {
    if (!pdfData || pdfData.byteLength === 0) return;

    let cancelled = false;
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    async function load() {
      try {
        setPdfError(null);
        // Copy bytes so PDF.js worker transfer doesn't detach React state's buffer
        const copy = new Uint8Array(pdfData!);
        activeTask = pdfjsLib.getDocument({ data: copy });
        const doc = await activeTask.promise;
        if (cancelled) {
          doc.destroy();
          return;
        }
        setPdfDoc((prev) => {
          if (prev && prev !== doc) {
            prev.destroy().catch(() => {});
          }
          return doc;
        });
        setNumPages(doc.numPages);
      } catch (err: unknown) {
        if (!cancelled) {
          setPdfError(err instanceof Error ? err.message : 'Ошибка загрузки PDF');
        }
      }
    }

    load();

    return () => {
      cancelled = true;
      if (activeTask) {
        activeTask.destroy().catch(() => {});
      }
    };
  }, [pdfData]);

  // Destroy active PDF.js document on unmount to free worker memory
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  pdfDocRef.current = pdfDoc;
  useEffect(() => {
    return () => {
      pdfDocRef.current?.destroy().catch(() => {});
    };
  }, []);

  // Scroll to forward SyncTeX box when triggered
  useEffect(() => {
    if (!forwardSync || forwardSync.boxes.length === 0) return;
    const first = forwardSync.boxes[0];
    const pageEl = pageRefs.current.get(first.page);
    const scroller = scrollContainerRef.current;
    if (!pageEl || !scroller) return;

    const targetTop =
      pageEl.offsetTop + Math.max(0, (first.v - first.height) * scale) - scroller.clientHeight * 0.35;
    scroller.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [forwardSync, scale]);

  const handleFitWidth = async () => {
    if (!pdfDoc || !scrollContainerRef.current) return;
    const firstPage = await pdfDoc.getPage(1);
    const baseViewport = firstPage.getViewport({ scale: 1 });
    const available = scrollContainerRef.current.clientWidth - 48;
    if (available > 120) {
      const nextScale = Math.max(0.5, Math.min(2.5, available / baseViewport.width));
      setScale(Number(nextScale.toFixed(2)));
    }
  };

  const handleDropImageOnPage = useCallback(
    async (
      page: number,
      x: number,
      y: number,
      source: { file?: File; existingRelPath?: string }
    ) => {
      if (source.existingRelPath) {
        const fileName = source.existingRelPath.split('/').pop() || 'image.png';
        onDropImage({
          page,
          x,
          y,
          fileName,
          existingRelPath: source.existingRelPath,
          widthFraction: dropWidth,
          placement: dropPlacement,
        });
        return;
      }

      const file = source.file;
      if (!file) return;

      const sourcePath = window.api.getPathForFile(file);
      let fileBytes: Uint8Array | undefined;
      if (!sourcePath) {
        const buf = await file.arrayBuffer();
        fileBytes = new Uint8Array(buf);
      }
      onDropImage({
        page,
        x,
        y,
        fileName: file.name || 'image.png',
        sourcePath: sourcePath || undefined,
        fileBytes,
        widthFraction: dropWidth,
        placement: dropPlacement,
      });
    },
    [dropWidth, dropPlacement, onDropImage]
  );

  return (
    <div className="h-full w-full flex flex-col bg-[#1b1f2a] overflow-hidden select-none">
      {/* PDF Toolbar */}
      <div className="h-8 px-3 border-b border-white/8 bg-[#151821] flex items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))))}
            title="Уменьшить"
            className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/8"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] text-slate-300 w-10 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            onClick={() => setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))))}
            title="Увеличить"
            className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/8"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleFitWidth}
            title="По ширине окна"
            className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/8"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          {numPages > 0 && (
            <span className="ml-1 text-[11px] text-slate-500">
              Стр.: {numPages}
            </span>
          )}
        </div>

        {/* Image drag-and-drop placement defaults */}
        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-slate-400 hidden xl:inline flex items-center gap-1">
            Вставка фото:
          </span>
          <select
            value={dropPlacement}
            onChange={(e) => setDropPlacement(e.target.value as ImagePlacement)}
            title="Режим размещения при перетаскивании фото в PDF"
            className="bg-[#0f1117] text-slate-200 px-1.5 py-0.5 rounded border border-white/10 focus:outline-none"
          >
            <option value="here">Строго здесь [H]</option>
            <option value="float">Плавающее [htbp]</option>
          </select>
          <select
            value={dropWidth}
            onChange={(e) => setDropWidth(parseFloat(e.target.value))}
            title="Ширина вставляемого изображения"
            className="bg-[#0f1117] text-slate-200 px-1.5 py-0.5 rounded border border-white/10 focus:outline-none"
          >
            <option value={0.5}>50%</option>
            <option value={0.7}>70%</option>
            <option value={0.8}>80%</option>
            <option value={1.0}>100%</option>
          </select>
        </div>
      </div>

      {/* Scrollable PDF canvas stack */}
      <div
        ref={scrollContainerRef}
        className="relative flex-1 overflow-auto p-5 flex flex-col items-center gap-5"
      >
        {(isCompiling || isInsertingImage) && (
          <div className="sticky top-2 z-30 self-end -mb-9 mr-1 px-2.5 py-1 rounded-full bg-[#111318]/90 border border-emerald-500/30 text-emerald-300 text-[11px] flex items-center gap-1.5 shadow-lg backdrop-blur">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{isInsertingImage ? 'Вставка фото и сборка...' : 'Компиляция...'}</span>
          </div>
        )}

        {pdfError && (
          <div className="px-4 py-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {pdfError}
          </div>
        )}

        {!pdfDoc ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center text-slate-400 max-w-xs gap-2">
            {isCompiling ? (
              <>
                <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
                <p className="text-sm text-slate-200 font-medium">Компилируем LaTeX...</p>
                <p className="text-xs text-slate-500">
                  Первая сборка может занять несколько секунд.
                </p>
              </>
            ) : (
              <>
                <MousePointerClick className="w-8 h-8 text-slate-500" />
                <p className="text-sm text-slate-200 font-medium">PDF ещё не собран</p>
                <p className="text-xs text-slate-500">
                  Нажмите «Собрать» ({shortcutLabel('S')}), чтобы увидеть документ.
                </p>
              </>
            )}
          </div>
        ) : (
          Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => {
            const boxesForPage =
              forwardSync?.boxes.filter((b) => b.page === pageNum) ?? [];
            return (
              <PdfPageView
                key={pageNum}
                pdfDoc={pdfDoc}
                pageNumber={pageNum}
                scale={scale}
                highlightBoxes={boxesForPage}
                highlightNonce={forwardSync?.nonce ?? 0}
                onInverseSync={onInverseSync}
                onDropImageOnPage={handleDropImageOnPage}
                registerPageRef={registerPageRef}
              />
            );
          })
        )}
      </div>

      {/* Subtle footer hint */}
      <div className="h-6 px-3 border-t border-white/8 bg-[#151821] flex items-center justify-between text-[10.5px] text-slate-500 shrink-0">
        <span>Двойной клик по слову → переход в код (SyncTeX)</span>
        <span>Перетащите фото на страницу → вставка в код</span>
      </div>
    </div>
  );
};
