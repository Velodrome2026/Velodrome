import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { RiderClassKey } from '../../api'
import { MAX_WEEKS } from '../../lib/dates'
import { POWER_DURATIONS } from '../../lib/power'
import { CLASSES } from '../../riders/classes'
import { RIDER_COLORS } from '../../riders/state'
import { CHART_GROUPS, chartName, type ChartId } from '../dashboard/charts'
import { DEFAULT_THRESHOLD, GRAPH_TYPES, MAX_COMPARED, MAX_METRICS, SUMMARY_NAMES, type GraphType } from '../dashboard/graphs/definition'
import { PERIOD_TYPES, type PeriodType } from '../dashboard/periodTypes'
import { CLASS_LIMITS } from './classLimits'
import styles from './HelpPage.module.css'

/** `id` is the section's address: /help#maps. */
type Section = { id: string; title: string; content: ReactNode }

function riders() {
  return (
    <>
      <p>
        The <strong>Cyclists</strong> panel on the left decides who is in the charts and on the maps. Your choice stays
        when you move between pages.
      </p>
      <ul>
        <li>
          Choose a <strong>Team</strong> and a <strong>Season</strong>. The team menu also lists the teams' earlier
          names.
        </li>
        <li>
          Click a rider to add them. Click again to remove them. <strong>Clear</strong>, above the list, removes all
          riders at once.
        </li>
        <li>
          <strong>No data</strong> beside a name means that the rider has no rides in the chosen dates.
        </li>
        <li>
          The pin beside a name keeps that rider at the top of the list. Pins are saved in your account.
        </li>
        <li>
          The <strong>Sort riders</strong> button sorts by name, or puts the selected riders first.
        </li>
        <li>
          The cross closes the panel to give the page more room. The <strong>Cyclists</strong> button opens it again.
        </li>
      </ul>

      <h3>Rider classes</h3>
      <p>
        The coloured letter beside a name is the rider's class in the chosen dates. Choose a <strong>Class</strong> to
        grey out all other riders. Riders you already selected stay in the charts. The limits are in the{' '}
        <Link to="#glossary">glossary</Link>.
      </p>

      <h3>Filter by power</h3>
      <p>
        <strong>Filter by power</strong> finds the riders whose best power is above a benchmark level.
      </p>
      <ul>
        <li>
          Choose a duration, a percentile, a period of 3, 6 or 12 months, and W/kg or W. Then click{' '}
          <strong>Filter</strong>.
        </li>
        <li>The riders it finds move to the top, above pinned riders, and are selected. All others are deselected.</li>
        <li>
          The filter does not use the dates of the charts. Its months count back from today, or from 31 December of a
          past season. The result shows the exact dates.
        </li>
        <li>
          If nobody is above the level, the selection is as it was before the filter.{' '}
          <strong>Reset filter</strong> brings that selection back, until you choose another team or season.
        </li>
      </ul>
    </>
  )
}

function views() {
  return (
    <>
      <p>
        A view is a set of charts that you save under a name. Views are in the panel
        that <strong>Configure</strong> opens
        on the Dashboard. They are saved in your account, and only you see them.
      </p>
      <ul>
        <li>
          <strong>Save current view</strong> saves the charts that are on the page now, and which graphs
          the panel offers.
        </li>
        <li>
          Click a view to open it. Its charts replace the ones on the page, and the panel offers its graphs again. Your
          own graphs that are newer than the ones in the view can stay in the panel too.
        </li>
        <li>Click the open view again to close it. The charts stay.</li>
        <li>
          If you change the charts, or the graphs that the panel offers, while a view is open,{' '}
          <strong>Update view</strong> appears. Click it to save the change. For one of those
          newer graphs, it appears only when that graph is on the page.
        </li>
        <li>
          The button with three dots beside a view has <strong>Rename</strong> and <strong>Delete</strong>.
        </li>
      </ul>
      <p>
        A view keeps the charts, their order, and which graphs the panel offers. It does not keep riders, dates or the
        number of charts per row.
      </p>
    </>
  )
}

function dates() {
  return (
    <>
      <p>
        Click <strong>Configure</strong> on the Dashboard. The dates apply to every chart, to the rider classes, and to
        the <strong>No data</strong> marks in the Cyclists panel. The first and the last day are both included.
      </p>
      <ul>
        <li>
          <strong>Weeks back</strong>: move the slider from 1 to {MAX_WEEKS} weeks. The dates are shown next to it. The weeks
          end today. In a past season they end on 31 December of that season.
        </li>
        <li>
          <strong>Date range</strong>: type a <strong>Start</strong> and an <strong>End</strong> as dd/mm/yyyy, or pick
          them in the calendar.
        </li>
        <li>
          If you choose another season, a date range moves to the same days of that year. It never ends after today. If all
          its days are still to come, it becomes the last {MAX_WEEKS} weeks.
        </li>
      </ul>
      <p>
        Two things have dates of their own: <strong>Filter by power</strong> and the maps. A graph of your own that
        compares time periods also shows earlier dates.
      </p>
    </>
  )
}

function readingCharts() {
  return (
    <>
      <ul>
        <li>
          Each selected rider has one colour, the same in the list, the charts and the maps. With more
          than {RIDER_COLORS} riders,
          colours repeat with another shape. In some charts about one cyclist, each colour
          is a period or a metric instead.
        </li>
        <li>Point at a chart to see the exact values, with their unit.</li>
        <li>
          A gap in a line means that there is no value for that time. A missing value is never drawn as 0. In tables
          it is
          a dash.
        </li>
        <li>
          In the ready-made charts with a line of days, such as Climb Trend, a thin, light line crosses a gap of up to
          7 days, so a rider is easier to follow. The thin line is not a value: point at a day to see if it has one.
        </li>
        <li>Click a rider under a chart to hide them in that chart. Click again to show them.</li>
        <li>
          On a chart with dates along the bottom, drag a box to zoom in, also onto one day or week.{' '}
          <strong>Reset zoom</strong> shows everything again. Radars, and bars for the whole range of dates, do not zoom.
        </li>
      </ul>

      <h3>Settings</h3>
      <p>
        The <strong>Settings</strong> button on a chart offers what fits that chart. Changes here are not saved.
      </p>
      <ul>
        <li>
          <strong>Average line per rider</strong>, on charts with dates along the bottom. It counts only the days, weeks,
          months or years that have a value. In a scatter graph, values hidden by{' '}
          <strong>Keep highest results</strong> do not count. When the lines are metrics or periods, there is one average line for each of
          those.
        </li>
        <li>
          <strong>Group by</strong>, on charts with bars for the whole range of dates: put the bars of one metric
          together, or those of one cyclist.
        </li>
        <li>
          <strong>Power</strong>, on the power charts in Basic Graphs: relative (W/kg) or absolute (W).
        </li>
        <li>
          <strong>Select Cyclist</strong>, on charts about one cyclist.
        </li>
        <li>
          <strong>Lines per</strong>, on {chartName('peak-power-per-cyclist')}: a line for each day, week, month or year.
        </li>
        <li>
          <strong>Granularity</strong> and <strong>Keep highest results</strong>, on your own graphs, if you chose this
          when you <Link to="#building-graphs">built the graph</Link>.
        </li>
      </ul>

      <h3>Charts about one cyclist</h3>
      <p>
        {chartName('peak-power-per-cyclist')} and some of your own graphs show one cyclist at a time. They start with the
        first rider you selected. To see another one, open <strong>Settings</strong> and use{' '}
        <strong>Select Cyclist</strong>. It lists only the riders selected in the Cyclists panel.
      </p>
      <p>
        The lines can then be periods or metrics of that cyclist. Their names are under the chart. Click a name to hide or
        show that line.
      </p>

      <h3>The radar</h3>
      <p>
        {chartName('peak-power')} shows each rider's best power at 10 durations, from 5 seconds to 3 hours. Further
        out is
        better. The grey areas are the benchmark percentiles, from the 10th to the 90th. The centre is not 0, so compare
        riders with the grey areas and not with the centre.
      </p>
      <p>
        The table below it has the same values. Choose a percentile: values above it are bold, with an arrow. Click a
        column title to sort.
      </p>
      <p>
        {chartName('peak-power-per-cyclist')} compares one cyclist with themselves. It has a line and a table row for each
        month with power data, or for each day, week or year. When there are many, only the latest lines are on at first. Click the others
        under the chart to show them.
      </p>

      <h3>Table, print and download</h3>
      <p>
        The download button on a chart is called <strong>Table, print and download</strong>. It shows the numbers as a
        table, prints the chart, or saves it as PNG, JPEG, SVG, PDF, CSV or Excel. Riders or lines you hid in the
        chart are left out. If you zoomed in, prints and pictures show only those dates. The table, CSV and Excel have all the dates.
        The
        button beside it shows the chart in <strong>Full screen</strong>.
      </p>
    </>
  )
}

/** Only the charts that show data. */
const CHART_NOTES: { charts: ChartId[]; note: ReactNode }[] = [
  {
    charts: ['trainings-total'],
    note: (
      <>
        Distance is the total. Climb and TSS are the highest single ride, not a total. The three have different units,
        so
        compare riders within one metric.
      </>
    ),
  },
  {
    charts: ['average-ride-temperature'],
    note: 'The average of each day. The shaded area runs from the lowest to the highest temperature.',
  },
  { charts: ['climb-trend', 'distance-trend'], note: 'The total of each day.' },
  {
    charts: ['tss-weekly-average'],
    note: 'The average of the days with a ride, per week. Rest days do not count. Weeks start on Monday.',
  },
  { charts: ['best-powers'], note: 'The best 5 s, 1 min, 5 min and 20 min power in the chosen dates.' },
  {
    charts: ['power-5s', 'power-1min', 'power-5min', 'power-20min'],
    note: 'The best of each day. In W/kg, the dots below the line show the weight that was used.',
  },
  { charts: ['peak-power'], note: 'The radar with the benchmark levels, and its table.' },
  {
    charts: ['peak-power-per-cyclist'],
    note: 'The same radar and table for one cyclist, with a line for each day, week, month or year.',
  },
]

function choosingCharts() {
  return (
    <>
      <p>
        Click <strong>Configure</strong> on the Dashboard. The ready-made charts are under{' '}
        <strong>Basic Graphs</strong>. The graphs that <Link to="#building-graphs">you built</Link> are under{' '}
        <strong>My Graphs</strong>.
      </p>
      <ul>
        <li>Click a chart's name to show it. It appears at the top of the page. Click again to remove it.</li>
        <li>
          <strong>Current type</strong> shortens the list of Basic Graphs to one type: {CHART_GROUPS.join(', ')}. It does
          not change My Graphs or the charts on the page.
        </li>
        <li>The buttons beside the dates put one, two or three charts in a row.</li>
        <li>
          The charts from the riders' questionnaire say <strong>Not available yet</strong>. You cannot choose them for
          now.
        </li>
        <li>
          Only graphs with a tick in <strong>Manage graphs</strong> are in these lists. If one is missing, tick it there.
        </li>
      </ul>
      <p>Your charts, dates and layout are still there when you come back in the same browser.</p>

      <h3>What the charts show</h3>
      <dl>
        {CHART_NOTES.map(({ charts, note }) => (
          <div key={charts[0]}>
            {charts.map((id) => (
              <dt key={id}>{chartName(id)}</dt>
            ))}
            <dd>{note}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

const typeName = (type: GraphType) => <strong>{GRAPH_TYPES.find(({ value }) => value === type)!.label}</strong>
const periodName = (period: PeriodType) => <strong>{PERIOD_TYPES.find(({ value }) => value === period)!.label}</strong>

function buildingGraphs() {
  return (
    <>
      <p>
        You can make your own graphs. They are saved in your account, and only you see them. This example makes a graph of
        the kilometres per week:
      </p>
      <ol>
        <li>
          Click <strong>Configure</strong> on the Dashboard.
        </li>
        <li>
          Click <strong>New graph</strong>, beside <strong>Manage graphs</strong>. The <strong>+ New graph</strong> button
          at the end of My Graphs does the same.
        </li>
        <li>
          At the top of the window, choose {typeName('line')}.
        </li>
        <li>
          Type a <strong>Name</strong>, such as "Weekly distance". Each of your graphs needs a different name.
        </li>
        <li>
          Under <strong>Metric</strong>, choose <strong>Distance [km]</strong>. Under <strong>Summary</strong>, choose{' '}
          <strong>{SUMMARY_NAMES.sum}</strong>.
        </li>
        <li>
          In the row {periodName('day')}, {periodName('week')}, {periodName('month')}, {periodName('year')}, choose{' '}
          {periodName('week')}.
        </li>
        <li>
          Look at the preview, then click <strong>Save graph</strong>.
        </li>
      </ol>
      <p>
        The new graph is now at the top of the page, and its name is under <strong>My Graphs</strong>. Click the name to
        take the graph off the page or to put it back. If you see no charts, select riders in the Cyclists panel first.
      </p>
      <p>
        The preview uses made-up data and made-up riders. The saved graph uses the riders and dates that you selected.
      </p>

      <h3>The four types</h3>
      <ul>
        <li>
          {typeName('line')} shows how values change over time. Example: the distance per week of each cyclist, with{' '}
          <strong>Distance [km]</strong>, <strong>{SUMMARY_NAMES.sum}</strong> and {periodName('week')}.
        </li>
        <li>
          {typeName('bar_total')} shows one result for all the chosen dates. Example: who climbed the most in a training
          camp, with <strong>Elevation gain [m]</strong> and <strong>{SUMMARY_NAMES.sum}</strong>.
        </li>
        <li>
          {typeName('bar_time')} shows one cyclist, with a bar for each day, week, month or year. Example: the training
          hours per week, with <strong>Time [h]</strong>, <strong>{SUMMARY_NAMES.sum}</strong> and {periodName('week')}.
        </li>
        <li>
          {typeName('scatter')} shows a separate dot for each value, without lines. Example: the days with the highest TSS,
          with <strong>TSS</strong>, <strong>{SUMMARY_NAMES.sum}</strong> and {periodName('day')}. A new graph starts at {DEFAULT_THRESHOLD}%, so
          it shows only each cyclist's highest values. 100% in <strong>Keep highest results</strong> shows all.
        </li>
      </ul>

      <h3>Metric and Summary</h3>
      <ul>
        <li>
          The <strong>Metric</strong> is what you measure. The <strong>Summary</strong> makes one value from the rides of
          a day. In a {typeName('bar_total')} graph, the days then become one value for all the chosen dates. An average is
          the average of the days with a value.
        </li>
        <li>
          <strong>{SUMMARY_NAMES.count}</strong> is the number of rides, or weigh-ins, that have a value.
        </li>
        <li>
          <strong>{SUMMARY_NAMES.sum}</strong> is there only for metrics that add up, such as distance. Watts do not add up,
          so they have no {SUMMARY_NAMES.sum}.
        </li>
        <li>
          <strong>{SUMMARY_NAMES.top3}</strong>, only in a {typeName('bar_total')} graph, shows each cyclist's three days
          with the highest single ride. Rides on one day are not added together.
        </li>
        <li>
          <strong>Add metric</strong> adds another metric, up to {MAX_METRICS}. You can use it in {typeName('line')} and{' '}
          {typeName('bar_total')} graphs. A {typeName('line')} graph with more than one metric is about one cyclist.
        </li>
        <li>
          <strong>Add range, from the lowest to the highest ride</strong> adds a shaded area to a {typeName('line')} graph.
          It is there when the graph has one metric with the summary <strong>{SUMMARY_NAMES.mean}</strong>, and the days are
          not combined by {SUMMARY_NAMES.sum} or {SUMMARY_NAMES.count}.
        </li>
        <li>
          Metrics from the riders' questionnaire say <strong>Not available yet</strong>. You cannot choose them for now.
        </li>
      </ul>

      <h3>Days, weeks, months or years</h3>
      <p>
        The row {periodName('day')}, {periodName('week')}, {periodName('month')}, {periodName('year')} decides how much time
        each value covers. The chart's settings call this <strong>Granularity</strong>. A {typeName('bar_total')} graph does
        not have it.
      </p>
      <ul>
        <li>
          <strong>Combine the days of a period by</strong> decides how the days become one value for the week, month or
          year. It is there when you choose a period longer than a day, or let the chart's settings change it.
          For the distance per week, use {SUMMARY_NAMES.sum}. For the best day of the week, use {SUMMARY_NAMES.max}.{' '}
          {SUMMARY_NAMES.count} gives the number of days with a value.
        </li>
        <li>
          If you choose {SUMMARY_NAMES.sum}, only counts and metrics that add up are summed. Others, such as the intensity factor, keep
          their own summary. A note under the chart says so.
        </li>
      </ul>

      <h3>Compare time periods</h3>
      <p>
        A {typeName('line')} graph with one metric can compare the chosen dates with earlier ones. Under{' '}
        <strong>Compare time periods</strong>, click <strong>Add period</strong> and choose how far to go back. For
        example, 1 year earlier is the same dates one year before. You can add up to {MAX_COMPARED} periods. The graph is
        then about one cyclist, with a line for each period.
      </p>

      <h3>Keep highest results</h3>
      <p>
        In a {typeName('scatter')} graph, <strong>Keep highest results</strong> hides the lower values of each cyclist.
      </p>
      <ul>
        <li>0% keeps only each cyclist's highest value.</li>
        <li>100% keeps all values.</li>
        <li>
          20% keeps the values close to the highest one: the top fifth of the way from the cyclist's lowest value to the
          highest. It is not 20% of the rides.
        </li>
      </ul>

      <h3>Options in the chart's settings</h3>
      <p>
        Tick <strong>Granularity configurable in the chart's settings</strong> or{' '}
        <strong>Threshold configurable in the chart's settings</strong> to change these later, with the{' '}
        <strong>Settings</strong> button on the chart. The threshold is the percentage of{' '}
        <strong>Keep highest results</strong>. A change in the chart's settings is not saved in the graph. To change the
        graph itself, edit it.
      </p>

      <h3>Graphs about one cyclist</h3>
      <p>These graphs show one cyclist at a time:</p>
      <ul>
        <li>{typeName('bar_time')} graphs</li>
        <li>{typeName('line')} graphs with more than one metric</li>
        <li>{typeName('line')} graphs that compare time periods</li>
      </ul>
      <p>
        Choose the cyclist in the saved chart: open <strong>Settings</strong> and use <strong>Select Cyclist</strong>. It
        lists the riders you selected in the Cyclists panel.
      </p>

      <h3>Manage your graphs</h3>
      <p>
        <strong>Manage graphs</strong>, beside <strong>New graph</strong>, lists your own graphs and the Basic Graphs.
        It also has a <strong>New graph</strong> button.
      </p>
      <ul>
        <li>
          A tick means that you can choose the graph in the panel that Configure opens. It does not put the graph on the
          page: click the graph's name in the panel for that. If you remove the tick, the graph also leaves the page.
        </li>
        <li>The arrow beside a graph shows its details, such as its type and metrics.</li>
        <li>
          The pencil opens <strong>Edit graph</strong>, with your saved choices. A note says if something cannot be kept. Click <strong>Save graph</strong>{' '}
          to keep your changes. The graph stays in the same place on the page. Only your own graphs can be edited.
        </li>
        <li>
          The bin deletes one of your own graphs. It asks you first, because you cannot undo this. Saved views that show the
          graph stay, without it.
        </li>
      </ul>
    </>
  )
}

function maps() {
  return (
    <>
      <p>
        Open <strong>Maps</strong> from the menu. It shows the riders who are selected in the Cyclists panel.
      </p>
      <ul>
        <li>
          <strong>Locations</strong> shows the last position recorded in the past 7 days, with its date and time.{' '}
          <strong>No location</strong> means that there is none.
        </li>
        <li>
          <strong>Workout Routes</strong> shows the rides of one day. Choose the <strong>Day</strong> above the map.
          Each
          route has a <strong>Start</strong> and an <strong>End</strong> mark. <strong>No ride</strong> means that the
          rider did not ride that day, and <strong>no GPS</strong> that the ride has no route.
        </li>
        <li>
          <strong>Quick Travel</strong>, beside the map, lists the riders. Click a time to move the map there.
        </li>
        <li>Drag the map to move it. Use the mouse wheel or the + and - buttons to zoom.</li>
      </ul>
      <p>The maps do not use the dates of the charts. Times are local to the rider.</p>
    </>
  )
}

function glossary() {
  return (
    <>
      <dl>
        <dt>TSS (Training Stress Score)</dt>
        <dd>
          How hard a ride was, from its length and its intensity together. One hour at threshold power is 100. The value
          comes from TrainingPeaks.
        </dd>
        <dt>IF (Intensity Factor)</dt>
        <dd>
          Normalized Power divided by the rider's threshold power. 1.00 is as hard as threshold, and 0.70 is an easier
          ride.
        </dd>
        <dt>NP (Normalized Power)</dt>
        <dd>
          The steady power that would have cost the rider the same effort as the real ride. Hard efforts count more,
          so on
          a ride with many changes of pace it is higher than the average power.
        </dd>
        <dt>W/kg (watts per kilogram)</dt>
        <dd>
          Power divided by the rider's weight. The weight is the average of the last weigh-ins, up to three, in the four
          weeks before the ride. Without those it is the latest earlier weigh-in, and without any weigh-in before the
          ride it is the weight on ProCyclingStats. A rider with no known weight has no W/kg.
        </dd>
        <dt>Percentile</dt>
        <dd>
          A level that a given share of values is below: 75 of 100 are below the 75th percentile. In Velodrome the
          percentiles are fixed benchmark levels of best power: the 10th, 25th, 50th, 75th and 90th for each duration, in W
          and in W/kg. They are not worked out from this team, so they do not show a rider's place in the team.
        </dd>
      </dl>

      <h3>Rider classes</h3>
      <p>
        The class comes from the rider's best power in the chosen dates, so it can change with the dates. One ride above
        the limit is enough. The limits are the 75th benchmark percentile.
      </p>
      <table className={styles.classes}>
        <thead>
          <tr>
            <th scope="col">Class</th>
            <th scope="col">When</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(CLASSES) as RiderClassKey[]).map((key) => (
            <tr key={key}>
              <th scope="row">
                <span className={styles.className}>
                  <span className={styles.badge} data-class={key}>
                    {CLASSES[key].letter}
                  </span>
                  {CLASSES[key].label}
                </span>
              </th>
              <td>{classRule(key)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>A rider with no rides in the chosen dates has no class.</p>
    </>
  )
}

function classRule(key: RiderClassKey): string {
  const rule = CLASS_LIMITS[key]
  if (rule) {
    const duration = POWER_DURATIONS.find(([value]) => value === rule.duration)![1]
    return `Best ${duration} power above ${rule.limit.toLocaleString('en-US')} ${rule.unit}`
  }
  if (key === 'all_rounder') return 'Above two or more of these limits'
  return 'Above none of these limits, or no power data'
}

/**
 * The page's text, in order. Only what the app does now: add a section when its screen is there. Words in <strong> are
 * labels on the screen, so change them together. Names that the code already has come from the code.
 */
export const SECTIONS: Section[] = [
  { id: 'riders', title: 'Riders', content: riders() },
  { id: 'views', title: 'Views', content: views() },
  { id: 'dates', title: 'Choosing dates', content: dates() },
  { id: 'reading-charts', title: 'Reading charts', content: readingCharts() },
  { id: 'choosing-charts', title: 'Choosing charts', content: choosingCharts() },
  { id: 'building-graphs', title: 'Building graphs', content: buildingGraphs() },
  { id: 'maps', title: 'Maps', content: maps() },
  { id: 'glossary', title: 'Glossary', content: glossary() },
]
