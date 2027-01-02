import { ChakraProvider } from '@chakra-ui/react'
import '@dawn-studio/components/tokens.css'
import '@dawn-studio/components/bridge.css'
import '@dawn-studio/components/components.css'
import { useAtom } from 'jotai'
import { useRouter } from 'next/router'
import React from 'react'
import { initAnalytics } from '../libs/analytics'
import { aliasAtom, threadIdAtom } from '../libs/jotaiAtoms'
import theme from '../libs/theme'
import { parseLocation } from '../libs/url'
import '../styles/kit.css'

// The URL is the single source of truth for location: this is the ONLY
// place threadIdAtom / aliasAtom are written. Everything else navigates
// (router.push) and lets this sync derive the atoms — so the URL bar,
// Back/Forward, refresh and shared links can never diverge from state.
//   /<room> → thread, /u/<alias> → alias, anything else → home board.
function UrlSync() {
  const router = useRouter()
  const [, setThread] = useAtom(threadIdAtom)
  const [, setAlias] = useAtom(aliasAtom)

  React.useEffect(() => {
    if (!router.isReady) return
    const { thread, alias } = parseLocation(router.asPath)
    setThread(thread)
    setAlias(alias)
  }, [router.asPath, router.isReady, setThread, setAlias])

  return null
}

function MyApp({ Component, pageProps }) {
  // PostHog init — client-side only (initAnalytics is a no-op during SSR).
  React.useEffect(() => {
    initAnalytics()
  }, [])

  return (
    <ChakraProvider theme={theme}>
      <UrlSync />
      <Component {...pageProps} />
    </ChakraProvider>
  )
}

export default MyApp
