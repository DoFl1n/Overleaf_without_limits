import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
// Keep legacy PDF.js build for Electron 35 (Chromium 134 lacks native Uint8Array.prototype.toHex)
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfjsWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  ImagePlus,
  Loader2,
  MousePointerClick,
  ArrowLeft,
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

interface PdfLinkItem {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  dest?: string | unknown[];
  url?: string;
  action?: string;
}

interface LinkArrivalHighlight {
  page: number;
  yPx: number;
  nonce: number;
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
  defaultPageSize: { width: number; height: number };
  highlightBoxes: SyncTexForwardBox[];
  highlightNonce: number;
  arrivalHighlight: LinkArrivalHighlight | null;
  forceRender: boolean;
  onInverseSync: (page: number, x: number, y: number) => void;
  onNavigateLink: (link: PdfLinkItem, sourcePage: number) => void;
  onDropImageOnPage: (
    page: number,
    x: number,
    y: number,
    source: { file?: File; existingRelPath?: string }
  ) => void;
  registerPageRef: (page: number, el: HTMLDivElement | null) => void;
}

const ACCEPTED_IMAGE_EXT = /\.(png|jpe?g|gif|webp|pdf|eps)$/i;
const SINGLE_CLICK_DELAY_MS = 230;
const EMPTY_BOXES: SyncTexForwardBox[] = [];

const PdfPageView: React.FC<PdfPageViewProps> = React.memo(({
  pdfDoc,
  pageNumber,
  scale,
  defaultPageSize,
  highlightBoxes,
  highlightNonce,
  arrivalHighlight,
  forceRender,
  onInverseSync,
  onNavigateLink,
  onDropImageOnPage,
  registerPageRef,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const pendingLinkTimerRef = useRef<number | null>(null);
  const linkPointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: defaultPageSize.width * scale,
    height: defaultPageSize.height * scale,
  });

  useEffect(() => {
    setDimensions({
      width: defaultPageSize.width * scale,
      height: defaultPageSize.height * scale,
    });
  }, [defaultPageSize.width, defaultPageSize.height, scale]);
  const [isVisible, setIsVisible] = useState<boolean>(pageNumber <= 3);
  const [links, setLinks] = useState<PdfLinkItem[]>([]);
  const [dropGuideY, setDropGuideY] = useState<number | null>(null);
  const [clickRipple, setClickRipple] = useState<{ x: number; y: number; key: number } | null>(
    null
  );

  const cancelPendingLinkClick = useCallback(() => {
    if (pendingLinkTimerRef.current !== null) {
      window.clearTimeout(pendingLinkTimerRef.current);
      pendingLinkTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cancelPendingLinkClick();
  }, [cancelPendingLinkClick]);

  // Cancel any pending link navigation if the underlying PDF changes
  useEffect(() => {
    cancelPendingLinkClick();
  }, [pdfDoc, cancelPendingLinkClick]);

  useEffect(() => {
    const el = containerRef.current;
    registerPageRef(pageNumber, el);
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return () => registerPageRef(pageNumber, null);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsVisible(entry.isIntersecting);
        }
      },
      { rootMargin: '900px 0px' }
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
      registerPageRef(pageNumber, null);
    };
  }, [pageNumber, registerPageRef]);

  const shouldRender = isVisible || forceRender || highlightBoxes.length > 0;

  useEffect(() => {
    if (!shouldRender) {
      cancelPendingLinkClick();
      const canvas = canvasRef.current;
      if (canvas && (canvas.width > 0 || canvas.height > 0)) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (textLayerRef.current) {
        textLayerRef.current.innerHTML = '';
      }
      setLinks((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    async function renderPage() {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        setDimensions({ width: viewport.width, height: viewport.height });

        const dpr = window.devicePixelRatio || 1;
        const targetWidth = Math.max(1, Math.floor(viewport.width * dpr));
        const targetHeight = Math.max(1, Math.floor(viewport.height * dpr));

        // Render onto an offscreen canvas first so recompiles/zoom never flash a blank white page
        const offscreen = document.createElement('canvas');
        offscreen.width = targetWidth;
        offscreen.height = targetHeight;
        const offCtx = offscreen.getContext('2d');
        if (!offCtx) return;

        offCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({
          canvasContext: offCtx,
          viewport,
          canvas: offscreen,
        });
        await renderTask.promise;
        if (cancelled) {
          offscreen.width = 0;
          offscreen.height = 0;
          return;
        }

        const visibleCanvas = canvasRef.current;
        if (visibleCanvas) {
          visibleCanvas.width = targetWidth;
          visibleCanvas.height = targetHeight;
          visibleCanvas.style.width = `${viewport.width}px`;
          visibleCanvas.style.height = `${viewport.height}px`;
          const vCtx = visibleCanvas.getContext('2d');
          if (vCtx) {
            vCtx.setTransform(1, 0, 0, 1, 0, 0);
            vCtx.clearRect(0, 0, targetWidth, targetHeight);
            vCtx.drawImage(offscreen, 0, 0);
          }
        }
        offscreen.width = 0;
        offscreen.height = 0;

        // Render lightweight selectable text layer & extract interactive PDF link annotations in parallel
        const [textContent, annotations] = await Promise.all([
          page.getTextContent(),
          page.getAnnotations({ intent: 'display' }).catch(() => []),
        ]);
        if (cancelled) return;

        const textLayerDiv = textLayerRef.current;
        if (textLayerDiv) {
          textLayerDiv.innerHTML = '';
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

        // Parse Link annotations (TOC, \ref, \eqref, \cite, footnotes, external \href/\url)
        const parsedLinks: PdfLinkItem[] = [];
        for (let idx = 0; idx < annotations.length; idx++) {
          const annot = annotations[idx] as {
            id?: string;
            subtype?: string;
            rect?: [number, number, number, number];
            dest?: string | unknown[] | null;
            url?: string | null;
            unsafeUrl?: string | null;
            action?: string | null;
          };
          if (annot?.subtype !== 'Link' || !Array.isArray(annot.rect) || annot.rect.length < 4) {
            continue;
          }
          const rawUrl =
            typeof annot.url === 'string' && annot.url
              ? annot.url
              : typeof annot.unsafeUrl === 'string' && annot.unsafeUrl
                ? annot.unsafeUrl
                : undefined;
          const safeUrl = rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : undefined;
          const dest =
            typeof annot.dest === 'string' || Array.isArray(annot.dest) ? annot.dest : undefined;
          const action = typeof annot.action === 'string' ? annot.action : undefined;

          if (!dest && !safeUrl && !action) continue;

          const [vx1, vy1, vx2, vy2] = viewport.convertToViewportRectangle(annot.rect);
          const left = Math.min(vx1, vx2);
          const top = Math.min(vy1, vy2);
          const width = Math.abs(vx2 - vx1);
          const height = Math.abs(vy2 - vy1);
          if (width < 2 || height < 2) continue;

          parsedLinks.push({
            id: annot.id || `p${pageNumber}-l${idx}`,
            left,
            top,
            width,
            height,
            dest,
            url: safeUrl,
            action,
          });
        }
        setLinks(parsedLinks);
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
  }, [pdfDoc, pageNumber, scale, shouldRender, cancelPendingLinkClick]);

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

  // Double-click ANYWHERE on the page (including on a TOC/ref link!) cancels pending link click
  // and immediately performs SyncTeX inverse search to the exact .tex line.
  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    cancelPendingLinkClick();
    const { ptX, ptY, relX, relY } = toPdfPoints(e.clientX, e.clientY);
    setClickRipple({ x: relX, y: relY, key: Date.now() });
    onInverseSync(pageNumber, ptX, ptY);
  };

  const handleLinkMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    linkPointerDownRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleLinkClick = (e: React.MouseEvent<HTMLDivElement>, link: PdfLinkItem) => {
    if (e.button !== 0) return;

    // Second click of a double-click -> cancel pending link jump so dblclick SyncTeX wins cleanly
    if (e.detail >= 2) {
      cancelPendingLinkClick();
      return;
    }

    // Ignore click if user dragged to select text
    const start = linkPointerDownRef.current;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) {
      return;
    }
    if (window.getSelection()?.toString().trim()) {
      return;
    }

    // Cmd/Ctrl + Click navigates immediately; normal single click waits 230ms to disambiguate from dblclick
    if (e.metaKey || e.ctrlKey) {
      cancelPendingLinkClick();
      onNavigateLink(link, pageNumber);
      return;
    }

    cancelPendingLinkClick();
    pendingLinkTimerRef.current = window.setTimeout(() => {
      pendingLinkTimerRef.current = null;
      if (window.getSelection()?.toString().trim()) return;
      onNavigateLink(link, pageNumber);
    }, SINGLE_CLICK_DELAY_MS);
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

    // 2. Otherwise handle external file dragged from OS file manager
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

      {/* Interactive PDF link annotations (TOC, \ref, \cite, \href) */}
      {links.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-10">
          {links.map((link) => (
            <div
              key={link.id}
              role="link"
              tabIndex={-1}
              title={
                link.url
                  ? `Клик — открыть ${link.url} · Двойной клик — перейти в код`
                  : 'Клик — перейти к разделу в PDF · Двойной клик — перейти в код'
              }
              style={{
                left: link.left,
                top: link.top,
                width: link.width,
                height: link.height,
              }}
              onMouseDown={handleLinkMouseDown}
              onClick={(e) => handleLinkClick(e, link)}
              className="pdf-link-annotation pointer-events-auto"
            />
          ))}
        </div>
      )}

      {/* Link arrival highlight band */}
      {arrivalHighlight && arrivalHighlight.page === pageNumber && (
        <div
          key={arrivalHighlight.nonce}
          style={{ top: Math.max(4, Math.min(dimensions.height - 28, arrivalHighlight.yPx - 4)) }}
          className="pdf-link-arrival pointer-events-none absolute left-3 right-3 h-7 rounded bg-sky-400/25 border-l-2 border-sky-500 z-10"
        />
      )}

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
            className="pdf-synctex-box pointer-events-none absolute rounded-sm bg-emerald-400/35 border border-emerald-500/80 z-10"
          />
        );
      })}

      {/* Double-click visual feedback dot */}
      {clickRipple && (
        <div
          key={clickRipple.key}
          style={{ left: clickRipple.x - 10, top: clickRipple.y - 10 }}
          className="pdf-synctex-box pointer-events-none absolute w-5 h-5 rounded-full bg-emerald-500/35 border-2 border-emerald-500 z-20"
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

export const PdfViewer: React.FC<PdfViewerProps> = React.memo(({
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
  const [defaultPageSize, setDefaultPageSize] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });
  const [scale, setScale] = useState(1.15);
  const [dropPlacement, setDropPlacement] = useState<ImagePlacement>('here');
  const [dropWidth, setDropWidth] = useState<number>(0.8);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [arrivalHighlight, setArrivalHighlight] = useState<LinkArrivalHighlight | null>(null);
  const [navHistory, setNavHistory] = useState<number[]>([]);

  const registerPageRef = useCallback((page: number, el: HTMLDivElement | null) => {
    if (el) pageRefs.current.set(page, el);
    else pageRefs.current.delete(page);
  }, []);

  const boxesByPage = useMemo(() => {
    const map = new Map<number, SyncTexForwardBox[]>();
    if (!forwardSync?.boxes) return map;
    for (const box of forwardSync.boxes) {
      let arr = map.get(box.page);
      if (!arr) {
        arr = [];
        map.set(box.page, arr);
      }
      arr.push(box);
    }
    return map;
  }, [forwardSync]);

  // Load PDF document from Uint8Array whenever a new compile completes
  useEffect(() => {
    if (!pdfData || pdfData.byteLength === 0) {
      setNavHistory([]);
      setArrivalHighlight(null);
      return;
    }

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
        try {
          const firstPage = await doc.getPage(1);
          const baseVp = firstPage.getViewport({ scale: 1 });
          if (!cancelled && baseVp.width > 0 && baseVp.height > 0) {
            setDefaultPageSize({ width: baseVp.width, height: baseVp.height });
          }
        } catch {
          // keep A4 fallback
        }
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

  const scrollToPdfTarget = useCallback(
    (targetPage: number, yPxOnPage: number) => {
      const scroller = scrollContainerRef.current;
      const pageEl = pageRefs.current.get(targetPage);
      if (!scroller || !pageEl) return;

      // Remember current scroll position for the "← Назад" back button (capped at 20 steps)
      const prevTop = scroller.scrollTop;
      setNavHistory((prev) => [...prev.slice(-19), prevTop]);

      setArrivalHighlight({
        page: targetPage,
        yPx: Math.max(0, yPxOnPage),
        nonce: Date.now(),
      });

      const targetTop = Math.max(0, pageEl.offsetTop + Math.max(0, yPxOnPage) - 28);
      scroller.scrollTo({
        top: targetTop,
        behavior: 'smooth',
      });
    },
    []
  );

  // Resolve PDF internal destinations (TOC, \ref, \eqref, \cite, footnotes) or open external URLs
  const handleNavigateLink = useCallback(
    async (link: PdfLinkItem, sourcePage: number) => {
      if (link.url) {
        window.api.openExternalUrl(link.url).catch(() => {});
        return;
      }

      const doc = pdfDocRef.current;
      if (!doc) return;

      // Handle named PDF actions (NextPage, PrevPage, FirstPage, LastPage)
      if (link.action && !link.dest) {
        let targetPage: number | null = null;
        if (link.action === 'FirstPage') targetPage = 1;
        else if (link.action === 'LastPage') targetPage = doc.numPages;
        else if (link.action === 'NextPage') targetPage = Math.min(doc.numPages, sourcePage + 1);
        else if (link.action === 'PrevPage') targetPage = Math.max(1, sourcePage - 1);
        if (targetPage !== null) {
          scrollToPdfTarget(targetPage, 0);
        }
        return;
      }

      if (!link.dest) return;

      try {
        const explicitDest =
          typeof link.dest === 'string'
            ? await doc.getDestination(link.dest)
            : link.dest;

        if (!Array.isArray(explicitDest) || explicitDest.length === 0) return;

        const destRef = explicitDest[0];
        let pageIndex: number | null = null;
        if (typeof destRef === 'number') {
          pageIndex = destRef;
        } else if (destRef && typeof destRef === 'object') {
          pageIndex = await doc.getPageIndex(destRef as Parameters<typeof doc.getPageIndex>[0]);
        }

        if (pageIndex === null || pageIndex < 0 || pageIndex >= doc.numPages) return;
        const targetPage = pageIndex + 1;

        // Compute exact vertical offset inside the destination page (XYZ / FitH / FitBH / FitR)
        let yPx = 0;
        const fitTypeObj = explicitDest[1] as { name?: string } | undefined;
        const fitType = fitTypeObj?.name;
        let pdfY: number | null = null;

        if (fitType === 'XYZ' && typeof explicitDest[3] === 'number') {
          pdfY = explicitDest[3];
        } else if ((fitType === 'FitH' || fitType === 'FitBH') && typeof explicitDest[2] === 'number') {
          pdfY = explicitDest[2];
        } else if (fitType === 'FitR' && typeof explicitDest[5] === 'number') {
          pdfY = explicitDest[5];
        }

        if (pdfY !== null && Number.isFinite(pdfY)) {
          const destPageObj = await doc.getPage(targetPage);
          const vp = destPageObj.getViewport({ scale });
          const [, viewportY] = vp.convertToViewportPoint(0, pdfY);
          if (Number.isFinite(viewportY)) {
            yPx = Math.max(0, Math.min(vp.height - 20, viewportY));
          }
        }

        scrollToPdfTarget(targetPage, yPx);
      } catch {
        // Ignore malformed PDF destinations gracefully
      }
    },
    [scale, scrollToPdfTarget]
  );

  const handleNavigateBack = useCallback(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller || navHistory.length === 0) return;
    const prevTop = navHistory[navHistory.length - 1];
    setNavHistory((prev) => prev.slice(0, -1));
    scroller.scrollTo({
      top: Math.max(0, prevTop),
      behavior: 'smooth',
    });
  }, [navHistory]);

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
          {navHistory.length > 0 && (
            <button
              onClick={handleNavigateBack}
              title="Вернуться к предыдущему месту в PDF"
              className="ml-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[11px] transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Назад</span>
            </button>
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
            const boxesForPage = boxesByPage.get(pageNum) ?? EMPTY_BOXES;
            const isArrivalTarget = arrivalHighlight?.page === pageNum;
            return (
              <PdfPageView
                key={pageNum}
                pdfDoc={pdfDoc}
                pageNumber={pageNum}
                scale={scale}
                defaultPageSize={defaultPageSize}
                highlightBoxes={boxesForPage}
                highlightNonce={forwardSync?.nonce ?? 0}
                arrivalHighlight={isArrivalTarget ? arrivalHighlight : null}
                forceRender={isArrivalTarget}
                onInverseSync={onInverseSync}
                onNavigateLink={handleNavigateLink}
                onDropImageOnPage={handleDropImageOnPage}
                registerPageRef={registerPageRef}
              />
            );
          })
        )}
      </div>

      {/* Subtle footer hint */}
      <div className="h-6 px-3 border-t border-white/8 bg-[#151821] flex items-center justify-between text-[10.5px] text-slate-500 shrink-0 gap-2">
        <span className="truncate">Клик по оглавлению/ссылке → переход в PDF · Двойной клик → в код (SyncTeX)</span>
        <span className="shrink-0 hidden sm:inline">Перетащите фото → вставка в код</span>
      </div>
    </div>
  );
});
