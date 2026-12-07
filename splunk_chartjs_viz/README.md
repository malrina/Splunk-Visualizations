# splunk_chartjs_viz

A configurable multi-series Chart.js visualization for Splunk Dashboard Studio.

## Project Info

- **Display Label:** Chart.js Multi-Series Chart
- **Author:** Unknown
- **App ID:** splunk_chartjs_viz

App metadata (version, label, author, description, category) is stored in `package/app/app.conf`. Edit that file to change how the app appears in Splunk; `package.json` is for Node/npm only.

## Getting Started

```bash
# Install dependencies
npm install

# Build the visualization
npm run build

# Package into Splunk app
npm run package
```

## Local Preview

Test your visualization in the browser without a running Splunk instance:

```bash
npm run preview
```

This starts Storybook at **http://localhost:6006** with a live preview of your viz rendered inside a sandboxed iframe. Use the **Controls** panel to switch between light and dark themes, adjust the preview height, and edit the sample data sent to your viz.

To see code changes reflected automatically, run `npm run dev` in a separate terminal alongside `npm run preview`. The preview will reload when the build updates.

The preview iframe uses a mock `DashboardExtensionAPI` that behaves identically to the real one in Dashboard Studio. Your visualization code does not need to change between preview and production.

## Project Structure

```
splunk_chartjs_viz/
├── package.json                              # Node/npm scripts and dependencies
├── tsconfig.json                             # TypeScript compiler configuration
├── package/
│   └── app/
│       └── app.conf                          # Splunk app metadata (id, version, label, author, description)
└── visualizations/                           # Visualizations directory
    └── splunk_chartjs_viz/                       # Your visualization
        ├── src/
        │   └── visualization.tsx             # Visualization code (React + TypeScript)
        └── config.json                       # Visualization metadata
```

Edit `package/app/app.conf` to customize app identity, version, label, and other Splunk app settings. This structure supports multiple visualizations in one project!

## Development

Edit `visualizations/splunk_chartjs_viz/src/visualization.tsx` to customize your visualization using the `@splunk/dashboard-studio-extension/react` hooks.

Run `npm run typecheck` to check types without building.

## Chart Data

The first search-result column supplies the X-axis labels. Each subsequent column is rendered as a separate series, labeled with its field name. Provide at least two columns; series values should be numeric. See [visualizations/splunk_chartjs_viz/SPL.md](visualizations/splunk_chartjs_viz/SPL.md) for a runnable example.

## Chart Options

Dashboard Studio's visualization editor can configure vertical bars, horizontal bars, line charts, area charts, bar/line combo charts, and radar charts; legend placement; series color palettes; grouped/stacked/100% stacked series; animation; and text colors.

- Internal fields beginning with `_` can be ignored; `_time` is retained and Unix or ISO timestamps (including compact offsets such as `+0900`) are formatted to match the bucket interval. Daily buckets show dates as `YYYY/MM/DD`; finer intervals show times and include the date on a separate line at day boundaries. For `_time`, the maximum-label setting selects ticks explicitly while preserving day-boundary labels when possible.
- Vertical bars, line charts, and area charts can limit the number of X-axis labels; Chart.js automatically skips intermediate labels.
- Line, area, combo, and radar line series support configurable tension from 0 (straight) to 1 (smooth), line width, connecting-point markers, and solid, dashed, dotted, or dash-dot styles. Tension defaults to 0. Enter comma-separated field names to apply the selected line style only to those line series; all other series remain solid. In combo charts, listed fields must be configured as line series. Area fills are translucent and respond to hover; stacked and 100% stacked modes are supported.
- Radar charts use the first result column as category axes and each later column as a series. Series areas can be filled or outline-only; filled regions as well as their points and lines support drilldown. Radar minimum and maximum values are configurable independently, with automatic scaling when left empty. Values above the configured maximum extend beyond the outer ring and are clipped at the chart area; values below a configured minimum stay at that minimum. Tooltips and drilldowns retain the original values. Tick labels have no backdrop. Radar charts use grouped series.
- Combo charts use the same search format. Enter comma-separated field names to select line series and series on the right Y-axis; unselected series remain bars on the left axis. Lines render in front of bars. Bar and line series have independent palettes, including separate custom colors. 100% stacked mode is not available for combo charts.
- Primary and combo right-side value axes accept independent minimum and maximum values. Leave a bound empty for automatic scaling; horizontal bars apply the primary bounds to their numeric X-axis.
- Legend text size is configurable. Line and radar series legend entries use colored line swatches, while bar-series entries retain square swatches. When there are too many series for the available panel size, the legend is paginated automatically; compact, legend-colored arrow controls overlay the legend without reducing chart height. Side-legend width remains consistent across pages, and native click and hover interactions remain available.
- Axis/legend text and tooltip background/text colors can be customized. Empty color settings use theme-aware defaults.
- `_time` tooltips always show the full `YYYY/MM/DD HH:mm` timestamp on one line; second-level data includes seconds.
- X and Y cursor guide lines can be enabled independently. Hovering a legend item emphasizes that series and dims the others. Hovering near a line highlights that series; hovering a bar highlights that bar, dims other categories in its series more strongly, and dims other series lightly. Leaving the chart canvas restores all series colors.
- Clicking a data point or bar triggers the `custom.click` Dashboard Studio drilldown action. The payload exposes `name`, `value`, and flat `row.<fieldname>.value` keys for the category and each visible series in that result row; configure dashboard event handlers to use those exact keys.
- Available palettes include Splunk, pastel, cool blue, cyber green, and gray, each with 12 colors. Custom palettes accept comma-separated hex colors (for example, `#1E93C6,#F2BC38`); colors repeat when there are more series than supplied colors.
- 100% stacked mode requires non-negative values.

## Adding More Visualizations

To add another visualization to this project:

1. Create a new directory under `visualizations/`:
   ```bash
   mkdir visualizations/my-new-viz
   ```

2. Add the required files:
   ```bash
   mkdir visualizations/my-new-viz/src
   touch visualizations/my-new-viz/src/visualization.tsx
   touch visualizations/my-new-viz/config.json
   ```

3. Implement your visualization code in `src/visualization.tsx`

4. Configure metadata in `config.json`

5. Run `npm run build && npm run package` - it will automatically include all visualizations!

## Packaging

Run `npm run package` to create a `.spl` Splunk app archive ready for deployment.

The packager reads app metadata (id, version, label, author, description) from `package/app/app.conf` and automatically discovers all visualizations in the `visualizations/` directory.

For a production/release build (minified, no source maps in the `.spl`), run `npm run build:prod` then `npm run package` instead of `npm run build` then `npm run package`.
