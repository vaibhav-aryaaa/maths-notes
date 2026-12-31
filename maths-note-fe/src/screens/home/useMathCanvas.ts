import { useEffect, useRef, useState, useCallback } from 'react';
import type { Stroke, CanvasElement, ImageElement, DictOfVars, GeneratedResult } from '@/types';
import { getStrokeOutline, getElementBounds, drawElement, getStrokeBounds, getElementsInSelection, isPointInPolygon } from './canvasUtils';
import { CANVAS_BACKGROUND_COLOR } from '@/constants';
import { saveLiveCanvas, loadLiveCanvas, clearLiveCanvas, DEFAULT_CANVAS_ID, syncLiveCanvasToBackend, resolveLiveCanvasWithRemote, type LiveCanvasData } from '@/lib/liveCanvasPersistence';
import { fetchCanvasDetail } from '@/lib/canvasesApi';
import { saveGuestCanvasData, loadGuestCanvasData, clearGuestCanvasData } from '@/lib/guestSession';

const generateUUID = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return Math.random().toString(36).substring(2, 9) + '-' + Date.now().toString(36);
};

const distSq = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return dx * dx + dy * dy;
};

const distToSegmentSq = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
    const l2 = distSq(x1, y1, x2, y2);
    if (l2 === 0) return distSq(px, py, x1, y1);
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    return distSq(px, py, x1 + t * (x2 - x1), y1 + t * (y2 - y1));
};

const hitTestStroke = (ex: number, ey: number, stroke: Stroke, radius: number) => {
    const bounds = getStrokeBounds(stroke);
    if (ex < bounds.minX - radius || ex > bounds.maxX + radius || ey < bounds.minY - radius || ey > bounds.maxY + radius) {
        return false;
    }

    const threshold = radius + stroke.width / 2;
    const thresholdSq = threshold * threshold;
    const pts = stroke.points;
    if (pts.length === 0) return false;

    const isFreehand = ['pen', 'fountain', 'marker', 'highlighter'].includes(stroke.tool);
    if (isFreehand) {
        for (let i = 0; i < pts.length - 1; i++) {
            if (distToSegmentSq(ex, ey, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= thresholdSq) {
                return true;
            }
        }
        if (pts.length === 1) {
            if (distSq(ex, ey, pts[0].x, pts[0].y) <= thresholdSq) return true;
        }
    } else if (stroke.tool === 'line') {
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            return distToSegmentSq(ex, ey, p1.x, p1.y, p2.x, p2.y) <= thresholdSq;
        }
    } else if (stroke.tool === 'rect') {
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            const top = distToSegmentSq(ex, ey, p1.x, p1.y, p2.x, p1.y);
            const right = distToSegmentSq(ex, ey, p2.x, p1.y, p2.x, p2.y);
            const bottom = distToSegmentSq(ex, ey, p2.x, p2.y, p1.x, p2.y);
            const left = distToSegmentSq(ex, ey, p1.x, p2.y, p1.x, p1.y);
            return Math.min(top, right, bottom, left) <= thresholdSq;
        }
    } else if (stroke.tool === 'circle') {
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const radiusCircle = Math.sqrt(dx * dx + dy * dy);
            const d = Math.sqrt(distSq(ex, ey, p1.x, p1.y));
            return Math.abs(d - radiusCircle) <= threshold;
        }
    } else if (stroke.tool === 'triangle') {
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            const s1 = distToSegmentSq(ex, ey, p1.x, p1.y, p1.x, p2.y);
            const s2 = distToSegmentSq(ex, ey, p1.x, p2.y, p2.x, p2.y);
            const s3 = distToSegmentSq(ex, ey, p2.x, p2.y, p1.x, p1.y);
            return Math.min(s1, s2, s3) <= thresholdSq;
        }
    }
    return false;
};

const cloneCanvasElement = (el: CanvasElement): CanvasElement => {
    if (el.kind === 'text') {
        return { ...el };
    } else if (el.kind === 'image') {
        return { ...el };
    } else {
        return {
            ...el,
            points: el.points.map(pt => ({ ...pt })),
            bounds: el.bounds ? { ...el.bounds } : undefined
        };
    }
};

const offsetCanvasElement = (el: CanvasElement, offset: number = 20): CanvasElement => {
    const cloned = cloneCanvasElement(el);
    cloned.id = generateUUID();
    if (cloned.kind === 'text' || cloned.kind === 'image') {
        cloned.x += offset;
        cloned.y += offset;
    } else {
        cloned.points = cloned.points.map(pt => ({
            ...pt,
            x: pt.x + offset,
            y: pt.y + offset
        }));
        if (cloned.bounds) {
            cloned.bounds = {
                minX: cloned.bounds.minX + offset,
                minY: cloned.bounds.minY + offset,
                maxX: cloned.bounds.maxX + offset,
                maxY: cloned.bounds.maxY + offset
            };
        }
    }
    return cloned;
};

const hitTestElement = (ex: number, ey: number, element: CanvasElement, threshold: number = 8) => {
    if (element.kind === 'text' || element.kind === 'image') {
        const bounds = getElementBounds(element);
        return (
            ex >= bounds.minX - threshold &&
            ex <= bounds.maxX + threshold &&
            ey >= bounds.minY - threshold &&
            ey <= bounds.maxY + threshold
        );
    } else {
        return hitTestStroke(ex, ey, element, threshold);
    }
};

const getElementAtPosition = (ex: number, ey: number, elements: CanvasElement[]): CanvasElement | null => {
    for (let i = elements.length - 1; i >= 0; i--) {
        if (hitTestElement(ex, ey, elements[i])) {
            return elements[i];
        }
    }
    return null;
};

export interface SolvedMoveBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export interface ResultBoundsSnapshot {
    resultBounds: Record<string, SolvedMoveBounds>;
    activeRegionBounds: SolvedMoveBounds | null;
}

export interface SolvedMoveHooks {
    onElementsMoveStart?: (movedElements: CanvasElement[], allElements: CanvasElement[]) => void;
    onElementsMove?: (dx: number, dy: number, isFinal: boolean) => void;
    getResultBoundsSnapshot?: () => ResultBoundsSnapshot;
    onRestoreResultBounds?: (snapshot: ResultBoundsSnapshot) => void;
}

export const useMathCanvas = (
    onSelectionSolve?: (selection: { type: 'rect' | 'lasso'; points: { x: number; y: number }[]; bounds: { minX: number; minY: number; maxX: number; maxY: number } }) => void,
    onRestoreLiveCanvas?: (data: LiveCanvasData) => void,
    getDictOfVars?: () => DictOfVars,
    getResults?: () => GeneratedResult[],
    getLoadedHistoryEntryId?: () => string | null,
    getCustomSelectableBounds?: () => { id: string; bounds: { minX: number; minY: number; maxX: number; maxY: number } }[],
    onCustomSelectionMove?: (selectedCustomIds: string[], dx: number, dy: number, isFinal: boolean) => void,
    onCustomSelectionStart?: (selectedCustomIds: string[]) => void,
    getCustomOffsets?: () => Record<string, { x: number; y: number }>,
    onRestoreCustomOffsets?: (offsets: Record<string, { x: number; y: number }>) => void,
    activeCanvasId: string = DEFAULT_CANVAS_ID,
    isGuest: boolean = false,
    solvedMoveHooks?: SolvedMoveHooks
) => {
    const isGuestRef = useRef(isGuest);
    const solvedMoveHooksRef = useRef(solvedMoveHooks);
    useEffect(() => {
        solvedMoveHooksRef.current = solvedMoveHooks;
    }, [solvedMoveHooks]);
    useEffect(() => {
        isGuestRef.current = isGuest;
    }, [isGuest]);

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const masterCanvasRef = useRef<HTMLCanvasElement | null>(null);

    const [isDrawing, setIsDrawing] = useState(false);
    const [isCanvasEmpty, setIsCanvasEmpty] = useState(true);
    const [activeTool, setActiveToolState] = useState<'pen' | 'fountain' | 'marker' | 'highlighter' | 'eraser' | 'hand' | 'select' | 'text' | 'solve'>('pen');
    const [color, setColor] = useState(() => {
        if (typeof window !== 'undefined') {
            return localStorage.getItem('solvelq_color') || 'rgb(255, 255, 255)';
        }
        return 'rgb(255, 255, 255)';
    });
    const [strokeWidth, setStrokeWidth] = useState(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('solvelq_stroke_width');
            if (saved) return parseInt(saved, 10);
        }
        return 3;
    });
    const [strokeOpacity, setStrokeOpacity] = useState(1.0);
    const [showGrid, setShowGrid] = useState(() => {
        if (typeof window !== 'undefined') {
            return localStorage.getItem('solvelq_show_grid') === 'true';
        }
        return false;
    });
    const [eraserWidth, setEraserWidth] = useState(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('solvelq_eraser_width');
            if (saved) return parseInt(saved, 10);
        }
        return 30;
    });

    useEffect(() => {
        if (typeof window !== 'undefined') {
            localStorage.setItem('solvelq_color', color);
        }
    }, [color]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            localStorage.setItem('solvelq_stroke_width', String(strokeWidth));
        }
    }, [strokeWidth]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            localStorage.setItem('solvelq_eraser_width', String(eraserWidth));
        }
    }, [eraserWidth]);



    const [selectedShape, setSelectedShape] = useState<'freehand' | 'line' | 'rectangle' | 'circle' | 'triangle'>('freehand');
    const [isShapeMenuOpen, setIsShapeMenuOpen] = useState(false);
    const [windowSize, setWindowSize] = useState({ 
        width: typeof window !== 'undefined' ? window.innerWidth : 1024, 
        height: typeof window !== 'undefined' ? window.innerHeight : 768 
    });

    const isPanningRef = useRef(false);
    const [isPanning, setIsPanning] = useState(false);
    const isPinchingRef = useRef(false);
    const panStartRef = useRef({ x: 0, y: 0 });
    const panOffsetStartRef = useRef({ x: 0, y: 0 });

    const touchStartDistRef = useRef(0);
    const touchStartMidRef = useRef({ x: 0, y: 0 });
    const touchStartCameraRef = useRef({ offsetX: 0, offsetY: 0, scale: 1 });

    const [isSpacePressed, setIsSpacePressed] = useState(false);
    const [canvasCursor, setCanvasCursor] = useState<string>('default');

    useEffect(() => {
        if (isSpacePressed || activeTool === 'hand') {
            setCanvasCursor(isPanningRef.current ? 'grabbing' : 'grab');
        } else {
            setCanvasCursor('default');
        }
    }, [isSpacePressed, activeTool]);

    const startPosRef = useRef({ x: 0, y: 0 });
    const lastActivePosRef = useRef({ x: 0, y: 0 });
    const activeStrokePointsRef = useRef<{ x: number; y: number; timestamp: number }[]>([]);
    const eraserTrailPointsRef = useRef<{ x: number; y: number; timestamp: number }[]>([]);
    
    // Bounds tracking for canvas crop optimization (stores world coordinates on master canvas)
    const drawBoundsRef = useRef({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

    // Vector state database
    const elementsRef = useRef<CanvasElement[]>([]);

    // Selected elements for the select tool
    const [selectedElementIds, setSelectedElementIds] = useState<string[]>([]);
    const [selectedSelectionShape, setSelectedSelectionShape] = useState<'rectangle' | 'lasso'>('rectangle');

    const [activeTextEdit, setActiveTextEditState] = useState<{
        id: string;
        x: number;
        y: number;
        text: string;
        fontSize: number;
        color: string;
        isNew: boolean;
    } | null>(null);

    const activeTextEditRef = useRef<any>(null);

    const setActiveTextEdit = useCallback((val: any) => {
        if (typeof val === 'function') {
            setActiveTextEditState(prev => {
                const next = val(prev);
                activeTextEditRef.current = next;
                return next;
            });
        } else {
            activeTextEditRef.current = val;
            setActiveTextEditState(val);
        }
    }, []);

    // Selection tool refs
    const isDraggingSelectionRef = useRef(false);
    const dragStartPositionsRef = useRef<Map<string, CanvasElement>>(new Map());
    const isMarqueeSelectingRef = useRef(false);
    const hasDraggedRef = useRef(false);

    // Resizing refs for image elements
    const isResizingRef = useRef(false);
    const activeResizeHandleRef = useRef<'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight' | null>(null);
    const resizeStartPosRef = useRef({ x: 0, y: 0 });
    const resizeInitialElementRef = useRef<ImageElement | null>(null);
    const resizeAnchorRef = useRef({ x: 0, y: 0 });

    interface HistoryState {
        elements: CanvasElement[];
        bounds: { minX: number; minY: number; maxX: number; maxY: number };
        customOffsets?: Record<string, { x: number; y: number }>;
        resultBoundsSnapshot?: ResultBoundsSnapshot;
    }

    const undoStackRef = useRef<HistoryState[]>([]);
    const redoStackRef = useRef<HistoryState[]>([]);
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);

    // Centered camera target centering logic
    const getCenteredCamera = useCallback(() => {
        const viewCanvas = canvasRef.current;
        const width = viewCanvas ? viewCanvas.width : (typeof window !== 'undefined' ? window.innerWidth : 1024);
        const height = viewCanvas ? viewCanvas.height : (typeof window !== 'undefined' ? window.innerHeight : 768);
        return {
            offsetX: width / 2 - 6000,
            offsetY: height / 2 - 6000,
            scale: 1
        };
    }, []);

    const cameraRef = useRef({
        offsetX: (typeof window !== 'undefined' ? window.innerWidth / 2 - 6000 : -5500),
        offsetY: (typeof window !== 'undefined' ? window.innerHeight / 2 - 6000 : -5600),
        scale: 1
    });
    const [camera, setCamera] = useState(() => ({
        offsetX: (typeof window !== 'undefined' ? window.innerWidth / 2 - 6000 : -5500),
        offsetY: (typeof window !== 'undefined' ? window.innerHeight / 2 - 6000 : -5600),
        scale: 1
    }));

    const isRestoredRef = useRef(false);
    const isCanvasDirtyRef = useRef(false);
    const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const markCanvasClean = useCallback(() => {
        isCanvasDirtyRef.current = false;
    }, []);

    const activeCanvasIdRef = useRef(activeCanvasId);
    useEffect(() => {
        activeCanvasIdRef.current = activeCanvasId;
    }, [activeCanvasId]);

    const markCanvasDirty = useCallback(() => {
        isCanvasDirtyRef.current = true;
    }, []);

    const flushLiveCanvasSave = useCallback(async () => {
        if (autosaveTimerRef.current) {
            clearTimeout(autosaveTimerRef.current);
            autosaveTimerRef.current = null;
        }
        if (!isRestoredRef.current) return;

        const currentElements = elementsRef.current.map(cloneCanvasElement);
        const currentCamera = { ...cameraRef.current };
        const dictOfVars = getDictOfVars ? getDictOfVars() : undefined;
        const results = getResults ? getResults() : undefined;
        const loadedHistoryEntryId = getLoadedHistoryEntryId ? getLoadedHistoryEntryId() : undefined;

        const liveData: LiveCanvasData = {
            elements: currentElements,
            camera: currentCamera,
            dictOfVars,
            results,
            loadedHistoryEntryId,
            updatedAt: Date.now()
        };

        if (isGuestRef.current) {
            saveGuestCanvasData(liveData);
        } else {
            await saveLiveCanvas(activeCanvasIdRef.current, liveData);
            if (activeCanvasIdRef.current && activeCanvasIdRef.current !== DEFAULT_CANVAS_ID) {
                syncLiveCanvasToBackend(activeCanvasIdRef.current, liveData).catch((err) => {
                    console.warn('Live canvas cloud sync deferred:', err);
                });
            }
        }
    }, [getDictOfVars, getResults, getLoadedHistoryEntryId]);

    const scheduleAutosave = useCallback(() => {
        if (!isRestoredRef.current) return;
        if (autosaveTimerRef.current) {
            clearTimeout(autosaveTimerRef.current);
        }
        autosaveTimerRef.current = setTimeout(() => {
            flushLiveCanvasSave();
        }, 800);
    }, [flushLiveCanvasSave]);

    const getCombinedSelectedBounds = useCallback((ids: string[], scale: number) => {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        let foundAny = false;
        const customBounds = getCustomSelectableBounds ? getCustomSelectableBounds() : [];

        for (const id of ids) {
            const el = elementsRef.current.find(e => e.id === id);
            if (el) {
                const activeEdit = activeTextEditRef.current;
                const elToMeasure = (activeEdit && activeEdit.id === el.id) ? { ...el, text: activeEdit.text } : el;
                const bounds = getElementBounds(elToMeasure);
                if (bounds.minX < minX) minX = bounds.minX;
                if (bounds.minY < minY) minY = bounds.minY;
                if (bounds.maxX > maxX) maxX = bounds.maxX;
                if (bounds.maxY > maxY) maxY = bounds.maxY;
                foundAny = true;
            } else {
                const custom = customBounds.find(c => c.id === id);
                if (custom) {
                    if (custom.bounds.minX < minX) minX = custom.bounds.minX;
                    if (custom.bounds.minY < minY) minY = custom.bounds.minY;
                    if (custom.bounds.maxX > maxX) maxX = custom.bounds.maxX;
                    if (custom.bounds.maxY > maxY) maxY = custom.bounds.maxY;
                    foundAny = true;
                }
            }
        }

        if (foundAny) {
            const pad = 6 / scale;
            return {
                minX: minX - pad,
                minY: minY - pad,
                maxX: maxX + pad,
                maxY: maxY + pad
            };
        }
        return null;
    }, [getCustomSelectableBounds]);

    const colorRef = useRef(color);
    useEffect(() => {
        colorRef.current = color;
    }, [color]);

    const strokeWidthRef = useRef(strokeWidth);
    useEffect(() => {
        strokeWidthRef.current = strokeWidth;
    }, [strokeWidth]);

    const eraserWidthRef = useRef(eraserWidth);
    useEffect(() => {
        eraserWidthRef.current = eraserWidth;
    }, [eraserWidth]);

    const strokeOpacityRef = useRef(strokeOpacity);
    useEffect(() => {
        strokeOpacityRef.current = strokeOpacity;
    }, [strokeOpacity]);

    const isEraser = activeTool === 'eraser';



    const redrawViewCanvas = useCallback(() => {
        const viewCanvas = canvasRef.current;
        if (!viewCanvas) return;
        const viewCtx = viewCanvas.getContext('2d');
        if (!viewCtx) return;

        const isInverted = viewCanvas.classList.contains('invert-[0.93]');
        const { offsetX, offsetY, scale } = cameraRef.current;

        // Reset transform to identity
        viewCtx.setTransform(1, 0, 0, 1, 0, 0);
        
        // Fill view canvas with background color
        viewCtx.fillStyle = CANVAS_BACKGROUND_COLOR;
        viewCtx.fillRect(0, 0, viewCanvas.width, viewCanvas.height);
        
        // Calculate visible region in world space
        const visibleMinX = -offsetX / scale;
        const visibleMinY = -offsetY / scale;
        const visibleMaxX = (viewCanvas.width - offsetX) / scale;
        const visibleMaxY = (viewCanvas.height - offsetY) / scale;

        // Apply camera transform
        viewCtx.setTransform(scale, 0, 0, scale, offsetX, offsetY);

        // Draw dot grid if enabled
        if (showGrid) {
            const gridSpacing = 40;
            const startX = Math.floor(visibleMinX / gridSpacing) * gridSpacing;
            const endX = Math.ceil(visibleMaxX / gridSpacing) * gridSpacing;
            const startY = Math.floor(visibleMinY / gridSpacing) * gridSpacing;
            const endY = Math.ceil(visibleMaxY / gridSpacing) * gridSpacing;

            viewCtx.save();
            viewCtx.fillStyle = 'rgba(255, 255, 255, 0.15)';
            for (let x = startX; x <= endX; x += gridSpacing) {
                for (let y = startY; y <= endY; y += gridSpacing) {
                    viewCtx.beginPath();
                    viewCtx.arc(x, y, 1.2, 0, 2 * Math.PI);
                    viewCtx.fill();
                }
            }
            viewCtx.restore();
        }

        // 1. Render static highlighter strokes
        for (const el of elementsRef.current) {
            if (el.kind !== 'text' && el.kind !== 'image' && el.tool === 'highlighter') {
                const bounds = getElementBounds(el);
                const isVisible = !(
                    bounds.maxX < visibleMinX ||
                    bounds.minX > visibleMaxX ||
                    bounds.maxY < visibleMinY ||
                    bounds.minY > visibleMaxY
                );
                if (isVisible) {
                    drawElement(viewCtx, el, isInverted);
                }
            }
        }

        const isPenTool = ['pen', 'fountain', 'marker', 'highlighter'].includes(activeTool);

        // 2. Draw active freehand highlighter preview (if drawing highlighter)
        if (isDrawing && activeStrokePointsRef.current.length > 1 && selectedShape === 'freehand' && activeTool === 'highlighter') {
            if (viewCtx.save) viewCtx.save();
            viewCtx.beginPath();
            viewCtx.moveTo(activeStrokePointsRef.current[0].x, activeStrokePointsRef.current[0].y);
            for (let i = 1; i < activeStrokePointsRef.current.length; i++) {
                viewCtx.lineTo(activeStrokePointsRef.current[i].x, activeStrokePointsRef.current[i].y);
            }
            viewCtx.strokeStyle = colorRef.current;
            viewCtx.lineWidth = strokeWidthRef.current;
            viewCtx.lineCap = 'round';
            viewCtx.lineJoin = 'round';
            viewCtx.globalCompositeOperation = 'screen';
            viewCtx.globalAlpha = strokeOpacityRef.current;
            viewCtx.stroke();
            if (viewCtx.restore) viewCtx.restore();
        }

        // 3. Draw legacy masterCanvas background if canvas is not empty but we have no vector strokes (loaded legacy history entry)
        if (!isCanvasEmpty && elementsRef.current.length === 0 && masterCanvasRef.current) {
            const masterCanvas = masterCanvasRef.current;
            const srcX = Math.max(0, -offsetX / scale);
            const srcY = Math.max(0, -offsetY / scale);
            const srcWidth = Math.min(masterCanvas.width - srcX, viewCanvas.width / scale);
            const srcHeight = Math.min(masterCanvas.height - srcY, viewCanvas.height / scale);
            const destX = srcX * scale + offsetX;
            const destY = srcY * scale + offsetY;
            const destWidth = srcWidth * scale;
            const destHeight = srcHeight * scale;
            if (srcWidth > 0 && srcHeight > 0) {
                try {
                    viewCtx.drawImage(
                        masterCanvas,
                        srcX, srcY, srcWidth, srcHeight,
                        destX, destY, destWidth, destHeight
                    );
                } catch (e) {
                    console.warn('Failed to draw masterCanvas background:', e);
                }
            }
        }

        // 4. Render static non-highlighter strokes/elements
        for (const el of elementsRef.current) {
            if (activeTextEditRef.current && el.id === activeTextEditRef.current.id) continue;
            if (el.kind === 'text' || el.kind === 'image' || el.tool !== 'highlighter') {
                const bounds = getElementBounds(el);
                const isVisible = !(
                    bounds.maxX < visibleMinX ||
                    bounds.minX > visibleMaxX ||
                    bounds.maxY < visibleMinY ||
                    bounds.minY > visibleMaxY
                );
                if (isVisible) {
                    drawElement(viewCtx, el, isInverted);
                }
            }
        }

        // 5. Draw active freehand non-highlighter preview (if drawing non-highlighter)
        if (isDrawing && activeStrokePointsRef.current.length > 1 && selectedShape === 'freehand' && isPenTool && activeTool !== 'highlighter') {
            if (viewCtx.save) viewCtx.save();
            viewCtx.strokeStyle = colorRef.current;
            viewCtx.lineWidth = strokeWidthRef.current;
            viewCtx.globalCompositeOperation = 'source-over';
            viewCtx.globalAlpha = strokeOpacityRef.current;

            if (activeTool === 'fountain') {
                const tempStroke: Stroke = {
                    id: 'temp',
                    tool: 'fountain',
                    color: colorRef.current,
                    width: strokeWidthRef.current,
                    points: activeStrokePointsRef.current
                };
                const outline = getStrokeOutline(tempStroke);
                if (outline.length > 0) {
                    viewCtx.beginPath();
                    viewCtx.moveTo(outline[0][0], outline[0][1]);
                    for (let i = 1; i < outline.length; i++) {
                        viewCtx.lineTo(outline[i][0], outline[i][1]);
                    }
                    viewCtx.closePath();
                    viewCtx.fillStyle = colorRef.current;
                    viewCtx.fill();
                }
            } else {
                viewCtx.beginPath();
                viewCtx.moveTo(activeStrokePointsRef.current[0].x, activeStrokePointsRef.current[0].y);
                for (let i = 1; i < activeStrokePointsRef.current.length; i++) {
                    viewCtx.lineTo(activeStrokePointsRef.current[i].x, activeStrokePointsRef.current[i].y);
                }
                if (activeTool === 'marker') {
                    viewCtx.lineCap = 'square';
                    viewCtx.lineJoin = 'round';
                } else {
                    viewCtx.lineCap = 'round';
                    viewCtx.lineJoin = 'round';
                }
                viewCtx.stroke();
            }
            if (viewCtx.restore) viewCtx.restore();
        }

        // 6. Draw shape preview on screen if drawing shapes in pen mode
        if (isDrawing && selectedShape !== 'freehand' && isPenTool) {
            if (viewCtx.save) viewCtx.save();
            viewCtx.beginPath();
            viewCtx.lineCap = 'round';
            viewCtx.lineJoin = 'round';
            viewCtx.lineWidth = strokeWidthRef.current;
            viewCtx.strokeStyle = colorRef.current;
            viewCtx.globalCompositeOperation = 'source-over';
            viewCtx.globalAlpha = strokeOpacityRef.current;

            const sx = startPosRef.current.x;
            const sy = startPosRef.current.y;
            const x = lastActivePosRef.current.x;
            const y = lastActivePosRef.current.y;

            if (selectedShape === 'line') {
                viewCtx.moveTo(sx, sy);
                viewCtx.lineTo(x, y);
            } else if (selectedShape === 'rectangle') {
                viewCtx.rect(sx, sy, x - sx, y - sy);
            } else if (selectedShape === 'circle') {
                const dx = x - sx;
                const dy = y - sy;
                const radius = Math.sqrt(dx * dx + dy * dy);
                viewCtx.arc(sx, sy, radius, 0, 2 * Math.PI);
            } else if (selectedShape === 'triangle') {
                viewCtx.moveTo(sx, sy);
                viewCtx.lineTo(sx, y);
                viewCtx.lineTo(x, y);
                viewCtx.closePath();
            }
            viewCtx.stroke();
            if (viewCtx.restore) viewCtx.restore();
        }

        // Draw eraser trail & cursor circle outline
        if (activeTool === 'eraser') {
            const now = Date.now();
            const maxAge = 250;
            eraserTrailPointsRef.current = eraserTrailPointsRef.current.filter(pt => now - pt.timestamp <= maxAge);
            const rawTrail = eraserTrailPointsRef.current;

            // Filter points too close to each other (< 1.5px) for smooth tangents
            const trail: { x: number; y: number; timestamp: number }[] = [];
            for (let i = 0; i < rawTrail.length; i++) {
                if (trail.length === 0) {
                    trail.push(rawTrail[i]);
                } else {
                    const last = trail[trail.length - 1];
                    const d = Math.hypot(rawTrail[i].x - last.x, rawTrail[i].y - last.y);
                    if (d >= 1.5 || i === rawTrail.length - 1) {
                        trail.push(rawTrail[i]);
                    }
                }
            }

            const isActivelyErasing = isDrawing && trail.length > 0;

            if (isActivelyErasing) {
                viewCtx.save();
                viewCtx.globalCompositeOperation = 'source-over';
                const fillColor = isInverted ? 'rgba(0, 0, 0, 0.12)' : 'rgba(235, 240, 255, 0.22)';

                if (trail.length === 1) {
                    // Single point click: draw a soft filled circle
                    viewCtx.beginPath();
                    viewCtx.arc(trail[0].x, trail[0].y, eraserWidthRef.current / 2, 0, 2 * Math.PI);
                    viewCtx.fillStyle = fillColor;
                    viewCtx.fill();
                } else {
                    // Compute left and right boundary outlines
                    const n = trail.length;
                    const leftPts: { x: number; y: number }[] = [];
                    const rightPts: { x: number; y: number }[] = [];
                    const maxRadius = eraserWidthRef.current / 2;

                    for (let i = 0; i < n; i++) {
                        const progress = i / (n - 1);
                        const ageFactor = Math.max(0.1, 1 - (now - trail[i].timestamp) / maxAge);
                        const radius = maxRadius * Math.pow(progress * ageFactor, 0.85);

                        let dx: number;
                        let dy: number;
                        if (i === 0) {
                            dx = trail[1].x - trail[0].x;
                            dy = trail[1].y - trail[0].y;
                        } else if (i === n - 1) {
                            dx = trail[n - 1].x - trail[n - 2].x;
                            dy = trail[n - 1].y - trail[n - 2].y;
                        } else {
                            dx = trail[i + 1].x - trail[i - 1].x;
                            dy = trail[i + 1].y - trail[i - 1].y;
                        }

                        const len = Math.hypot(dx, dy) || 1;
                        const nx = -dy / len;
                        const ny = dx / len;

                        leftPts.push({ x: trail[i].x + nx * radius, y: trail[i].y + ny * radius });
                        rightPts.push({ x: trail[i].x - nx * radius, y: trail[i].y - ny * radius });
                    }

                    // Build single contiguous closed path
                    viewCtx.beginPath();
                    viewCtx.moveTo(leftPts[0].x, leftPts[0].y);

                    // Forward along left boundary using smooth quadratic curves
                    for (let i = 0; i < n - 1; i++) {
                        const mx = (leftPts[i].x + leftPts[i + 1].x) / 2;
                        const my = (leftPts[i].y + leftPts[i + 1].y) / 2;
                        if (typeof viewCtx.quadraticCurveTo === 'function') {
                            viewCtx.quadraticCurveTo(leftPts[i].x, leftPts[i].y, mx, my);
                        } else {
                            viewCtx.lineTo(mx, my);
                        }
                    }
                    viewCtx.lineTo(leftPts[n - 1].x, leftPts[n - 1].y);

                    // Semicircle arc at the head
                    const headPt = trail[n - 1];
                    const headRadius = maxRadius;
                    const lastDx = trail[n - 1].x - trail[n - 2].x;
                    const lastDy = trail[n - 1].y - trail[n - 2].y;
                    const headAngle = Math.atan2(lastDy, lastDx);
                    if (typeof viewCtx.arc === 'function') {
                        viewCtx.arc(headPt.x, headPt.y, headRadius, headAngle + Math.PI / 2, headAngle - Math.PI / 2, true);
                    }

                    // Backward along right boundary using smooth quadratic curves
                    for (let i = n - 1; i > 0; i--) {
                        const mx = (rightPts[i].x + rightPts[i - 1].x) / 2;
                        const my = (rightPts[i].y + rightPts[i - 1].y) / 2;
                        if (typeof viewCtx.quadraticCurveTo === 'function') {
                            viewCtx.quadraticCurveTo(rightPts[i].x, rightPts[i].y, mx, my);
                        } else {
                            viewCtx.lineTo(mx, my);
                        }
                    }
                    viewCtx.lineTo(rightPts[0].x, rightPts[0].y);

                    // Close at the tail
                    viewCtx.lineTo(trail[0].x, trail[0].y);
                    viewCtx.closePath();

                    viewCtx.fillStyle = fillColor;
                    viewCtx.fill();
                }
                viewCtx.restore();
            }

            // Draw dashed circle cursor ONLY when hovering (not actively dragging/erasing)
            if (!isActivelyErasing && lastActivePosRef.current) {
                viewCtx.beginPath();
                viewCtx.arc(lastActivePosRef.current.x, lastActivePosRef.current.y, eraserWidthRef.current / 2, 0, 2 * Math.PI);
                viewCtx.lineWidth = 1.5 / scale;
                viewCtx.strokeStyle = isInverted ? 'rgba(0, 0, 0, 0.4)' : 'rgba(255, 255, 255, 0.4)';
                viewCtx.setLineDash([4 / scale, 4 / scale]);
                viewCtx.globalCompositeOperation = 'source-over';
                viewCtx.stroke();
                viewCtx.setLineDash([]);
            }
        }

        // Draw selected elements outline/bounding box
        if (selectedElementIds.length > 0) {
            const selBounds = getCombinedSelectedBounds(selectedElementIds, scale);
            if (selBounds) {
                viewCtx.save();
                viewCtx.strokeStyle = '#3b82f6';
                viewCtx.lineWidth = 1.5 / scale;
                viewCtx.setLineDash([4 / scale, 4 / scale]);

                const rectX = selBounds.minX;
                const rectY = selBounds.minY;
                const rectW = selBounds.maxX - selBounds.minX;
                const rectH = selBounds.maxY - selBounds.minY;

                viewCtx.beginPath();
                viewCtx.rect(rectX, rectY, rectW, rectH);
                viewCtx.stroke();

                // Draw resize handles specifically if it's a single image element
                if (selectedElementIds.length === 1) {
                    const singleEl = elementsRef.current.find(e => e.id === selectedElementIds[0]);
                    if (singleEl && singleEl.kind === 'image') {
                        viewCtx.restore(); // Restore dash style to solid for handles
                        viewCtx.save();
                        viewCtx.fillStyle = '#ffffff';
                        viewCtx.strokeStyle = '#3b82f6';
                        viewCtx.lineWidth = 1.5 / scale;

                        const handleSize = 8 / scale;
                        const halfSize = handleSize / 2;

                        const corners = [
                            { x: rectX, y: rectY }, // Top-Left
                            { x: rectX + rectW, y: rectY }, // Top-Right
                            { x: rectX, y: rectY + rectH }, // Bottom-Left
                            { x: rectX + rectW, y: rectY + rectH } // Bottom-Right
                        ];

                        corners.forEach(c => {
                            viewCtx.beginPath();
                            viewCtx.rect(c.x - halfSize, c.y - halfSize, handleSize, handleSize);
                            viewCtx.fill();
                            viewCtx.stroke();
                        });
                    }
                }
                viewCtx.restore();
            }
        }

        // Draw selection outline preview if drawing selection
        if (isDrawing && (
            activeTool === 'solve' || 
            (activeTool === 'select' && isMarqueeSelectingRef.current)
        )) {
            viewCtx.beginPath();
            viewCtx.lineWidth = 1.5 / scale;
            viewCtx.strokeStyle = '#3b82f6';
            viewCtx.setLineDash([5 / scale, 5 / scale]);
            viewCtx.globalCompositeOperation = 'source-over';

            const currentShape = activeTool === 'select' ? selectedSelectionShape : 'lasso';

            if (currentShape === 'rectangle') {
                const sx = startPosRef.current.x;
                const sy = startPosRef.current.y;
                const x = lastActivePosRef.current.x;
                const y = lastActivePosRef.current.y;
                viewCtx.rect(sx, sy, x - sx, y - sy);
                viewCtx.stroke();
            } else if (currentShape === 'lasso' && activeStrokePointsRef.current.length > 1) {
                viewCtx.moveTo(activeStrokePointsRef.current[0].x, activeStrokePointsRef.current[0].y);
                for (let i = 1; i < activeStrokePointsRef.current.length; i++) {
                    viewCtx.lineTo(activeStrokePointsRef.current[i].x, activeStrokePointsRef.current[i].y);
                }
                viewCtx.closePath();
                viewCtx.stroke();
            }
            viewCtx.setLineDash([]);
        }

        // Reset transform back to identity
        viewCtx.setTransform(1, 0, 0, 1, 0, 0);
    }, [isDrawing, selectedShape, activeTool, showGrid, selectedElementIds, selectedSelectionShape, activeTextEdit, getCombinedSelectedBounds]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            localStorage.setItem('solvelq_show_grid', String(showGrid));
        }
        redrawViewCanvas();
    }, [showGrid, redrawViewCanvas]);

    useEffect(() => {
        redrawViewCanvas();
    }, [activeTextEdit, redrawViewCanvas]);

    const cancelGesture = useCallback(() => {
        setIsDrawing(false);
        isDraggingSelectionRef.current = false;
        isMarqueeSelectingRef.current = false;
        isResizingRef.current = false;
        activeResizeHandleRef.current = null;
        resizeInitialElementRef.current = null;
        activeStrokePointsRef.current = [];
        eraserTrailPointsRef.current = [];
        hasDraggedRef.current = false;
        redrawViewCanvas();
    }, [redrawViewCanvas]);

    const setActiveTool = useCallback((toolOrUpdater: React.SetStateAction<'pen' | 'fountain' | 'marker' | 'highlighter' | 'eraser' | 'hand' | 'select' | 'text' | 'solve'>) => {
        setActiveToolState(toolOrUpdater);
        cancelGesture();
    }, [cancelGesture]);

    const setIsEraserWrapped = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
        setActiveTool((prevTool) => {
            const currentIsEraser = prevTool === 'eraser';
            const nextIsEraser = typeof val === 'function' ? val(currentIsEraser) : val;
            return nextIsEraser ? 'eraser' : 'pen';
        });
    }, [setActiveTool]);

    const getWordCoords = useCallback((screenX: number, screenY: number) => {
        const { offsetX, offsetY, scale } = cameraRef.current;
        return {
            x: (screenX - offsetX) / scale,
            y: (screenY - offsetY) / scale
        };
    }, []);

    const saveState = useCallback(() => {
        const state: HistoryState = {
            elements: elementsRef.current.map(cloneCanvasElement),
            bounds: { ...drawBoundsRef.current },
            customOffsets: getCustomOffsets ? { ...getCustomOffsets() } : undefined,
            resultBoundsSnapshot: solvedMoveHooksRef.current?.getResultBoundsSnapshot?.()
        };

        undoStackRef.current.push(state);
        if (undoStackRef.current.length > 50) {
            undoStackRef.current.shift();
        }
        
        redoStackRef.current = [];
        setCanUndo(true);
        setCanRedo(false);
        isCanvasDirtyRef.current = true;
        scheduleAutosave();
    }, [scheduleAutosave, getCustomOffsets]);

    const updateBounds = (x: number, y: number) => {
        if (x < drawBoundsRef.current.minX) drawBoundsRef.current.minX = x;
        if (x > drawBoundsRef.current.maxX) drawBoundsRef.current.maxX = x;
        if (y < drawBoundsRef.current.minY) drawBoundsRef.current.minY = y;
        if (y > drawBoundsRef.current.maxY) drawBoundsRef.current.maxY = y;
    };

    // Handle spacebar tracking for panning on mount
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.code === 'Space') {
                const activeTag = document.activeElement?.tagName.toLowerCase();
                if (activeTag !== 'input' && activeTag !== 'textarea' && document.activeElement?.getAttribute('contenteditable') !== 'true') {
                    e.preventDefault();
                    setIsSpacePressed(true);
                }
            }
        };

        const handleKeyUp = (e: KeyboardEvent) => {
            if (e.code === 'Space') {
                setIsSpacePressed(false);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('keyup', handleKeyUp);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('keyup', handleKeyUp);
        };
    }, []);

    // Set up window resize listener and view canvas initialization
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const updateSize = () => {
            const rect = canvas.getBoundingClientRect();
            setWindowSize({
                width: rect.width || window.innerWidth,
                height: rect.height || window.innerHeight
            });
        };

        // Initialize immediately
        updateSize();

        if (typeof ResizeObserver !== 'undefined') {
            const resizeObserver = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    const { width, height } = entry.contentRect;
                    setWindowSize({
                        width: width || window.innerWidth,
                        height: height || window.innerHeight
                    });
                }
            });
            resizeObserver.observe(canvas);
            return () => {
                resizeObserver.disconnect();
            };
        } else {
            window.addEventListener('resize', updateSize);
            return () => {
                window.removeEventListener('resize', updateSize);
            };
        }
    }, []);

    // Center view once when first mounted and size is set
    const isFirstLayoutRef = useRef(true);
    useEffect(() => {
        if (isFirstLayoutRef.current && windowSize.width > 0) {
            isFirstLayoutRef.current = false;
            const target = getCenteredCamera();
            cameraRef.current = target;
            setCamera(target);
            redrawViewCanvas();
        }
    }, [windowSize, getCenteredCamera, redrawViewCanvas]);

    const onRestoreLiveCanvasRef = useRef(onRestoreLiveCanvas);
    useEffect(() => {
        onRestoreLiveCanvasRef.current = onRestoreLiveCanvas;
    }, [onRestoreLiveCanvas]);

    const redrawViewCanvasRef = useRef(redrawViewCanvas);
    useEffect(() => {
        redrawViewCanvasRef.current = redrawViewCanvas;
    }, [redrawViewCanvas]);

    const applyLoadedCanvasData = useCallback((data: LiveCanvasData) => {
        if (!data) return;
        if (data.elements && data.elements.length > 0) {
            isFirstLayoutRef.current = false;
            elementsRef.current = data.elements.map(cloneCanvasElement);
            setIsCanvasEmpty(false);
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            elementsRef.current.forEach((el) => {
                const bounds = getElementBounds(el);
                if (bounds.minX < minX) minX = bounds.minX;
                if (bounds.maxX > maxX) maxX = bounds.maxX;
                if (bounds.minY < minY) minY = bounds.minY;
                if (bounds.maxY > maxY) maxY = bounds.maxY;
            });
            drawBoundsRef.current = { minX, minY, maxX, maxY };
        } else {
            elementsRef.current = [];
            setIsCanvasEmpty(true);
            drawBoundsRef.current = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        }
        if (data.camera && (data.camera.offsetX !== 0 || data.camera.offsetY !== 0 || data.camera.scale !== 1)) {
            isFirstLayoutRef.current = false;
            cameraRef.current = data.camera;
            setCamera(data.camera);
        } else if (data.elements && data.elements.length > 0 && isFirstLayoutRef.current) {
            isFirstLayoutRef.current = false;
            const viewCanvas = canvasRef.current;
            const width = viewCanvas ? viewCanvas.width : (typeof window !== 'undefined' ? window.innerWidth : 1024);
            const height = viewCanvas ? viewCanvas.height : (typeof window !== 'undefined' ? window.innerHeight : 768);
            const contentCenterX = (drawBoundsRef.current.minX + drawBoundsRef.current.maxX) / 2;
            const contentCenterY = (drawBoundsRef.current.minY + drawBoundsRef.current.maxY) / 2;
            const targetCamera = {
                offsetX: width / 2 - contentCenterX,
                offsetY: height / 2 - contentCenterY,
                scale: 1
            };
            cameraRef.current = targetCamera;
            setCamera(targetCamera);
        }
        redrawViewCanvasRef.current();
        if (onRestoreLiveCanvasRef.current) {
            onRestoreLiveCanvasRef.current(data);
        }
    }, []);

    // Restore live canvas from sessionStorage (if guest) or IndexedDB/Cloud on mount and when activeCanvasId changes
    useEffect(() => {
        let isMounted = true;

        if (isGuest) {
            Promise.resolve().then(() => {
                if (!isMounted) return;
                try {
                    const guestData = loadGuestCanvasData();
                    if (guestData) {
                        applyLoadedCanvasData(guestData);
                    }
                } catch (err) {
                    console.error('Failed to load guest canvas:', err);
                }
                isRestoredRef.current = true;
            });
            return () => {
                isMounted = false;
            };
        }

        // Signed-in user flow: Local-first + Cloud Sync Resolution
        (async () => {
            let localData: LiveCanvasData | null = null;
            try {
                localData = await loadLiveCanvas(activeCanvasId);
                if (!isMounted) return;
                if (localData) {
                    applyLoadedCanvasData(localData);
                }
            } catch (err) {
                console.error('Failed to restore live canvas from local IndexedDB:', err);
            }

            // If we have a real canvas ID, resolve against remote backend
            if (activeCanvasId && activeCanvasId !== DEFAULT_CANVAS_ID && activeCanvasId !== 'guest') {
                try {
                    const remoteDetail = await fetchCanvasDetail(activeCanvasId);
                    if (!isMounted) return;

                    const resolution = resolveLiveCanvasWithRemote(localData, remoteDetail);
                    if (resolution.data && resolution.source === 'remote') {
                        applyLoadedCanvasData(resolution.data);
                        if (resolution.shouldSaveLocal) {
                            await saveLiveCanvas(activeCanvasId, resolution.data);
                        }
                    } else if (resolution.data && resolution.source === 'local' && resolution.shouldPushRemote) {
                        syncLiveCanvasToBackend(activeCanvasId, resolution.data).catch((e) => {
                            console.warn('Deferred sync of local newer canvas to backend:', e);
                        });
                    }
                } catch (remoteErr) {
                    console.warn('Failed to fetch remote canvas detail for sync resolution:', remoteErr);
                }
            }

            if (isMounted) {
                isRestoredRef.current = true;
            }
        })();

        return () => {
            isMounted = false;
        };
    }, [activeCanvasId, isGuest, applyLoadedCanvasData]);

    // Autosave camera pan/zoom changes
    useEffect(() => {
        if (!isRestoredRef.current) return;
        scheduleAutosave();
    }, [camera, scheduleAutosave]);

    // Window beforeunload / visibilitychange persistence
    useEffect(() => {
        const handleBeforeUnload = () => {
            flushLiveCanvasSave();
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                flushLiveCanvasSave();
            }
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            flushLiveCanvasSave();
        };
    }, [flushLiveCanvasSave]);

    useEffect(() => {
        redrawViewCanvas();
    }, [windowSize, redrawViewCanvas]);

    // Attach wheel zoom listener with passive: false option to prevent browser default scroll/zoom
    useEffect(() => {
        const handleWheel = (e: WheelEvent) => {
            const canvas = canvasRef.current;
            if (!canvas) return;

            const targetEl = e.target as HTMLElement;

            // Never intercept wheel events on interactive UI overlays (cards, controls, sidebar, modals, etc.)
            if (
                targetEl.closest('.z-draggable-card') ||
                targetEl.closest('.z-controls') ||
                targetEl.closest('.z-sidebar') ||
                targetEl.closest('.mantine-Modal-root') ||
                targetEl.closest('.mantine-Menu-dropdown')
            ) {
                return;
            }

            const isOnCanvas = targetEl.id === 'canvas';
            if (!isOnCanvas) {
                return; // Do not intercept wheel events on any other non-canvas elements
            }

            e.preventDefault();

            if (e.ctrlKey) {
                // Zoom logic (Mac pinch-to-zoom / Ctrl+scroll)
                const rect = canvas.getBoundingClientRect();
                const cursorX = e.clientX - rect.left;
                const cursorY = e.clientY - rect.top;

                const { offsetX, offsetY, scale } = cameraRef.current;

                const worldCursorX = (cursorX - offsetX) / scale;
                const worldCursorY = (cursorY - offsetY) / scale;

                const delta = -e.deltaY;
                // Much higher zoom sensitivity (0.007) for extremely fast trackpad pinch zoom response
                const zoomSensitivity = 0.007;
                const factor = Math.exp(delta * zoomSensitivity);
                const newScale = Math.min(4, Math.max(0.2, scale * factor));

                const newOffsetX = cursorX - worldCursorX * newScale;
                const newOffsetY = cursorY - worldCursorY * newScale;

                cameraRef.current = {
                    offsetX: newOffsetX,
                    offsetY: newOffsetY,
                    scale: newScale
                };
            } else {
                // Pan logic (Mac two-finger scroll) - use 1.5x multiplier for responsive trackpad scroll
                const panMultiplier = 1.5;
                cameraRef.current = {
                    ...cameraRef.current,
                    offsetX: cameraRef.current.offsetX - e.deltaX * panMultiplier,
                    offsetY: cameraRef.current.offsetY - e.deltaY * panMultiplier
                };
            }
            setCamera({ ...cameraRef.current });
            redrawViewCanvas();
        };

        window.addEventListener('wheel', handleWheel, { passive: false });
        return () => {
            window.removeEventListener('wheel', handleWheel);
        };
    }, [redrawViewCanvas]);

    const resetCanvas = useCallback(() => {
        if (autosaveTimerRef.current) {
            clearTimeout(autosaveTimerRef.current);
            autosaveTimerRef.current = null;
        }
        if (isGuestRef.current) {
            clearGuestCanvasData();
        } else {
            clearLiveCanvas(activeCanvasIdRef.current).catch(console.error);
        }

        isCanvasDirtyRef.current = false;
        elementsRef.current = [];
        setSelectedElementIds([]);
        eraserTrailPointsRef.current = [];
        drawBoundsRef.current = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        setIsCanvasEmpty(true);
        undoStackRef.current = [];
        redoStackRef.current = [];
        setCanUndo(false);
        setCanRedo(false);

        // Reset camera transform back to centered layout
        const target = getCenteredCamera();
        cameraRef.current = target;
        setCamera(target);

        redrawViewCanvas();
    }, [getCenteredCamera, redrawViewCanvas]);

    const getActiveResizeHandle = (worldX: number, worldY: number, scale: number) => {
        if (selectedElementIds.length !== 1) return null;
        const el = elementsRef.current.find(e => e.id === selectedElementIds[0]);
        if (!el || el.kind !== 'image') return null;

        const pad = 6 / scale;
        const x = el.x - pad;
        const y = el.y - pad;
        const w = el.width + 2 * pad;
        const h = el.height + 2 * pad;

        const corners = {
            topLeft: { x: x, y: y },
            topRight: { x: x + w, y: y },
            bottomLeft: { x: x, y: y + h },
            bottomRight: { x: x + w, y: y + h }
        };

        const threshold = 12 / scale; // 24px hit area
        for (const [name, pt] of Object.entries(corners)) {
            if (Math.abs(worldX - pt.x) <= threshold && Math.abs(worldY - pt.y) <= threshold) {
                return name as 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
            }
        }
        return null;
    };

    const performResize = (worldX: number, worldY: number, shiftKey: boolean) => {
        if (!isResizingRef.current || !resizeInitialElementRef.current || !activeResizeHandleRef.current) return;
        const el = resizeInitialElementRef.current;
        const handle = activeResizeHandleRef.current;
        const anchor = resizeAnchorRef.current;

        // Opposite corner vector
        let cx0 = el.x;
        let cy0 = el.y;
        if (handle === 'topLeft') {
            cx0 = el.x;
            cy0 = el.y;
        } else if (handle === 'topRight') {
            cx0 = el.x + el.width;
            cy0 = el.y;
        } else if (handle === 'bottomLeft') {
            cx0 = el.x;
            cy0 = el.y + el.height;
        } else if (handle === 'bottomRight') {
            cx0 = el.x + el.width;
            cy0 = el.y + el.height;
        }

        const D = { x: cx0 - anchor.x, y: cy0 - anchor.y };
        const lenSq = D.x * D.x + D.y * D.y;

        let w = el.width;
        let h = el.height;
        let newX = el.x;
        let newY = el.y;

        const minDim = 20;

        if (lenSq > 0) {
            if (shiftKey) {
                // Free distortion
                if (handle === 'bottomRight') {
                    w = Math.max(minDim, worldX - anchor.x);
                    h = Math.max(minDim, worldY - anchor.y);
                    newX = anchor.x;
                    newY = anchor.y;
                } else if (handle === 'bottomLeft') {
                    w = Math.max(minDim, anchor.x - worldX);
                    h = Math.max(minDim, worldY - anchor.y);
                    newX = anchor.x - w;
                    newY = anchor.y;
                } else if (handle === 'topRight') {
                    w = Math.max(minDim, worldX - anchor.x);
                    h = Math.max(minDim, anchor.y - worldY);
                    newX = anchor.x;
                    newY = anchor.y - h;
                } else if (handle === 'topLeft') {
                    w = Math.max(minDim, anchor.x - worldX);
                    h = Math.max(minDim, anchor.y - worldY);
                    newX = anchor.x - w;
                    newY = anchor.y - h;
                }
            } else {
                // Lock aspect ratio
                const V = { x: worldX - anchor.x, y: worldY - anchor.y };
                const scaleFactor = (V.x * D.x + V.y * D.y) / lenSq;
                const minScale = Math.max(minDim / el.width, minDim / el.height);
                const finalScale = Math.max(minScale, scaleFactor);

                w = el.width * finalScale;
                h = el.height * finalScale;

                if (handle === 'bottomRight') {
                    newX = anchor.x;
                    newY = anchor.y;
                } else if (handle === 'topLeft') {
                    newX = anchor.x - w;
                    newY = anchor.y - h;
                } else if (handle === 'topRight') {
                    newX = anchor.x;
                    newY = anchor.y - h;
                } else if (handle === 'bottomLeft') {
                    newX = anchor.x - w;
                    newY = anchor.y;
                }
            }

            elementsRef.current = elementsRef.current.map(item => {
                if (item.id === el.id) {
                    return {
                        ...item,
                        x: newX,
                        y: newY,
                        width: w,
                        height: h
                    } as CanvasElement;
                }
                return item;
            });
        }
    };

    const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        if (activeTool === 'text') {
            return;
        }

        if (isSpacePressed || e.button === 1 || activeTool === 'hand') {
            isPanningRef.current = true;
            setIsPanning(true);
            panStartRef.current = { x: e.clientX, y: e.clientY };
            panOffsetStartRef.current = { x: cameraRef.current.offsetX, y: cameraRef.current.offsetY };
            return;
        }

        const rect = canvas.getBoundingClientRect();
        const screenX = e.clientX - rect.left;
        const screenY = e.clientY - rect.top;
        const worldPos = getWordCoords(screenX, screenY);

        if (activeTool === 'select') {
            const handle = getActiveResizeHandle(worldPos.x, worldPos.y, cameraRef.current.scale);
            if (handle) {
                const el = elementsRef.current.find(item => item.id === selectedElementIds[0]) as ImageElement;
                isResizingRef.current = true;
                activeResizeHandleRef.current = handle;
                resizeInitialElementRef.current = cloneCanvasElement(el) as ImageElement;
                resizeStartPosRef.current = { x: worldPos.x, y: worldPos.y };

                let anchorX = el.x;
                let anchorY = el.y;
                if (handle === 'topLeft') {
                    anchorX = el.x + el.width;
                    anchorY = el.y + el.height;
                } else if (handle === 'topRight') {
                    anchorX = el.x;
                    anchorY = el.y + el.height;
                } else if (handle === 'bottomLeft') {
                    anchorX = el.x + el.width;
                    anchorY = el.y;
                } else if (handle === 'bottomRight') {
                    anchorX = el.x;
                    anchorY = el.y;
                }
                resizeAnchorRef.current = { x: anchorX, y: anchorY };
                setIsDrawing(true);
                redrawViewCanvas();
                return;
            }

            // Calculate consolidated bounding box of currently selected elements
            const selectedBounds = getCombinedSelectedBounds(selectedElementIds, cameraRef.current.scale);

            const clickInSelectionBox = selectedBounds && 
                worldPos.x >= selectedBounds.minX && worldPos.x <= selectedBounds.maxX &&
                worldPos.y >= selectedBounds.minY && worldPos.y <= selectedBounds.maxY;

            const clickedEl = getElementAtPosition(worldPos.x, worldPos.y, elementsRef.current);
            const customBounds = getCustomSelectableBounds ? getCustomSelectableBounds() : [];
            const clickedCustom = customBounds.find(c =>
                worldPos.x >= c.bounds.minX && worldPos.x <= c.bounds.maxX &&
                worldPos.y >= c.bounds.minY && worldPos.y <= c.bounds.maxY
            );

            if (clickInSelectionBox || clickedEl || clickedCustom) {
                // If clicked an element that is NOT in the selection, and shift is not pressed, select only that element
                let nextSelection = selectedElementIds;
                const targetId = clickedEl?.id || clickedCustom?.id;
                if (targetId && !selectedElementIds.includes(targetId)) {
                    nextSelection = e.shiftKey
                        ? [...selectedElementIds, targetId]
                        : [targetId];
                }

                setSelectedElementIds(nextSelection);
                isDraggingSelectionRef.current = true;
                hasDraggedRef.current = false;
                startPosRef.current = { x: worldPos.x, y: worldPos.y };

                const movedEls = elementsRef.current.filter(el => nextSelection.includes(el.id));
                dragStartPositionsRef.current = new Map(
                    movedEls.map(el => [el.id, cloneCanvasElement(el)])
                );
                solvedMoveHooksRef.current?.onElementsMoveStart?.(movedEls, elementsRef.current);

                const customIds = nextSelection.filter(id => !elementsRef.current.some(el => el.id === id));
                if (customIds.length > 0) {
                    onCustomSelectionStart?.(customIds);
                }
            } else {
                if (!e.shiftKey) {
                    setSelectedElementIds([]);
                }
                isMarqueeSelectingRef.current = true;
                hasDraggedRef.current = false;
                startPosRef.current = { x: worldPos.x, y: worldPos.y };
                lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };
                activeStrokePointsRef.current = [{ x: worldPos.x, y: worldPos.y, timestamp: Date.now() }];
            }
            setIsDrawing(true);
            redrawViewCanvas();
            return;
        }

        if (activeTool === 'solve') {
            setIsDrawing(true);
            lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };
            startPosRef.current = { x: worldPos.x, y: worldPos.y };
            activeStrokePointsRef.current = [{ x: worldPos.x, y: worldPos.y, timestamp: Date.now() }];
            redrawViewCanvas();
            return;
        }

        if (activeTool === 'eraser') {
            saveState();
            setIsDrawing(true);
            lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };
            eraserTrailPointsRef.current = [{ x: worldPos.x, y: worldPos.y, timestamp: Date.now() }];
            const eraserRadius = eraserWidthRef.current / 2;
            const originalLength = elementsRef.current.length;
            elementsRef.current = elementsRef.current.filter(el => !hitTestElement(worldPos.x, worldPos.y, el, eraserRadius));
            if (elementsRef.current.length !== originalLength) {
                setIsCanvasEmpty(elementsRef.current.length === 0);
            }
            redrawViewCanvas();
            return;
        }

        saveState();
        setIsDrawing(true);
        setIsCanvasEmpty(false);

        lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };
        if (selectedShape === 'freehand') {
            activeStrokePointsRef.current = [{ x: worldPos.x, y: worldPos.y, timestamp: Date.now() }];
        } else {
            startPosRef.current = { x: worldPos.x, y: worldPos.y };
        }
        redrawViewCanvas();
    };

    const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        if (isPanningRef.current) {
            const dx = e.clientX - panStartRef.current.x;
            const dy = e.clientY - panStartRef.current.y;
            cameraRef.current.offsetX = panOffsetStartRef.current.x + dx;
            cameraRef.current.offsetY = panOffsetStartRef.current.y + dy;
            setCamera({ ...cameraRef.current });
            setCanvasCursor('grabbing');
            redrawViewCanvas();
            return;
        }

        if (isDrawing && e.buttons === 0) {
            cancelGesture();
            return;
        }

        if (!isDrawing && activeTool !== 'eraser' && activeTool !== 'select') return;

        const rect = canvas.getBoundingClientRect();
        const screenX = e.clientX - rect.left;
        const screenY = e.clientY - rect.top;
        const worldPos = getWordCoords(screenX, screenY);

        lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };

        if (activeTool === 'eraser') {
            if (e.buttons === 1) { // Left button pressed
                const now = Date.now();
                eraserTrailPointsRef.current.push({ x: worldPos.x, y: worldPos.y, timestamp: now });
                eraserTrailPointsRef.current = eraserTrailPointsRef.current.filter(pt => now - pt.timestamp <= 250);

                const eraserRadius = eraserWidthRef.current / 2;
                const originalLength = elementsRef.current.length;
                elementsRef.current = elementsRef.current.filter(el => !hitTestElement(worldPos.x, worldPos.y, el, eraserRadius));
                if (elementsRef.current.length !== originalLength) {
                    setIsCanvasEmpty(elementsRef.current.length === 0);
                }
            } else {
                eraserTrailPointsRef.current = [];
            }
            redrawViewCanvas(); // Always redraw to update eraser cursor preview
            return;
        }

        if (activeTool === 'select') {
            if (isResizingRef.current) {
                if (!hasDraggedRef.current) {
                    saveState();
                    hasDraggedRef.current = true;
                }
                performResize(worldPos.x, worldPos.y, e.shiftKey);
                redrawViewCanvas();
                return;
            }
            if (isDraggingSelectionRef.current) {
                if (!hasDraggedRef.current) {
                    saveState();
                    hasDraggedRef.current = true;
                }
                const dx = worldPos.x - startPosRef.current.x;
                const dy = worldPos.y - startPosRef.current.y;

                elementsRef.current = elementsRef.current.map(el => {
                    const initial = dragStartPositionsRef.current.get(el.id);
                    if (initial) {
                        if (el.kind === 'text' || el.kind === 'image') {
                            const initTextOrImg = initial as any;
                            return { ...el, x: initTextOrImg.x + dx, y: initTextOrImg.y + dy };
                        } else {
                            return {
                                ...el,
                                bounds: undefined,
                                points: (initial as Stroke).points.map(pt => ({
                                    ...pt,
                                    x: pt.x + dx,
                                    y: pt.y + dy
                                }))
                            };
                        }
                    }
                    return el;
                });

                solvedMoveHooksRef.current?.onElementsMove?.(dx, dy, false);

                const customIds = selectedElementIds.filter(id => !elementsRef.current.some(el => el.id === id));
                if (customIds.length > 0) {
                    onCustomSelectionMove?.(customIds, dx, dy, false);
                }

                setCanvasCursor('move');
            } else if (isMarqueeSelectingRef.current) {
                hasDraggedRef.current = true;
                if (selectedSelectionShape === 'lasso') {
                    activeStrokePointsRef.current.push({ x: worldPos.x, y: worldPos.y, timestamp: Date.now() });
                }
                setCanvasCursor('default');
            } else {
                // Check if hovering over selection resize handles of a selected image
                const handle = getActiveResizeHandle(worldPos.x, worldPos.y, cameraRef.current.scale);
                if (handle === 'topLeft' || handle === 'bottomRight') {
                    setCanvasCursor('nwse-resize');
                    redrawViewCanvas();
                    return;
                } else if (handle === 'topRight' || handle === 'bottomLeft') {
                    setCanvasCursor('nesw-resize');
                    redrawViewCanvas();
                    return;
                }

                // Just hovering - change cursor to 4-arrow move cursor if hovering inside selection box or over any element
                const selectedBounds = getCombinedSelectedBounds(selectedElementIds, cameraRef.current.scale);

                const hoverInSelectionBox = selectedBounds && 
                    worldPos.x >= selectedBounds.minX && worldPos.x <= selectedBounds.maxX &&
                    worldPos.y >= selectedBounds.minY && worldPos.y <= selectedBounds.maxY;

                const hoveredEl = getElementAtPosition(worldPos.x, worldPos.y, elementsRef.current);
                const customBounds = getCustomSelectableBounds ? getCustomSelectableBounds() : [];
                const hoveredCustom = customBounds.find(c =>
                    worldPos.x >= c.bounds.minX && worldPos.x <= c.bounds.maxX &&
                    worldPos.y >= c.bounds.minY && worldPos.y <= c.bounds.maxY
                );

                if (hoverInSelectionBox || hoveredEl || hoveredCustom) {
                    setCanvasCursor('move');
                } else {
                    setCanvasCursor('default');
                }
            }
            redrawViewCanvas();
            return;
        }

        if (!isDrawing) return;

        if (activeTool === 'solve') {
            activeStrokePointsRef.current.push({ x: worldPos.x, y: worldPos.y, timestamp: Date.now() });
            redrawViewCanvas();
            return;
        }

        if (selectedShape === 'freehand') {
            const isFreehandPen = ['pen', 'fountain', 'marker'].includes(activeTool);
            if (e.shiftKey && isFreehandPen && activeStrokePointsRef.current.length > 0) {
                const startPt = activeStrokePointsRef.current[0];
                activeStrokePointsRef.current = [
                    startPt,
                    { x: worldPos.x, y: worldPos.y, timestamp: Date.now() }
                ];
            } else {
                activeStrokePointsRef.current.push({ x: worldPos.x, y: worldPos.y, timestamp: Date.now() });
            }
        }
        redrawViewCanvas();
    };

    const stopDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
        if (isPanningRef.current) {
            isPanningRef.current = false;
            setIsPanning(false);
            return;
        }

        if (activeTool === 'select') {
            if (isResizingRef.current) {
                isResizingRef.current = false;
                activeResizeHandleRef.current = null;
                resizeInitialElementRef.current = null;
                setIsDrawing(false);
            } else if (isDraggingSelectionRef.current) {
                isDraggingSelectionRef.current = false;
                if (hasDraggedRef.current) {
                    const canvas = canvasRef.current;
                    if (canvas) {
                        const rect = canvas.getBoundingClientRect();
                        const screenX = e.clientX - rect.left;
                        const screenY = e.clientY - rect.top;
                        const worldPos = getWordCoords(screenX, screenY);
                        const dx = worldPos.x - startPosRef.current.x;
                        const dy = worldPos.y - startPosRef.current.y;
                        solvedMoveHooksRef.current?.onElementsMove?.(dx, dy, true);
                        const customIds = selectedElementIds.filter(id => !elementsRef.current.some(el => el.id === id));
                        if (customIds.length > 0) {
                            onCustomSelectionMove?.(customIds, dx, dy, true);
                        }
                    }
                    scheduleAutosave();
                } else {
                    const canvas = canvasRef.current;
                    if (canvas) {
                        const rect = canvas.getBoundingClientRect();
                        const screenX = e.clientX - rect.left;
                        const screenY = e.clientY - rect.top;
                        const worldPos = getWordCoords(screenX, screenY);
                        const clickedEl = getElementAtPosition(worldPos.x, worldPos.y, elementsRef.current);
                        if (clickedEl && clickedEl.kind === 'text') {
                            setActiveTextEdit({
                                id: clickedEl.id,
                                x: clickedEl.x,
                                y: clickedEl.y,
                                text: clickedEl.text,
                                fontSize: clickedEl.fontSize,
                                color: clickedEl.color,
                                isNew: false
                            });
                        }
                    }
                }
            } else if (isMarqueeSelectingRef.current) {
                isMarqueeSelectingRef.current = false;
                const canvas = canvasRef.current;
                if (canvas && hasDraggedRef.current) {
                    const rect = canvas.getBoundingClientRect();
                    const screenX = e.clientX - rect.left;
                    const screenY = e.clientY - rect.top;
                    const worldPos = getWordCoords(screenX, screenY);

                    let boundary: any;
                    if (selectedSelectionShape === 'rectangle') {
                        boundary = {
                            minX: Math.min(startPosRef.current.x, worldPos.x),
                            maxX: Math.max(startPosRef.current.x, worldPos.x),
                            minY: Math.min(startPosRef.current.y, worldPos.y),
                            maxY: Math.max(startPosRef.current.y, worldPos.y)
                        };
                    } else {
                        boundary = [...activeStrokePointsRef.current];
                    }

                    const newlySelected = getElementsInSelection(elementsRef.current, boundary, selectedSelectionShape);
                    const customBounds = getCustomSelectableBounds ? getCustomSelectableBounds() : [];
                    for (const custom of customBounds) {
                        const center = {
                            x: (custom.bounds.minX + custom.bounds.maxX) / 2,
                            y: (custom.bounds.minY + custom.bounds.maxY) / 2
                        };
                        if (selectedSelectionShape === 'rectangle') {
                            const b = boundary as { minX: number; maxX: number; minY: number; maxY: number };
                            const intersects = !(
                                custom.bounds.maxX < b.minX ||
                                custom.bounds.minX > b.maxX ||
                                custom.bounds.maxY < b.minY ||
                                custom.bounds.minY > b.maxY
                            );
                            if (intersects) {
                                newlySelected.push(custom.id);
                            }
                        } else if (selectedSelectionShape === 'lasso') {
                            const polygon = boundary as { x: number; y: number }[];
                            if (polygon.length >= 3) {
                                const pointsToCheck = [
                                    center,
                                    { x: custom.bounds.minX, y: custom.bounds.minY },
                                    { x: custom.bounds.maxX, y: custom.bounds.minY },
                                    { x: custom.bounds.maxX, y: custom.bounds.maxY },
                                    { x: custom.bounds.minX, y: custom.bounds.maxY },
                                ];
                                if (pointsToCheck.some(pt => isPointInPolygon(pt.x, pt.y, polygon))) {
                                    newlySelected.push(custom.id);
                                }
                            }
                        }
                    }
                    setSelectedElementIds(newlySelected);
                }
                activeStrokePointsRef.current = [];
            }
            setIsDrawing(false);
            redrawViewCanvas();
            return;
        }

        if (activeTool === 'solve' && e?.type === 'mouseout') {
            cancelGesture();
            return;
        }

        if (!isDrawing) return;
        setIsDrawing(false);

        if (activeTool === 'eraser') {
            eraserTrailPointsRef.current = [];
            activeStrokePointsRef.current = [];
            redrawViewCanvas();
            return;
        }

        const canvas = canvasRef.current;

        if (activeTool === 'solve') {
            if (canvas) {
                const points = [...activeStrokePointsRef.current];

                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                points.forEach(pt => {
                    if (pt.x < minX) minX = pt.x;
                    if (pt.x > maxX) maxX = pt.x;
                    if (pt.y < minY) minY = pt.y;
                    if (pt.y > maxY) maxY = pt.y;
                });

                if (points.length > 0 && maxX - minX > 5 && maxY - minY > 5) {
                    onSelectionSolve?.({
                        type: 'lasso',
                        points,
                        bounds: { minX, minY, maxX, maxY }
                    });
                }
            }
            activeStrokePointsRef.current = [];
            redrawViewCanvas();
            return;
        }

        if (canvas) {
            const rect = canvas.getBoundingClientRect();
            const screenX = e.clientX - rect.left;
            const screenY = e.clientY - rect.top;
            const worldPos = getWordCoords(screenX, screenY);

            const x = worldPos.x;
            const y = worldPos.y;
            const sx = startPosRef.current.x;
            const sy = startPosRef.current.y;

            const newPoints = selectedShape === 'freehand'
                ? [...activeStrokePointsRef.current]
                : [{ x: sx, y: sy, timestamp: Date.now() }, { x, y, timestamp: Date.now() }];

            if (newPoints.length > 0) {
                const newStroke: CanvasElement = {
                    kind: 'stroke',
                    id: generateUUID(),
                    tool: selectedShape === 'freehand' ? activeTool as any : (selectedShape === 'rectangle' ? 'rect' : selectedShape as any),
                    color: colorRef.current,
                    width: strokeWidthRef.current,
                    opacity: strokeOpacityRef.current,
                    points: newPoints
                };

                elementsRef.current.push(newStroke);
                newPoints.forEach(pt => updateBounds(pt.x, pt.y));
                setIsCanvasEmpty(false);
                scheduleAutosave();
            }
        }
        activeStrokePointsRef.current = [];
        redrawViewCanvas();
    };

    const getTouchPos = (e: React.TouchEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return { x: 0, y: 0 };
        const rect = canvas.getBoundingClientRect();
        const touch = e.touches[0] || e.changedTouches[0];
        return {
            x: touch.clientX - rect.left,
            y: touch.clientY - rect.top
        };
    };

    const startDrawingTouch = (e: React.TouchEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        if (activeTool === 'text') {
            return;
        }

        if (e.touches.length === 2) {
            isPanningRef.current = true;
            setIsPanning(true);
            isPinchingRef.current = true;
            setIsDrawing(false);

            const p1 = e.touches[0];
            const p2 = e.touches[1];
            touchStartDistRef.current = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
            
            const rect = canvas.getBoundingClientRect();
            touchStartMidRef.current = {
                x: (p1.clientX + p2.clientX) / 2 - rect.left,
                y: (p1.clientY + p2.clientY) / 2 - rect.top
            };
            touchStartCameraRef.current = { ...cameraRef.current };
            return;
        }

        if (isSpacePressed || activeTool === 'hand') {
            isPanningRef.current = true;
            setIsPanning(true);
            panStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            panOffsetStartRef.current = { x: cameraRef.current.offsetX, y: cameraRef.current.offsetY };
            return;
        }

        const pos = getTouchPos(e);
        const worldPos = getWordCoords(pos.x, pos.y);

        if (activeTool === 'select') {
            const handle = getActiveResizeHandle(worldPos.x, worldPos.y, cameraRef.current.scale);
            if (handle) {
                const el = elementsRef.current.find(item => item.id === selectedElementIds[0]) as ImageElement;
                isResizingRef.current = true;
                activeResizeHandleRef.current = handle;
                resizeInitialElementRef.current = cloneCanvasElement(el) as ImageElement;
                resizeStartPosRef.current = { x: worldPos.x, y: worldPos.y };

                let anchorX = el.x;
                let anchorY = el.y;
                if (handle === 'topLeft') {
                    anchorX = el.x + el.width;
                    anchorY = el.y + el.height;
                } else if (handle === 'topRight') {
                    anchorX = el.x;
                    anchorY = el.y + el.height;
                } else if (handle === 'bottomLeft') {
                    anchorX = el.x + el.width;
                    anchorY = el.y;
                } else if (handle === 'bottomRight') {
                    anchorX = el.x;
                    anchorY = el.y;
                }
                resizeAnchorRef.current = { x: anchorX, y: anchorY };
                setIsDrawing(true);
                redrawViewCanvas();
                return;
            }

            // Calculate consolidated bounding box of currently selected elements
            const selectedBounds = getCombinedSelectedBounds(selectedElementIds, cameraRef.current.scale);

            const clickInSelectionBox = selectedBounds && 
                worldPos.x >= selectedBounds.minX && worldPos.x <= selectedBounds.maxX &&
                worldPos.y >= selectedBounds.minY && worldPos.y <= selectedBounds.maxY;

            const clickedEl = getElementAtPosition(worldPos.x, worldPos.y, elementsRef.current);
            const customBounds = getCustomSelectableBounds ? getCustomSelectableBounds() : [];
            const clickedCustom = customBounds.find(c =>
                worldPos.x >= c.bounds.minX && worldPos.x <= c.bounds.maxX &&
                worldPos.y >= c.bounds.minY && worldPos.y <= c.bounds.maxY
            );

            if (clickInSelectionBox || clickedEl || clickedCustom) {
                // If clicked an element that is NOT in the selection, and shift is not pressed, select only that element
                let nextSelection = selectedElementIds;
                const targetId = clickedEl?.id || clickedCustom?.id;
                if (targetId && !selectedElementIds.includes(targetId)) {
                    // Touch events do not have shiftKey natively on the touch event, check if supported or fallback
                    const hasShift = (e as any).shiftKey;
                    nextSelection = hasShift
                        ? [...selectedElementIds, targetId]
                        : [targetId];
                }

                setSelectedElementIds(nextSelection);
                isDraggingSelectionRef.current = true;
                hasDraggedRef.current = false;
                startPosRef.current = { x: worldPos.x, y: worldPos.y };

                const movedEls = elementsRef.current.filter(el => nextSelection.includes(el.id));
                dragStartPositionsRef.current = new Map(
                    movedEls.map(el => [el.id, cloneCanvasElement(el)])
                );
                solvedMoveHooksRef.current?.onElementsMoveStart?.(movedEls, elementsRef.current);

                const customIds = nextSelection.filter(id => !elementsRef.current.some(el => el.id === id));
                if (customIds.length > 0) {
                    onCustomSelectionStart?.(customIds);
                }
            } else {
                const hasShift = (e as any).shiftKey;
                if (!hasShift) {
                    setSelectedElementIds([]);
                }
                isMarqueeSelectingRef.current = true;
                hasDraggedRef.current = false;
                startPosRef.current = { x: worldPos.x, y: worldPos.y };
                lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };
                activeStrokePointsRef.current = [{ x: worldPos.x, y: worldPos.y, timestamp: Date.now() }];
            }
            setIsDrawing(true);
            redrawViewCanvas();
            return;
        }

        if (activeTool === 'solve') {
            setIsDrawing(true);
            lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };
            startPosRef.current = { x: worldPos.x, y: worldPos.y };
            activeStrokePointsRef.current = [{ x: worldPos.x, y: worldPos.y, timestamp: Date.now() }];
            redrawViewCanvas();
            return;
        }

        if (activeTool === 'eraser') {
            saveState();
            setIsDrawing(true);
            lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };
            eraserTrailPointsRef.current = [{ x: worldPos.x, y: worldPos.y, timestamp: Date.now() }];
            const eraserRadius = eraserWidthRef.current / 2;
            const originalLength = elementsRef.current.length;
            elementsRef.current = elementsRef.current.filter(el => !hitTestElement(worldPos.x, worldPos.y, el, eraserRadius));
            if (elementsRef.current.length !== originalLength) {
                setIsCanvasEmpty(elementsRef.current.length === 0);
            }
            redrawViewCanvas();
            return;
        }

        saveState();
        setIsDrawing(true);
        setIsCanvasEmpty(false);

        lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };
        if (selectedShape === 'freehand') {
            activeStrokePointsRef.current = [{ x: worldPos.x, y: worldPos.y, timestamp: Date.now() }];
        } else {
            startPosRef.current = { x: worldPos.x, y: worldPos.y };
        }
        redrawViewCanvas();
    };

    const drawTouch = (e: React.TouchEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        if (e.touches.length === 2 && isPinchingRef.current) {
            const p1 = e.touches[0];
            const p2 = e.touches[1];
            const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
            const rect = canvas.getBoundingClientRect();
            const midX = (p1.clientX + p2.clientX) / 2 - rect.left;
            const midY = (p1.clientY + p2.clientY) / 2 - rect.top;

            const ratio = dist / touchStartDistRef.current;
            const newScale = Math.min(4, Math.max(0.2, touchStartCameraRef.current.scale * ratio));

            const worldMidX = (touchStartMidRef.current.x - touchStartCameraRef.current.offsetX) / touchStartCameraRef.current.scale;
            const worldMidY = (touchStartMidRef.current.y - touchStartCameraRef.current.offsetY) / touchStartCameraRef.current.scale;

            cameraRef.current = {
                scale: newScale,
                offsetX: midX - worldMidX * newScale,
                offsetY: midY - worldMidY * newScale
            };
            setCamera({ ...cameraRef.current });
            redrawViewCanvas();
            return;
        }

        if (isPanningRef.current && e.touches.length === 1) {
            const dx = e.touches[0].clientX - panStartRef.current.x;
            const dy = e.touches[0].clientY - panStartRef.current.y;
            cameraRef.current.offsetX = panOffsetStartRef.current.x + dx;
            cameraRef.current.offsetY = panOffsetStartRef.current.y + dy;
            setCamera({ ...cameraRef.current });
            redrawViewCanvas();
            return;
        }

        if (!isDrawing && activeTool !== 'eraser') return;

        const pos = getTouchPos(e);
        const worldPos = getWordCoords(pos.x, pos.y);

        lastActivePosRef.current = { x: worldPos.x, y: worldPos.y };

        if (activeTool === 'eraser') {
            const now = Date.now();
            eraserTrailPointsRef.current.push({ x: worldPos.x, y: worldPos.y, timestamp: now });
            eraserTrailPointsRef.current = eraserTrailPointsRef.current.filter(pt => now - pt.timestamp <= 250);

            const eraserRadius = eraserWidthRef.current / 2;
            const originalLength = elementsRef.current.length;
            elementsRef.current = elementsRef.current.filter(el => !hitTestElement(worldPos.x, worldPos.y, el, eraserRadius));
            if (elementsRef.current.length !== originalLength) {
                setIsCanvasEmpty(elementsRef.current.length === 0);
            }
            redrawViewCanvas(); // Always redraw to update eraser cursor preview
            return;
        }

        if (activeTool === 'select') {
            if (isResizingRef.current) {
                if (!hasDraggedRef.current) {
                    saveState();
                    hasDraggedRef.current = true;
                }
                performResize(worldPos.x, worldPos.y, (e as any).shiftKey);
                redrawViewCanvas();
                return;
            }
            if (isDraggingSelectionRef.current) {
                if (!hasDraggedRef.current) {
                    saveState();
                    hasDraggedRef.current = true;
                }
                const dx = worldPos.x - startPosRef.current.x;
                const dy = worldPos.y - startPosRef.current.y;

                elementsRef.current = elementsRef.current.map(el => {
                    const initial = dragStartPositionsRef.current.get(el.id);
                    if (initial) {
                        if (el.kind === 'text' || el.kind === 'image') {
                            const initTextOrImg = initial as any;
                            return { ...el, x: initTextOrImg.x + dx, y: initTextOrImg.y + dy };
                        } else {
                            return {
                                ...el,
                                bounds: undefined,
                                points: (initial as Stroke).points.map(pt => ({
                                    ...pt,
                                    x: pt.x + dx,
                                    y: pt.y + dy
                                }))
                            };
                        }
                    }
                    return el;
                });

                solvedMoveHooksRef.current?.onElementsMove?.(dx, dy, false);

                const customIds = selectedElementIds.filter(id => !elementsRef.current.some(el => el.id === id));
                if (customIds.length > 0) {
                    onCustomSelectionMove?.(customIds, dx, dy, false);
                }
            } else if (isMarqueeSelectingRef.current) {
                hasDraggedRef.current = true;
                if (selectedSelectionShape === 'lasso') {
                    activeStrokePointsRef.current.push({ x: worldPos.x, y: worldPos.y, timestamp: Date.now() });
                }
            }
            redrawViewCanvas();
            return;
        }

        if (!isDrawing) return;

        if (activeTool === 'solve') {
            activeStrokePointsRef.current.push({ x: worldPos.x, y: worldPos.y, timestamp: Date.now() });
            redrawViewCanvas();
            return;
        }

        if (selectedShape === 'freehand') {
            const isFreehandPen = ['pen', 'fountain', 'marker'].includes(activeTool);
            if (e.shiftKey && isFreehandPen && activeStrokePointsRef.current.length > 0) {
                const startPt = activeStrokePointsRef.current[0];
                activeStrokePointsRef.current = [
                    startPt,
                    { x: worldPos.x, y: worldPos.y, timestamp: Date.now() }
                ];
            } else {
                activeStrokePointsRef.current.push({ x: worldPos.x, y: worldPos.y, timestamp: Date.now() });
            }
        }
        redrawViewCanvas();
    };

    const stopDrawingTouch = (e: React.TouchEvent<HTMLCanvasElement>) => {
        if (isPinchingRef.current) {
            if (e.touches.length < 2) {
                isPinchingRef.current = false;
            }
            if (e.touches.length === 0) {
                isPanningRef.current = false;
                setIsPanning(false);
            }
            return;
        }

        if (isPanningRef.current) {
            if (e.touches.length === 0) {
                isPanningRef.current = false;
                setIsPanning(false);
            }
            return;
        }

        if (activeTool === 'select') {
            if (isResizingRef.current) {
                isResizingRef.current = false;
                activeResizeHandleRef.current = null;
                resizeInitialElementRef.current = null;
                setIsDrawing(false);
            } else if (isDraggingSelectionRef.current) {
                isDraggingSelectionRef.current = false;
                if (hasDraggedRef.current) {
                    const canvas = canvasRef.current;
                    if (canvas) {
                        const pos = getTouchPos(e);
                        const worldPos = getWordCoords(pos.x, pos.y);
                        const dx = worldPos.x - startPosRef.current.x;
                        const dy = worldPos.y - startPosRef.current.y;
                        solvedMoveHooksRef.current?.onElementsMove?.(dx, dy, true);
                        const customIds = selectedElementIds.filter(id => !elementsRef.current.some(el => el.id === id));
                        if (customIds.length > 0) {
                            onCustomSelectionMove?.(customIds, dx, dy, true);
                        }
                    }
                    scheduleAutosave();
                } else {
                    const canvas = canvasRef.current;
                    if (canvas) {
                        const pos = getTouchPos(e);
                        const worldPos = getWordCoords(pos.x, pos.y);
                        const clickedEl = getElementAtPosition(worldPos.x, worldPos.y, elementsRef.current);
                        if (clickedEl && clickedEl.kind === 'text') {
                            setActiveTextEdit({
                                id: clickedEl.id,
                                x: clickedEl.x,
                                y: clickedEl.y,
                                text: clickedEl.text,
                                fontSize: clickedEl.fontSize,
                                color: clickedEl.color,
                                isNew: false
                            });
                        }
                    }
                }
            } else if (isMarqueeSelectingRef.current) {
                isMarqueeSelectingRef.current = false;
                const canvas = canvasRef.current;
                if (canvas && hasDraggedRef.current) {
                    const pos = getTouchPos(e);
                    const worldPos = getWordCoords(pos.x, pos.y);

                    let boundary: any;
                    if (selectedSelectionShape === 'rectangle') {
                        boundary = {
                            minX: Math.min(startPosRef.current.x, worldPos.x),
                            maxX: Math.max(startPosRef.current.x, worldPos.x),
                            minY: Math.min(startPosRef.current.y, worldPos.y),
                            maxY: Math.max(startPosRef.current.y, worldPos.y)
                        };
                    } else {
                        boundary = [...activeStrokePointsRef.current];
                    }

                    const newlySelected = getElementsInSelection(elementsRef.current, boundary, selectedSelectionShape);
                    const customBounds = getCustomSelectableBounds ? getCustomSelectableBounds() : [];
                    for (const custom of customBounds) {
                        const center = {
                            x: (custom.bounds.minX + custom.bounds.maxX) / 2,
                            y: (custom.bounds.minY + custom.bounds.maxY) / 2
                        };
                        if (selectedSelectionShape === 'rectangle') {
                            const b = boundary as { minX: number; maxX: number; minY: number; maxY: number };
                            const intersects = !(
                                custom.bounds.maxX < b.minX ||
                                custom.bounds.minX > b.maxX ||
                                custom.bounds.maxY < b.minY ||
                                custom.bounds.minY > b.maxY
                            );
                            if (intersects) {
                                newlySelected.push(custom.id);
                            }
                        } else if (selectedSelectionShape === 'lasso') {
                            const polygon = boundary as { x: number; y: number }[];
                            if (polygon.length >= 3) {
                                const pointsToCheck = [
                                    center,
                                    { x: custom.bounds.minX, y: custom.bounds.minY },
                                    { x: custom.bounds.maxX, y: custom.bounds.minY },
                                    { x: custom.bounds.maxX, y: custom.bounds.maxY },
                                    { x: custom.bounds.minX, y: custom.bounds.maxY },
                                ];
                                if (pointsToCheck.some(pt => isPointInPolygon(pt.x, pt.y, polygon))) {
                                    newlySelected.push(custom.id);
                                }
                            }
                        }
                    }
                    setSelectedElementIds(newlySelected);
                }
                activeStrokePointsRef.current = [];
            }
            setIsDrawing(false);
            redrawViewCanvas();
            return;
        }

        if (activeTool === 'solve' && e?.type === 'mouseout') {
            cancelGesture();
            return;
        }

        if (!isDrawing) return;
        setIsDrawing(false);

        if (activeTool === 'eraser') {
            eraserTrailPointsRef.current = [];
            activeStrokePointsRef.current = [];
            redrawViewCanvas();
            return;
        }

        const canvas = canvasRef.current;

        if (activeTool === 'solve') {
            if (canvas) {
                const points = [...activeStrokePointsRef.current];

                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                points.forEach(pt => {
                    if (pt.x < minX) minX = pt.x;
                    if (pt.x > maxX) maxX = pt.x;
                    if (pt.y < minY) minY = pt.y;
                    if (pt.y > maxY) maxY = pt.y;
                });

                if (points.length > 0 && maxX - minX > 5 && maxY - minY > 5) {
                    onSelectionSolve?.({
                        type: 'lasso',
                        points,
                        bounds: { minX, minY, maxX, maxY }
                    });
                }
            }
            activeStrokePointsRef.current = [];
            redrawViewCanvas();
            return;
        }

        if (canvas) {
            const pos = getTouchPos(e);
            const worldPos = getWordCoords(pos.x, pos.y);

            const x = worldPos.x;
            const y = worldPos.y;
            const sx = startPosRef.current.x;
            const sy = startPosRef.current.y;

            const newPoints = selectedShape === 'freehand'
                ? [...activeStrokePointsRef.current]
                : [{ x: sx, y: sy, timestamp: Date.now() }, { x, y, timestamp: Date.now() }];

            if (newPoints.length > 0) {
                const newStroke: CanvasElement = {
                    kind: 'stroke',
                    id: generateUUID(),
                    tool: selectedShape === 'freehand' ? activeTool as any : (selectedShape === 'rectangle' ? 'rect' : selectedShape as any),
                    color: colorRef.current,
                    width: strokeWidthRef.current,
                    opacity: strokeOpacityRef.current,
                    points: newPoints
                };

                elementsRef.current.push(newStroke);
                newPoints.forEach(pt => updateBounds(pt.x, pt.y));
                setIsCanvasEmpty(false);
                scheduleAutosave();
            }
        }
        activeStrokePointsRef.current = [];
        redrawViewCanvas();
    };

    const drawStrokes = (rawStrokes: { x: number; y: number }[][]) => {
        elementsRef.current = [];
        setSelectedElementIds([]);
        drawBoundsRef.current = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        setIsCanvasEmpty(false);
        undoStackRef.current = [];
        redoStackRef.current = [];
        setCanUndo(false);
        setCanRedo(false);

        // Reset camera view centered on the master canvas
        const targetCamera = getCenteredCamera();
        cameraRef.current = targetCamera;
        setCamera(targetCamera);

        // Calculate bounding box of raw input strokes to center them dynamically at (6000, 6000)
        let minStrokeX = Infinity;
        let minStrokeY = Infinity;
        let maxStrokeX = -Infinity;
        let maxStrokeY = -Infinity;

        rawStrokes.forEach(stroke => {
            stroke.forEach(pt => {
                if (pt.x < minStrokeX) minStrokeX = pt.x;
                if (pt.x > maxStrokeX) maxStrokeX = pt.x;
                if (pt.y < minStrokeY) minStrokeY = pt.y;
                if (pt.y > maxStrokeY) maxStrokeY = pt.y;
            });
        });

        const strokeWidth = maxStrokeX - minStrokeX;
        const strokeHeight = maxStrokeY - minStrokeY;
        const strokeCenterX = minStrokeX + strokeWidth / 2;
        const strokeCenterY = minStrokeY + strokeHeight / 2;

        // Shift offsets to center drawing around (6000, 6000)
        const offsetX = 6000 - strokeCenterX;
        const offsetY = 6000 - strokeCenterY;

        rawStrokes.forEach(stroke => {
            if (stroke.length === 0) return;
            const newPoints = stroke.map(pt => ({
                x: pt.x + offsetX,
                y: pt.y + offsetY,
                timestamp: Date.now()
            }));
            
            const newStroke: CanvasElement = {
                kind: 'stroke',
                id: generateUUID(),
                tool: 'pen',
                color: colorRef.current,
                width: 3,
                opacity: 1.0,
                points: newPoints
            };
            elementsRef.current.push(newStroke);
            newPoints.forEach(pt => updateBounds(pt.x, pt.y));
        });

        redrawViewCanvas();
    };

    const resetView = useCallback(() => {
        const start = performance.now();
        const startOffsetX = cameraRef.current.offsetX;
        const startOffsetY = cameraRef.current.offsetY;
        const startScale = cameraRef.current.scale;

        const target = getCenteredCamera();

        const animate = (time: number) => {
            const elapsed = time - start;
            const progress = Math.min(elapsed / 200, 1);
            const ease = 1 - Math.pow(1 - progress, 3);

            cameraRef.current.offsetX = startOffsetX + (target.offsetX - startOffsetX) * ease;
            cameraRef.current.offsetY = startOffsetY + (target.offsetY - startOffsetY) * ease;
            cameraRef.current.scale = startScale + (target.scale - startScale) * ease;

            setCamera({ ...cameraRef.current });
            redrawViewCanvas();

            if (progress < 1) {
                requestAnimationFrame(animate);
            }
        };

        requestAnimationFrame(animate);
    }, [redrawViewCanvas, getCenteredCamera]);

    const zoomToContent = useCallback(() => {
        const elements = elementsRef.current;
        if (elements.length === 0) {
            resetView();
            return;
        }

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        elements.forEach(el => {
            const bounds = getElementBounds(el);
            if (bounds.minX < minX) minX = bounds.minX;
            if (bounds.maxX > maxX) maxX = bounds.maxX;
            if (bounds.minY < minY) minY = bounds.minY;
            if (bounds.maxY > maxY) maxY = bounds.maxY;
        });

        const padding = 80;
        const contentWidth = maxX - minX;
        const contentHeight = maxY - minY;

        if (contentWidth < 1 || contentHeight < 1) {
            resetView();
            return;
        }

        const viewportWidth = windowSize.width;
        const viewportHeight = windowSize.height;

        const scaleX = (viewportWidth - padding * 2) / contentWidth;
        const scaleY = (viewportHeight - padding * 2) / contentHeight;
        let targetScale = Math.min(scaleX, scaleY);

        targetScale = Math.min(4, Math.max(0.2, targetScale));

        const contentCenterX = minX + contentWidth / 2;
        const contentCenterY = minY + contentHeight / 2;

        const targetOffsetX = viewportWidth / 2 - contentCenterX * targetScale;
        const targetOffsetY = viewportHeight / 2 - contentCenterY * targetScale;

        const start = performance.now();
        const startOffsetX = cameraRef.current.offsetX;
        const startOffsetY = cameraRef.current.offsetY;
        const startScale = cameraRef.current.scale;

        const animate = (time: number) => {
            const elapsed = time - start;
            const progress = Math.min(elapsed / 200, 1);
            const ease = 1 - Math.pow(1 - progress, 3);

            cameraRef.current = {
                offsetX: startOffsetX + (targetOffsetX - startOffsetX) * ease,
                offsetY: startOffsetY + (targetOffsetY - startOffsetY) * ease,
                scale: startScale + (targetScale - startScale) * ease
            };
            setCamera({ ...cameraRef.current });
            redrawViewCanvas();

            if (progress < 1) {
                requestAnimationFrame(animate);
            }
        };
        requestAnimationFrame(animate);
    }, [redrawViewCanvas, resetView, windowSize]);

    const zoomIn = useCallback(() => {
        const { offsetX, offsetY, scale } = cameraRef.current;
        // Limit zoom to maximum 400%
        const newScale = Math.min(4, scale + 0.1);
        if (newScale === scale) return;

        const viewportWidth = windowSize.width;
        const viewportHeight = windowSize.height;
        const centerX = viewportWidth / 2;
        const centerY = viewportHeight / 2;

        const worldCenterX = (centerX - offsetX) / scale;
        const worldCenterY = (centerY - offsetY) / scale;

        cameraRef.current = {
            offsetX: centerX - worldCenterX * newScale,
            offsetY: centerY - worldCenterY * newScale,
            scale: newScale
        };
        setCamera({ ...cameraRef.current });
        redrawViewCanvas();
    }, [redrawViewCanvas, windowSize]);

    const zoomOut = useCallback(() => {
        const { offsetX, offsetY, scale } = cameraRef.current;
        // Limit zoom to minimum 20%
        const newScale = Math.max(0.2, scale - 0.1);
        if (newScale === scale) return;

        const viewportWidth = windowSize.width;
        const viewportHeight = windowSize.height;
        const centerX = viewportWidth / 2;
        const centerY = viewportHeight / 2;

        const worldCenterX = (centerX - offsetX) / scale;
        const worldCenterY = (centerY - offsetY) / scale;

        cameraRef.current = {
            offsetX: centerX - worldCenterX * newScale,
            offsetY: centerY - worldCenterY * newScale,
            scale: newScale
        };
        setCamera({ ...cameraRef.current });
        redrawViewCanvas();
    }, [redrawViewCanvas, windowSize]);

    // Handle Ctrl+0/Cmd+0 keyboard shortcut for reset view, and Ctrl+Shift+0/Cmd+Shift+0 to zoom to content
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
            const cmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;
            if (cmdOrCtrl && e.key === '0') {
                e.preventDefault();
                if (e.shiftKey) {
                    zoomToContent();
                } else {
                    resetView();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [resetView, zoomToContent]);



    const insertImageFile = useCallback(async (file: File) => {
        let targetFile: Blob | File = file;
        const isHeic = file.type === 'image/heic' || file.type === 'image/heif' || 
                       file.name.toLowerCase().endsWith('.heic') || file.name.toLowerCase().endsWith('.heif');

        if (isHeic) {
            try {
                // Dynamically import heic2any to avoid bundling the massive 2MB WASM decoder in the main entry chunk
                const heic2anyModule = await import('heic2any');
                const heic2any = heic2anyModule.default;

                const converted = await heic2any({
                    blob: file,
                    toType: 'image/jpeg',
                    quality: 0.8
                });
                
                const resultBlob = Array.isArray(converted) ? converted[0] : converted;
                targetFile = new File([resultBlob], file.name.replace(/\.(heic|heif)$/i, '.jpg'), {
                    type: 'image/jpeg'
                });
            } catch (err) {
                console.error("HEIC conversion failed:", err);
                return;
            }
        }

        const objectUrl = URL.createObjectURL(targetFile);

        const img = new Image();
        img.onload = () => {
            // Cap to max 600px on the longer side
            let w = img.width;
            let h = img.height;
            const maxDim = 600;
            if (w > maxDim || h > maxDim) {
                if (w > h) {
                    h = (h * maxDim) / w;
                    w = maxDim;
                } else {
                    w = (w * maxDim) / h;
                    h = maxDim;
                }
            }
            
            const screenX = windowSize.width / 2;
            const screenY = windowSize.height / 2;
            const worldCenter = getWordCoords(screenX, screenY);
            
            const imageEl: CanvasElement = {
                kind: 'image',
                id: generateUUID(),
                x: worldCenter.x - w / 2,
                y: worldCenter.y - h / 2,
                width: w,
                height: h,
                src: '', // Will be populated in background
                bitmap: img
            };
            
            saveState();
            elementsRef.current.push(imageEl);
            
            // Update bounds
            updateBounds(imageEl.x, imageEl.y);
            updateBounds(imageEl.x + w, imageEl.y + h);
            
            setIsCanvasEmpty(false);
            redrawViewCanvas();

            // Background read file to base64 for persistence
            const reader = new FileReader();
            reader.onloadend = () => {
                if (reader.result) {
                    imageEl.src = reader.result as string;
                }
                URL.revokeObjectURL(objectUrl);
            };
            reader.onerror = (err) => {
                console.error("FileReader background read error:", err);
                URL.revokeObjectURL(objectUrl);
            };
            reader.readAsDataURL(targetFile);
        };
        img.onerror = (err) => {
            console.error("img.onerror triggered loading image from object URL. Error object/event:", err);
            URL.revokeObjectURL(objectUrl);
        };
        img.src = objectUrl;
    }, [windowSize, getWordCoords, saveState, redrawViewCanvas, setIsCanvasEmpty]);

    const clipboardRef = useRef<CanvasElement[]>([]);

    const copySelectedElements = useCallback(() => {
        if (activeTool !== 'select' || selectedElementIds.length === 0) return;
        const selectedElements = elementsRef.current.filter(el => selectedElementIds.includes(el.id));
        if (selectedElements.length === 0) return;
        clipboardRef.current = selectedElements.map(cloneCanvasElement);
    }, [activeTool, selectedElementIds]);

    const pasteElements = useCallback((offset: number = 20) => {
        if (activeTool !== 'select' || clipboardRef.current.length === 0) return;

        saveState();

        const newElements = clipboardRef.current.map(el => offsetCanvasElement(el, offset));
        const newIds = newElements.map(el => el.id);

        newElements.forEach(el => {
            const bounds = getElementBounds(el);
            if (bounds.minX < drawBoundsRef.current.minX) drawBoundsRef.current.minX = bounds.minX;
            if (bounds.maxX > drawBoundsRef.current.maxX) drawBoundsRef.current.maxX = bounds.maxX;
            if (bounds.minY < drawBoundsRef.current.minY) drawBoundsRef.current.minY = bounds.minY;
            if (bounds.maxY > drawBoundsRef.current.maxY) drawBoundsRef.current.maxY = bounds.maxY;
        });

        elementsRef.current = [...elementsRef.current, ...newElements];
        clipboardRef.current = newElements.map(cloneCanvasElement);

        setSelectedElementIds(newIds);
        setIsCanvasEmpty(elementsRef.current.length === 0);
        isCanvasDirtyRef.current = true;
        scheduleAutosave();
        redrawViewCanvas();
    }, [activeTool, saveState, scheduleAutosave, redrawViewCanvas]);

    const duplicateSelectedElements = useCallback((offset: number = 20) => {
        if (activeTool !== 'select' || selectedElementIds.length === 0) return;
        const selectedElements = elementsRef.current.filter(el => selectedElementIds.includes(el.id));
        if (selectedElements.length === 0) return;

        saveState();

        const newElements = selectedElements.map(el => offsetCanvasElement(el, offset));
        const newIds = newElements.map(el => el.id);

        newElements.forEach(el => {
            const bounds = getElementBounds(el);
            if (bounds.minX < drawBoundsRef.current.minX) drawBoundsRef.current.minX = bounds.minX;
            if (bounds.maxX > drawBoundsRef.current.maxX) drawBoundsRef.current.maxX = bounds.maxX;
            if (bounds.minY < drawBoundsRef.current.minY) drawBoundsRef.current.minY = bounds.minY;
            if (bounds.maxY > drawBoundsRef.current.maxY) drawBoundsRef.current.maxY = bounds.maxY;
        });

        elementsRef.current = [...elementsRef.current, ...newElements];
        clipboardRef.current = newElements.map(cloneCanvasElement);

        setSelectedElementIds(newIds);
        setIsCanvasEmpty(elementsRef.current.length === 0);
        isCanvasDirtyRef.current = true;
        scheduleAutosave();
        redrawViewCanvas();
    }, [activeTool, selectedElementIds, saveState, scheduleAutosave, redrawViewCanvas]);

    return {
        copySelectedElements,
        pasteElements,
        duplicateSelectedElements,
        insertImageFile,
        canvasRef,
        masterCanvasRef,
        drawBoundsRef,
        isDrawing,
        isEraser,
        setIsEraser: setIsEraserWrapped,
        activeTool,
        setActiveTool,
        color,
        setColor,
        strokeWidth,
        setStrokeWidth,
        eraserWidth,
        setEraserWidth,
        selectedShape,
        setSelectedShape,
        isShapeMenuOpen,
        setIsShapeMenuOpen,
        windowSize,
        resetCanvas,
        startDrawing,
        draw,
        stopDrawing,
        startDrawingTouch,
        drawTouch,
        stopDrawingTouch,
        drawStrokes,
        isCanvasEmpty,
        setIsCanvasEmpty,
        canUndo,
        canRedo,
        camera,
        resetView,
        redrawViewCanvas,
        elementsRef,
        strokesRef: elementsRef as any,
        selectedElementIds,
        setSelectedElementIds,
        selectedSelectionShape,
        setSelectedSelectionShape,
        undo: () => {
            if (undoStackRef.current.length === 0) return;

            const currentState: HistoryState = {
                elements: elementsRef.current.map(cloneCanvasElement),
                bounds: { ...drawBoundsRef.current },
                customOffsets: getCustomOffsets ? { ...getCustomOffsets() } : undefined,
                resultBoundsSnapshot: solvedMoveHooksRef.current?.getResultBoundsSnapshot?.()
            };
            redoStackRef.current.push(currentState);
            setCanRedo(true);

            const prevState = undoStackRef.current.pop()!;
            elementsRef.current = prevState.elements.map(cloneCanvasElement);
            drawBoundsRef.current = { ...prevState.bounds };
            if (prevState.customOffsets && onRestoreCustomOffsets) {
                onRestoreCustomOffsets(prevState.customOffsets);
            }
            if (prevState.resultBoundsSnapshot) {
                solvedMoveHooksRef.current?.onRestoreResultBounds?.(prevState.resultBoundsSnapshot);
            }
            setIsCanvasEmpty(elementsRef.current.length === 0);
            setCanUndo(undoStackRef.current.length > 0);
            isCanvasDirtyRef.current = true;
            
            redrawViewCanvas();
            scheduleAutosave();
        },
        redo: () => {
            if (redoStackRef.current.length === 0) return;

            const currentState: HistoryState = {
                elements: elementsRef.current.map(cloneCanvasElement),
                bounds: { ...drawBoundsRef.current },
                customOffsets: getCustomOffsets ? { ...getCustomOffsets() } : undefined,
                resultBoundsSnapshot: solvedMoveHooksRef.current?.getResultBoundsSnapshot?.()
            };
            undoStackRef.current.push(currentState);
            setCanUndo(true);

            const nextState = redoStackRef.current.pop()!;
            elementsRef.current = nextState.elements.map(cloneCanvasElement);
            drawBoundsRef.current = { ...nextState.bounds };
            if (nextState.customOffsets && onRestoreCustomOffsets) {
                onRestoreCustomOffsets(nextState.customOffsets);
            }
            if (nextState.resultBoundsSnapshot) {
                solvedMoveHooksRef.current?.onRestoreResultBounds?.(nextState.resultBoundsSnapshot);
            }
            setIsCanvasEmpty(elementsRef.current.length === 0);
            setCanRedo(redoStackRef.current.length > 0);
            isCanvasDirtyRef.current = true;
            
            redrawViewCanvas();
            scheduleAutosave();
        },
        isSpacePressed,
        isPanning,
        canvasCursor,
        zoomToContent,
        zoomIn,
        zoomOut,
        strokeOpacity,
        setStrokeOpacity,
        showGrid,
        setShowGrid,
        getWordCoords,
        saveState,
        cloneCanvasElement,
        activeTextEdit,
        setActiveTextEdit,
        flushLiveCanvasSave,
        scheduleAutosave,
        isCanvasDirtyRef,
        markCanvasClean,
        markCanvasDirty
    };
};
