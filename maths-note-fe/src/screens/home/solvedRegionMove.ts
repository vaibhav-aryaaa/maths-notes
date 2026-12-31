import type { CanvasElement, GeneratedResult } from '@/types';
import { getElementCenter } from './canvasUtils';

export interface WorldBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export function isPointInsideBounds(
    pt: { x: number; y: number },
    bounds: WorldBounds
): boolean {
    return (
        pt.x >= bounds.minX &&
        pt.x <= bounds.maxX &&
        pt.y >= bounds.minY &&
        pt.y <= bounds.maxY
    );
}

export function boundsMatch(a: WorldBounds, b: WorldBounds): boolean {
    return (
        Math.abs(a.minX - b.minX) < 0.5 &&
        Math.abs(a.minY - b.minY) < 0.5 &&
        Math.abs(a.maxX - b.maxX) < 0.5 &&
        Math.abs(a.maxY - b.maxY) < 0.5
    );
}

/**
 * Determines which solved results should shift with a drag-move operation.
 * A result shifts when at least half of the elements whose center lies inside
 * its bounds at drag start are part of the moved element set.
 */
export function findShiftedResultIds(
    results: GeneratedResult[],
    allElementsAtStart: CanvasElement[],
    movedElementIds: Set<string>
): Set<string> {
    const shifted = new Set<string>();
    if (movedElementIds.size === 0 || results.length === 0) return shifted;

    for (const res of results) {
        if (!res.bounds) continue;
        let totalInside = 0;
        let movedInside = 0;
        for (const el of allElementsAtStart) {
            const center = getElementCenter(el);
            if (isPointInsideBounds(center, res.bounds)) {
                totalInside++;
                if (movedElementIds.has(el.id)) {
                    movedInside++;
                }
            }
        }
        if (totalInside > 0 && movedInside * 2 >= totalInside) {
            shifted.add(res.id);
        }
    }

    return shifted;
}

export function shiftBounds(bounds: WorldBounds, dx: number, dy: number): WorldBounds {
    return {
        minX: bounds.minX + dx,
        minY: bounds.minY + dy,
        maxX: bounds.maxX + dx,
        maxY: bounds.maxY + dy,
    };
}
