import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { RiderClassKey } from '../../api'
import { MAX_WEEKS } from '../../lib/dates'
import { POWER_DURATIONS } from '../../lib/power'
import { CLASSES } from '../../riders/classes'
import { RIDER_COLORS } from '../../riders/state'
import { CHART_GROUPS, chartName, type ChartId } from '../dashboard/charts'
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
        Two things have dates of their own: <strong>Filter by power</strong> and the maps.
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
          colours repeat with another shape.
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
          On a line chart, drag a box to zoom in. <strong>Reset zoom</strong> shows everything again. Bar charts and
          radars do not zoom.
        </li>
      </ul>

      <h3>Settings</h3>
      <p>
        The <strong>Settings</strong> button on a chart offers what fits that chart:
      </p>
      <ul>
        <li>
          <strong>Average line per rider</strong>, on line charts. It counts only the days or weeks that have a value.
        </li>
        <li>
          <strong>Group by</strong>, on bar charts: put the bars of one metric together, or those of one cyclist.
        </li>
        <li>
          <strong>Power</strong>, on power charts: relative (W/kg) or absolute (W).
        </li>
      </ul>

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

      <h3>Table, print and download</h3>
      <p>
        The download button on a chart is called <strong>Table, print and download</strong>. It shows the numbers as a
        table, prints the chart, or saves it as PNG, JPEG, SVG, PDF, CSV or Excel. Riders you hid in the chart are left
        out. If you zoomed in, prints and pictures show only those dates. The table, CSV and Excel have all the dates.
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
]

function choosingCharts() {
  return (
    <>
      <p>
        Click <strong>Configure</strong> on the Dashboard. The charts are under <strong>Basic Graphs</strong>.
      </p>
      <ul>
        <li>Click a chart's name to show it. It appears at the top of the page. Click again to remove it.</li>
        <li>
          <strong>Current type</strong> shortens the list to one type: {CHART_GROUPS.join(', ')}. It does not change the
          charts on the page.
        </li>
        <li>The buttons beside the dates put one, two or three charts in a row.</li>
        <li>
          Some charts say <strong>This chart is not ready yet</strong>. They have no data to show for now.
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
  { id: 'maps', title: 'Maps', content: maps() },
  { id: 'glossary', title: 'Glossary', content: glossary() },
]
