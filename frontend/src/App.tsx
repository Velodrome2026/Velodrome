import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { Skeleton } from './components'
import { AppShell } from './layout/AppShell'
import { NAV_ITEMS } from './layout/nav'
import { NotFoundPage } from './pages/NotFoundPage'
import { PlaceholderPage } from './pages/PlaceholderPage'

// Pages with charts load on demand, so the chart library isn't part of the first download.
const DesignPage = lazy(() => import('./pages/design/DesignPage').then((m) => ({ default: m.DesignPage })))

// Which build step fills each page (see the version 1 step list).
const COMING_IN: Record<string, string> = {
  '/riders': 'Step 6',
  '/compare': 'Step 16',
  '/races': 'Step 15',
  '/data-quality': 'Step 17',
}

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/riders" replace />} />
        {NAV_ITEMS.map((item) => (
          <Route
            key={item.to}
            path={item.to}
            element={<PlaceholderPage description={item.description} comingIn={COMING_IN[item.to]} />}
          />
        ))}
        <Route
          path="/design"
          element={
            <Suspense fallback={<Skeleton height={320} label="Loading page" />}>
              <DesignPage />
            </Suspense>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
