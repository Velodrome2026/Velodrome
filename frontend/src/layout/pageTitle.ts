import { createContext, useContext, useEffect } from 'react'

/** A page's own title in the top bar, e.g. a rider's name, with a link back to the list it came from. */
export type PageTitle = { title: string; back?: { to: string; label: string } }

export const PageTitleContext = createContext<(title: PageTitle | null) => void>(() => {})

/** Set the top bar title while this page is shown. Pass null until the title is known. */
export function usePageTitle(title: PageTitle | null) {
  const set = useContext(PageTitleContext)
  const text = title?.title
  const backTo = title?.back?.to
  const backLabel = title?.back?.label
  useEffect(() => {
    if (text === undefined) return
    set({ title: text, back: backTo && backLabel ? { to: backTo, label: backLabel } : undefined })
    return () => set(null)
  }, [set, text, backTo, backLabel])
}
