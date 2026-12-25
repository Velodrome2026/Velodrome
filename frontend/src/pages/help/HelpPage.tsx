import { useEffect } from 'react'
import { Link, useLocation } from 'react-router'
import styles from './HelpPage.module.css'
import { SECTIONS } from './sections'

const TITLE_ID = 'help'

/** How to use the app. It asks for no data, so guests can read it too. */
export function HelpPage() {
  const { hash, key } = useLocation()

  // The browser can't do this: the page scrolls inside the app's frame, and is drawn after the address was opened.
  // `key` is new on every click, so the same link works again after scrolling away.
  useEffect(() => {
    const id = hash.slice(1)
    if (id && !SECTIONS.some((section) => section.id === id)) return // such as "Skip to content"
    const heading = document.getElementById(id || TITLE_ID)!
    heading.scrollIntoView()
    // The keyboard and screen readers continue from the section.
    if (id) heading.focus({ preventScroll: true })
  }, [hash, key])

  return (
    <div className={styles.page}>
      <title>Help - Velodrome</title>
      <h1 id={TITLE_ID} className={styles.title}>
        Help
      </h1>
      <p className={styles.intro}>
        How to choose riders, dates and charts, and how to read what you see. The Dashboard and the maps show rider data,
        so they need a coach or admin account. With a guest account you can read this page.
      </p>
      <div className={styles.columns}>
        <nav className={styles.contents} aria-labelledby="help-contents">
          <h2 id="help-contents" className={styles.contentsTitle}>
            Contents
          </h2>
          <ul>
            {SECTIONS.map(({ id, title }) => (
              <li key={id}>
                <Link to={`#${id}`}>{title}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.sections}>
          {SECTIONS.map(({ id, title, content }) => (
            <section key={id} className={styles.section} aria-labelledby={id}>
              <h2 id={id} className={styles.heading} tabIndex={-1}>
                {title}
              </h2>
              {content}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
