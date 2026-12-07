# Chart.js Multi-Series Chart — SPL Reference

## Expected Columns

| Position | Meaning | Type | Required |
|----------|---------|------|----------|
| 1 | Category label (X axis for vertical bars/line/area/combo, Y axis for horizontal bars, radial axis for radar) | String | Yes |
| 2 and later | Series name from the field name; values are plotted on the value axis | Numeric | At least one |

Search result values are delivered as strings. Empty or non-numeric series values are rendered as gaps.

## Display Options

- Choose a legend position or hide the legend.
- Line and radar series legend entries use colored line swatches; bar-series entries retain square swatches.
- Adjust legend font size. When the series list exceeds the space available in the panel, compact, legend-colored arrow controls overlay the legend without reducing chart height. The number of entries per page adapts to the panel size, and side-legend width remains consistent across pages.
- Select the Splunk standard, pastel, cool blue, cyber green, gray, or a custom color palette; each built-in palette provides 12 colors.
- Custom palette values are comma-separated hex colors; the list repeats for additional series.
- Choose grouped, stacked, or 100% stacked bars and area charts. 100% stacked mode requires non-negative values.
- Enable or disable chart animation.
- Switch between vertical bars, horizontal bars, line charts, area charts, bar/line combo charts, and radar charts.
- Radar charts plot each result row as an axis and each subsequent field as a series. Choose filled polygons or outline-only display, configure radar minimum/maximum bounds, and click a point, line, or filled area to drill down. Values above the configured maximum extend beyond the outer ring and are clipped at the chart area; values below a configured minimum stay at that minimum. Tooltips and drilldowns retain the original values; tick labels have no background. Radar charts use grouped series.
- In combo charts, list series field names separated by commas to render them as lines or assign them to the right Y-axis. Unlisted series render as bars on the left axis. Lines render in front of bars; bar and line series have independent palettes and custom color lists. 100% stacked mode is not available for combo charts.
- Set text color for axis ticks, legend labels, and tooltips; an empty color follows the dashboard theme.
- Choose whether to ignore `_`-prefixed internal fields. `_time` is retained; Unix timestamps and ISO timestamps (including compact offsets such as `+0900`) are formatted to match the bucket interval. Daily buckets show dates as `YYYY/MM/DD`; finer intervals show times and put the date on a separate line at day boundaries.
- Limit the number of X-axis labels on vertical bar, line, and area charts. For `_time`, the visualization explicitly selects labels under this limit and prioritizes day-boundary labels when possible.
- Set independent minimum and maximum values for the primary value axis and the combo chart's right Y-axis; empty bounds use automatic scaling. Horizontal bars apply primary bounds to their numeric X-axis.
- Adjust line width and tension from 0 (straight) to 1 (smooth), choose solid, dashed, dotted, or dash-dot lines, and show or hide line point markers on line, area, combo, and radar charts. Tension defaults to 0. A comma-separated field-name list limits the selected line style to those series; other series remain solid. In combo charts, listed fields must be configured as line series. Area fills are translucent and respond to hover.
- Set tooltip background and text colors independently; empty values follow theme-aware defaults.
- `_time` tooltips show the full `YYYY/MM/DD HH:mm` timestamp on one line; data with second-level intervals includes seconds.
- Enable vertical X-axis and horizontal Y-axis cursor guide lines independently.
- Hovering a legend item emphasizes its series and dims the other series; moving away restores the original colors.
- Hovering near a line highlights that series; moving away restores the original colors. Hovering a bar highlights that bar, dims other categories in its series more strongly, and dims other series lightly.
- Leaving the chart canvas restores all series colors, including after moving over an axis or legend.
- Clicking a data point or bar triggers the `custom.click` Dashboard Studio action. Its payload exposes `name` (series field), `value` (clicked value), and flat `row.<fieldname>.value` keys for the clicked category and visible series. Configure dashboard event handlers to use those exact keys.

## Example SPL

```spl
| makeresults count=3
| streamstats count AS row
| eval category=case(row=1, "Alpha", row=2, "Beta", true(), "Gamma"),
       count=case(row=1, 142, row=2, 98, true(), 211),
       errors=case(row=1, 12, row=2, 24, true(), 9)
| table category count errors
```
