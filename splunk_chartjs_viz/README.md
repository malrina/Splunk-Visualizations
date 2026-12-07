# Chart.js Multi-Series Chart for Splunk Dashboard Studio

A React custom visualization for Splunk Dashboard Studio, built with Chart.js. It supports multi-series charts, configurable styling, and dashboard drilldowns.

## Requirements

- Splunk Enterprise 10.4 or later, with Dashboard Studio custom visualizations enabled
- Node.js and npm to build or package the app

## Install in Splunk

Build a production package and install the generated `.spl` app in Splunk:

```bash
npm install
npm run build:prod
npm run package
```

The package is written to `dist/`. Install it using Splunk's app installation workflow, then add **Chart.js Multi-Series Chart** to a Dashboard Studio dashboard.

## Search Result Data

The visualization uses tabular search results:

| Column | Purpose |
| --- | --- |
| First | Category labels (or radar axes) |
| Each following column | A numeric series, named from the result field |

Empty and non-numeric series values are shown as gaps. Internal fields beginning with `_` are ignored by default, except `_time`.

Example:

```spl
| makeresults count=3
| streamstats count AS row
| eval category=case(row=1, "Alpha", row=2, "Beta", true(), "Gamma"),
       count=case(row=1, 142, row=2, 98, true(), 211),
       errors=case(row=1, 12, row=2, 24, true(), 9)
| table category count errors
```

## Chart Types and Options

Choose vertical bars, horizontal bars, lines, areas, bar/line combo, or radar charts in the visualization editor.

- **Bars and areas:** Choose grouped, stacked, or 100% stacked series. 100% stacking requires non-negative values and is unavailable for combo charts.
- **Line styling:** Configure line width, tension (0 for straight lines, 1 for smooth curves), solid/dashed/dotted/dash-dot style, and point markers. The selected line style can be limited to named series. Area fills are translucent.
- **Combo charts:** List field names to render as lines or assign to the right Y-axis; other series remain bars on the left Y-axis. Bar and line series have separate palettes and custom color lists. Lines render in front of bars.
- **Radar charts:** Each result row becomes an axis and each subsequent field a series. Choose filled polygons or outline-only display, and set radar minimum and maximum values. Values above a configured maximum extend beyond the outer ring; drawing is clipped at the chart area so it does not spill outside the chart. Values below a configured minimum stay at that minimum. Tooltips and drilldowns retain the original result values. Radar charts use grouped series.
- **Axes and labels:** Configure independent minimum and maximum values for the primary and combo right-side value axes. Radar charts have their own bounds. Limit X-axis labels on vertical bar, line, and area charts. For `_time`, labels are selected under that limit while prioritizing day boundaries when possible.
- **Time formatting:** Unix and ISO timestamps, including offsets such as `+0900`, are formatted to match the bucket interval. Daily buckets show `YYYY/MM/DD`; finer intervals show the time and put the date on a separate line at day boundaries. Tooltips show the full `YYYY/MM/DD HH:mm` timestamp on one line, including seconds for second-level data.
- **Colors and legend:** Choose the Splunk, pastel, cool blue, cyber green, gray, or custom palette. Built-in palettes have 12 colors; custom comma-separated hex colors repeat as needed. Set legend position, font size, or hide it. Legends paginate when needed; line and radar series use line swatches.
- **Theme and guides:** Text and tooltip colors can be customized; empty color options follow the dashboard theme. Enable X- and Y-axis cursor guides independently. Animation can be turned off.

## Hover and Drilldown

Hovering a legend item emphasizes that series. Hovering near a line highlights it; hovering a bar highlights that bar and dims the other bars. Leaving the chart restores the series colors.

Clicking a data point or bar triggers the `custom.click` Dashboard Studio action. Radar charts also support clicks on lines and, when filled, the series area. The payload provides:

- `name`: clicked series field name
- `value`: clicked value
- `row.<fieldname>.value`: the clicked result row's value for each category and visible series

Use these exact keys in Dashboard Studio event handlers. Token setting is enabled for both dynamic and static values.

## Development

```bash
npm install
npm run dev       # Rebuild when source files change
npm run preview   # Start Storybook at http://localhost:6006
npm run typecheck
```

The preview uses a mock Dashboard Studio extension API and sample search data.

Main files:

- `visualizations/splunk_chartjs_viz/src/visualization.tsx` — React visualization implementation
- `visualizations/splunk_chartjs_viz/config.json` — Dashboard Studio metadata and editor options
- `visualizations/splunk_chartjs_viz/SPL.md` — data format and example SPL
- `package/app/app.conf` — Splunk app metadata
