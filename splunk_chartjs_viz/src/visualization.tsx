import { VisualizationAPI } from '@splunk/dashboard-studio-extension';
import { SplunkThemeProvider } from '@splunk/themes';
import Chart, {
    Interaction,
    type BarElement,
    type ChartData,
    type ChartDataCustomTypesPerDataset,
    type ChartEvent,
    type ChartOptions,
    type InteractionItem,
    type InteractionModeFunction,
    type InteractionModeMap,
    type InteractionOptions,
    type LegendItem,
    type LineElement as ChartLineElement,
    type Plugin,
    type PointElement,
    type TooltipItem,
} from 'chart.js/auto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './visualization.css';

declare module 'chart.js' {
    interface InteractionModeMap {
        lineProximity: InteractionModeFunction;
    }
}

interface Field {
    name?: string;
}

interface SearchData {
    fields?: Field[];
    columns?: (string | null | undefined)[][];
}

interface VisibleData {
    fields: Field[];
    columns: (string | null | undefined)[][];
}

const SERIES_PALETTES: Record<string, string[]> = {
    splunk: [
        '#65A637', '#6DB7C6', '#F7BC38', '#F58F39', '#D85D3C', '#956E96',
        '#1E93C6', '#4E8B2C', '#AF7AA1', '#E15759', '#76B7B2', '#9C755F',
    ],
    pastel: [
        '#A8DADC', '#F4A6A6', '#FFE29A', '#B8E0C8', '#D7C2E8', '#F6C8A8',
        '#BFD7EA', '#F2C6DE', '#C9E4DE', '#E6D5B8', '#C3D0F5', '#F7D6BF',
    ],
    cool: [
        '#0B3C5D', '#1D70A2', '#3C91E6', '#64B5F6', '#90CAF9', '#B3E5FC',
        '#155E75', '#0E7490', '#0891B2', '#38BDF8', '#7DD3FC', '#BAE6FD',
    ],
    cyber: [
        '#00FF9C', '#00D17A', '#00A95C', '#60FF00', '#A3FF12', '#00FFC6',
        '#00E5FF', '#39FF14', '#7CFC00', '#00FF66', '#ADFF2F', '#00CC99',
    ],
    gray: [
        '#303030', '#454545', '#5A5A5A', '#707070', '#858585', '#999999',
        '#ADADAD', '#BDBDBD', '#CCCCCC', '#D6D6D6', '#E0E0E0', '#EEEEEE',
    ],
};
const HOVER_LIGHT_GRAY = 'rgba(128, 128, 128, 0.28)';
const HOVER_DARK_GRAY = 'rgba(96, 96, 96, 0.58)';
const AREA_FILL_OPACITY = 0.28;
const LINE_DASH_PATTERNS: Record<LineStyle, number[]> = {
    solid: [],
    dashed: [8, 4],
    dotted: [2, 3],
    dashDot: [10, 4, 2, 4],
};

type LegendPosition = 'top' | 'bottom' | 'left' | 'right' | 'none';
type GroupingMode = 'grouped' | 'stacked' | 'stacked100';
type ChartStyle = 'bar' | 'horizontalBar' | 'line' | 'area' | 'combo' | 'radar';
type LineStyle = 'solid' | 'dashed' | 'dotted' | 'dashDot';
type ChartKind = 'bar' | 'line' | 'radar';
type CursorPosition = { x: number; y: number };
type PlotHover = { datasetIndex: number; dataIndex: number };
type LegendLayout = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type DataSourcesState = ReturnType<typeof VisualizationAPI.getDataSources>;
type DimensionsState = ReturnType<typeof VisualizationAPI.getDimensions>;
type OptionsState = ReturnType<typeof VisualizationAPI.getOptions>;
type ThemeState = ReturnType<typeof VisualizationAPI.getTheme>;
type StateListener<State> = (
    callback: (state: State) => void,
    options?: { signal?: AbortSignal; invokeImmediately?: boolean },
) => () => void;

const INITIAL_DATA_SOURCES: DataSourcesState = { loading: true, dataSources: {} };
const INITIAL_DIMENSIONS: DimensionsState = { width: 0, height: 0 };
const INITIAL_OPTIONS: OptionsState = { options: {} };
const INITIAL_THEME: ThemeState = { theme: 'light' };

function isLineStyle(chartStyle: ChartStyle): boolean {
    return chartStyle === 'line' || chartStyle === 'area';
}

function getSeriesNames(value: unknown): string[] {
    if (typeof value !== 'string') return [];
    return [...new Set(value.split(',').map((name) => name.trim()).filter(Boolean))];
}

function getLegendPageSize(
    labels: string[],
    width: number,
    height: number,
    position: LegendPosition,
    fontSize: number,
): number {
    if (labels.length === 0 || position === 'none') return Math.max(1, labels.length);

    if (position === 'left' || position === 'right') {
        const availableHeight = Math.max(fontSize * 2, height - 90);
        return Math.max(1, Math.min(labels.length, Math.floor(availableHeight / (fontSize + 10))));
    }

    const availableWidth = Math.max(fontSize * 5, width - 48);
    const averageItemWidth =
        labels.reduce((total, label) => total + Math.max(1, label.length) * fontSize * 0.62 + 34, 0) /
        labels.length;
    const itemsPerRow = Math.max(1, Math.floor(availableWidth / averageItemWidth));
    return Math.min(labels.length, itemsPerRow * 2);
}

function colorWithOpacity(color: string, opacity: number): string {
    let hex = color.slice(1);
    if (hex.length === 3) hex = hex.split('').map((digit) => digit + digit).join('');
    hex = hex.slice(0, 6);

    const red = Number.parseInt(hex.slice(0, 2), 16);
    const green = Number.parseInt(hex.slice(2, 4), 16);
    const blue = Number.parseInt(hex.slice(4, 6), 16);
    return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

function restoreDatasetColors(
    chart: Chart,
    chartStyle: ChartStyle,
    datasetColors: string[],
    lineWidth: number,
    radarFill: boolean,
): void {
    chart.data.datasets.forEach((dataset, datasetIndex) => {
        const color = datasetColors[datasetIndex % datasetColors.length];
        const isLineDataset = dataset.type === 'line' || dataset.type === 'radar';
        dataset.backgroundColor =
            chartStyle === 'area' || (chartStyle === 'radar' && radarFill)
                ? colorWithOpacity(color, AREA_FILL_OPACITY)
                : color;
        dataset.borderColor = color;
        dataset.borderWidth = isLineDataset ? lineWidth : 0;
        if (isLineDataset) {
            const lineDataset = dataset as ChartData<'line'>['datasets'][number];
            lineDataset.pointBackgroundColor = color;
        }
    });
}

function distanceToSegment(
    x: number,
    y: number,
    start: PointElement,
    end: PointElement,
    useFinalPosition?: boolean,
): { distance: number; progress: number } | null {
    const first = start.getProps(['x', 'y'], useFinalPosition);
    const second = end.getProps(['x', 'y'], useFinalPosition);
    if (first.x == null || first.y == null || second.x == null || second.y == null) return null;

    const dx = second.x - first.x;
    const dy = second.y - first.y;
    const lengthSquared = dx * dx + dy * dy;
    const progress =
        lengthSquared === 0
            ? 0
            : Math.max(
                  0,
                  Math.min(1, ((x - first.x) * dx + (y - first.y) * dy) / lengthSquared),
              );
    return {
        distance: Math.hypot(x - (first.x + progress * dx), y - (first.y + progress * dy)),
        progress,
    };
}

function containsPointInAreaSegment(
    x: number,
    y: number,
    start: PointElement,
    end: PointElement,
    lowerStartY: number,
    lowerEndY: number,
    useFinalPosition?: boolean,
): { contains: boolean; progress: number } {
    const first = start.getProps(['x', 'y'], useFinalPosition);
    const second = end.getProps(['x', 'y'], useFinalPosition);
    if (first.x == null || first.y == null || second.x == null || second.y == null) {
        return { contains: false, progress: 0 };
    }

    const dx = second.x - first.x;
    if (dx === 0) return { contains: false, progress: 0 };

    const progress = (x - first.x) / dx;
    if (progress < 0 || progress > 1) return { contains: false, progress };

    const upperY = first.y + (second.y - first.y) * progress;
    const lowerY = lowerStartY + (lowerEndY - lowerStartY) * progress;
    return {
        contains: y >= Math.min(upperY, lowerY) && y <= Math.max(upperY, lowerY),
        progress,
    };
}

function containsPointInPolygon(
    x: number,
    y: number,
    points: PointElement[],
    useFinalPosition?: boolean,
): boolean {
    if (points.length < 3 || points.some((point) => point.skip || !point.hasValue())) return false;

    const positions: { x: number; y: number }[] = [];
    for (const point of points) {
        const position = point.getProps(['x', 'y'], useFinalPosition);
        if (position.x == null || position.y == null) return false;
        positions.push({ x: position.x, y: position.y });
    }

    let inside = false;
    for (
        let index = 0, previousIndex = positions.length - 1;
        index < positions.length;
        previousIndex = index++
    ) {
        const current = positions[index];
        const previous = positions[previousIndex];
        if (
            (current.y > y) !== (previous.y > y) &&
            x <
                ((previous.x - current.x) * (y - current.y)) / (previous.y - current.y) +
                    current.x
        ) {
            inside = !inside;
        }
    }

    return inside;
}

const radarHitContexts = new WeakMap<
    object,
    { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
>();

function hitTestRadarDataset(
    chart: Chart,
    datasetIndex: number,
    x: number,
    y: number,
    useFinalPosition?: boolean,
): { line: boolean; fill: boolean } | null {
    const meta = chart.getDatasetMeta(datasetIndex);
    if (!meta.dataset) return null;

    let hitContext = radarHitContexts.get(chart);
    if (!hitContext) {
        const canvas = chart.canvas.ownerDocument.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) return null;
        hitContext = { canvas, context };
        radarHitContexts.set(chart, hitContext);
    }

    const { canvas, context } = hitContext;
    if (canvas.width !== chart.width) canvas.width = chart.width;
    if (canvas.height !== chart.height) canvas.height = chart.height;
    const lineElement = meta.dataset as ChartLineElement;
    context.save();
    context.beginPath();
    lineElement.path(context);
    const fill = context.isPointInPath(x, y);
    context.setLineDash(lineElement.options.borderDash ?? []);
    context.lineDashOffset = lineElement.options.borderDashOffset ?? 0;
    context.lineWidth = (lineElement.options.borderWidth ?? 2) + 10;
    const line = context.isPointInStroke(x, y);
    context.restore();

    return { line, fill };
}

const lineProximityMode: InteractionModeFunction = (chart, event, _options, useFinalPosition) => {
    const { x, y } = event;
    if (x == null || y == null) return [];

    let closest: InteractionItem | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;
    let areaHit: InteractionItem | null = null;
    let radarLineHit: InteractionItem | null = null;
    const yScale = chart.scales.y;
    const originY = yScale?.getPixelForValue(0);
    chart.data.datasets.forEach((dataset, datasetIndex) => {
        if (!chart.isDatasetVisible(datasetIndex)) return;

        const meta = chart.getDatasetMeta(datasetIndex);
        if (meta.type === 'bar') {
            (meta.data as BarElement[]).forEach((bar, index) => {
                if (!bar.inRange(x, y, useFinalPosition)) return;
                const center = bar.getCenterPoint(useFinalPosition);
                if (center.x == null || center.y == null) return;
                const distance = Math.hypot(x - center.x, y - center.y);
                if (distance < closestDistance) {
                    closestDistance = distance;
                    closest = { element: bar, datasetIndex, index };
                }
            });
            return;
        }

        const points = meta.data as PointElement[];
        const lineDataset = dataset as ChartData<'line'>['datasets'][number];
        const fillsArea = lineDataset.fill !== false && lineDataset.fill != null;
        const isRadarDataset = meta.type === 'radar';
        const stackFill = lineDataset.fill === 'stack';
        const radarPathHit = isRadarDataset
            ? hitTestRadarDataset(chart, datasetIndex, x, y, useFinalPosition)
            : null;
        const radarFillHit =
            isRadarDataset &&
            fillsArea &&
            (radarPathHit?.fill || containsPointInPolygon(x, y, points, useFinalPosition));
        let lowerPoints: PointElement[] | null = null;
        if (fillsArea && stackFill) {
            for (let previousIndex = datasetIndex - 1; previousIndex >= 0; previousIndex -= 1) {
                if (!chart.isDatasetVisible(previousIndex)) continue;
                lowerPoints = chart.getDatasetMeta(previousIndex).data as PointElement[];
                break;
            }
        }
        const lineWidth = typeof dataset.borderWidth === 'number' ? dataset.borderWidth : 2;
        const hitTolerance = lineWidth / 2 + 5;
        if (isRadarDataset && (radarPathHit?.line || radarFillHit)) {
            let nearestPoint: InteractionItem | null = null;
            let nearestPointDistance = Number.POSITIVE_INFINITY;
            points.forEach((point, index) => {
                if (point.skip || !point.hasValue()) return;
                const position = point.getProps(['x', 'y'], useFinalPosition);
                if (position.x == null || position.y == null) return;
                const distance = Math.hypot(x - position.x, y - position.y);
                if (distance < nearestPointDistance) {
                    nearestPointDistance = distance;
                    nearestPoint = { element: point, datasetIndex, index };
                }
            });
            if (radarFillHit && nearestPoint) areaHit = nearestPoint;
            if (radarPathHit?.line && nearestPoint) radarLineHit = nearestPoint;
        }

        points.forEach((point, index) => {
            if (point.skip || !point.hasValue()) return;

            const pointPosition = point.getProps(['x', 'y'], useFinalPosition);
            if (pointPosition.x == null || pointPosition.y == null) return;
            const pointDistance = Math.hypot(x - pointPosition.x, y - pointPosition.y);
            if (pointDistance < closestDistance && pointDistance <= hitTolerance) {
                closestDistance = pointDistance;
                closest = { element: point, datasetIndex, index };
            }

            const nextIndex =
                index + 1 < points.length ? index + 1 : isRadarDataset ? 0 : -1;
            const nextPoint = nextIndex >= 0 ? points[nextIndex] : undefined;
            if (!nextPoint || nextPoint.skip || !nextPoint.hasValue()) return;

            if (fillsArea && originY != null && !isRadarDataset) {
                const lowerStart = lowerPoints?.[index];
                const lowerEnd = lowerPoints?.[index + 1];
                const lowerStartY =
                    lowerStart && !lowerStart.skip ? lowerStart.y : originY;
                const lowerEndY = lowerEnd && !lowerEnd.skip ? lowerEnd.y : originY;
                const fillHit = containsPointInAreaSegment(
                    x,
                    y,
                    point,
                    nextPoint,
                    lowerStartY,
                    lowerEndY,
                    useFinalPosition,
                );
                if (fillHit.contains) {
                    areaHit = {
                        element: fillHit.progress < 0.5 ? point : nextPoint,
                        datasetIndex,
                        index: fillHit.progress < 0.5 ? index : index + 1,
                    };
                }
            }

            const segment = radarPathHit
                ? null
                : distanceToSegment(x, y, point, nextPoint, useFinalPosition);
            if (segment && segment.distance < closestDistance && segment.distance <= hitTolerance) {
                closestDistance = segment.distance;
                closest = {
                    element: segment.progress < 0.5 ? point : nextPoint,
                    datasetIndex,
                    index: segment.progress < 0.5 ? index : nextIndex,
                };
            }
        });
    });

    return areaHit ? [areaHit] : radarLineHit ? [radarLineHit] : closest ? [closest] : [];
};

Interaction.modes.lineProximity = lineProximityMode;

function createCursorGuidesPlugin(showX: boolean, showY: boolean, color: string): Plugin<ChartKind> {
    const cursorPositions = new WeakMap<object, CursorPosition>();

    return {
        id: 'cursorGuides',
        afterEvent(chart, args) {
            if (!showX && !showY) return;

            const previous = cursorPositions.get(chart);
            const { x, y } = args.event;
            if (!args.inChartArea || x == null || y == null) {
                if (previous) {
                    cursorPositions.delete(chart);
                    args.changed = true;
                }
                return;
            }

            const next = { x, y };
            if (!previous || previous.x !== next.x || previous.y !== next.y) {
                cursorPositions.set(chart, next);
                args.changed = true;
            }
        },
        afterDatasetsDraw(chart) {
            const position = cursorPositions.get(chart);
            if (!position || (!showX && !showY)) return;

            const { ctx, chartArea } = chart;
            ctx.save();
            ctx.beginPath();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);

            if (showX) {
                ctx.moveTo(position.x, chartArea.top);
                ctx.lineTo(position.x, chartArea.bottom);
            }
            if (showY) {
                ctx.moveTo(chartArea.left, position.y);
                ctx.lineTo(chartArea.right, position.y);
            }

            ctx.stroke();
            ctx.restore();
        },
    };
}

function createLegendLayoutPlugin(onLayout: (layout: LegendLayout) => void): Plugin<ChartKind> {
    return {
        id: 'legendLayout',
        afterLayout(chart) {
            const legend = chart.legend;
            if (!legend) return;

            onLayout({
                left: legend.left,
                top: legend.top,
                right: legend.right,
                bottom: legend.bottom,
                width: legend.width,
                height: legend.height,
            });
        },
    };
}

function padLegendLabelsToEqualWidth(
    labels: LegendItem[],
    chart: Chart,
    fontSize: number,
): LegendItem[] {
    const context = chart.ctx;
    context.save();
    context.font = `${fontSize}px ${Chart.defaults.font.family}`;

    const textLabels = labels.flatMap((label) =>
        typeof label.text === 'string' ? [label.text] : [],
    );
    const maxWidth = Math.max(
        0,
        ...textLabels.map((text) => context.measureText(text).width),
    );
    const spaceWidth = Math.max(context.measureText(' ').width, 1);
    const paddedLabels = labels.map((label) => {
        if (typeof label.text !== 'string') return label;
        const paddingCount = Math.ceil(
            (maxWidth - context.measureText(label.text).width) / spaceWidth,
        );
        return { ...label, text: `${label.text}${' '.repeat(paddingCount)}` };
    });

    context.restore();
    return paddedLabels;
}

function useDashboardState<State>(
    getCurrentState: () => State,
    subscribe: StateListener<State>,
    initialState: State,
): State {
    const [state, setState] = useState<State>(() => getCurrentState() ?? initialState);

    useEffect(
        () =>
            subscribe(
                (nextState) => setState(nextState ?? initialState),
                { invokeImmediately: true },
            ),
        [initialState, subscribe],
    );

    return state;
}

function parseNumericValue(value: string | null | undefined): number | null {
    if (value == null || value.trim() === '') return null;

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function getVisibleData(data: SearchData | null, ignoreInternalFields: boolean): VisibleData {
    const fields = data?.fields ?? [];
    const columns = data?.columns ?? [];
    const visibleIndexes = columns
        .map((_, index) => index)
        .filter((index) => {
            const name = fields[index]?.name;
            return !ignoreInternalFields || !name?.startsWith('_') || name === '_time';
        });

    return {
        fields: visibleIndexes.map((index) => fields[index] ?? {}),
        columns: visibleIndexes.map((index) => columns[index]),
    };
}

function parseTimeValue(value: string | null | undefined): number | null {
    if (value == null || value.trim() === '') return null;

    const timestamp = Number(value);
    if (Number.isFinite(timestamp)) {
        return Math.abs(timestamp) >= 1e12 ? timestamp : timestamp * 1000;
    }

    const isoTimestamp = Date.parse(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    return Number.isFinite(isoTimestamp) ? isoTimestamp : null;
}

function getTimeParts(timestamp: number): Record<string, string> {
    return Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
        })
            .formatToParts(new Date(timestamp))
            .map(({ type, value }) => [type, value]),
    );
}

function getDateKey(parts: Record<string, string>): string {
    return `${parts.year}-${parts.month}-${parts.day}`;
}

function formatDisplayDate(date: string): string {
    return date.replace(/-/g, '/');
}

function getSmallestTimeStep(timestamps: (number | null)[]): number | null {
    const orderedTimes = [
        ...new Set(timestamps.filter((value): value is number => value !== null)),
    ].sort((first, second) => first - second);
    if (orderedTimes.length < 2) return null;

    return orderedTimes.slice(1).reduce(
        (smallest, timestamp, index) =>
            Math.min(smallest, timestamp - orderedTimes[index]),
        Number.POSITIVE_INFINITY,
    );
}

function sampleIndexes(indexes: number[], count: number): number[] {
    if (count <= 0 || indexes.length === 0) return [];
    if (indexes.length <= count) return indexes;
    if (count === 1) return [indexes[0]];

    return Array.from({ length: count }, (_, index) =>
        indexes[Math.round((index * (indexes.length - 1)) / (count - 1))],
    );
}

function formatTimeLabels(values: (string | null | undefined)[]): string[] {
    const timestamps = values.map(parseTimeValue);
    if (!timestamps.some((value) => value !== null)) return values.map((value) => String(value ?? ''));

    const smallestStep = getSmallestTimeStep(timestamps);
    const dateOnly = smallestStep !== null && smallestStep >= 20 * 60 * 60 * 1000;
    let previousDate: string | null = null;

    return values.map((value, index) => {
        const timestamp = timestamps[index];
        if (timestamp === null) return String(value ?? '');

        const parts = getTimeParts(timestamp);
        const date = getDateKey(parts);
        const isFirstDate = previousDate === null;
        const crossesDate = previousDate !== null && previousDate !== date;
        previousDate = date;
        if (dateOnly) return formatDisplayDate(date);
        if (smallestStep === null || smallestStep < 60_000) {
            return `${isFirstDate || crossesDate ? `${formatDisplayDate(date)} ` : ''}${parts.hour}:${parts.minute}:${parts.second}`;
        }
        return `${isFirstDate || crossesDate ? `${formatDisplayDate(date)} ` : ''}${parts.hour}:${parts.minute}`;
    });
}

function formatTimeTickLabels(
    values: (string | null | undefined)[],
    maxLabels: number,
): (string | string[])[] {
    const timestamps = values.map(parseTimeValue);
    const smallestStep = getSmallestTimeStep(timestamps);
    const dateOnly = smallestStep !== null && smallestStep >= 20 * 60 * 60 * 1000;
    const dateKeys = timestamps.map((timestamp) =>
        timestamp === null ? null : getDateKey(getTimeParts(timestamp)),
    );
    const dateBoundaries: number[] = [];
    let previousDate: string | null = null;
    dateKeys.forEach((date, index) => {
        if (date === null) return;
        if (date !== previousDate) dateBoundaries.push(index);
        previousDate = date;
    });

    const indexes = values.map((_, index) => index);
    const selected = new Set<number>();
    const boundaryIndexes = sampleIndexes(dateBoundaries, maxLabels);
    boundaryIndexes.forEach((index) => selected.add(index));
    const remainingSlots = maxLabels - selected.size;
    if (remainingSlots > 0) {
        const otherIndexes = indexes.filter((index) => !selected.has(index));
        sampleIndexes(otherIndexes, remainingSlots).forEach((index) => selected.add(index));
    }

    const selectedIndexes = [...selected].sort((first, second) => first - second);
    const formattedLabels: (string | string[])[] = values.map(() => '');
    let previousSelectedDate: string | null = null;
    selectedIndexes.forEach((index) => {
        const timestamp = timestamps[index];
        if (timestamp === null) {
            formattedLabels[index] = String(values[index] ?? '');
            return;
        }

        const date = dateKeys[index]!;
        const parts = getTimeParts(timestamp);
        if (dateOnly) {
            formattedLabels[index] = formatDisplayDate(date);
        } else {
            const includeDate = previousSelectedDate === null || previousSelectedDate !== date;
            const time =
                smallestStep === null || smallestStep < 60_000
                    ? `${parts.hour}:${parts.minute}:${parts.second}`
                    : `${parts.hour}:${parts.minute}`;
            formattedLabels[index] = includeDate ? [formatDisplayDate(date), time] : time;
        }
        previousSelectedDate = date;
    });

    return formattedLabels;
}

function formatTimeTooltipLabels(values: (string | null | undefined)[]): string[] {
    const timestamps = values.map(parseTimeValue);
    const includeSeconds = (getSmallestTimeStep(timestamps) ?? Number.POSITIVE_INFINITY) < 60_000;

    return values.map((value, index) => {
        const timestamp = timestamps[index];
        if (timestamp === null) return String(value ?? '');

        const parts = getTimeParts(timestamp);
        const time = `${parts.hour}:${parts.minute}${includeSeconds ? `:${parts.second}` : ''}`;
        return `${formatDisplayDate(getDateKey(parts))} ${time}`;
    });
}

function isValidTextColor(value: string): boolean {
    if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return true;
    return /^rgba?\(/i.test(value) && CSS.supports('color', value);
}

function getColorOption(
    value: unknown,
    fallback: string,
    label: string,
): { color: string; error: string | null } {
    if (value == null || value === '') return { color: fallback, error: null };
    if (typeof value === 'string' && isValidTextColor(value.trim())) {
        return { color: value.trim(), error: null };
    }

    return { color: fallback, error: `Choose a valid ${label} color.` };
}

function getOptionalNumberOption(
    value: unknown,
    label: string,
): { value: number | undefined; error: string | null } {
    if (value == null || value === '') return { value: undefined, error: null };
    const parsed =
        typeof value === 'number'
            ? value
            : typeof value === 'string' && value.trim() !== ''
              ? Number(value)
              : Number.NaN;
    if (Number.isFinite(parsed)) return { value: parsed, error: null };
    return { value: undefined, error: `${label} must be a finite number.` };
}

function getAxisBoundsError(
    minimum: number | undefined,
    maximum: number | undefined,
    label: string,
): string | null {
    return minimum !== undefined && maximum !== undefined && minimum >= maximum
        ? `${label} minimum must be less than its maximum.`
        : null;
}

function getCustomColors(value: unknown): { colors: string[]; error: string | null } {
    if (typeof value !== 'string' || value.trim() === '') {
        return { colors: [], error: 'Enter one or more comma-separated hex colors.' };
    }

    const colors = value.split(',').map((color) => color.trim());
    if (colors.some((color) => !/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color))) {
        return { colors: [], error: 'Use valid hex colors such as #1E93C6, separated by commas.' };
    }

    return { colors, error: null };
}

function EmptyState({ children }: { children: string }) {
    return (
        <div className="viz-container viz-container--empty">
            <p className="viz-message">{children}</p>
        </div>
    );
}

function BarChartVisualization({ theme }: { theme: 'light' | 'dark' }) {
    const { dataSources, loading } = useDashboardState(
        VisualizationAPI.getDataSources,
        VisualizationAPI.addDataSourcesListener,
        INITIAL_DATA_SOURCES,
    );
    const { width, height } = useDashboardState(
        VisualizationAPI.getDimensions,
        VisualizationAPI.addDimensionsListener,
        INITIAL_DIMENSIONS,
    );
    const { options } = useDashboardState(
        VisualizationAPI.getOptions,
        VisualizationAPI.addOptionsListener,
        INITIAL_OPTIONS,
    );
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const chartRef = useRef<Chart | null>(null);
    const [legendPage, setLegendPage] = useState(0);
    const legendPageRef = useRef(0);
    const [legendLayout, setLegendLayout] = useState<LegendLayout | null>(null);
    const data: SearchData | null = dataSources?.primary?.data ?? null;
    const ignoreInternalFields = options.ignoreInternalFields ?? true;

    const chartStyleValue = options.chartStyle ?? 'bar';
    const chartStyle: ChartStyle =
        chartStyleValue === 'horizontalBar' ||
        chartStyleValue === 'line' ||
        chartStyleValue === 'area' ||
        chartStyleValue === 'combo' ||
        chartStyleValue === 'radar'
            ? chartStyleValue
            : 'bar';
    const legendValue = options.legendPosition ?? 'top';
    const legendPosition: LegendPosition =
        legendValue === 'bottom' || legendValue === 'left' || legendValue === 'right' || legendValue === 'none'
            ? legendValue
            : 'top';
    const legendFontSizeValue = Number(options.legendFontSize ?? 12);
    const legendFontSize =
        Number.isFinite(legendFontSizeValue) && legendFontSizeValue >= 8
            ? Math.min(24, legendFontSizeValue)
            : 12;
    const paletteName = options.seriesPalette ?? 'splunk';
    const customColorConfig = useMemo(
        () => (paletteName === 'custom' ? getCustomColors(options.customColors) : null),
        [paletteName, options.customColors],
    );
    const comboBarPaletteName = options.comboBarPalette ?? 'splunk';
    const comboLinePaletteName = options.comboLinePalette ?? 'splunk';
    const comboBarCustomColors = useMemo(
        () =>
            comboBarPaletteName === 'custom'
                ? getCustomColors(options.comboBarColors)
                : null,
        [comboBarPaletteName, options.comboBarColors],
    );
    const comboLineCustomColors = useMemo(
        () =>
            comboLinePaletteName === 'custom'
                ? getCustomColors(options.comboLineColors)
                : null,
        [comboLinePaletteName, options.comboLineColors],
    );
    const seriesColors = customColorConfig?.colors.length
        ? customColorConfig.colors
        : SERIES_PALETTES[paletteName] ?? SERIES_PALETTES.splunk;
    const comboBarColors = comboBarCustomColors?.colors.length
        ? comboBarCustomColors.colors
        : SERIES_PALETTES[comboBarPaletteName] ?? SERIES_PALETTES.splunk;
    const comboLineColors = comboLineCustomColors?.colors.length
        ? comboLineCustomColors.colors
        : SERIES_PALETTES[comboLinePaletteName] ?? SERIES_PALETTES.splunk;
    const lineSeriesNames = useMemo(
        () => new Set(getSeriesNames(options.lineSeries)),
        [options.lineSeries],
    );
    const secondaryAxisNames = useMemo(
        () => new Set(getSeriesNames(options.secondaryAxisSeries)),
        [options.secondaryAxisSeries],
    );
    const groupingValue = options.grouping ?? 'grouped';
    const grouping: GroupingMode =
        groupingValue === 'stacked' || groupingValue === 'stacked100' ? groupingValue : 'grouped';
    const animationEnabled = options.animationEnabled ?? true;
    const defaultTextColor = theme === 'dark' ? '#e6e8eb' : '#3c444d';
    const textColorConfig = getColorOption(options.textColor, defaultTextColor, 'text');
    const tooltipBackgroundConfig = getColorOption(
        options.tooltipBackgroundColor,
        theme === 'dark' ? '#1f2328' : '#ffffff',
        'tooltip background',
    );
    const tooltipTextConfig = getColorOption(
        options.tooltipTextColor,
        textColorConfig.color,
        'tooltip text',
    );
    const lineTensionValue = Number(options.lineTension ?? 0);
    const lineTension =
        Number.isFinite(lineTensionValue) && lineTensionValue >= 0 && lineTensionValue <= 1
            ? lineTensionValue
            : 0;
    const lineTensionError =
        Number.isFinite(lineTensionValue) && lineTensionValue >= 0 && lineTensionValue <= 1
            ? null
            : 'Line tension must be between 0 and 1.';
    const radarFill = options.radarFill ?? true;
    const radarMinConfig = getOptionalNumberOption(options.radarMin, 'Radar minimum');
    const radarMaxConfig = getOptionalNumberOption(options.radarMax, 'Radar maximum');
    const radarBoundsError =
        radarMinConfig.error ??
        radarMaxConfig.error ??
        getAxisBoundsError(radarMinConfig.value, radarMaxConfig.value, 'Radar');
    const yAxisMinConfig = getOptionalNumberOption(options.yAxisMin, 'Y-axis minimum');
    const yAxisMaxConfig = getOptionalNumberOption(options.yAxisMax, 'Y-axis maximum');
    const rightYAxisMinConfig = getOptionalNumberOption(
        options.rightYAxisMin,
        'Right Y-axis minimum',
    );
    const rightYAxisMaxConfig = getOptionalNumberOption(
        options.rightYAxisMax,
        'Right Y-axis maximum',
    );
    const axisBoundsError =
        yAxisMinConfig.error ??
        yAxisMaxConfig.error ??
        rightYAxisMinConfig.error ??
        rightYAxisMaxConfig.error ??
        getAxisBoundsError(yAxisMinConfig.value, yAxisMaxConfig.value, 'Y-axis') ??
        getAxisBoundsError(
            rightYAxisMinConfig.value,
            rightYAxisMaxConfig.value,
            'Right Y-axis',
        );
    const optionError =
        (chartStyle === 'combo'
            ? comboBarCustomColors?.error ?? comboLineCustomColors?.error
            : customColorConfig?.error) ??
        textColorConfig.error ??
        tooltipBackgroundConfig.error ??
        tooltipTextConfig.error ??
        lineTensionError ??
        axisBoundsError ??
        radarBoundsError;
    const textColor = textColorConfig.color;
    const tooltipBackgroundColor = tooltipBackgroundConfig.color;
    const tooltipTextColor = tooltipTextConfig.color;
    const maxXAxisLabelsValue = Number(options.maxXAxisLabels ?? 10);
    const maxXAxisLabels =
        Number.isFinite(maxXAxisLabelsValue) && maxXAxisLabelsValue >= 1
            ? Math.min(100, Math.floor(maxXAxisLabelsValue))
            : 10;
    const lineWidthValue = Number(options.lineWidth ?? 2);
    const lineWidth =
        Number.isFinite(lineWidthValue) && lineWidthValue >= 1
            ? Math.min(20, lineWidthValue)
            : 2;
    const lineStyleValue = options.lineStyle ?? 'solid';
    const lineStyle: LineStyle =
        lineStyleValue === 'dashed' ||
        lineStyleValue === 'dotted' ||
        lineStyleValue === 'dashDot'
            ? lineStyleValue
            : 'solid';
    const lineDash = LINE_DASH_PATTERNS[lineStyle];
    const lineStyleSeriesNames = useMemo(
        () => new Set(getSeriesNames(options.lineStyleSeries)),
        [options.lineStyleSeries],
    );
    const showLinePoints = options.showLinePoints ?? true;
    const showXGuide = options.showXGuide ?? false;
    const showYGuide = options.showYGuide ?? false;
    const cursorGuidesPlugin = useMemo(
        () => createCursorGuidesPlugin(showXGuide, showYGuide, textColor),
        [showXGuide, showYGuide, textColor],
    );
    const activeDatasetIndex = useRef<number | null>(null);
    const plotHover = useRef<PlotHover | null>(null);

    const visibleData = useMemo(
        () => getVisibleData(data, ignoreInternalFields),
        [data, ignoreInternalFields],
    );
    const timeTooltipLabels = useMemo(
        () =>
            visibleData.fields[0]?.name === '_time'
                ? formatTimeTooltipLabels(visibleData.columns[0] ?? [])
                : null,
        [visibleData],
    );
    const comboSeriesNames = useMemo(
        () =>
            visibleData.fields
                .slice(1)
                .map((field, index) => field.name || `Series ${index + 1}`),
        [visibleData.fields],
    );
    const datasetColors = useMemo(() => {
        if (chartStyle !== 'combo') return seriesColors;

        let barIndex = 0;
        let lineIndex = 0;
        return comboSeriesNames.map((name) =>
            lineSeriesNames.has(name)
                ? comboLineColors[lineIndex++ % comboLineColors.length]
                : comboBarColors[barIndex++ % comboBarColors.length],
        );
    }, [
        chartStyle,
        comboBarColors,
        comboLineColors,
        comboSeriesNames,
        lineSeriesNames,
        seriesColors,
    ]);
    const seriesHighlightPlugin = useMemo<Plugin<ChartKind>>(
        () => ({
            id: 'seriesHighlight',
            beforeDatasetDraw(chart, args) {
                if (
                    chart.getDatasetMeta(args.index).type === 'bar' &&
                    activeDatasetIndex.current !== null &&
                    args.index !== activeDatasetIndex.current
                ) {
                    chart.ctx.save();
                    chart.ctx.globalAlpha *= 0.18;
                }
            },
            afterDatasetDraw(chart, args) {
                if (
                    chart.getDatasetMeta(args.index).type === 'bar' &&
                    activeDatasetIndex.current !== null &&
                    args.index !== activeDatasetIndex.current
                ) {
                    chart.ctx.restore();
                }
            },
            afterEvent(chart, args) {
                const pointerLeftCanvas = args.event.type === 'mouseout';
                const leftPlotArea = !args.inChartArea && plotHover.current !== null;
                if (pointerLeftCanvas || leftPlotArea) {
                    const hadHighlight =
                        plotHover.current !== null || activeDatasetIndex.current !== null;
                    plotHover.current = null;
                    if (pointerLeftCanvas) activeDatasetIndex.current = null;
                    if (hadHighlight && (pointerLeftCanvas || activeDatasetIndex.current === null)) {
                        restoreDatasetColors(chart, chartStyle, datasetColors, lineWidth, radarFill);
                        args.changed = true;
                    }
                }
            },
        }),
        [chartStyle, datasetColors, lineWidth, radarFill],
    );
    const unknownComboSeries = [
        ...lineSeriesNames,
        ...secondaryAxisNames,
    ].filter((name) => !comboSeriesNames.includes(name));
    const availableLineSeriesNames =
        chartStyle === 'combo'
            ? comboSeriesNames.filter((name) => lineSeriesNames.has(name))
            : isLineStyle(chartStyle) || chartStyle === 'radar'
              ? comboSeriesNames
              : [];
    const unknownLineStyleSeries =
        isLineStyle(chartStyle) || chartStyle === 'combo' || chartStyle === 'radar'
            ? [...lineStyleSeriesNames].filter(
                  (name) => !availableLineSeriesNames.includes(name),
              )
            : [];
    const comboOptionError =
        chartStyle !== 'combo'
            ? null
            : grouping === 'stacked100'
              ? '100% stacked mode is not supported for combo charts.'
              : unknownComboSeries.length > 0
                ? `Unknown combo series field(s): ${unknownComboSeries.join(', ')}.`
                : null;
    const lineStyleOptionError =
        unknownLineStyleSeries.length > 0
            ? `Line style can only be applied to line series. Check: ${unknownLineStyleSeries.join(', ')}.`
            : null;
    const radarOptionError =
        chartStyle === 'radar' && grouping !== 'grouped'
            ? 'Radar charts do not support stacked grouping.'
            : null;
    const renderError =
        optionError ?? comboOptionError ?? lineStyleOptionError ?? radarOptionError;

    const { chartData, hasNegativeValues } = useMemo(() => {
        const columns = visibleData.columns;
        const labelColumn = columns?.[0];
        if (!labelColumn?.length || !columns || columns.length < 2) {
            return {
                chartData:
                    null as
                        | ChartDataCustomTypesPerDataset<
                              ChartKind,
                              (number | null)[],
                              string
                          >
                        | null,
                hasNegativeValues: false,
            };
        }

        const rawSeries = columns.slice(1).map((series) =>
            labelColumn.map((_, rowIndex) => parseNumericValue(series[rowIndex])),
        );
        const hasNegativeValues = rawSeries.some((series) =>
            series.some((value) => value !== null && value < 0),
        );
        const totals = labelColumn.map((_, rowIndex) =>
            rawSeries.reduce((total, series) => total + (series[rowIndex] ?? 0), 0),
        );
        const labels =
            visibleData.fields[0]?.name === '_time'
                ? formatTimeLabels(labelColumn)
                : labelColumn.map((label) => String(label ?? ''));

        return {
            chartData: {
                labels,
                datasets: rawSeries.map((series, index) => {
                    const label = comboSeriesNames[index];
                    let datasetType: ChartKind = isLineStyle(chartStyle) ? 'line' : 'bar';
                    if (chartStyle === 'combo') {
                        datasetType = lineSeriesNames.has(label) ? 'line' : 'bar';
                    } else if (chartStyle === 'radar') {
                        datasetType = 'radar';
                    }
                    const color = datasetColors[index % datasetColors.length];
                    const fill =
                        chartStyle === 'radar'
                            ? radarFill
                            : chartStyle === 'area'
                              ? grouping === 'grouped'
                                  ? 'origin'
                                  : 'stack'
                              : false;
                    const chartValues =
                        grouping === 'stacked100'
                            ? series.map((value, rowIndex) =>
                                  value === null
                                      ? null
                                      : totals[rowIndex] > 0
                                        ? (value / totals[rowIndex]) * 100
                                        : 0,
                              )
                            : series;
                    const radarMinimum = radarMinConfig.value;
                    const plottedValues =
                        chartStyle === 'radar' && radarMinimum !== undefined
                            ? chartValues.map((value) =>
                                  value === null ? null : Math.max(radarMinimum, value),
                              )
                            : chartValues;
                    return {
                        type: datasetType,
                        label,
                        ...(chartStyle === 'radar' ? { clip: 0 } : {}),
                        ...(chartStyle === 'combo'
                            ? { order: datasetType === 'line' ? 0 : 1 }
                            : {}),
                        ...(chartStyle !== 'radar'
                            ? {
                                  yAxisID:
                                      chartStyle === 'combo' && secondaryAxisNames.has(label)
                                          ? 'y1'
                                          : 'y',
                              }
                            : {}),
                        ...(chartStyle === 'combo' && datasetType === 'line'
                            ? { stack: `line:${label}` }
                            : {}),
                        data: plottedValues,
                        backgroundColor:
                            chartStyle === 'area' || (chartStyle === 'radar' && radarFill)
                                ? colorWithOpacity(color, AREA_FILL_OPACITY)
                                : color,
                        borderColor: color,
                        ...(datasetType === 'line' || datasetType === 'radar'
                            ? {
                                  pointBackgroundColor: color,
                                  pointRadius: showLinePoints ? 3 : 0,
                                  pointHoverRadius: showLinePoints ? 5 : 0,
                                  pointHitRadius: 10,
                                  borderWidth: lineWidth,
                                  borderDash: lineStyleSeriesNames.has(label) ? lineDash : [],
                                  tension: lineTension,
                                  fill,
                              }
                            : {}),
                    };
                }),
            } satisfies ChartDataCustomTypesPerDataset<ChartKind, (number | null)[], string>,
            hasNegativeValues,
        };
    }, [
        chartStyle,
        comboSeriesNames,
        grouping,
        radarFill,
        radarMinConfig.value,
        lineTension,
        lineSeriesNames,
        lineWidth,
        lineDash,
        lineStyleSeriesNames,
        secondaryAxisNames,
        datasetColors,
        showLinePoints,
        visibleData,
    ]);

    const legendPageSize = getLegendPageSize(
        chartData?.datasets.map((dataset) => dataset.label ?? '') ?? [],
        width,
        height,
        legendPosition,
        legendFontSize,
    );
    const legendPageCount = Math.max(
        1,
        Math.ceil((chartData?.datasets.length ?? 0) / legendPageSize),
    );
    useEffect(() => {
        legendPageRef.current = 0;
        setLegendPage(0);
    }, [chartData, legendPageSize]);
    const changeLegendPage = useCallback((page: number) => {
        const nextPage = Math.max(0, Math.min(legendPageCount - 1, page));
        legendPageRef.current = nextPage;
        setLegendPage(nextPage);
        chartRef.current?.update('none');
    }, [legendPageCount]);
    const updateLegendLayout = useCallback((layout: LegendLayout) => {
        setLegendLayout((current) => {
            if (
                current &&
                current.left === layout.left &&
                current.top === layout.top &&
                current.right === layout.right &&
                current.bottom === layout.bottom &&
                current.width === layout.width &&
                current.height === layout.height
            ) {
                return current;
            }
            return layout;
        });
    }, []);
    const legendLayoutPlugin = useMemo(
        () => createLegendLayoutPlugin(updateLegendLayout),
        [updateLegendLayout],
    );

    const chartOptions = useMemo<ChartOptions<ChartKind>>(() => {
        const gridColor = theme === 'dark' ? '#3f4750' : '#d7dce1';
        const stacked = grouping !== 'grouped';
        const percentage = grouping === 'stacked100';
        const horizontal = chartStyle === 'horizontalBar';
        const usesProximityInteraction =
            isLineStyle(chartStyle) || chartStyle === 'combo' || chartStyle === 'radar';
        const fillsLineDatasets =
            chartStyle === 'area' || (chartStyle === 'radar' && radarFill);
        const timeTickLabels =
            visibleData.fields[0]?.name === '_time'
                ? formatTimeTickLabels(visibleData.columns[0] ?? [], maxXAxisLabels)
                : null;
        const highlightPlotElement = (
            chart: Chart,
            hovered: PlotHover,
        ) => {
            chart.data.datasets.forEach((dataset, datasetIndex) => {
                const color = datasetColors[datasetIndex % datasetColors.length];
                const isActiveDataset = datasetIndex === hovered.datasetIndex;

                if (dataset.type === 'line' || dataset.type === 'radar') {
                    const lineDataset = dataset as ChartData<'line'>['datasets'][number];
                    const displayColor = isActiveDataset ? color : HOVER_LIGHT_GRAY;
                    dataset.backgroundColor =
                        fillsLineDatasets && isActiveDataset
                            ? colorWithOpacity(color, AREA_FILL_OPACITY)
                            : displayColor;
                    dataset.borderColor = displayColor;
                    lineDataset.pointBackgroundColor = displayColor;
                    dataset.borderWidth = isActiveDataset ? lineWidth + 1 : lineWidth;
                } else {
                    const colors = dataset.data.map((_, dataIndex) => {
                        if (isActiveDataset && dataIndex === hovered.dataIndex) return color;
                        return isActiveDataset ? HOVER_DARK_GRAY : HOVER_LIGHT_GRAY;
                    });
                    dataset.backgroundColor = colors;
                    dataset.borderColor = colors;
                }
            });
        };
        const highlightDataset = (chart: Chart, index: number | null) => {
            if (index === activeDatasetIndex.current && plotHover.current === null) return;
            activeDatasetIndex.current = index;
            plotHover.current = null;

            chart.data.datasets.forEach((dataset, datasetIndex) => {
                const color = datasetColors[datasetIndex % datasetColors.length];
                const isActive = index === datasetIndex;
                dataset.backgroundColor = color;

                if (dataset.type === 'line' || dataset.type === 'radar') {
                    const lineDataset = dataset as ChartData<'line'>['datasets'][number];
                    const opacity = index === null || isActive ? 1 : 0.18;
                    const displayColor =
                        opacity === 1 ? color : colorWithOpacity(color, opacity);
                    dataset.backgroundColor =
                        fillsLineDatasets && opacity === 1
                            ? colorWithOpacity(color, AREA_FILL_OPACITY)
                            : displayColor;
                    dataset.borderColor = displayColor;
                    lineDataset.pointBackgroundColor = displayColor;
                    dataset.borderWidth = isActive ? lineWidth + 1 : lineWidth;
                } else {
                    dataset.borderColor = isActive ? textColor : color;
                    dataset.borderWidth = isActive ? 2 : 0;
                }
            });

            chart.update('none');
        };
        const updatePlotHover = (
            chart: Chart,
            hovered: PlotHover | null,
        ) => {
            const previous = plotHover.current;
            if (
                previous?.datasetIndex === hovered?.datasetIndex &&
                previous?.dataIndex === hovered?.dataIndex
            ) {
                return;
            }

            plotHover.current = hovered;
            if (hovered) {
                activeDatasetIndex.current = null;
                highlightPlotElement(chart, hovered);
                chart.update('none');
            } else if (previous && activeDatasetIndex.current === null) {
                restoreDatasetColors(chart, chartStyle, datasetColors, lineWidth, radarFill);
                chart.update('none');
            }
        };
        const categoryScale = {
            stacked,
            ticks: {
                color: textColor,
                ...(timeTickLabels
                    ? {
                          autoSkip: false,
                          callback: (value: number | string) =>
                              timeTickLabels[Number(value)] || null,
                      }
                    : {
                          maxTicksLimit:
                              chartStyle === 'horizontalBar' ? undefined : maxXAxisLabels,
                      }),
            },
            grid: { display: false },
        };
        const valueScale = {
            stacked,
            beginAtZero: yAxisMinConfig.value === undefined,
            min: yAxisMinConfig.value ?? (percentage ? 0 : undefined),
            max: yAxisMaxConfig.value ?? (percentage ? 100 : undefined),
            ticks: {
                color: textColor,
                callback: percentage ? (value: string | number) => `${value}%` : undefined,
            },
            grid: { color: gridColor },
        };
        const secondaryValueScale = {
            ...valueScale,
            beginAtZero: rightYAxisMinConfig.value === undefined,
            min: rightYAxisMinConfig.value,
            max: rightYAxisMaxConfig.value,
            position: 'right' as const,
            grid: { drawOnChartArea: false },
        };
        const radarScale = {
            beginAtZero: radarMinConfig.value === undefined,
            min: radarMinConfig.value,
            max: radarMaxConfig.value,
            ticks: {
                color: textColor,
                showLabelBackdrop: false,
                backdropColor: 'transparent',
            },
            pointLabels: { color: textColor },
            grid: { color: gridColor },
            angleLines: { color: gridColor },
        };

        return {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: horizontal ? 'y' : 'x',
            interaction: {
                mode: usesProximityInteraction ? 'lineProximity' : 'nearest',
                intersect: !usesProximityInteraction,
            },
            animation: animationEnabled ? undefined : false,
            onHover(event, activeElements, chart) {
                const isInChartArea =
                    event.x != null &&
                    event.y != null &&
                    chart.isPointInArea({ x: event.x, y: event.y });
                const activeElement = isInChartArea ? activeElements[0] : undefined;
                updatePlotHover(
                    chart,
                    activeElement
                        ? {
                              datasetIndex: activeElement.datasetIndex,
                              dataIndex: activeElement.index,
                          }
                        : null,
                );
            },
            onClick(event, activeElements, chart) {
                const activeElement = activeElements[0];
                if (!activeElement) return;

                const fieldIndex = activeElement.datasetIndex + 1;
                const fieldName =
                    visibleData.fields[fieldIndex]?.name ||
                    chart.data.datasets[activeElement.datasetIndex]?.label ||
                    `Series ${activeElement.datasetIndex + 1}`;
                const clickedValue = visibleData.columns[fieldIndex]?.[activeElement.index];
                if (clickedValue == null || clickedValue === '') return;

                const payload: { name: string; value: string; [key: string]: unknown } = {
                    name: fieldName,
                    value: clickedValue,
                };
                visibleData.fields.forEach((field, index) => {
                    const rowFieldName =
                        field.name || (index === 0 ? 'category' : `Series ${index}`);
                    payload[`row.${rowFieldName}.value`] =
                        visibleData.columns[index]?.[activeElement.index] ?? null;
                });

                VisualizationAPI.triggerDrilldown({
                    action: 'custom.click',
                    originalEvent: event.native ?? undefined,
                    payload,
                });
            },
            plugins: {
                legend: {
                    display: legendPosition !== 'none',
                    position: legendPosition === 'none' ? 'top' : legendPosition,
                        labels: {
                            color: textColor,
                            boxWidth: 12,
                            usePointStyle: true,
                            pointStyleWidth: 18,
                            padding: 8,
                            font: { size: legendFontSize },
                            filter(legendItem) {
                                const datasetIndex = legendItem.datasetIndex;
                                const firstIndex = legendPageRef.current * legendPageSize;
                                return (
                                    datasetIndex !== undefined &&
                                    datasetIndex >= firstIndex &&
                                    datasetIndex < firstIndex + legendPageSize
                                );
                            },
                            generateLabels(chart) {
                                const generatedLabels =
                                    Chart.defaults.plugins.legend.labels.generateLabels(chart);
                                const labels =
                                    legendPosition === 'left' || legendPosition === 'right'
                                        ? padLegendLabelsToEqualWidth(
                                              generatedLabels,
                                              chart,
                                              legendFontSize,
                                          )
                                        : generatedLabels;
                                const labelsWithLineStyles = labels.map((label) => {
                                    if (label.datasetIndex === undefined) return label;
                                    const datasetType = chart.getDatasetMeta(label.datasetIndex).type;
                                    const isLineDataset =
                                        datasetType === 'line' || datasetType === 'radar';
                                    const pointStyle: 'line' | 'rect' = isLineDataset
                                        ? 'line'
                                        : 'rect';
                                    return { ...label, pointStyle };
                                });
                                const hovered = plotHover.current;
                                if (isLineStyle(chartStyle) || !hovered) return labelsWithLineStyles;

                                return labelsWithLineStyles.map((label) => {
                                    if (label.datasetIndex === undefined) return label;
                                    const color =
                                        label.datasetIndex === hovered.datasetIndex
                                            ? datasetColors[label.datasetIndex % datasetColors.length]
                                            : HOVER_LIGHT_GRAY;
                                    return { ...label, fillStyle: color, strokeStyle: color };
                                });
                            },
                        },
                    onHover(event, legendItem) {
                        if (legendItem.datasetIndex !== undefined) {
                            highlightDataset(this.chart, legendItem.datasetIndex);
                        }
                    },
                    onLeave() {
                        highlightDataset(this.chart, null);
                    },
                },
                tooltip: {
                    backgroundColor: tooltipBackgroundColor,
                    titleColor: tooltipTextColor,
                    bodyColor: tooltipTextColor,
                    footerColor: tooltipTextColor,
                    borderColor: gridColor,
                    borderWidth: 1,
                    callbacks: {
                        title: timeTooltipLabels
                            ? (items) => {
                                  const dataIndex = items[0]?.dataIndex;
                                  if (dataIndex === undefined) return '';
                                  return timeTooltipLabels[dataIndex] ?? '';
                              }
                            : undefined,
                        label:
                            chartStyle === 'radar'
                                ? (context: TooltipItem<ChartKind>) => {
                                      const fieldIndex = context.datasetIndex + 1;
                                      const fieldName =
                                          visibleData.fields[fieldIndex]?.name ??
                                          context.dataset.label ??
                                          `Series ${context.datasetIndex + 1}`;
                                      const rawValue =
                                          visibleData.columns[fieldIndex]?.[context.dataIndex];
                                      return `${fieldName}: ${rawValue ?? ''}`;
                                  }
                                : undefined,
                    },
                },
            },
            scales:
                chartStyle === 'radar'
                    ? { r: radarScale }
                    : horizontal
                      ? { x: valueScale, y: categoryScale }
                      : {
                            x: categoryScale,
                            y: valueScale,
                            ...(chartStyle === 'combo' && secondaryAxisNames.size > 0
                                ? { y1: secondaryValueScale }
                                : {}),
                        },
        };
    }, [
        animationEnabled,
        chartStyle,
        grouping,
        legendPosition,
        legendFontSize,
        legendPageSize,
        maxXAxisLabels,
        lineWidth,
        radarFill,
        radarMinConfig.value,
        radarMaxConfig.value,
        yAxisMinConfig.value,
        yAxisMaxConfig.value,
        rightYAxisMinConfig.value,
        rightYAxisMaxConfig.value,
        secondaryAxisNames,
        datasetColors,
        textColor,
        theme,
        tooltipBackgroundColor,
        tooltipTextColor,
        timeTooltipLabels,
        visibleData,
    ]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (loading || renderError || !canvas || !chartData) return undefined;

        activeDatasetIndex.current = null;
        const chart = new Chart(canvas, {
            data: chartData,
            options: chartOptions,
            plugins: [cursorGuidesPlugin, seriesHighlightPlugin, legendLayoutPlugin],
        });
        chartRef.current = chart;
        const restoreHighlights = () => {
            activeDatasetIndex.current = null;
            plotHover.current = null;
            restoreDatasetColors(chart, chartStyle, datasetColors, lineWidth, radarFill);
            chart.update('none');
        };
        canvas.addEventListener('pointerleave', restoreHighlights);

        return () => {
            canvas.removeEventListener('pointerleave', restoreHighlights);
            if (chartRef.current === chart) chartRef.current = null;
            chart.destroy();
        };
    }, [
        chartData,
        chartOptions,
        chartStyle,
        cursorGuidesPlugin,
        datasetColors,
        chartRef,
        legendLayoutPlugin,
        lineWidth,
        loading,
        renderError,
        seriesHighlightPlugin,
    ]);

    if (loading) return <EmptyState>Loading chart data...</EmptyState>;

    const columns = visibleData.columns;
    if (!columns?.[0]?.length) return <EmptyState>No data available</EmptyState>;
    if (columns.length < 2) {
        return <EmptyState>Provide a label column and at least one numeric series.</EmptyState>;
    }
    if (renderError) return <EmptyState>{renderError}</EmptyState>;
    if (grouping === 'stacked100' && hasNegativeValues) {
        return <EmptyState>100% stacked charts require non-negative series values.</EmptyState>;
    }
    if (!chartData?.datasets.some((series) => series.data.some((value) => value !== null))) {
        return <EmptyState>No numeric values available to chart.</EmptyState>;
    }

    const sideLegend = legendPosition === 'left' || legendPosition === 'right';
    const paginationStyle = legendLayout
        ? sideLegend
            ? {
                  left: legendLayout.left,
                  top: Math.max(0, legendLayout.bottom - 44),
                  width: legendLayout.width,
                  height: 32,
              }
            : {
                  left: Math.max(0, legendLayout.right - 46),
                  top: legendLayout.top + Math.max(0, (legendLayout.height - 18) / 2),
                  width: 42,
                  height: 18,
              }
        : undefined;

    return (
        <div
            className="viz-container"
            style={{
                width: width > 0 ? `${width}px` : '100%',
                height: height > 0 ? `${height}px` : '100%',
            }}
        >
            <div className="viz-chart">
                <canvas
                    ref={canvasRef}
                    role="img"
                    aria-label={`Multi-series ${chartStyle === 'area' ? 'area' : chartStyle === 'line' ? 'line' : chartStyle === 'horizontalBar' ? 'horizontal bar' : chartStyle === 'radar' ? 'radar' : 'bar'} chart`}
                >
                    Multi-series chart
                </canvas>
                {legendPosition !== 'none' && legendPageCount > 1 && legendLayout && (
                    <div
                        className={`viz-legend-pagination ${sideLegend ? 'viz-legend-pagination--side' : 'viz-legend-pagination--horizontal'}`}
                        role="group"
                        aria-label={`Legend page ${legendPage + 1} of ${legendPageCount}`}
                        style={{ ...paginationStyle, color: textColor }}
                    >
                        <button
                            type="button"
                            aria-label="Previous legend page"
                            disabled={legendPage === 0}
                            onClick={() => changeLegendPage(legendPage - 1)}
                        >
                            {sideLegend ? '▲' : '‹'}
                        </button>
                        <button
                            type="button"
                            aria-label="Next legend page"
                            disabled={legendPage >= legendPageCount - 1}
                            onClick={() => changeLegendPage(legendPage + 1)}
                        >
                            {sideLegend ? '▼' : '›'}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

function App() {
    const { theme } = useDashboardState(
        VisualizationAPI.getTheme,
        VisualizationAPI.addThemeListener,
        INITIAL_THEME,
    );
    return (
        <SplunkThemeProvider family="enterprise" colorScheme={theme} density="comfortable">
            <BarChartVisualization theme={theme} />
        </SplunkThemeProvider>
    );
}

const rootElement = document.getElementById('root') ?? document.body;
createRoot(rootElement).render(<App />);
