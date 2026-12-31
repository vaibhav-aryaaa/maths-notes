import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { CanvasElement, GeneratedResult } from '@/types';
import { findShiftedResultIds, shiftBounds, boundsMatch } from './solvedRegionMove';
import { useMathCanvas } from './useMathCanvas';

const makeStroke = (id: string, x1: number, y1: number, x2: number, y2: number): CanvasElement => ({
    id,
    kind: 'stroke',
    points: [
        { x: x1, y: y1, timestamp: 1 },
        { x: x2, y: y2, timestamp: 2 },
    ],
    color: '#fff',
    width: 3,
    tool: 'pen',
});

const makeResult = (id: string, minX: number, minY: number, maxX: number, maxY: number): GeneratedResult => ({
    id,
    bounds: { minX, minY, maxX, maxY },
    solutions: [{ expression: 'x+1=2', answer: 'x=1' }],
    steps: [],
});

describe('Task 79B - moving solved equations carries card and region', () => {
    it('1. Move solved strokes only: result.bounds and region move by dx, dy; card offset unchanged', () => {
        const s1 = makeStroke('s1', 100, 100, 140, 140);
        const s2 = makeStroke('s2', 150, 100, 180, 140);
        const res = makeResult('r1', 90, 90, 200, 160);

        const shifted = findShiftedResultIds([res], [s1, s2], new Set(['s1', 's2']));
        expect(shifted.has('r1')).toBe(true);

        const nextBounds = shiftBounds(res.bounds!, 50, -30);
        expect(nextBounds).toEqual({ minX: 140, minY: 60, maxX: 250, maxY: 130 });
        expect(boundsMatch(res.bounds!, { minX: 90, minY: 90, maxX: 200, maxY: 160 })).toBe(true);
    });

    it('2. Move strokes and card together: card moves by exactly dx, dy (not double) via hook drag', () => {
        const mockCanvas = document.createElement('canvas');
        mockCanvas.getContext = (() => ({
            clearRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
            stroke: () => {}, setTransform: () => {}, fillRect: () => {}, drawImage: () => {},
            arc: () => {}, rect: () => {}, scale: () => {}, translate: () => {},
            closePath: () => {}, fill: () => {}, setLineDash: () => {}, strokeRect: () => {},
            save: () => {}, restore: () => {},
        } as unknown as CanvasRenderingContext2D)) as any;
        mockCanvas.getBoundingClientRect = () => ({
            left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800, x: 0, y: 0, toJSON: () => {},
        });

        let results: GeneratedResult[] = [makeResult('r1', 90, 90, 200, 160)];
        let cardOffsets: Record<string, { x: number; y: number }> = { r1: { x: 10, y: 20 } };
        let shiftedIds = new Set<string>();
        let startBounds = { ...results[0].bounds! };
        let startCardOffset = { ...cardOffsets.r1 };

        const onCustomSelectionStart = vi.fn((ids: string[]) => {
            if (ids.includes('r1')) startCardOffset = { ...cardOffsets.r1 };
        });
        const onCustomSelectionMove = vi.fn((ids: string[], dx: number, dy: number) => {
            for (const id of ids) {
                if (shiftedIds.has(id)) continue; // Avoid double-moving
                cardOffsets[id] = { x: startCardOffset.x + dx, y: startCardOffset.y + dy };
            }
        });

        const { result } = renderHook(() =>
            useMathCanvas(
                undefined,
                undefined,
                undefined,
                () => results,
                undefined,
                () => results.map((r) => ({
                    id: r.id,
                    bounds: {
                        minX: r.bounds!.maxX + 20 + (cardOffsets[r.id]?.x ?? 0),
                        minY: r.bounds!.minY + (cardOffsets[r.id]?.y ?? 0),
                        maxX: r.bounds!.maxX + 20 + (cardOffsets[r.id]?.x ?? 0) + 450,
                        maxY: r.bounds!.minY + (cardOffsets[r.id]?.y ?? 0) + 280,
                    },
                })),
                onCustomSelectionMove,
                onCustomSelectionStart,
                () => cardOffsets,
                (restored) => { cardOffsets = restored; },
                'test-canvas',
                true,
                {
                    onElementsMoveStart: (moved, all) => {
                        shiftedIds = findShiftedResultIds(results, all, new Set(moved.map((e) => e.id)));
                        startBounds = { ...results[0].bounds! };
                    },
                    onElementsMove: (dx, dy) => {
                        if (shiftedIds.has('r1')) {
                            results = [{ ...results[0], bounds: shiftBounds(startBounds, dx, dy) }];
                        }
                    },
                }
            )
        );
        Object.defineProperty(result.current.canvasRef, 'current', { value: mockCanvas, writable: true });

        const ox = result.current.camera.offsetX;
        const oy = result.current.camera.offsetY;

        // Draw stroke inside r1 (world 100..160)
        act(() => { result.current.setActiveTool('pen'); });
        act(() => { result.current.startDrawing({ clientX: ox + 100, clientY: oy + 100, button: 0 } as any); });
        act(() => { result.current.draw({ clientX: ox + 160, clientY: oy + 140, buttons: 1 } as any); });
        act(() => { result.current.stopDrawing({ type: 'mouseup', clientX: ox + 160, clientY: oy + 140 } as any); });

        // Marquee select both stroke and card r1 (world 80..750, 80..420)
        act(() => {
            result.current.setActiveTool('select');
            result.current.setSelectedSelectionShape('rectangle');
        });
        act(() => { result.current.startDrawing({ clientX: ox + 80, clientY: oy + 80, button: 0 } as any); });
        act(() => { result.current.draw({ clientX: ox + 750, clientY: oy + 420, buttons: 1 } as any); });
        act(() => { result.current.stopDrawing({ type: 'mouseup', clientX: ox + 750, clientY: oy + 420 } as any); });
        expect(result.current.selectedElementIds).toContain('r1');

        // Drag selection by (+50, +30)
        const initialCardX = results[0].bounds!.maxX + 20 + cardOffsets.r1.x;
        const initialCardY = results[0].bounds!.minY + cardOffsets.r1.y;
        act(() => { result.current.startDrawing({ clientX: ox + 130, clientY: oy + 120, button: 0 } as any); });
        act(() => { result.current.draw({ clientX: ox + 180, clientY: oy + 150, buttons: 1 } as any); });
        act(() => { result.current.stopDrawing({ type: 'mouseup', clientX: ox + 180, clientY: oy + 150 } as any); });

        const finalCardX = results[0].bounds!.maxX + 20 + cardOffsets.r1.x;
        const finalCardY = results[0].bounds!.minY + cardOffsets.r1.y;
        expect(finalCardX - initialCardX).toBe(50);
        expect(finalCardY - initialCardY).toBe(30);
    });

    it('3. Move strokes not inside any result (or < 50% inside): results unchanged', () => {
        const s1 = makeStroke('s1', 100, 100, 120, 120);
        const s2 = makeStroke('s2', 130, 100, 140, 120);
        const s3 = makeStroke('s3', 150, 100, 160, 120);
        const outside = makeStroke('s4', 500, 500, 540, 540);
        const res = makeResult('r1', 90, 90, 200, 160);

        // Moving only outside stroke
        expect(findShiftedResultIds([res], [s1, s2, s3, outside], new Set(['s4'])).size).toBe(0);
        // Moving only 1 of 3 strokes inside r1 (< 50%)
        expect(findShiftedResultIds([res], [s1, s2, s3, outside], new Set(['s1'])).size).toBe(0);
    });

    it('4. Move card only: no elements moved so result.bounds stays unchanged', () => {
        const s1 = makeStroke('s1', 100, 100, 140, 140);
        const res = makeResult('r1', 90, 90, 200, 160);
        const shifted = findShiftedResultIds([res], [s1], new Set());
        expect(shifted.size).toBe(0);
    });
});

describe('Task 79C - card selection hit-box matches real card size', () => {
    it('marquee intersecting only the lower part of a tall card selects it', () => {
        const mockCanvas = document.createElement('canvas');
        mockCanvas.getContext = (() => ({
            clearRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
            stroke: () => {}, setTransform: () => {}, fillRect: () => {}, drawImage: () => {},
            arc: () => {}, rect: () => {}, scale: () => {}, translate: () => {},
            closePath: () => {}, fill: () => {}, setLineDash: () => {}, strokeRect: () => {},
            save: () => {}, restore: () => {},
        } as unknown as CanvasRenderingContext2D)) as any;
        mockCanvas.getBoundingClientRect = () => ({
            left: 0, top: 0, right: 1200, bottom: 1000, width: 1200, height: 1000, x: 0, y: 0, toJSON: () => {},
        });

        const tallCardSize = { width: 640, height: 800 };
        const res = makeResult('r-tall', 50, 50, 150, 120); // card anchor worldX=170, worldY=50

        const { result } = renderHook(() =>
            useMathCanvas(
                undefined,
                undefined,
                undefined,
                () => [res],
                undefined,
                () => [{
                    id: res.id,
                    bounds: {
                        minX: res.bounds!.maxX + 20,
                        minY: res.bounds!.minY,
                        maxX: res.bounds!.maxX + 20 + tallCardSize.width,
                        maxY: res.bounds!.minY + tallCardSize.height,
                    },
                }]
            )
        );
        Object.defineProperty(result.current.canvasRef, 'current', { value: mockCanvas, writable: true });

        const ox = result.current.camera.offsetX;
        const oy = result.current.camera.offsetY;

        act(() => {
            result.current.setActiveTool('select');
            result.current.setSelectedSelectionShape('rectangle');
        });
        // Marquee only in the lower portion (y: 500..700, well below default 280px height!)
        act(() => { result.current.startDrawing({ clientX: ox + 200, clientY: oy + 500, button: 0 } as any); });
        act(() => { result.current.draw({ clientX: ox + 400, clientY: oy + 700, buttons: 1 } as any); });
        act(() => { result.current.stopDrawing({ type: 'mouseup', clientX: ox + 400, clientY: oy + 700 } as any); });

        expect(result.current.selectedElementIds).toContain('r-tall');
    });
});
