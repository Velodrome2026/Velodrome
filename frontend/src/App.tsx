import { Suspense, lazy, type ReactNode } from 'react'
import { Route, Routes } from 'react-router'
import { Skeleton } from './components'
import { AppShell } from './layout/AppShell'
import { NotFoundPage } from './pages/NotFoundPage'

// Pages with charts load on demand, so the chart library isn't part of the first download.
const AnalyticsPage = lazy(() => import('./pages/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })))
const DesignPage = lazy(() => import('./pages/design/DesignPage').then((m) => ({ default: m.DesignPage })))
const RidersPage = lazy(() => import('./pages/riders/RidersPage').then((m) => ({ default: m.RidersPage })))
const RiderPage = lazy(() => import('./pages/rider/RiderPage').then((m) => ({ default: m.RiderPage })))
const RidePage = lazy(() => import('./pages/ride/RidePage').then((m) => ({ default: m.RidePage })))
const RacesPage = lazy(() => import('./pages/races/RacesPage').then((m) => ({ default: m.RacesPage })))
const ComparePage = lazy(() => import('./pages/compare/ComparePage').then((m) => ({ default: m.ComparePage })))
const DataQualityPage = lazy(() => import('./pages/quality/DataQualityPage').then((m) => ({ default: m.DataQualityPage })))
const RacePage = lazy(() => import('./pages/races/RacePage').then((m) => ({ default: m.RacePage })))

const page = (element: ReactNode) => (
  <Suspense fallback={<Skeleton height={320} label="Loading page" />}>{element}</Suspense>
)

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={page(<AnalyticsPage />)} />
        <Route path="/riders" element={page(<RidersPage />)} />
        <Route path="/riders/:riderId" element={page(<RiderPage />)} />
        <Route path="/riders/:riderId/rides/:rideId" element={page(<RidePage />)} />
        <Route path="/races" element={page(<RacesPage />)} />
        <Route path="/compare" element={page(<ComparePage />)} />
        <Route path="/data-quality" element={page(<DataQualityPage />)} />
        <Route path="/races/:season/:slug" element={page(<RacePage />)} />
        <Route path="/design" element={page(<DesignPage />)} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
