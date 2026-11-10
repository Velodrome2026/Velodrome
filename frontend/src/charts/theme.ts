// ECharts can't read CSS variables, so the chart theme is built from the design tokens at run time
// and rebuilt when the colour scheme changes.

import { useEffect, useState } from 'react'

export type ChartTokens = {
  series: string[]
  metricFitness: string
  metricFatigue: string
  metricForm: string
  neutral: string
  /** 0–10 answer scale: worst, middle (5), best. */
  scaleLow: string
  scaleMid: string
  scaleHigh: string
  successSoft: string
  warningSoft: string
  dangerSoft: string
  infoSoft: string
  text: string
  textMuted: string
  axis: string
  grid: string
  border: string
  borderStrong: string
  surface: string
  surfaceRaised: string
  band: string
  bandStrong: string
  accent: string
  fontFamily: string
}

export function readTokens(root: Element = document.documentElement): ChartTokens {
  const style = getComputedStyle(root)
  const v = (name: string) => style.getPropertyValue(name).trim()
  return {
    series: [1, 2, 3, 4, 5, 6].map((i) => v(`--chart-${i}`)),
    metricFitness: v('--metric-fitness'),
    metricFatigue: v('--metric-fatigue'),
    metricForm: v('--metric-form'),
    neutral: v('--chart-neutral'),
    scaleLow: v('--chart-scale-low'),
    scaleMid: v('--chart-scale-mid'),
    scaleHigh: v('--chart-scale-high'),
    successSoft: v('--color-success-soft'),
    warningSoft: v('--color-warning-soft'),
    dangerSoft: v('--color-danger-soft'),
    infoSoft: v('--color-info-soft'),
    text: v('--color-text'),
    textMuted: v('--color-text-muted'),
    axis: v('--chart-axis'),
    grid: v('--chart-grid'),
    border: v('--color-border'),
    borderStrong: v('--color-border-strong'),
    surface: v('--color-surface'),
    surfaceRaised: v('--color-surface-raised'),
    band: v('--chart-band'),
    bandStrong: v('--chart-band-strong'),
    accent: v('--color-accent'),
    fontFamily: v('--font-sans'),
  }
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** ECharts theme object built from the tokens. */
export function buildTheme(t: ChartTokens): Record<string, unknown> {
  const axis = {
    axisLine: { show: true, lineStyle: { color: t.borderStrong } },
    axisTick: { show: false },
    axisLabel: { color: t.axis, fontSize: 11, margin: 10 },
    splitLine: { show: true, lineStyle: { color: t.grid } },
    nameTextStyle: { color: t.axis, fontSize: 11 },
  }
  return {
    color: t.series,
    backgroundColor: 'transparent',
    textStyle: { fontFamily: t.fontFamily, color: t.textMuted },
    animation: !prefersReducedMotion(),
    animationDuration: 450,
    animationEasing: 'cubicOut',
    grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
    legend: {
      top: 0,
      left: 0,
      icon: 'roundRect',
      itemWidth: 14,
      itemHeight: 3,
      itemGap: 16,
      textStyle: { color: t.textMuted, fontSize: 12 },
      inactiveColor: t.borderStrong,
    },
    tooltip: {
      backgroundColor: t.surfaceRaised,
      borderColor: t.border,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: t.text, fontSize: 12, fontFamily: t.fontFamily },
      extraCssText: 'box-shadow: var(--shadow-float); border-radius: 6px;',
      axisPointer: { lineStyle: { color: t.borderStrong }, crossStyle: { color: t.borderStrong } },
    },
    categoryAxis: { ...axis, splitLine: { show: false } },
    valueAxis: { ...axis, axisLine: { show: false } },
    logAxis: { ...axis, axisLine: { show: false } },
    timeAxis: { ...axis, splitLine: { show: false } },
    line: { symbol: 'none', lineStyle: { width: 2 }, emphasis: { lineStyle: { width: 2.5 } } },
    bar: { itemStyle: { borderRadius: [2, 2, 0, 0] } },
    radar: {
      axisName: { color: t.textMuted },
      splitLine: { lineStyle: { color: t.grid } },
      splitArea: { show: false },
      axisLine: { lineStyle: { color: t.grid } },
    },
  }
}

/** "light" or "dark", following the OS setting and any data-theme override on <html>. */
export function useColorScheme(): 'light' | 'dark' {
  const read = () => {
    const forced = document.documentElement.getAttribute('data-theme')
    if (forced === 'light' || forced === 'dark') return forced
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  const [scheme, setScheme] = useState<'light' | 'dark'>(read)

  useEffect(() => {
    const update = () => setScheme(read())
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    media?.addEventListener('change', update)
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      media?.removeEventListener('change', update)
      observer.disconnect()
    }
  }, [])

  return scheme
}

/** The current token values, for colouring series (e.g. metric lines) in chart options. */
export function useChartTokens(): ChartTokens {
  const scheme = useColorScheme()
  const [state, setState] = useState(() => ({ scheme, tokens: readTokens() }))
  // The token values differ per theme: re-read them when the scheme changes.
  if (state.scheme !== scheme) {
    const next = { scheme, tokens: readTokens() }
    setState(next)
    return next.tokens
  }
  return state.tokens
}
