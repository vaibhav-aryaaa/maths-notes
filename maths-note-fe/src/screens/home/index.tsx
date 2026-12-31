import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Eraser, Pen, Highlighter, PenTool, Paintbrush, MessageSquare, X, Menu, Square, Circle, Triangle, Slash, Undo2, Redo2, Maximize, Trash2, Scissors, LassoSelect, Sun, Moon, Eye, Hand, Target, ZoomIn, ZoomOut, Grid, MousePointer, Type, Image as ImageIcon, Plus, Minus, BookOpen } from 'lucide-react';
import { DraggableResultCard } from '@/components/DraggableResultCard';
import { ResultSkeleton } from '@/components/ResultSkeleton';
import { useMathCanvas } from './useMathCanvas';
import { useCanvasSolver } from './useCanvasSolver';
import { rasterizeRegion, getElementBounds, isDrawableImageSource } from './canvasUtils';
import { useCopilotChat } from './useCopilotChat';
import { Modal, useMantineColorScheme, Slider, Popover, Menu as MantineMenu } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import axios from 'axios';

import { clearLiveCanvas, DEFAULT_CANVAS_ID } from '@/lib/liveCanvasPersistence';
import { fetchCanvasDetail, updateCanvas } from '@/lib/canvasesApi';
import { useSolveHistory } from '@/hooks/useSolveHistory';
import { useAuth } from '@/lib/AuthProvider';
import { trackEvent } from '@/lib/analytics';
import { runViewTransition } from '@/lib/viewTransition';
import { HistorySidebar } from '@/components/HistorySidebar';
import { AuthManager } from '@/components/AuthManager';
import { CopilotPanel } from '@/components/CopilotPanel';
import { GradientColorPicker } from '@/components/GradientColorPicker';
import { Wordmark } from '@/components/ui/Wordmark';
import type { GeneratedResult, DictOfVars, ImageElement, CanvasElement } from '@/types';
import { boundsMatch, findShiftedResultIds, shiftBounds, type WorldBounds } from './solvedRegionMove';
import type { ResultBoundsSnapshot } from './useMathCanvas';

import { EXAMPLE_PROBLEMS } from '@/data/exampleProblems';

const measureTextWidth = (text: string, fontSize: number): number => {
    if (typeof window === 'undefined') return 120;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return 120;
    ctx.font = `${fontSize}px sans-serif`;
    const lines = text.split('\n');
    let maxWidth = 0;
    for (const line of lines) {
        const lineToMeasure = line.endsWith(' ') ? line + '\u200B' : line;
        const width = ctx.measureText(lineToMeasure).width;
        if (width > maxWidth) {
            maxWidth = width;
        }
    }
    return Math.max(120, maxWidth);
};

const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (e) {
        console.warn("navigator.clipboard failed, trying fallback:", e);
    }

    try {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.top = "0";
        textArea.style.left = "0";
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        const successful = document.execCommand('copy');
        document.body.removeChild(textArea);
        return successful;
    } catch (err) {
        console.error("Fallback copy failed:", err);
        return false;
    }
};

const WIDTH_RANGES: Record<string, { min: number; max: number; default: number }> = {
    pen: { min: 1, max: 12, default: 3 },
    fountain: { min: 1, max: 16, default: 4 },
    marker: { min: 8, max: 40, default: 18 },
    highlighter: { min: 10, max: 36, default: 16 },
    eraser: { min: 4, max: 40, default: 12 },
    text: { min: 12, max: 72, default: 24 }
};

export default function Home() {
    const { colorScheme, toggleColorScheme } = useMantineColorScheme();

    const [activeSolveRegion, setActiveSolveRegion] = useState<{
        bounds: { minX: number; minY: number; maxX: number; maxY: number };
        status: 'scanning' | 'solved';
    } | null>(null);
    const activeSolveRegionRef = useRef(activeSolveRegion);
    useEffect(() => {
        activeSolveRegionRef.current = activeSolveRegion;
    }, [activeSolveRegion]);
    const [skeletonRegion, setSkeletonRegion] = useState<{ bounds: { minX: number; minY: number; maxX: number; maxY: number } } | null>(null);
    const [skeletonVisible, setSkeletonVisible] = useState(false);

    const [isFocusMode, setIsFocusMode] = useState(false);
    const [showFocusHint, setShowFocusHint] = useState(false);
    const [hasSeenFocusHint, setHasSeenFocusHint] = useState(() => {
        if (typeof window !== 'undefined') {
            return localStorage.getItem('hasSeenFocusHint') === 'true';
        }
        return false;
    });

    const toggleFocusMode = useCallback(() => {
        setIsFocusMode(prev => {
            const next = !prev;
            if (next && !hasSeenFocusHint) {
                setShowFocusHint(true);
                setTimeout(() => {
                    setShowFocusHint(false);
                    setHasSeenFocusHint(true);
                    localStorage.setItem('hasSeenFocusHint', 'true');
                }, 4000);
            } else {
                setShowFocusHint(false);
            }
            return next;
        });
    }, [hasSeenFocusHint]);



    const dictOfVarsRef = useRef<DictOfVars>({});
    const setDictOfVarsCallbackRef = useRef<((d: DictOfVars) => void) | null>(null);
    const resultsRef = useRef<GeneratedResult[]>([]);
    const setResultsCallbackRef = useRef<React.Dispatch<React.SetStateAction<GeneratedResult[]>> | null>(null);
    const loadedHistoryEntryIdRef = useRef<string | null>(null);
    const latexPositionRef = useRef({ x: 10, y: 200 });

    const handleRestoreLiveCanvas = useCallback((data: any) => {
        if (data.dictOfVars) {
            dictOfVarsRef.current = data.dictOfVars;
            if (setDictOfVarsCallbackRef.current) {
                setDictOfVarsCallbackRef.current(data.dictOfVars);
            }
        }
        if (data.results !== undefined) {
            resultsRef.current = data.results || [];
            if (setResultsCallbackRef.current) {
                setResultsCallbackRef.current(data.results || []);
            }
        }
        if (data.loadedHistoryEntryId) {
            loadedHistoryEntryIdRef.current = data.loadedHistoryEntryId;
        }
    }, []);

    const getDictOfVars = useCallback(() => {
        return dictOfVarsRef.current;
    }, []);

    const getResults = useCallback(() => {
        return resultsRef.current;
    }, []);

    const getLoadedHistoryEntryId = useCallback(() => {
        return loadedHistoryEntryIdRef.current;
    }, []);

    const selectionSolveRef = useRef<((selection: any, onStartScan?: (bounds: any) => void) => void) | null>(null);
    const handleSelectionSolve = useCallback((selection: { type: 'rect' | 'lasso'; points: { x: number; y: number }[]; bounds: { minX: number; minY: number; maxX: number; maxY: number } }) => {
        selectionSolveRef.current?.(selection, (bounds) => {
            setActiveSolveRegion({ bounds, status: 'scanning' });
            setSkeletonRegion({ bounds });
            setSkeletonVisible(true);
        });
    }, []);

    const cardOffsetsRef = useRef<Record<string, { x: number; y: number }>>({});
    const cardSizesRef = useRef<Record<string, { width: number; height: number }>>({});
    const dragStartCardOffsetsRef = useRef<Record<string, { x: number; y: number }>>({});
    const cameraRef = useRef({ scale: 1, offsetX: 0, offsetY: 0 });
    const scheduleAutosaveCallbackRef = useRef<(() => void) | null>(null);
    const setCardOffsetsCallbackRef = useRef<React.Dispatch<React.SetStateAction<Record<string, { x: number; y: number }>>> | null>(null);

    const handleCardSizeChange = useCallback((id: string, size: { width: number; height: number }) => {
        cardSizesRef.current[id] = size;
    }, []);

    const getCustomSelectableBounds = useCallback(() => {
        const currentResults = resultsRef.current || [];
        const currentOffsets = cardOffsetsRef.current || {};
        const currentSizes = cardSizesRef.current || {};
        const cam = cameraRef.current;
        const latPos = latexPositionRef.current;
        return currentResults.map((res, index) => {
            let worldX: number;
            let worldY: number;
            if (res.bounds) {
                const worldAnchorX = res.bounds.maxX + 20;
                const worldAnchorY = res.bounds.minY;
                const offset = currentOffsets[res.id] || { x: 0, y: 0 };
                worldX = worldAnchorX + offset.x;
                worldY = worldAnchorY + offset.y;
            } else {
                const screenPos = { x: latPos.x, y: latPos.y + index * 120 };
                worldX = (screenPos.x - cam.offsetX) / cam.scale;
                worldY = (screenPos.y - cam.offsetY) / cam.scale;
            }
            const cardSize = currentSizes[res.id];
            const width = cardSize?.width || 450;
            const height = cardSize?.height || 280;
            return {
                id: res.id,
                bounds: {
                    minX: worldX,
                    minY: worldY,
                    maxX: worldX + width,
                    maxY: worldY + height
                }
            };
        });
    }, []);

    const onCustomSelectionStart = useCallback((selectedIds: string[]) => {
        for (const id of selectedIds) {
            dragStartCardOffsetsRef.current[id] = cardOffsetsRef.current[id] || { x: 0, y: 0 };
        }
    }, []);

    const shiftedResultIdsRef = useRef<Set<string>>(new Set());
    const dragStartResultBoundsRef = useRef<Map<string, WorldBounds>>(new Map());
    const dragStartActiveRegionRef = useRef<WorldBounds | null>(null);
    const shouldShiftActiveRegionRef = useRef(false);

    const onCustomSelectionMove = useCallback((selectedIds: string[], dx: number, dy: number, isFinal: boolean) => {
        if (setCardOffsetsCallbackRef.current) {
            setCardOffsetsCallbackRef.current(prev => {
                const next = { ...prev };
                for (const id of selectedIds) {
                    // Avoid double-moving: if this card's result.bounds is already shifting by (dx, dy),
                    // keep its relative cardOffset at the drag-start value.
                    if (shiftedResultIdsRef.current.has(id)) {
                        next[id] = dragStartCardOffsetsRef.current[id] || prev[id] || { x: 0, y: 0 };
                        continue;
                    }
                    const initial = dragStartCardOffsetsRef.current[id] || prev[id] || { x: 0, y: 0 };
                    next[id] = {
                        x: initial.x + dx,
                        y: initial.y + dy
                    };
                }
                cardOffsetsRef.current = next;
                return next;
            });
        }
        if (isFinal) {
            scheduleAutosaveCallbackRef.current?.();
        }
    }, []);

    const solvedMoveHooks = useMemo(() => ({
        onElementsMoveStart: (movedElements: CanvasElement[], allElements: CanvasElement[]) => {
            const movedIds = new Set(movedElements.map(el => el.id));
            const shiftedIds = findShiftedResultIds(resultsRef.current, allElements, movedIds);
            shiftedResultIdsRef.current = shiftedIds;

            const boundsMap = new Map<string, WorldBounds>();
            let matchesActiveRegion = false;
            const currentRegion = activeSolveRegionRef.current;

            for (const res of resultsRef.current) {
                if (shiftedIds.has(res.id) && res.bounds) {
                    boundsMap.set(res.id, { ...res.bounds });
                    if (currentRegion && boundsMatch(currentRegion.bounds, res.bounds)) {
                        matchesActiveRegion = true;
                    }
                }
            }
            dragStartResultBoundsRef.current = boundsMap;
            dragStartActiveRegionRef.current = currentRegion ? { ...currentRegion.bounds } : null;
            shouldShiftActiveRegionRef.current = matchesActiveRegion;
        },
        onElementsMove: (dx: number, dy: number, isFinal: boolean) => {
            const shiftedIds = shiftedResultIdsRef.current;
            if (shiftedIds.size > 0) {
                const startBoundsMap = dragStartResultBoundsRef.current;
                const updatedResults = resultsRef.current.map(res => {
                    const startBounds = startBoundsMap.get(res.id);
                    if (shiftedIds.has(res.id) && startBounds) {
                        return { ...res, bounds: shiftBounds(startBounds, dx, dy) };
                    }
                    return res;
                });
                resultsRef.current = updatedResults;
                setResultsCallbackRef.current?.(updatedResults);

                if (shouldShiftActiveRegionRef.current && dragStartActiveRegionRef.current) {
                    const nextBounds = shiftBounds(dragStartActiveRegionRef.current, dx, dy);
                    setActiveSolveRegion(prev => (prev ? { ...prev, bounds: nextBounds } : null));
                }
            }
            if (isFinal) {
                if (shiftedIds.size > 0) {
                    scheduleAutosaveCallbackRef.current?.();
                }
                shiftedResultIdsRef.current = new Set();
                dragStartResultBoundsRef.current = new Map();
                dragStartActiveRegionRef.current = null;
                shouldShiftActiveRegionRef.current = false;
            }
        },
        getResultBoundsSnapshot: (): ResultBoundsSnapshot => {
            const resultBounds: Record<string, WorldBounds> = {};
            for (const res of resultsRef.current) {
                if (res.bounds) {
                    resultBounds[res.id] = { ...res.bounds };
                }
            }
            return {
                resultBounds,
                activeRegionBounds: activeSolveRegionRef.current ? { ...activeSolveRegionRef.current.bounds } : null,
            };
        },
        onRestoreResultBounds: (snapshot: ResultBoundsSnapshot) => {
            const restored = resultsRef.current.map(res =>
                snapshot.resultBounds[res.id]
                    ? { ...res, bounds: { ...snapshot.resultBounds[res.id] } }
                    : res
            );
            resultsRef.current = restored;
            setResultsCallbackRef.current?.(restored);
            if (snapshot.activeRegionBounds) {
                setActiveSolveRegion(prev =>
                    prev ? { ...prev, bounds: { ...snapshot.activeRegionBounds! } } : null
                );
            }
        },
    }), []);

    const getCustomOffsets = useCallback(() => {
        return cardOffsetsRef.current || {};
    }, []);

    const onRestoreCustomOffsets = useCallback((offsets: Record<string, { x: number; y: number }>) => {
        if (setCardOffsetsCallbackRef.current) {
            setCardOffsetsCallbackRef.current(offsets);
            cardOffsetsRef.current = offsets;
        }
    }, []);

    const { id: routeCanvasId } = useParams<{ id?: string }>();
    const navigate = useNavigate();
    const activeCanvasId = routeCanvasId || DEFAULT_CANVAS_ID;
    const [canvasTitle, setCanvasTitle] = useState<string>('Notebook');
    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [tempTitle, setTempTitle] = useState('');

    const { 
        history, 
        showAllNotebooks,
        setShowAllNotebooks,
        saveHistoryEntry, 
        updateHistoryEntry,
        clearHistory, 
        deleteHistoryItem,
        getHistoryEntryImage,
        user: historyUser
    } = useSolveHistory(activeCanvasId);

    const { user: authUser } = useAuth();
    const user = authUser || historyUser;

    const isGuest = !user;
    const [clearCanvasModalOpen, setClearCanvasModalOpen] = useState(false);
    const [guestLimitModalOpen, setGuestLimitModalOpen] = useState(false);
    const [authModalOpened, setAuthModalOpened] = useState(false);
    const [authInitialSignUp, setAuthInitialSignUp] = useState(false);

    const {
        canvasRef,
        masterCanvasRef,
        drawBoundsRef,
        isDrawing,
        setIsEraser,
        activeTool,
        setActiveTool,
        color,
        setColor,
        strokeWidth,
        setStrokeWidth,
        eraserWidth,
        setEraserWidth,
        copySelectedElements,
        pasteElements,
        duplicateSelectedElements,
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
        undo,
        redo,
        camera,
        resetView,
        redrawViewCanvas,
        elementsRef,
        selectedElementIds,
        setSelectedElementIds,
        selectedSelectionShape,
        setSelectedSelectionShape,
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
        activeTextEdit,
        setActiveTextEdit,
        insertImageFile,
        flushLiveCanvasSave,
        scheduleAutosave,
        markCanvasClean,
        markCanvasDirty
    } = useMathCanvas(
        handleSelectionSolve,
        handleRestoreLiveCanvas,
        getDictOfVars,
        getResults,
        getLoadedHistoryEntryId,
        getCustomSelectableBounds,
        onCustomSelectionMove,
        onCustomSelectionStart,
        getCustomOffsets,
        onRestoreCustomOffsets,
        activeCanvasId,
        isGuest,
        solvedMoveHooks
    );

    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            insertImageFile(file);
        }
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    }, [insertImageFile]);

    useEffect(() => {
        const handlePaste = (e: ClipboardEvent) => {
            const activeTag = document.activeElement?.tagName.toLowerCase();
            if (activeTag === 'input' || activeTag === 'textarea' || document.activeElement?.getAttribute('contenteditable') === 'true') {
                return;
            }

            const items = e.clipboardData?.items;
            if (!items) return;

            for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) {
                        e.preventDefault();
                        insertImageFile(file);
                        break;
                    }
                }
            }
        };

        window.addEventListener('paste', handlePaste);
        return () => window.removeEventListener('paste', handlePaste);
    }, [insertImageFile]);

    const generateUUID = useCallback(() => {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
        }
        return Math.random().toString(36).substring(2, 9) + '-' + Date.now().toString(36);
    }, []);

    const commitTextEdit = useCallback(() => {
        if (!activeTextEdit) return;
        const trimmed = activeTextEdit.text.trim();
        if (trimmed) {
            saveState();
            if (activeTextEdit.isNew) {
                elementsRef.current.push({
                    kind: 'text',
                    id: activeTextEdit.id,
                    x: activeTextEdit.x,
                    y: activeTextEdit.y,
                    text: trimmed,
                    fontSize: activeTextEdit.fontSize,
                    color: activeTextEdit.color
                });
            } else {
                elementsRef.current = elementsRef.current.map(el => 
                    el.id === activeTextEdit.id
                        ? { ...el, text: trimmed }
                        : el
                );
            }
            setIsCanvasEmpty(false);
        } else {
            if (!activeTextEdit.isNew) {
                saveState();
                elementsRef.current = elementsRef.current.filter(el => el.id !== activeTextEdit.id);
                setIsCanvasEmpty(elementsRef.current.length === 0);
            }
        }
        setActiveTextEdit(null);
        setTimeout(() => redrawViewCanvas(), 0);
    }, [activeTextEdit, elementsRef, saveState, setIsCanvasEmpty, setActiveTextEdit, redrawViewCanvas]);

    const handleMouseDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
        if (activeTool === 'text') {
            e.preventDefault();
            const rect = canvasRef.current?.getBoundingClientRect();
            if (rect) {
                const screenX = e.clientX - rect.left;
                const screenY = e.clientY - rect.top;
                const worldPos = getWordCoords(screenX, screenY);
                
                if (activeTextEdit) {
                    commitTextEdit();
                }
                
                const newEdit = {
                    id: generateUUID(),
                    x: worldPos.x,
                    y: worldPos.y,
                    text: '',
                    fontSize: strokeWidth,
                    color: color,
                    isNew: true
                };
                setActiveTextEdit(newEdit);
            }
            return;
        }
        startDrawing(e);
    }, [activeTool, canvasRef, getWordCoords, activeTextEdit, commitTextEdit, strokeWidth, color, startDrawing, setActiveTextEdit, generateUUID]);

    const handleTouchStart = useCallback((e: React.TouchEvent<HTMLCanvasElement>) => {
        if (activeTool === 'text') {
            e.preventDefault();
            const rect = canvasRef.current?.getBoundingClientRect();
            if (rect) {
                const touch = e.touches[0];
                const screenX = touch.clientX - rect.left;
                const screenY = touch.clientY - rect.top;
                const worldPos = getWordCoords(screenX, screenY);
                
                if (activeTextEdit) {
                    commitTextEdit();
                }
                
                const newEdit = {
                    id: generateUUID(),
                    x: worldPos.x,
                    y: worldPos.y,
                    text: '',
                    fontSize: strokeWidth,
                    color: color,
                    isNew: true
                };
                setActiveTextEdit(newEdit);
            }
            return;
        }
        startDrawingTouch(e);
    }, [activeTool, canvasRef, getWordCoords, activeTextEdit, commitTextEdit, strokeWidth, color, startDrawingTouch, setActiveTextEdit, generateUUID]);

    const [savedInkColor, setSavedInkColor] = useState('rgb(255, 255, 255)');
    const [savedHighlighterColor, setSavedHighlighterColor] = useState('#FEF08A');
    const [popoverOpen, setPopoverOpen] = useState(false);

    const [toolWidths, setToolWidths] = useState<Record<string, number>>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('solvelq_tool_widths');
            if (saved) {
                try {
                    return JSON.parse(saved);
                } catch (e) {
                    console.warn(e);
                }
            }
        }
        return {
            pen: 3,
            fountain: 4,
            marker: 18,
            highlighter: 16,
            eraser: 12,
            text: 24
        };
    });

    const [toolOpacities, setToolOpacities] = useState<Record<string, number>>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('solvelq_tool_opacities');
            if (saved) {
                try {
                    return JSON.parse(saved);
                } catch (e) {
                    console.warn(e);
                }
            }
        }
        return {
            pen: 1.0,
            fountain: 1.0,
            marker: 1.0,
            highlighter: 0.6,
        };
    });

    useEffect(() => {
        if (typeof window !== 'undefined') {
            localStorage.setItem('solvelq_tool_widths', JSON.stringify(toolWidths));
        }
    }, [toolWidths]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            localStorage.setItem('solvelq_tool_opacities', JSON.stringify(toolOpacities));
        }
    }, [toolOpacities]);

    const prevToolRef = useRef(activeTool);

    useEffect(() => {
        // Save the previous tool's width and opacity first before updating
        const prevTool = prevToolRef.current;
        if (['pen', 'fountain', 'marker', 'highlighter', 'eraser', 'text'].includes(prevTool)) {
            const currentWidth = prevTool === 'eraser' ? eraserWidth : strokeWidth;
            setToolWidths(prev => ({ ...prev, [prevTool]: currentWidth }));
            if (prevTool !== 'eraser') {
                setToolOpacities(prev => ({ ...prev, [prevTool]: strokeOpacity }));
            }
        }

        // Apply new tool's color, width, and opacity
        const nextWidth = toolWidths[activeTool] ?? WIDTH_RANGES[activeTool]?.default ?? 3;
        if (activeTool === 'eraser') {
            setEraserWidth(nextWidth);
        } else {
            setStrokeWidth(nextWidth);
            const nextOpacity = toolOpacities[activeTool] ?? (activeTool === 'highlighter' ? 0.6 : 1.0);
            setStrokeOpacity(nextOpacity);
        }

        if (activeTool === 'highlighter') {
            setColor(savedHighlighterColor);
        } else if (['pen', 'fountain', 'marker', 'text'].includes(activeTool)) {
            setColor(savedInkColor);
        }

        // Close popover when activeTool changes (e.g. from hotkeys)
        setPopoverOpen(false);

        prevToolRef.current = activeTool;
    }, [activeTool]);

    const handleColorChange = useCallback((newColor: string) => {
        setColor(newColor);
        if (activeTool === 'highlighter') {
            setSavedHighlighterColor(newColor);
        } else {
            setSavedInkColor(newColor);
        }
    }, [activeTool, setColor]);

    const handleWidthChange = (val: number) => {
        setToolWidths(prev => ({ ...prev, [activeTool]: val }));
        if (activeTool === 'eraser') {
            setEraserWidth(val);
        } else {
            setStrokeWidth(val);
        }
    };

    const handleOpacityChange = (val: number) => {
        setStrokeOpacity(val);
        if (['pen', 'fountain', 'marker', 'highlighter'].includes(activeTool)) {
            setToolOpacities(prev => ({ ...prev, [activeTool]: val }));
        }
    };

    useEffect(() => {
        let isMounted = true;
        if (routeCanvasId && authUser) {
            if (routeCanvasId === 'guest') {
                navigate('/library', { replace: true });
                return;
            }
            fetchCanvasDetail(routeCanvasId).then(detail => {
                if (isMounted && detail?.name) {
                    setCanvasTitle(detail.name);
                }
            }).catch(console.error);
        }
        return () => {
            isMounted = false;
        };
    }, [routeCanvasId, authUser, navigate]);

    const handleSaveTitle = async () => {
        if (!tempTitle.trim()) {
            setIsEditingTitle(false);
            return;
        }
        const newTitle = tempTitle.trim();
        setCanvasTitle(newTitle);
        setIsEditingTitle(false);
        if (routeCanvasId && user) {
            updateCanvas(routeCanvasId, { name: newTitle }).catch(console.error);
        }
    };

    const {
        dictOfVars,
        setDictOfVars,
        results,
        setResults,
        isScanning,
        latexPosition,
        setLatexPosition,
        runRoute,
    } = useCanvasSolver(
        canvasRef,
        elementsRef,
        drawBoundsRef,
        (canvas, allResults, currentDict) => {
            saveHistoryEntry(canvas, allResults, currentDict, elementsRef.current, activeCanvasId);
            markCanvasClean();
        },
        redrawViewCanvas,
        isGuest,
        () => setGuestLimitModalOpen(true)
    );

    useEffect(() => {
        dictOfVarsRef.current = dictOfVars;
        setDictOfVarsCallbackRef.current = setDictOfVars;
        resultsRef.current = results;
        setResultsCallbackRef.current = setResults;
    }, [dictOfVars, setDictOfVars, results, setResults]);

    const isInitialResultsMountRef = useRef(true);
    useEffect(() => {
        if (isInitialResultsMountRef.current) {
            isInitialResultsMountRef.current = false;
            return;
        }
        scheduleAutosave();
    }, [results, scheduleAutosave]);

    useEffect(() => {
        selectionSolveRef.current = runRoute;
    }, [runRoute]);

    const handleUpdateResult = useCallback((id: string, updates: Partial<GeneratedResult>) => {
        setResults(prev => prev.map(r => r.id === id ? { ...r, ...updates } : r));
        scheduleAutosave();
        if (updates.corrected || updates.solutions) {
            updateHistoryEntry(id, updates);
        }
    }, [setResults, scheduleAutosave, updateHistoryEntry]);

    const [cardOffsets, setCardOffsets] = useState<Record<string, { x: number; y: number }>>({});

    useEffect(() => {
        cameraRef.current = camera;
    }, [camera]);

    useEffect(() => {
        scheduleAutosaveCallbackRef.current = scheduleAutosave;
    }, [scheduleAutosave]);

    useEffect(() => {
        setCardOffsetsCallbackRef.current = setCardOffsets;
        cardOffsetsRef.current = cardOffsets;
    }, [cardOffsets]);

    const handleSelectCard = useCallback((cardId: string, shiftKey: boolean) => {
        if (activeTool !== 'select') return;
        setSelectedElementIds(prev => {
            if (shiftKey) {
                return prev.includes(cardId) ? prev.filter(id => id !== cardId) : [...prev, cardId];
            }
            return [cardId];
        });
    }, [activeTool, setSelectedElementIds]);

    const lastResultsLengthRef = useRef(results.length);
    useEffect(() => {
        if (!isScanning) {
            setTimeout(() => {
                setSkeletonVisible(false);
            }, 0);
            const timer = setTimeout(() => {
                setSkeletonRegion(null);
            }, 500);

            if (results.length > lastResultsLengthRef.current) {
                setActiveSolveRegion(prev => {
                    if (prev && prev.status === 'scanning') {
                        return { ...prev, status: 'solved' };
                    }
                    return prev;
                });
            } else {
                setActiveSolveRegion(prev => {
                    if (prev && prev.status === 'scanning') {
                        return null;
                    }
                    return prev;
                });
            }
            lastResultsLengthRef.current = results.length;

            return () => clearTimeout(timer);
        }
    }, [isScanning, results]);

    useEffect(() => {
        latexPositionRef.current = latexPosition;
    }, [latexPosition]);

    const getCardPosition = useCallback((result: any, index: number) => {
        if (result.bounds) {
            const worldAnchorX = result.bounds.maxX + 20;
            const worldAnchorY = result.bounds.minY;
            const offset = cardOffsets[result.id] || { x: 0, y: 0 };
            return {
                x: (worldAnchorX + offset.x) * camera.scale + camera.offsetX,
                y: (worldAnchorY + offset.y) * camera.scale + camera.offsetY
            };
        }
        return { x: latexPosition.x, y: latexPosition.y + index * 120 };
    }, [cardOffsets, camera.scale, camera.offsetX, camera.offsetY, latexPosition]);

    const handleCardPositionChange = useCallback((result: any, newScreenPos: { x: number; y: number }) => {
        if (result.bounds) {
            const worldAnchorX = result.bounds.maxX + 20;
            const worldAnchorY = result.bounds.minY;
            const worldX = (newScreenPos.x - camera.offsetX) / camera.scale;
            const worldY = (newScreenPos.y - camera.offsetY) / camera.scale;
            setCardOffsets(prev => ({
                ...prev,
                [result.id]: {
                    x: worldX - worldAnchorX,
                    y: worldY - worldAnchorY
                }
            }));
        } else {
            setLatexPosition(newScreenPos);
        }
    }, [camera.scale, camera.offsetX, camera.offsetY, setLatexPosition]);

    const handleShareResult = useCallback(async (result: any) => {
        const bounds = result.bounds || drawBoundsRef.current;
        let croppedImageBase64: string;

        if (bounds && bounds.minX !== Infinity && bounds.minY !== Infinity) {
            // Calculate cropped region with a padding of 20px
            const padding = 20;
            const cropX = Math.max(0, bounds.minX - padding);
            const cropY = Math.max(0, bounds.minY - padding);
            const cropWidth = Math.min(12000 - cropX, (bounds.maxX - bounds.minX) + padding * 2);
            const cropHeight = Math.min(12000 - cropY, (bounds.maxY - bounds.minY) + padding * 2);

            const tempCanvas = rasterizeRegion(elementsRef.current, { x: cropX, y: cropY, width: cropWidth, height: cropHeight });
            croppedImageBase64 = tempCanvas.toDataURL('image/png');
        } else {
            // Fallback to a default center region or empty black canvas if nothing drawn
            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = 300;
            tempCanvas.height = 300;
            const tempCtx = tempCanvas.getContext('2d');
            if (tempCtx) {
                tempCtx.fillStyle = 'black';
                tempCtx.fillRect(0, 0, 300, 300);
            }
            croppedImageBase64 = tempCanvas.toDataURL('image/png');
        }

        // Show generating toast
        const shareNotificationId = 'generating-share';
        notifications.show({
            id: shareNotificationId,
            loading: true,
            title: 'Generating Shareable Link',
            message: 'Saving solution to persistent storage...',
            autoClose: false,
            withCloseButton: false,
            color: 'gray'
        });

        try {
            const apiHost = import.meta.env.VITE_API_URL || 'http://localhost:8900';
            
            const solutions = (result.solutions && result.solutions.length > 0)
                ? result.solutions
                : [{ expression: result.expr || '', answer: result.result !== undefined ? result.result : '', type: result.type || 'math' }];

            // Map solutions to CalculationResult format expected by backend
            const payloadData = solutions.map((sol: any) => ({
                expr: String(sol.expression || sol.expr || ''),
                result: sol.answer !== undefined ? sol.answer : (sol.result !== undefined ? sol.result : ''),
                type: sol.type || 'math',
                thought_process: result.thought_process || null,
                confidence_score: typeof result.confidence_score === 'number' ? result.confidence_score : null,
                latency: typeof result.latency === 'number' ? result.latency : null,
                steps: Array.isArray(result.steps) ? result.steps : null
            }));

            const response = await axios({
                method: 'post',
                url: `${apiHost}/share`,
                data: {
                    image: croppedImageBase64,
                    data: payloadData
                },
                headers: {
                    'X-App-Key': import.meta.env.VITE_APP_KEY || ''
                }
            });

            if (response.data && response.data.share_id) {
                trackEvent('share_created');
                const shareUrl = `${window.location.origin}/share/${response.data.share_id}`;
                
                const copied = await copyToClipboard(shareUrl);
                
                notifications.update({
                    id: shareNotificationId,
                    loading: false,
                    title: copied ? 'Link Copied!' : 'Link Generated!',
                    message: copied 
                        ? 'Shareable link has been copied to your clipboard.'
                        : `Shareable link (copy manually): ${shareUrl}`,
                    color: 'amber',
                    autoClose: copied ? 4000 : 12000
                });
            } else {
                throw new Error("Invalid response from sharing server");
            }
        } catch (error) {
            console.error("Failed to generate share link:", error);
            let errorMessage = 'Failed to save solution to server. Please try again.';
            if (axios.isAxiosError(error) && error.response?.data) {
                const data = error.response.data;
                if (data.error) {
                    errorMessage = data.error;
                } else if (data.detail) {
                    errorMessage = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
                }
            }
            notifications.update({
                id: shareNotificationId,
                loading: false,
                title: 'Sharing Failed',
                message: errorMessage,
                color: 'red',
                autoClose: 8000
            });
        }
    }, [masterCanvasRef]);

    const getSelectionBox = useCallback((bounds: any) => {
        if (!bounds || bounds.minX === Infinity || bounds.minY === Infinity) {
            return null;
        }
        
        const padding = 20;
        const cropX = Math.max(0, bounds.minX - padding);
        const cropY = Math.max(0, bounds.minY - padding);
        const cropWidth = Math.min(12000 - cropX, (bounds.maxX - bounds.minX) + padding * 2);
        const cropHeight = Math.min(12000 - cropY, (bounds.maxY - bounds.minY) + padding * 2);

        return {
            x: cropX * camera.scale + camera.offsetX,
            y: cropY * camera.scale + camera.offsetY,
            width: cropWidth * camera.scale,
            height: cropHeight * camera.scale
        };
    }, [camera.scale, camera.offsetX, camera.offsetY]);

    const activeSolveBox = activeSolveRegion ? getSelectionBox(activeSolveRegion.bounds) : null;

    const handleSelectHistoryEntry = (entry: any) => {
        // Durably flush pending in-memory canvas state to IndexedDB before overwriting
        flushLiveCanvasSave();

        setSelectedElementIds([]);

        const hasElements = Array.isArray(entry.elements) && entry.elements.length > 0;
        const hasStrokes = Array.isArray(entry.strokes) && entry.strokes.length > 0;
        const fallbackImage = entry.canvasImage || entry.canvasThumbnail;

        if (hasElements) {
            elementsRef.current = entry.elements.map((el: any) => {
                if (el.kind === 'text') return { ...el };
                if (el.kind === 'image') {
                    const isDrawable = isDrawableImageSource(el.bitmap);
                    const imgEl: ImageElement = { ...el, bitmap: isDrawable ? el.bitmap : undefined };
                    if (!isDrawable && imgEl.src) {
                        const img = new Image();
                        img.src = imgEl.src;
                        img.onload = () => {
                            imgEl.bitmap = img;
                            redrawViewCanvas();
                        };
                    }
                    return imgEl;
                }
                return {
                    kind: el.kind ?? 'stroke',
                    ...el,
                    points: el.points.map((pt: any) => ({ ...pt }))
                };
            });
            setIsCanvasEmpty(elementsRef.current.length === 0);
            
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            elementsRef.current.forEach((el: any) => {
                const bounds = getElementBounds(el);
                if (bounds.minX < minX) minX = bounds.minX;
                if (bounds.maxX > maxX) maxX = bounds.maxX;
                if (bounds.minY < minY) minY = bounds.minY;
                if (bounds.maxY > maxY) maxY = bounds.maxY;
            });
            drawBoundsRef.current = { minX, minY, maxX, maxY };
            zoomToContent();
        } else if (hasStrokes) {
            elementsRef.current = entry.strokes.map((s: any) => ({
                kind: 'stroke',
                ...s,
                points: s.points.map((pt: any) => ({ ...pt }))
            }));
            setIsCanvasEmpty(elementsRef.current.length === 0);
            
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            elementsRef.current.forEach((el: any) => {
                const bounds = getElementBounds(el);
                if (bounds.minX < minX) minX = bounds.minX;
                if (bounds.maxX > maxX) maxX = bounds.maxX;
                if (bounds.minY < minY) minY = bounds.minY;
                if (bounds.maxY > maxY) maxY = bounds.maxY;
            });
            drawBoundsRef.current = { minX, minY, maxX, maxY };
            zoomToContent();
        } else if (fallbackImage) {
            const img = new Image();
            img.src = fallbackImage;
            img.onload = () => {
                const imgWidth = img.width || 800;
                const imgHeight = img.height || 600;
                const imgX = 6000 - imgWidth / 2;
                const imgY = 6000 - imgHeight / 2;
                const imgElement: ImageElement = {
                    kind: 'image',
                    id: crypto.randomUUID(),
                    x: imgX,
                    y: imgY,
                    width: imgWidth,
                    height: imgHeight,
                    src: fallbackImage,
                    bitmap: img
                };
                elementsRef.current = [imgElement];
                setIsCanvasEmpty(false);
                drawBoundsRef.current = {
                    minX: imgX,
                    minY: imgY,
                    maxX: imgX + imgWidth,
                    maxY: imgY + imgHeight
                };
                zoomToContent();
                markCanvasClean();
                redrawViewCanvas();
                scheduleAutosave();
            };
        } else {
            elementsRef.current = [];
            setIsCanvasEmpty(true);
            resetView();
        }

        setResults(entry.results || []);
        setDictOfVars(entry.dictOfVars || {});
        loadedHistoryEntryIdRef.current = entry.id;
        markCanvasClean();
        redrawViewCanvas();
        scheduleAutosave();
    };

    const {
        isCopilotOpen,
        setIsCopilotOpen,
        copilotMessages,
        copilotInput,
        setCopilotInput,
        isCopilotLoading,
        isCopilotStreaming,
        sendCopilotMessage,
    } = useCopilotChat(dictOfVars, results);

    const handleTryExample = (problem: typeof EXAMPLE_PROBLEMS[number]) => {
        flushLiveCanvasSave();
        trackEvent('example_clicked', {
            example_id: problem.id,
            example_name: problem.name
        });
        setResults([]);
        setDictOfVars({});
        drawStrokes(problem.strokes);
        markCanvasDirty();
        setTimeout(() => {
            runRoute();
        }, 600);
    };

    const handleClearCanvas = useCallback(() => {
        setClearCanvasModalOpen(false);
        loadedHistoryEntryIdRef.current = null;

        // Clear persisted live canvas from IndexedDB
        clearLiveCanvas(activeCanvasId).catch(console.error);

        // Reset canvas strokes, images, camera transform
        resetCanvas();

        // Clear all solved result cards, variables, and region skeletons
        setResults([]);
        setDictOfVars({});
        setActiveSolveRegion(null);
        setSkeletonVisible(false);
        setSkeletonRegion(null);
        markCanvasClean();
    }, [activeCanvasId, resetCanvas, setResults, setDictOfVars, markCanvasClean]);

    const handleDeleteHistoryEntry = useCallback((id: string) => {
        deleteHistoryItem(id);
        // If the item currently loaded on screen is what got deleted, reset the canvas
        if (loadedHistoryEntryIdRef.current === id) {
            loadedHistoryEntryIdRef.current = null;
            clearLiveCanvas(activeCanvasId).catch(console.error);
            resetCanvas();
            setResults([]);
            setDictOfVars({});
            setActiveSolveRegion(null);
            setSkeletonVisible(false);
            setSkeletonRegion(null);
            markCanvasClean();
        }
    }, [activeCanvasId, deleteHistoryItem, resetCanvas, setResults, setDictOfVars, markCanvasClean]);

    const handleClearHistory = useCallback(() => {
        clearHistory();
        loadedHistoryEntryIdRef.current = null;
        clearLiveCanvas(activeCanvasId).catch(console.error);
        resetCanvas();
        setResults([]);
        setDictOfVars({});
        setActiveSolveRegion(null);
        setSkeletonVisible(false);
        setSkeletonRegion(null);
        markCanvasClean();
    }, [activeCanvasId, clearHistory, resetCanvas, setResults, setDictOfVars, markCanvasClean]);

    const showExamples = isCanvasEmpty && !canUndo && !canRedo && results.length === 0 && !isFocusMode;

    const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const activeTag = document.activeElement?.tagName.toLowerCase();
            if (activeTag === 'input' || activeTag === 'textarea' || document.activeElement?.getAttribute('contenteditable') === 'true') {
                return;
            }

            // Don't intercept shortcuts when editing text on the canvas
            if (activeTextEdit) {
                return;
            }

            const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
            const cmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

            // Copy: cmd/ctrl + c
            if (cmdOrCtrl && !e.shiftKey && e.key.toLowerCase() === 'c') {
                if (activeTool === 'select' && selectedElementIds.length > 0) {
                    e.preventDefault();
                    copySelectedElements();
                    return;
                }
            }
            // Paste: cmd/ctrl + v
            else if (cmdOrCtrl && !e.shiftKey && e.key.toLowerCase() === 'v') {
                if (activeTool === 'select') {
                    e.preventDefault();
                    pasteElements();
                    return;
                }
            }
            // Duplicate: cmd/ctrl + d
            else if (cmdOrCtrl && !e.shiftKey && e.key.toLowerCase() === 'd') {
                if (activeTool === 'select' && selectedElementIds.length > 0) {
                    e.preventDefault();
                    duplicateSelectedElements();
                    return;
                }
            }
            // Undo: cmd/ctrl + z
            else if (cmdOrCtrl && !e.shiftKey && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                undo();
                return;
            }
            // Redo: cmd/ctrl + shift + z
            else if (cmdOrCtrl && e.shiftKey && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                redo();
                return;
            }
            // Escape to clear selection
            else if (e.key === 'Escape') {
                e.preventDefault();
                setSelectedElementIds([]);
                return;
            }
            // Help: ? (shift + /)
            else if (e.key === '?') {
                e.preventDefault();
                setIsShortcutsOpen(true);
                return;
            }

            // Disable single-key shortcuts if the Text Tool is active to prevent accidental shape switching
            if (activeTool === 'text') {
                return;
            }

            // Pen: P
            if (!cmdOrCtrl && !e.altKey && e.key.toLowerCase() === 'p') {
                setActiveTool('pen');
                setSelectedShape('freehand');
            }
            // Hand: H
            else if (!cmdOrCtrl && !e.altKey && e.key.toLowerCase() === 'h') {
                setActiveTool('hand');
            }
            // Eraser: E
            else if (!cmdOrCtrl && !e.altKey && e.key.toLowerCase() === 'e') {
                setActiveTool('eraser');
            }
            // Line: L
            else if (!cmdOrCtrl && !e.altKey && e.key.toLowerCase() === 'l') {
                setActiveTool('pen');
                setSelectedShape('line');
            }
            // Rectangle: R
            else if (!cmdOrCtrl && !e.altKey && e.key.toLowerCase() === 'r') {
                setActiveTool('pen');
                setSelectedShape('rectangle');
            }
            // Circle: C
            else if (!cmdOrCtrl && !e.altKey && e.key.toLowerCase() === 'c') {
                setActiveTool('pen');
                setSelectedShape('circle');
            }
            // Triangle: T
            else if (!cmdOrCtrl && !e.altKey && e.key.toLowerCase() === 't') {
                setActiveTool('pen');
                setSelectedShape('triangle');
            }
            // Focus Mode: F
            else if (!cmdOrCtrl && !e.altKey && e.key.toLowerCase() === 'f') {
                e.preventDefault();
                toggleFocusMode();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [undo, redo, setIsEraser, setSelectedShape, toggleFocusMode, setSelectedElementIds, activeTool, setActiveTool, activeTextEdit, copySelectedElements, pasteElements, duplicateSelectedElements, selectedElementIds]);

    const [isSidebarOpen, setIsSidebarOpen] = useState(false);

    // Lock document scroll while on the canvas screen to prevent margin/header scroll-off issues
    useEffect(() => {
        const originalOverflow = document.body.style.overflow;
        const originalOverscroll = document.body.style.overscrollBehavior;
        document.body.style.overflow = 'hidden';
        document.body.style.overscrollBehavior = 'none';
        window.scrollTo(0, 0);

        return () => {
            document.body.style.overflow = originalOverflow;
            document.body.style.overscrollBehavior = originalOverscroll;
        };
    }, []);

    return (
        <div
            className="fixed inset-0 w-full h-full overflow-hidden select-none"
            style={{ viewTransitionName: 'notebook-paper' }}
        >
            {/* Left side collapsible Sidebar panel containing Memory and Solve History */}
            <HistorySidebar
                isOpen={isSidebarOpen && !isFocusMode}
                onClose={() => setIsSidebarOpen(false)}
                dictOfVars={dictOfVars}
                history={history}
                showAllNotebooks={showAllNotebooks}
                onToggleShowAllNotebooks={setShowAllNotebooks}
                onSelectEntry={handleSelectHistoryEntry}
                onClearHistory={handleClearHistory}
                onDeleteEntry={handleDeleteHistoryEntry}
                getHistoryEntryImage={getHistoryEntryImage}
            />

            {/* Cloud Sync / Authentication Manager (Top-Right) */}
            <div className="canvas-controls-enter absolute z-controls top-[calc(1.25rem+env(safe-area-inset-top))] right-[calc(1.25rem+env(safe-area-inset-right))]">
                <AuthManager
                    user={user}
                    clearHistory={clearHistory}
                    isFocusMode={isFocusMode}
                    opened={authModalOpened}
                    onOpenedChange={setAuthModalOpened}
                    initialSignUp={authInitialSignUp}
                />
            </div>

            {/* Sidebar Toggle, Logo & Library Navigation (Top-Left) */}
            <div className={`canvas-controls-enter absolute z-controls top-[calc(1.25rem+env(safe-area-inset-top))] left-[calc(1.25rem+env(safe-area-inset-left))] flex items-center gap-2 pointer-events-auto transition-opacity duration-300 ${isFocusMode ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
                <button
                    onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                    className={`bg-white dark:bg-[#1e1e1e] hover:bg-slate-50 dark:hover:bg-[#2e2e2e] text-stone-700 dark:text-white border border-stone-200 dark:border-[#333] transition-all shadow-lg p-2.5 h-10 w-10 rounded-lg flex items-center justify-center cursor-pointer ${isSidebarOpen ? 'bg-slate-100 dark:bg-[#333] border-stone-300 dark:border-white/20' : ''}`}
                    title="Toggle Sidebar"
                    aria-label={isSidebarOpen ? "Close history and memory sidebar" : "Open history and memory sidebar"}
                >
                    {isSidebarOpen ? <X size={18} /> : <Menu size={18} />}
                </button>

                {/* Standalone Logo & Title when Sidebar is closed */}
                {!isSidebarOpen && (
                    <div className="flex items-center gap-2 bg-white/90 dark:bg-black/80 backdrop-blur-md px-3.5 h-10 border border-stone-200 dark:border-[#333] rounded-xl shadow-lg animate-in fade-in slide-in-from-left-4 duration-300">
                        <span 
                            onClick={() => (user ? void runViewTransition(() => navigate('/library')) : undefined)}
                            className={user ? 'cursor-pointer hover:opacity-80' : ''}
                        >
                            <Wordmark size="sm" />
                        </span>
                        {routeCanvasId && (
                            <>
                                <span className="text-stone-300 dark:text-stone-700 select-none">/</span>
                                {isEditingTitle ? (
                                    <input
                                        type="text"
                                        value={tempTitle}
                                        onChange={(e) => setTempTitle(e.target.value)}
                                        onBlur={handleSaveTitle}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') handleSaveTitle();
                                            if (e.key === 'Escape') setIsEditingTitle(false);
                                        }}
                                        autoFocus
                                        className="bg-transparent text-xs font-bold text-stone-900 dark:text-white border-b border-[var(--lib-accent)] outline-none w-28 px-1 font-sans"
                                    />
                                ) : (
                                    <span 
                                        onClick={() => {
                                            setTempTitle(canvasTitle);
                                            setIsEditingTitle(true);
                                        }}
                                        className="text-xs font-semibold text-stone-600 dark:text-stone-300 hover:text-[var(--lib-accent)] cursor-pointer max-w-[140px] truncate select-none font-sans"
                                        title="Click to rename notebook"
                                    >
                                        {canvasTitle}
                                    </span>
                                )}
                            </>
                        )}
                    </div>
                )}

                {user && (
                    <button
                        onClick={() => void runViewTransition(() => navigate('/library'))}
                        className="bg-white/90 dark:bg-black/80 hover:bg-slate-50 dark:hover:bg-[#1e1e1e] text-stone-700 dark:text-stone-300 hover:text-[var(--lib-accent)] border border-stone-200 dark:border-[#333] transition-all shadow-lg px-3 h-10 rounded-xl flex items-center gap-1.5 font-bold text-xs cursor-pointer"
                        title="Open Library"
                    >
                        <BookOpen size={15} />
                        <span className="hidden sm:inline">Library</span>
                    </button>
                )}
            </div>

            {/* Centered Horizontal Toolbar */}
            <div className={`absolute z-controls top-[calc(1.25rem+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 flex items-center bg-white/95 dark:bg-[#1c1c1f]/95 border border-stone-200/80 dark:border-stone-800/80 px-2.5 h-12 rounded-xl shadow-xl pointer-events-auto transition-all duration-300 ${isFocusMode ? 'opacity-0 pointer-events-none' : 'opacity-100'} gap-1`}>
                {/* Tool Selector Segmented Control */}
                <div className="flex items-center gap-1">
                    {[
                        { id: 'pen' as const, label: 'Pen', icon: <Pen size={14} /> },
                        { id: 'fountain' as const, label: 'Fountain Pen', icon: <PenTool size={14} /> },
                        { id: 'marker' as const, label: 'Marker', icon: <Paintbrush size={14} /> },
                        { id: 'highlighter' as const, label: 'Highlighter', icon: <Highlighter size={14} /> },
                        { id: 'eraser' as const, label: 'Eraser', icon: <Eraser size={14} /> },
                        { id: 'hand' as const, label: 'Hand Tool', icon: <Hand size={14} /> },
                        { id: 'select' as const, label: 'Select Element', icon: <MousePointer size={14} /> },
                        { id: 'text' as const, label: 'Text Tool', icon: <Type size={14} /> },
                        { id: 'solve' as const, label: 'Solve', icon: <Scissors size={14} /> },
                    ].map((t) => {
                        const isConfigurable = ['pen', 'fountain', 'marker', 'highlighter', 'eraser', 'select', 'text'].includes(t.id);
                        const isActive = activeTool === t.id;

                        const buttonElement = (
                            <button
                                key={t.id}
                                onClick={() => {
                                    if (isActive) {
                                        setPopoverOpen(!popoverOpen);
                                    } else {
                                        setActiveTool(t.id);
                                        setPopoverOpen(false);
                                        if (['pen', 'fountain', 'marker', 'highlighter'].includes(t.id)) {
                                            setSelectedShape('freehand');
                                        }
                                    }
                                }}
                                className={`cursor-pointer transition-all w-9 h-9 flex items-center justify-center rounded-lg relative ${
                                    isActive 
                                        ? 'bg-stone-100 dark:bg-white/10 text-stone-950 dark:text-white font-bold shadow-none' 
                                        : 'hover:bg-stone-100 dark:hover:bg-white/5 text-stone-600 dark:text-gray-300'
                                }`}
                                title={t.label}
                                aria-label={`Select ${t.label} tool`}
                                aria-haspopup={isConfigurable ? "dialog" : undefined}
                                aria-expanded={isConfigurable && isActive ? popoverOpen : undefined}
                            >
                                {t.icon}
                                {isActive && t.id !== 'eraser' && (
                                    <div 
                                        className="absolute bottom-1 right-1 w-2 h-2 rounded-full border border-white dark:border-stone-900 shadow-sm"
                                        style={{ backgroundColor: color }}
                                    />
                                )}
                            </button>
                        );

                        if (isConfigurable && isActive) {
                            return (
                                <Popover
                                    key={t.id}
                                    opened={popoverOpen}
                                    onChange={setPopoverOpen}
                                    position="bottom"
                                    withArrow
                                    shadow="md"
                                    trapFocus
                                    withinPortal
                                    transitionProps={{ transition: 'pop', duration: 160 }}
                                >
                                    <Popover.Target>
                                        {buttonElement}
                                    </Popover.Target>
                                    <Popover.Dropdown className="bg-white/95 dark:bg-[#16161a]/95 border border-stone-200/80 dark:border-white/[0.08] backdrop-blur-md p-3 rounded-2xl shadow-2xl flex flex-col gap-3">
                                        {t.id === 'select' ? (
                                            <div className="flex flex-col gap-1.5 select-none">
                                                <span className="text-[10px] uppercase font-bold tracking-wider text-stone-400 dark:text-gray-500">
                                                    Selection Mode
                                                </span>
                                                <div className="flex items-center gap-2">
                                                    <Button
                                                        size="xs"
                                                        variant={selectedSelectionShape === 'rectangle' ? 'default' : 'outline'}
                                                        className={`flex-1 flex items-center justify-center gap-1.5 h-8 text-xs font-bold ${
                                                            selectedSelectionShape === 'rectangle'
                                                                ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950 hover:bg-stone-850 dark:hover:bg-stone-100'
                                                                : 'border-stone-200 dark:border-stone-850 hover:bg-stone-50 dark:hover:bg-white/5'
                                                        }`}
                                                        onClick={() => setSelectedSelectionShape('rectangle')}
                                                    >
                                                        <Square size={13} />
                                                        Rectangle
                                                    </Button>
                                                    <Button
                                                        size="xs"
                                                        variant={selectedSelectionShape === 'lasso' ? 'default' : 'outline'}
                                                        className={`flex-1 flex items-center justify-center gap-1.5 h-8 text-xs font-bold ${
                                                            selectedSelectionShape === 'lasso'
                                                                ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-950 hover:bg-stone-850 dark:hover:bg-stone-100'
                                                                : 'border-stone-200 dark:border-stone-850 hover:bg-stone-50 dark:hover:bg-white/5'
                                                        }`}
                                                        onClick={() => setSelectedSelectionShape('lasso')}
                                                    >
                                                        <LassoSelect size={13} />
                                                        Lasso
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                {/* Continuous Gradient Color Picker inside popover */}
                                                {t.id !== 'eraser' && (
                                                    <GradientColorPicker
                                                        value={color}
                                                        onChange={handleColorChange}
                                                        lightnessRange={t.id === 'highlighter' ? [0.55, 0.90] : undefined}
                                                    />
                                                )}

                                                {/* Width slider inside popover */}
                                                <div className="flex flex-col gap-1">
                                                    <span className="text-[10px] uppercase font-bold tracking-wider text-stone-400 dark:text-gray-500 select-none">
                                                        {t.id === 'text' ? 'Font Size' : 'Thickness'}
                                                    </span>
                                                    <div className="flex items-center gap-3 min-w-[150px] select-none">
                                                        <Slider
                                                            size="xs"
                                                            className="flex-1"
                                                            min={WIDTH_RANGES[t.id]?.min ?? 1}
                                                            max={WIDTH_RANGES[t.id]?.max ?? 20}
                                                            value={t.id === 'eraser' ? eraserWidth : strokeWidth}
                                                            onChange={handleWidthChange}
                                                            label={null}
                                                            styles={{
                                                                thumb: { transition: 'transform 100ms ease' }
                                                            }}
                                                        />
                                                        <span className="text-[11px] font-bold text-stone-500 dark:text-gray-400 font-mono w-7 text-right select-none">
                                                            {(t.id === 'eraser' ? eraserWidth : strokeWidth)}px
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* Opacity slider inside popover (only for drawing tools) */}
                                                {t.id !== 'eraser' && (
                                                    <div className="flex flex-col gap-1 mt-1">
                                                        <span className="text-[10px] uppercase font-bold tracking-wider text-stone-400 dark:text-gray-500 select-none">
                                                            Opacity
                                                        </span>
                                                        <div className="flex items-center gap-3 min-w-[150px] select-none">
                                                            <Slider
                                                                size="xs"
                                                                className="flex-1"
                                                                min={0.1}
                                                                max={t.id === 'highlighter' ? 0.6 : 1.0}
                                                                step={0.05}
                                                                value={strokeOpacity}
                                                                onChange={handleOpacityChange}
                                                                label={null}
                                                                styles={{
                                                                    thumb: { transition: 'transform 100ms ease' }
                                                                }}
                                                            />
                                                            <span className="text-[11px] font-bold text-stone-500 dark:text-gray-400 font-mono w-7 text-right select-none">
                                                                {Math.round(strokeOpacity * 100)}%
                                                            </span>
                                                        </div>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </Popover.Dropdown>
                                </Popover>
                            );
                        }

                        return buttonElement;
                    })}

                    {/* Divider */}
                    <div className="h-6 w-[1px] bg-stone-200 dark:bg-stone-800 mx-1" />

                    {/* Insert Image Button */}
                    <button
                        onClick={() => fileInputRef.current?.click()}
                        className="cursor-pointer transition-all w-9 h-9 flex items-center justify-center rounded-lg hover:bg-stone-100 dark:hover:bg-white/5 text-stone-600 dark:text-gray-300 relative"
                        title="Insert Image"
                        aria-label="Insert Image"
                    >
                        <ImageIcon size={14} />
                    </button>
                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileChange}
                        accept="image/*"
                        className="hidden"
                    />
                </div>

                {/* Divider */}
                <div className="h-6 w-[1px] bg-stone-200 dark:bg-stone-800 mx-1" />

                {/* Clear Canvas Button */}
                <button
                    onClick={() => setClearCanvasModalOpen(true)}
                    className="bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-stone-300 transition-all h-9 w-9 p-0 flex items-center justify-center rounded-lg cursor-pointer"
                    title="Clear this canvas (cannot be undone)"
                    aria-label="Clear Canvas"
                >
                    <Trash2 size={16} className="text-stone-600 dark:text-stone-300" />
                </button>


                {/* Shape Tool Selector Button */}
                {activeTool === 'pen' && (
                    <>
                        {/* Divider */}
                        <div className="h-6 w-[1px] bg-stone-200 dark:bg-stone-800 mx-1" />
                        <div className="relative">
                            <button
                                onClick={() => {
                                    setIsShapeMenuOpen(!isShapeMenuOpen);
                                }}
                                className={`bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white rounded-lg flex items-center justify-center h-9 w-9 transition-all cursor-pointer ${isShapeMenuOpen ? 'bg-stone-100 dark:bg-white/10' : ''}`}
                                title="Select Drawing Tool"
                                aria-label={`Select shape drawing tool (currently active: ${selectedShape === 'freehand' ? 'Pen' : selectedShape})`}
                            >
                                {selectedShape === 'freehand' && <Pen size={14} className="text-stone-500 dark:text-gray-300" />}
                                {selectedShape === 'line' && <Slash size={14} className="text-stone-500 dark:text-gray-300" />}
                                {selectedShape === 'rectangle' && <Square size={14} className="text-stone-500 dark:text-gray-300" />}
                                {selectedShape === 'circle' && <Circle size={14} className="text-stone-500 dark:text-gray-300" />}
                                {selectedShape === 'triangle' && <Triangle size={14} className="text-stone-500 dark:text-gray-300" />}
                            </button>
                            
                            {isShapeMenuOpen && (
                                <div className="absolute top-12 left-1/2 -translate-x-1/2 bg-white dark:bg-[#18181c] border border-stone-200 dark:border-[#2d2d30] p-1.5 rounded-xl shadow-2xl z-50 flex flex-col gap-0.5 min-w-[125px] pointer-events-auto animate-in fade-in slide-in-from-top-2 duration-150">
                                    {[
                                        { id: 'freehand' as const, label: 'Pen', icon: <Pen size={13} /> },
                                        { id: 'line' as const, label: 'Line', icon: <Slash size={13} /> },
                                        { id: 'rectangle' as const, label: 'Rectangle', icon: <Square size={13} /> },
                                        { id: 'circle' as const, label: 'Circle', icon: <Circle size={13} /> },
                                        { id: 'triangle' as const, label: 'Triangle', icon: <Triangle size={13} /> },
                                    ].map((tool) => (
                                        <button
                                            key={tool.id}
                                            onClick={() => {
                                                setSelectedShape(tool.id);
                                                setActiveTool('pen');
                                                setIsShapeMenuOpen(false);
                                            }}
                                            className={`cursor-pointer hover:bg-stone-100 dark:hover:bg-white/5 transition-colors p-1.5 text-left rounded-lg text-xs flex items-center gap-2 w-full text-stone-700 dark:text-white ${selectedShape === tool.id ? 'bg-stone-150 dark:bg-white/10 font-bold' : ''}`}
                                            aria-label={`Use ${tool.label} drawing tool`}
                                        >
                                            <span className="text-stone-400 dark:text-gray-400">{tool.icon}</span>
                                            <span>{tool.label}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </>
                )}



                {/* Keyboard Shortcuts Button */}
                <button
                    onClick={() => setIsShortcutsOpen(true)}
                    className="bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white transition-all h-9 w-9 p-0 flex items-center justify-center rounded-lg cursor-pointer font-bold font-sans text-xs"
                    title="Keyboard Shortcuts (?)"
                    aria-label="Open Keyboard Shortcuts Reference list"
                >
                    ?
                </button>

                {/* Theme Toggle Button */}
                <button
                    onClick={toggleColorScheme}
                    className="bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white transition-all h-9 w-9 p-0 flex items-center justify-center rounded-lg cursor-pointer group"
                    title={colorScheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    aria-label={colorScheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                >
                    <div className="relative w-4 h-4 flex items-center justify-center">
                        <Sun
                            size={14}
                            className={`absolute text-amber-500 dark:text-stone-100 transition-all duration-300 transform ${
                                colorScheme === 'dark' ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0'
                            }`}
                        />
                        <Moon
                            size={14}
                            className={`absolute text-stone-600 dark:text-stone-300 transition-all duration-300 transform ${
                                colorScheme === 'light' ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-0 opacity-0'
                            }`}
                        />
                    </div>
                </button>

                {/* Focus/Presentation Mode Button */}
                <button
                    onClick={toggleFocusMode}
                    className={`bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white transition-all h-9 w-9 p-0 flex items-center justify-center rounded-lg cursor-pointer ${isFocusMode ? 'bg-stone-100 dark:bg-stone-800 border-stone-300 dark:border-stone-700' : ''}`}
                    title="Focus Mode (F)"
                    aria-label="Toggle Fullscreen Focus Mode"
                >
                    <Eye size={14} className={isFocusMode ? 'text-stone-955 dark:text-white' : 'text-stone-500 dark:text-gray-300'} />
                </button>
            </div>



            {/* Main Interactive Canvas */}
            <canvas
                ref={canvasRef}
                id="canvas"
                className={`absolute top-0 left-0 w-full h-full touch-none ${
                    colorScheme === 'light' ? 'invert-[0.93] hue-rotate-180' : ''
                }`}
                style={{ cursor: canvasCursor }}
                width={windowSize.width}
                height={windowSize.height}
                onMouseDown={handleMouseDown}
                onMouseMove={draw}
                onMouseUp={stopDrawing}
                onMouseOut={stopDrawing}
                onTouchStart={handleTouchStart}
                onTouchMove={drawTouch}
                onTouchEnd={stopDrawingTouch}
            />
            {activeTextEdit && (() => {
                const measuredWidth = measureTextWidth(activeTextEdit.text || '', activeTextEdit.fontSize);
                const textareaWidth = (measuredWidth + 24) * camera.scale;
                const lineCount = activeTextEdit.text.split('\n').length;
                const textareaHeight = (lineCount * activeTextEdit.fontSize * 1.2 + 8) * camera.scale;

                return (
                    <textarea
                        className={`select-text-editor absolute !outline-none focus:!outline-none focus-visible:!outline-none resize-none p-0 m-0 overflow-hidden font-sans z-50 focus:ring-0 select-text ${
                            colorScheme === 'light' ? 'invert-[0.93] hue-rotate-180' : ''
                        }`}
                        style={{
                            left: activeTextEdit.x * camera.scale + camera.offsetX,
                            top: (activeTextEdit.y - activeTextEdit.fontSize) * camera.scale + camera.offsetY,
                            fontSize: `${activeTextEdit.fontSize * camera.scale}px`,
                            lineHeight: '1.2',
                            color: activeTextEdit.color,
                            width: `${textareaWidth}px`,
                            height: `${textareaHeight}px`,
                            minHeight: `${activeTextEdit.fontSize * camera.scale * 1.4}px`,
                            caretColor: activeTextEdit.color,
                            border: selectedElementIds.includes(activeTextEdit.id) ? 'none' : '1.5px dashed rgba(156, 163, 175, 0.5)',
                            outline: 'none',
                            boxShadow: 'none',
                            fontFamily: 'sans-serif',
                            backgroundColor: 'transparent'
                        }}
                        autoFocus
                        placeholder="Type here..."
                        value={activeTextEdit.text}
                        onBlur={commitTextEdit}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setActiveTextEdit(null);
                                setTimeout(() => redrawViewCanvas(), 0);
                            }
                        }}
                        onChange={(e) => {
                            setActiveTextEdit((prev: any) => prev ? { ...prev, text: e.target.value } : null);
                        }}
                    />
                );
            })()}
            {activeSolveBox && activeSolveRegion && (
                <div 
                    className={`absolute inset-0 z-canvas-overlay pointer-events-none transition-opacity duration-200 ${
                        isDrawing ? 'opacity-0' : 'opacity-100'
                    }`}
                >
                    <svg className="w-full h-full">
                        <rect
                            x={activeSolveBox.x}
                            y={activeSolveBox.y}
                            width={activeSolveBox.width}
                            height={activeSolveBox.height}
                            fill={activeSolveRegion.status === 'scanning' ? 'rgba(120, 113, 108, 0.05)' : 'none'}
                            stroke={activeSolveRegion.status === 'scanning' ? 'rgba(120, 113, 108, 0.6)' : 'rgba(120, 113, 108, 0.35)'}
                            strokeWidth={activeSolveRegion.status === 'scanning' ? '2' : '1.5'}
                            strokeDasharray={activeSolveRegion.status === 'scanning' ? '6 4' : '4 4'}
                            rx="4"
                            className={activeSolveRegion.status === 'scanning' ? 'animate-pulse' : ''}
                        />
                        <text
                            x={activeSolveBox.x + 8}
                            y={activeSolveBox.y - 6 < 15 ? activeSolveBox.y + 14 : activeSolveBox.y - 6}
                            fill="rgba(120, 113, 108, 0.8)"
                            className="text-[9px] font-sans font-bold select-none uppercase tracking-wider"
                        >
                            {activeSolveRegion.status === 'scanning' ? 'Solving Region...' : 'Solved Region'}
                        </text>
                    </svg>
                </div>
            )}
            {skeletonRegion && (
                <div className={`transition-opacity duration-500 ${skeletonVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                    <ResultSkeleton 
                        position={getCardPosition({ bounds: skeletonRegion.bounds }, results.length)} 
                        zoomScale={camera.scale}
                    />
                </div>
            )}
            {results && results.map((result, index) => (
                <DraggableResultCard
                    key={result.id || index}
                    result={result}
                    defaultPosition={getCardPosition(result, index)}
                    setPosition={(newPos) => handleCardPositionChange(result, newPos)}
                    onShare={handleShareResult}
                    zoomScale={camera.scale}
                    onUpdateResult={handleUpdateResult}
                    isSelected={selectedElementIds.includes(result.id)}
                    isSelectMode={activeTool === 'select'}
                    onSelectCard={(shiftKey) => handleSelectCard(result.id, shiftKey)}
                    onDragStart={saveState}
                    onSizeChange={handleCardSizeChange}
                />
            ))}

            {isScanning && <div className="scanning-laser" />}

            {showExamples && (
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-canvas-placeholder flex flex-col items-center gap-6 max-w-lg w-full px-6 text-center select-none pointer-events-none">
                    <div className="flex flex-col items-center gap-2 pointer-events-auto">
                        <h2 className="text-2xl sm:text-3xl font-extrabold text-stone-900 dark:text-white tracking-tight">
                            Unlock the Power of <span className="text-stone-900 dark:text-white font-extrabold">SolveIQ</span>
                        </h2>
                        <p className="text-stone-500 dark:text-gray-400 text-sm max-w-sm">
                            Draw your equations or click one of our pre-baked math examples below to see SolveIQ scan and solve in real-time.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full mt-2 pointer-events-auto">
                        {EXAMPLE_PROBLEMS.map((problem, index) => {
                            const isLastOdd = index === EXAMPLE_PROBLEMS.length - 1 && EXAMPLE_PROBLEMS.length % 2 !== 0;
                            return (
                                <button
                                    key={problem.id}
                                    onClick={() => handleTryExample(problem)}
                                    className={`cursor-pointer flex flex-col items-center text-center p-3.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-white/5 hover:bg-stone-50 dark:hover:bg-white/10 hover:border-stone-300 dark:hover:border-white/20 active:scale-[0.98] transition-all text-stone-900 dark:text-white backdrop-blur-md shadow-lg group ${
                                        isLastOdd ? 'sm:col-span-2 sm:w-[calc(50%-6px)] sm:mx-auto' : ''
                                    }`}
                                >
                                    <span className="text-sm font-bold text-stone-900 dark:text-white group-hover:opacity-85">
                                        {problem.name}
                                    </span>
                                    <span className="text-xs text-stone-500 dark:text-gray-400 mt-1 leading-normal line-clamp-2">
                                        {problem.description}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Bottom Left Controls (Zoom and Undo/Redo) */}
            <div className={`absolute z-controls bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-[calc(1.25rem+env(safe-area-inset-left))] pointer-events-auto flex items-center gap-2 transition-opacity duration-300 ${isFocusMode ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
                {/* Zoom Control Group */}
                <div className="flex items-center bg-white/95 dark:bg-[#1c1c1f]/95 border border-stone-200/80 dark:border-stone-800/80 h-10 rounded-xl shadow-lg px-1.5 gap-0.5">
                    {/* Zoom Out */}
                    <button
                        onClick={zoomOut}
                        className="bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white transition-all h-7 w-7 p-0 flex items-center justify-center rounded-lg cursor-pointer"
                        title="Zoom Out"
                        aria-label="Zoom Out"
                    >
                        <Minus size={14} className="text-stone-500 dark:text-gray-300" />
                    </button>
                    
                    {/* Current Zoom Menu trigger */}
                    <MantineMenu shadow="md" width={160} position="top-start" transitionProps={{ transition: 'pop-bottom-left', duration: 160 }}>
                        <MantineMenu.Target>
                            <button
                                className="bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white transition-all h-7 px-2.5 flex items-center justify-center rounded-lg cursor-pointer text-xs font-mono font-bold select-none min-w-[50px]"
                                title="Zoom Options"
                                aria-label={`Zoom controls (current zoom: ${Math.round(camera.scale * 100)}%)`}
                            >
                                {Math.round(camera.scale * 100)}%
                            </button>
                        </MantineMenu.Target>

                        <MantineMenu.Dropdown className="bg-white/95 dark:bg-[#16161a]/95 border border-stone-200/80 dark:border-white/[0.08] backdrop-blur-md p-1.5 rounded-2xl shadow-2xl z-50">
                            <MantineMenu.Item
                                onClick={zoomIn}
                                leftSection={<ZoomIn size={14} className="text-stone-500" />}
                                className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2"
                            >
                                Zoom In
                            </MantineMenu.Item>
                            <MantineMenu.Item
                                onClick={zoomOut}
                                leftSection={<ZoomOut size={14} className="text-stone-500" />}
                                className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2"
                            >
                                Zoom Out
                            </MantineMenu.Item>
                            <MantineMenu.Item
                                onClick={zoomToContent}
                                leftSection={<Target size={14} className="text-stone-500" />}
                                className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2"
                            >
                                Zoom to Fit
                            </MantineMenu.Item>
                            <MantineMenu.Item
                                onClick={resetView}
                                leftSection={<Maximize size={14} className="text-stone-500" />}
                                className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2"
                            >
                                Reset to 100%
                            </MantineMenu.Item>

                            <MantineMenu.Divider className="border-stone-100 dark:border-stone-800/60 my-1" />

                            <MantineMenu.Item
                                onClick={() => setShowGrid(!showGrid)}
                                closeMenuOnClick={false}
                                leftSection={<Grid size={14} className="text-stone-500" />}
                                rightSection={
                                    <div className={`w-3.5 h-3.5 rounded border border-stone-300 dark:border-stone-600 flex items-center justify-center transition-colors ${showGrid ? 'bg-stone-900 dark:bg-stone-100 border-none' : ''}`}>
                                        {showGrid && <span className="text-[9px] text-white dark:text-stone-900 font-bold">✓</span>}
                                    </div>
                                }
                                className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2"
                            >
                                Grid Background
                            </MantineMenu.Item>
                        </MantineMenu.Dropdown>
                    </MantineMenu>

                    {/* Zoom In */}
                    <button
                        onClick={zoomIn}
                        className="bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white transition-all h-7 w-7 p-0 flex items-center justify-center rounded-lg cursor-pointer"
                        title="Zoom In"
                        aria-label="Zoom In"
                    >
                        <Plus size={14} className="text-stone-500 dark:text-gray-300" />
                    </button>
                </div>

                {/* Undo/Redo Control Group */}
                <div className="flex items-center bg-white/95 dark:bg-[#1c1c1f]/95 border border-stone-200/80 dark:border-stone-800/80 h-10 rounded-xl shadow-lg px-1.5 gap-0.5">
                    {/* Undo */}
                    <button
                        onClick={undo}
                        disabled={!canUndo}
                        className="bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white transition-all h-7 w-7 p-0 flex items-center justify-center rounded-lg disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer"
                        title="Undo (Ctrl+Z / ⌘+Z)"
                        aria-label="Undo last canvas stroke"
                    >
                        <Undo2 size={14} className="text-stone-500 dark:text-gray-300" />
                    </button>

                    {/* Redo */}
                    <button
                        onClick={redo}
                        disabled={!canRedo}
                        className="bg-transparent hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-white transition-all h-7 w-7 p-0 flex items-center justify-center rounded-lg disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer"
                        title="Redo (Ctrl+Shift+Z / ⌘+Shift+Z)"
                        aria-label="Redo last undone canvas stroke"
                    >
                        <Redo2 size={14} className="text-stone-500 dark:text-gray-300" />
                    </button>
                </div>
            </div>

            <button
                onClick={() => setIsCopilotOpen(!isCopilotOpen)}
                className={`absolute bottom-6 right-6 z-controls w-14 h-14 sketch-circle border-3 border-stone-900 text-stone-900 bg-white hover:bg-stone-50/50 dark:border-white dark:text-white dark:bg-[#18181c] dark:hover:bg-white/5 flex items-center justify-center cursor-pointer shadow-lg outline-none transition-all duration-200 active:scale-95 ${isFocusMode ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
                title="Vector"
                aria-label={isCopilotOpen ? "Close AI Copilot chat" : "Open AI Copilot chat"}
            >
                {isCopilotOpen ? <X size={22} strokeWidth={3} className="text-stone-900 dark:text-white" /> : <MessageSquare size={22} strokeWidth={3} className="text-stone-900 dark:text-white" />}
            </button>

            {/* Copilot Sidebar Panel — kept mounted for smooth open/close transition */}
            <CopilotPanel
                isOpen={isCopilotOpen && !isFocusMode}
                copilotMessages={copilotMessages}
                copilotInput={copilotInput}
                setCopilotInput={setCopilotInput}
                isCopilotStreaming={isCopilotStreaming}
                isCopilotLoading={isCopilotLoading}
                sendCopilotMessage={sendCopilotMessage}
                onClose={() => setIsCopilotOpen(false)}
            />
            <Modal
                opened={isShortcutsOpen}
                onClose={() => setIsShortcutsOpen(false)}
                title={<span className={`font-bold ${colorScheme === 'dark' ? 'text-white' : 'text-stone-900'}`}>Keyboard Shortcuts Reference</span>}
                centered
                styles={{
                    content: {
                        backgroundColor: colorScheme === 'dark' ? '#1c1917' : '#ffffff',
                        border: colorScheme === 'dark' ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(0,0,0,0.1)',
                        borderRadius: '16px',
                        color: colorScheme === 'dark' ? 'white' : '#1c1917',
                    },
                    header: {
                        backgroundColor: colorScheme === 'dark' ? '#1c1917' : '#ffffff',
                        color: colorScheme === 'dark' ? 'white' : '#1c1917',
                        borderBottom: colorScheme === 'dark' ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(0,0,0,0.05)',
                    },
                }}
            >
                <div className="flex flex-col gap-4 text-sm font-sans">
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Undo stroke</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">Ctrl + Z / ⌘ + Z</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Redo stroke</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">Ctrl + Shift + Z / ⌘ + Shift + Z</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Copy selected</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">Ctrl + C / ⌘ + C</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Paste elements</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">Ctrl + V / ⌘ + V</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Duplicate selection</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">Ctrl + D / ⌘ + D</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Pen (Freehand)</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">P</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Eraser</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">E</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Line Tool</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">L</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Rectangle Tool</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">R</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Circle Tool</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">C</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Triangle Tool</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">T</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Zoom in/out</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">Scroll Wheel</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Pan Canvas</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">Space + Drag / Middle Drag</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Reset Canvas View</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">Ctrl + 0 / ⌘ + 0</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-stone-200 dark:border-white/5">
                        <span className="text-stone-500 dark:text-gray-400">Focus / Presentation Mode</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">F</kbd>
                    </div>
                    <div className="flex justify-between items-center py-1.5">
                        <span className="text-stone-500 dark:text-gray-400">Open Shortcuts Help</span>
                        <kbd className="px-2 py-1 bg-stone-100 dark:bg-white/10 rounded text-xs font-mono text-stone-750 dark:text-stone-300 font-bold border border-stone-200 dark:border-white/15">?</kbd>
                    </div>
                </div>
            </Modal>

            {/* Clear Canvas Confirmation Modal */}
            <Modal
                opened={clearCanvasModalOpen}
                onClose={() => setClearCanvasModalOpen(false)}
                title=""
                centered
                size="sm"
                classNames={{
                    content: "bg-white dark:bg-[#18181c] text-stone-800 dark:text-white border border-stone-200 dark:border-stone-800/80 rounded-2xl shadow-2xl p-5 flex flex-col font-sans",
                    header: "bg-transparent pb-0 min-h-0"
                }}
            >
                <div className="text-center py-2 px-1">
                    <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 mx-auto flex items-center justify-center mb-3.5 shadow-inner">
                        <Trash2 size={24} />
                    </div>
                    <h3 className="text-lg font-bold text-stone-900 dark:text-white mb-2">
                        Clear Canvas?
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mb-6 leading-relaxed font-medium">
                        Clear this canvas? This can't be undone.
                    </p>
                    <div className="flex gap-2.5 justify-end">
                        <Button
                            variant="ghost"
                            onClick={() => setClearCanvasModalOpen(false)}
                            className="flex-1 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10 font-semibold py-2.5 rounded-xl text-sm"
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={handleClearCanvas}
                            className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-2.5 rounded-xl shadow-sm text-sm"
                        >
                            Clear
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* Guest 5-Solves Limit Friendly Modal */}
            <Modal
                opened={guestLimitModalOpen}
                onClose={() => setGuestLimitModalOpen(false)}
                title=""
                centered
                size="sm"
                classNames={{
                    content: "bg-white dark:bg-[#18181c] text-stone-800 dark:text-white border border-stone-200 dark:border-stone-800/80 rounded-2xl shadow-2xl p-5 flex flex-col font-sans",
                    header: "bg-transparent pb-0 min-h-0"
                }}
            >
                <div className="text-center py-2 px-1">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 mx-auto flex items-center justify-center mb-3.5 shadow-inner">
                        <BookOpen size={24} />
                    </div>
                    <h3 className="text-lg font-bold text-stone-900 dark:text-white mb-2">
                        You've used your 5 free solves
                    </h3>
                    <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-450 mb-6 leading-relaxed font-medium">
                        Sign up to keep going and unlock unlimited AI solving, multi-notebook organization, and cloud sync across all your devices.
                    </p>
                    <div className="flex flex-col gap-2.5">
                        <Button
                            onClick={() => {
                                setGuestLimitModalOpen(false);
                                setAuthInitialSignUp(true);
                                setAuthModalOpened(true);
                            }}
                            className="w-full bg-stone-950 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-stone-200 text-stone-50 dark:text-stone-950 font-bold py-2.5 rounded-xl shadow-sm text-sm"
                        >
                            Sign Up to Keep Going
                        </Button>
                        <Button
                            variant="ghost"
                            onClick={() => setGuestLimitModalOpen(false)}
                            className="w-full text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-300 text-xs font-semibold"
                        >
                            Maybe Later
                        </Button>
                    </div>
                </div>
            </Modal>

            {showFocusHint && (
                <div className="absolute z-toast bottom-10 left-1/2 -translate-x-1/2 bg-[#1c1917]/90 dark:bg-white/95 text-white dark:text-stone-900 border border-white/10 dark:border-stone-200 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-2xl flex items-center gap-2 pointer-events-none animate-in fade-in slide-in-from-bottom-2 duration-300">
                    <span>Press <kbd className="px-1.5 py-0.5 bg-white/20 dark:bg-stone-200 rounded font-mono font-bold">F</kbd> to exit focus mode</span>
                </div>
            )}
        </div>
    );
}