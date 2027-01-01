import type { Stroke, CanvasElement } from '@/types';
import { getStroke } from 'perfect-freehand';
import { CANVAS_BACKGROUND_COLOR } from '@/constants';

export const getElementBounds = (element: CanvasElement): { minX: number; minY: number; maxX: number; maxY: number } => {
    if (element.kind === 'text') {
        const lines = element.text.split('\n');
        const lineHeight = element.fontSize * 1.2;
        let maxWidth = 0;
        lines.forEach(line => {
            const w = line.length * element.fontSize * 0.6;
            if (w > maxWidth) maxWidth = w;
        });
        return {
            minX: element.x,
            minY: element.y - element.fontSize,
            maxX: element.x + maxWidth,
            maxY: element.y + (lines.length - 1) * lineHeight + (element.fontSize * 0.2)
        };
    } else if (element.kind === 'image') {
        return {
            minX: element.x,
            minY: element.y,
            maxX: element.x + element.width,
            maxY: element.y + element.height
        };
    } else {
        return getStrokeBounds(element);
    }
};

export const getElementCenter = (element: CanvasElement): { x: number; y: number } => {
    const bounds = getElementBounds(element);
    return {
        x: (bounds.minX + bounds.maxX) / 2,
        y: (bounds.minY + bounds.maxY) / 2
    };
};

export const getStrokeBounds = (stroke: Stroke) => {
    if (stroke.bounds) {
        return stroke.bounds;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const pts = stroke.points;
    if (pts.length === 0) {
        return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }
    if (stroke.tool === 'rect' || stroke.tool === 'triangle' || stroke.tool === 'line') {
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            minX = Math.min(p1.x, p2.x);
            maxX = Math.max(p1.x, p2.x);
            minY = Math.min(p1.y, p2.y);
            maxY = Math.max(p1.y, p2.y);
        }
    } else if (stroke.tool === 'circle') {
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const radius = Math.sqrt(dx * dx + dy * dy);
            minX = p1.x - radius;
            maxX = p1.x + radius;
            minY = p1.y - radius;
            maxY = p1.y + radius;
        }
    } else {
        // freehand pen
        for (const pt of pts) {
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.y > maxY) maxY = pt.y;
        }
    }
    const halfWidth = stroke.width / 2;
    stroke.bounds = {
        minX: minX - halfWidth,
        minY: minY - halfWidth,
        maxX: maxX + halfWidth,
        maxY: maxY + halfWidth
    };
    return stroke.bounds;
};

export const getStrokeOutline = (stroke: Stroke): number[][] => {
    const pts = stroke.points;
    
    const size = stroke.width;
    let thinning = 0.0; // Default to 0 (constant width) for standard pen, marker, highlighter
    let smoothing = 0.5;
    let streamline = 0.5;
    let simulatePressure = false;
    const last = stroke.id !== 'temp';

    if (stroke.tool === 'fountain') {
        thinning = 0.65;
        smoothing = 0.5;
        streamline = 0.65; // High streamline smoothing to prevent sharp corner loops
        simulatePressure = true;
        return getStroke(pts, {
            size,
            thinning,
            smoothing,
            streamline,
            simulatePressure,
            last,
            start: { taper: true, cap: true },
            end: { taper: true, cap: true }
        });
    } else if (stroke.tool === 'highlighter') {
        thinning = 0.0;
        smoothing = 0.3;
        streamline = 0.4;
        simulatePressure = false;
    } else if (stroke.tool === 'marker') {
        thinning = 0.0;
        smoothing = 0.4;
        streamline = 0.4;
        simulatePressure = false;
        return getStroke(pts, {
            size,
            thinning,
            smoothing,
            streamline,
            simulatePressure,
            last,
            start: { cap: false },
            end: { cap: false }
        });
    }

    return getStroke(pts, {
        size,
        thinning,
        smoothing,
        streamline,
        simulatePressure,
        last
    });
};

export const drawStroke = (ctx: CanvasRenderingContext2D, stroke: Stroke) => {
    const pts = stroke.points;
    if (pts.length === 0) return;

    if (ctx.save) ctx.save();
    const baseOpacity = stroke.opacity ?? 1.0;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = baseOpacity;

    if (stroke.tool === 'fountain') {
        const outline = getStrokeOutline(stroke);
        if (outline.length === 0) return;
        ctx.beginPath();
        ctx.moveTo(outline[0][0], outline[0][1]);
        for (let i = 1; i < outline.length; i++) {
            ctx.lineTo(outline[i][0], outline[i][1]);
        }
        ctx.closePath();
        ctx.fillStyle = stroke.color;
        ctx.fill();
    } else if (['pen', 'highlighter', 'marker'].includes(stroke.tool)) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i].x, pts[i].y);
        }

        if (stroke.tool === 'marker') {
            ctx.lineCap = 'square';
            ctx.lineJoin = 'round';
        } else {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
        }

        if (stroke.tool === 'highlighter') {
            ctx.globalCompositeOperation = 'screen';
        }

        ctx.stroke();
    } else if (stroke.tool === 'line') {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
        }
    } else if (stroke.tool === 'rect') {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            ctx.beginPath();
            ctx.rect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
            ctx.stroke();
        }
    } else if (stroke.tool === 'circle') {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            ctx.beginPath();
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const radius = Math.sqrt(dx * dx + dy * dy);
            ctx.arc(p1.x, p1.y, radius, 0, 2 * Math.PI);
            ctx.stroke();
        }
    } else if (stroke.tool === 'triangle') {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const p1 = pts[0];
        const p2 = pts[pts.length - 1];
        if (p1 && p2) {
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p1.x, p2.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.closePath();
            ctx.stroke();
        }
    }
    if (ctx.restore) ctx.restore();
};

export const isDrawableImageSource = (source: unknown): source is CanvasImageSource => {
    if (!source) return false;
    if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
        return source.complete && source.naturalWidth > 0;
    }
    if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
        return true;
    }
    if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
        return true;
    }
    return false;
};

export const drawElement = (ctx: CanvasRenderingContext2D, element: CanvasElement, isInverted: boolean = false) => {
    if (element.kind === 'text') {
        if (ctx.save) ctx.save();
        ctx.fillStyle = element.color;
        ctx.font = `${element.fontSize}px sans-serif`;
        ctx.textBaseline = 'alphabetic';
        const lines = element.text.split('\n');
        const lineHeight = element.fontSize * 1.2;
        lines.forEach((line, index) => {
            ctx.fillText(line, element.x, element.y + index * lineHeight);
        });
        if (ctx.restore) ctx.restore();
    } else if (element.kind === 'image') {
        if (isDrawableImageSource(element.bitmap)) {
            try {
                if (ctx.save) ctx.save();
                if (isInverted) {
                    ctx.filter = 'invert(0.93) hue-rotate(180deg)';
                }
                ctx.drawImage(element.bitmap, element.x, element.y, element.width, element.height);
                if (ctx.restore) ctx.restore();
            } catch (err) {
                console.warn('Failed to draw image element on canvas:', err);
            }
        } else if (element.src) {
            element.bitmap = undefined;
            const img = new Image();
            img.src = element.src;
            img.onload = () => {
                element.bitmap = img;
            };
        }
    } else {
        drawStroke(ctx, element);
    }
};

export function rasterizeRegion(
    elements: CanvasElement[],
    region: { x: number; y: number; width: number; height: number },
    options?: { clipPath?: { x: number; y: number }[]; scale?: number; excludeHighlighter?: boolean }
): HTMLCanvasElement {
    const scale = options?.scale ?? 1.0;
    const canvas = document.createElement('canvas');
    canvas.width = region.width * scale;
    canvas.height = region.height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    ctx.fillStyle = CANVAS_BACKGROUND_COLOR;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.scale(scale, scale);

    if (options?.clipPath && options.clipPath.length > 0) {
        ctx.beginPath();
        ctx.moveTo(options.clipPath[0].x - region.x, options.clipPath[0].y - region.y);
        for (let i = 1; i < options.clipPath.length; i++) {
            ctx.lineTo(options.clipPath[i].x - region.x, options.clipPath[i].y - region.y);
        }
        ctx.closePath();
        ctx.clip();
    }

    ctx.translate(-region.x, -region.y);

    // Pass 1: Highlighter strokes (only if not excluded)
    if (!options?.excludeHighlighter) {
        for (const el of elements) {
            if (el.kind !== 'text' && el.kind !== 'image' && el.tool === 'highlighter') {
                const bounds = getElementBounds(el);
                const intersects = !(
                    bounds.maxX < region.x || bounds.minX > region.x + region.width ||
                    bounds.maxY < region.y || bounds.minY > region.y + region.height
                );
                if (intersects) {
                    drawElement(ctx, el);
                }
            }
        }
    }

    // Pass 2: Non-highlighter strokes/elements
    for (const el of elements) {
        if (el.kind === 'text' || el.kind === 'image' || el.tool !== 'highlighter') {
            const bounds = getElementBounds(el);
            const intersects = !(
                bounds.maxX < region.x || bounds.minX > region.x + region.width ||
                bounds.maxY < region.y || bounds.minY > region.y + region.height
            );
            if (intersects) {
                drawElement(ctx, el);
            }
        }
    }

    ctx.restore();
    return canvas;
}

export const isPointInPolygon = (px: number, py: number, polygon: { x: number; y: number }[]): boolean => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i].x, yi = polygon[i].y;
        const xj = polygon[j].x, yj = polygon[j].y;
        const intersect = ((yi > py) !== (yj > py))
            && (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
};

export const getElementsInLassoByBoundsCenter = (
    elements: CanvasElement[],
    polygon: { x: number; y: number }[]
): CanvasElement[] => {
    if (polygon.length < 3) return [];
    return elements.filter((el) => {
        const b = getElementBounds(el);
        if (b.minX === Infinity || b.minY === Infinity) return false;
        const cx = (b.minX + b.maxX) / 2;
        const cy = (b.minY + b.maxY) / 2;
        return isPointInPolygon(cx, cy, polygon);
    });
};

export const getUnionBounds = (
    elements: CanvasElement[]
): { minX: number; minY: number; maxX: number; maxY: number } => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of elements) {
        const b = getElementBounds(el);
        if (b.minX < minX) minX = b.minX;
        if (b.minY < minY) minY = b.minY;
        if (b.maxX > maxX) maxX = b.maxX;
        if (b.maxY > maxY) maxY = b.maxY;
    }
    return { minX, minY, maxX, maxY };
};

export const getElementsInSelection = (
    elements: CanvasElement[],
    boundary: any,
    shape: 'rectangle' | 'rect' | 'lasso'
): string[] => {
    const selectedIds: string[] = [];

    for (const el of elements) {
        if (shape === 'rectangle' || shape === 'rect') {
            const b = (boundary && typeof boundary === 'object' && 'minX' in boundary)
                ? boundary
                : (Array.isArray(boundary) && boundary.length > 0)
                    ? {
                        minX: Math.min(...boundary.map((p: any) => p.x)),
                        maxX: Math.max(...boundary.map((p: any) => p.x)),
                        minY: Math.min(...boundary.map((p: any) => p.y)),
                        maxY: Math.max(...boundary.map((p: any) => p.y)),
                    }
                    : { minX: 0, maxX: 0, minY: 0, maxY: 0 };

            if (el.kind === 'text' || el.kind === 'image') {
                const center = getElementCenter(el);
                if (
                    center.x >= b.minX &&
                    center.x <= b.maxX &&
                    center.y >= b.minY &&
                    center.y <= b.maxY
                ) {
                    selectedIds.push(el.id);
                }
            } else {
                const hasPointInside = el.points.some(pt =>
                    pt.x >= b.minX && pt.x <= b.maxX &&
                    pt.y >= b.minY && pt.y <= b.maxY
                );
                if (hasPointInside) {
                    selectedIds.push(el.id);
                }
            }
        } else if (shape === 'lasso') {
            const polygon = boundary as { x: number; y: number }[];
            if (polygon.length < 3) continue;

            if (el.kind === 'text' || el.kind === 'image') {
                const center = getElementCenter(el);
                if (isPointInPolygon(center.x, center.y, polygon)) {
                    selectedIds.push(el.id);
                }
            } else {
                const hasPointInside = el.points.some(pt =>
                    isPointInPolygon(pt.x, pt.y, polygon)
                );
                if (hasPointInside) {
                    selectedIds.push(el.id);
                }
            }
        }
    }

    return selectedIds;
};


